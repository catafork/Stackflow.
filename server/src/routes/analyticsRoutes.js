import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  computeRangeAnalytics,
  resolveDateRangePreset,
} from '../utils/analyticsEngine.js';
import { computeInventoryProjection } from '../utils/refillEngine.js';
import { getTodayIsoInTimezone } from '../utils/reminderEngine.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const analyticsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many analytics requests. Please slow down and try again.',
    code: 'ANALYTICS_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail, analyticsLimiter);

function ensureAdminSdk(res) {
  if (!hasAdminCredentials || !adminDb) {
    res.status(503).json({
      error: 'Server Admin SDK credentials are not configured.',
      code: 'ADMIN_SDK_UNCONFIGURED',
    });
    return false;
  }
  return true;
}

async function resolveAnalyticsPermissions(callerUid, ownerId) {
  if (callerUid === ownerId) {
    return {
      isOwner: true,
      canViewAdherence: true,
      canViewHistory: true,
      canViewRefills: true,
      canExport: true,
    };
  }
  const snap = await adminDb.collection('patientAccess').doc(`${ownerId}_${callerUid}`).get();
  if (!snap.exists || snap.data().accessStatus !== 'active') {
    return {
      isOwner: false,
      canViewAdherence: false,
      canViewHistory: false,
      canViewRefills: false,
      canExport: false,
    };
  }
  const perms = snap.data().permissions || {};
  return {
    isOwner: false,
    canViewAdherence: Boolean(perms.viewAdherenceStats),
    canViewHistory: Boolean(perms.viewReminderHistory),
    canViewRefills: Boolean(perms.viewRefillInfo || perms.manageRefills),
    canExport: Boolean(perms.exportReports),
  };
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * GET /api/analytics/summary?ownerId=...&preset=this_week&startDate=...&endDate=...
 * Computes server-side analytics and updates server-managed `analyticsSummaries/{ownerId}_overall`.
 */
router.get('/summary', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const ownerId = sanitizeText(req.query.ownerId, 128) || req.user.uid;
    const perms = await resolveAnalyticsPermissions(req.user.uid, ownerId);
    if (!perms.canViewAdherence && !perms.canViewHistory) {
      return res.status(403).json({
        error: 'Analytics access requires explicit View Adherence Statistics or History permission.',
        code: 'ANALYTICS_FORBIDDEN',
      });
    }

    const [medsSnap, schSnap, remSnap, invSnap, prefSnap] = await Promise.all([
      adminDb.collection('medicines').where('patientId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineSchedules').where('patientId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineReminders').where('userId', '==', ownerId).limit(500).get(),
      perms.canViewRefills
        ? adminDb.collection('medicineInventory').where('userId', '==', ownerId).limit(150).get()
        : Promise.resolve(null),
      adminDb.collection('reminderPreferences').doc(ownerId).get(),
    ]);

    const prefs = prefSnap.exists ? prefSnap.data() : {};
    const timezone = prefs.timezone || 'UTC';
    const missedWindowMinutes = Number(prefs.missedWindowMinutes) || 60;
    const todayIso = getTodayIsoInTimezone(timezone);

    const range = resolveDateRangePreset(sanitizeText(req.query.preset, 20) || 'this_week', todayIso, {
      customStart: sanitizeText(req.query.startDate, 20),
      customEnd: sanitizeText(req.query.endDate, 20),
    });

    const medicines = medsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const schedules = schSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const reminders = remSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const medMap = {};
    for (const m of medicines) medMap[m.id] = m;

    const projectedInventory = invSnap
      ? invSnap.docs.map((d) => {
          const inv = d.data();
          return {
            ...inv,
            ...computeInventoryProjection({
              inventory: inv,
              medicine: medMap[inv.medicineId || d.id] || null,
              schedules,
              todayIso,
              timezone,
            }),
          };
        })
      : [];

    const analytics = computeRangeAnalytics({
      reminders,
      medicines,
      projectedInventory,
      startDate: range.startDate,
      endDate: range.endDate,
      missedWindowMinutes,
    });

    // Keep server-managed summary cache synchronized (clients cannot write this collection)
    await adminDb
      .collection('analyticsSummaries')
      .doc(`${ownerId}_overall`)
      .set(
        {
          summaryId: `${ownerId}_overall`,
          userId: ownerId,
          overall: analytics.overall,
          medicineCounts: analytics.medicineCounts,
          refillCounts: perms.canViewRefills ? analytics.refillCounts : null,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

    res.json({
      ownerId,
      timezone,
      permissions: perms,
      analytics,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/analytics/export?ownerId=...&preset=...
 * Strictly requires ownership OR explicit `exportReports` permission.
 */
router.get('/export', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const ownerId = sanitizeText(req.query.ownerId, 128) || req.user.uid;
    const perms = await resolveAnalyticsPermissions(req.user.uid, ownerId);
    if (!perms.canExport) {
      return res.status(403).json({
        error: 'Exporting another user’s report requires explicit Export Reports permission.',
        code: 'EXPORT_FORBIDDEN',
      });
    }

    const [medsSnap, remSnap, prefSnap] = await Promise.all([
      adminDb.collection('medicines').where('patientId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineReminders').where('userId', '==', ownerId).limit(500).get(),
      adminDb.collection('reminderPreferences').doc(ownerId).get(),
    ]);

    const prefs = prefSnap.exists ? prefSnap.data() : {};
    const timezone = prefs.timezone || 'UTC';
    const todayIso = getTodayIsoInTimezone(timezone);
    const range = resolveDateRangePreset(sanitizeText(req.query.preset, 20) || 'this_month', todayIso, {
      customStart: sanitizeText(req.query.startDate, 20),
      customEnd: sanitizeText(req.query.endDate, 20),
    });

    const analytics = computeRangeAnalytics({
      reminders: remSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      medicines: medsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      projectedInventory: [],
      startDate: range.startDate,
      endDate: range.endDate,
      missedWindowMinutes: Number(prefs.missedWindowMinutes) || 60,
    });

    const rows = [
      ['Medi Reminder Tracking Report', `${range.startDate} to ${range.endDate}`],
      ['Metric', 'Value'],
      ['Scheduled', analytics.summary.totalScheduled],
      ['Eligible', analytics.summary.eligibleCount],
      ['Taken', analytics.summary.taken],
      ['Skipped', analytics.summary.skipped],
      ['Missed', analytics.summary.missed],
      [
        'Adherence %',
        analytics.summary.completionPercent === null ? 'N/A' : `${analytics.summary.completionPercent}%`,
      ],
    ];

    const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="medi-alarm-report-${range.startDate}.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

export default router;
