import crypto from 'node:crypto';
import { Router } from 'express';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { syncRemindersForUser } from '../services/reminderProcessor.js';
import { checkUserPermission } from '../utils/accessControl.js';
import {
  computeCompletionStats,
  computeMedicineBreakdown,
  computeWeeklyAdherenceSummary,
} from '../utils/adherenceEngine.js';
import {
  getLocalDateParts,
  sanitizeReminderPreferences,
  TERMINAL_REMINDER_STATUSES,
  toMillisSafe,
} from '../utils/reminderEngine.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

router.use(verifyFirebaseToken, requireVerifiedEmail);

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

function makeEventId() {
  return `EVT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function makeTokenDocId(uid, token) {
  const digest = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
  return `${uid}_${digest}`;
}

/**
 * GET /api/reminders
 * Lists reminders for the caller or a connected user who granted
 * viewMedicines, viewReminderHistory, or recordReminders.
 */
router.get('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const targetUserId = sanitizeText(req.query.userId, 128) || req.user.uid;
    const localDate = sanitizeText(req.query.localDate, 20);

    const check = await checkUserPermission(targetUserId, req.user.uid, [
      'viewMedicines',
      'viewReminderStatuses',
      'viewReminderHistory',
      'viewAdherenceStats',
      'recordReminders',
    ]);
    if (!check.allowed) {
      return res.status(403).json({
        error: 'You do not have granted permission to view reminders for this user.',
        code: 'REMINDER_ACCESS_DENIED',
      });
    }

    let q = adminDb.collection('medicineReminders').where('userId', '==', targetUserId);
    if (localDate && /^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
      q = q.where('localDate', '==', localDate);
    }

    const snap = await q.limit(200).get();
    const reminders = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillisSafe(a.scheduledAt) - toMillisSafe(b.scheduledAt));

    res.json({ reminders });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/reminders/adherence
 * Server-calculated adherence statistics for the owner or a connected user granted
 * `viewAdherenceStats` or `viewReminderHistory`.
 */
router.get('/adherence', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const targetUserId = sanitizeText(req.query.userId, 128) || req.user.uid;
    const check = await checkUserPermission(targetUserId, req.user.uid, [
      'viewAdherenceStats',
      'viewReminderHistory',
    ]);
    if (!check.allowed) {
      return res.status(403).json({
        error: 'You do not have permission to view adherence statistics for this user.',
        code: 'ADHERENCE_ACCESS_DENIED',
      });
    }

    const [remSnap, medSnap, prefsSnap] = await Promise.all([
      adminDb.collection('medicineReminders').where('userId', '==', targetUserId).limit(500).get(),
      adminDb.collection('medicines').where('patientId', '==', targetUserId).limit(200).get(),
      adminDb.collection('reminderPreferences').doc(targetUserId).get(),
    ]);

    const prefs = sanitizeReminderPreferences(prefsSnap.exists ? prefsSnap.data() : {}, 'UTC');
    const nowMs = Date.now();
    const todayIso = getLocalDateParts(new Date(nowMs), prefs.timezone).localDate;
    const reminders = remSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const medicineMap = {};
    medSnap.forEach((d) => {
      medicineMap[d.id] = d.data();
    });

    res.json({
      timezone: prefs.timezone,
      todayIso,
      overall: computeCompletionStats(reminders, { nowMs, missedWindowMinutes: prefs.missedWindowMinutes }),
      weekly: computeWeeklyAdherenceSummary(reminders, {
        endDateIso: todayIso,
        nowMs,
        missedWindowMinutes: prefs.missedWindowMinutes,
      }),
      medicineBreakdown: computeMedicineBreakdown(reminders, medicineMap, {
        nowMs,
        missedWindowMinutes: prefs.missedWindowMinutes,
      }),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/reminders/sync
 * Idempotently generates/updates reminders from existing schedules for caller or editMedicines-granted user.
 */
router.post('/sync', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const targetUserId = sanitizeText(req.body?.userId, 128) || req.user.uid;
    const check = await checkUserPermission(targetUserId, req.user.uid, 'editMedicines');
    if (!check.allowed) {
      return res.status(403).json({
        error: 'You do not have permission to sync reminders for this user.',
        code: 'REMINDER_SYNC_DENIED',
      });
    }

    const summary = await syncRemindersForUser(targetUserId);
    res.json({ message: 'Reminders synchronized from medicine schedules.', ...summary });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/reminders/:reminderId/action
 * Transactional Taken / Skipped / Snooze action preventing duplicate confirmations.
 * Connected users MUST hold explicit `recordReminders` permission.
 */
router.post('/:reminderId/action', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const reminderId = sanitizeText(req.params.reminderId, 140);
    const action = sanitizeText(req.body?.action, 20).toLowerCase();
    const skipReason = sanitizeText(req.body?.skipReason, 240);
    const requestedSnoozeMinutes = Number(req.body?.snoozeMinutes);

    if (!['taken', 'skipped', 'snooze'].includes(action)) {
      return res.status(400).json({
        error: 'Action must be taken, skipped, or snooze.',
        code: 'INVALID_ACTION',
      });
    }

    const reminderRef = adminDb.collection('medicineReminders').doc(reminderId);
    const initialSnap = await reminderRef.get();
    if (!initialSnap.exists) {
      return res.status(404).json({ error: 'Reminder not found.', code: 'REMINDER_NOT_FOUND' });
    }

    const ownerId = initialSnap.data().userId;
    const check = await checkUserPermission(ownerId, req.user.uid, 'recordReminders');
    if (!check.allowed) {
      return res.status(403).json({
        error:
          'You do not have Record Reminders permission to confirm or snooze this user’s medicines.',
        code: 'RECORD_REMINDER_DENIED',
      });
    }

    const prefsSnap = await adminDb.collection('reminderPreferences').doc(ownerId).get();
    const prefs = sanitizeReminderPreferences(prefsSnap.exists ? prefsSnap.data() : {}, 'UTC');

    const result = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(reminderRef);
      if (!snap.exists) {
        const err = new Error('Reminder not found.');
        err.status = 404;
        throw err;
      }
      const existing = snap.data();

      if (TERMINAL_REMINDER_STATUSES.has(existing.status)) {
        const err = new Error(`Reminder has already been marked as ${existing.status}.`);
        err.status = 409;
        err.code = 'ALREADY_CONFIRMED';
        throw err;
      }

      const eventId = makeEventId();
      const eventRef = adminDb.collection('reminderEvents').doc(eventId);
      const nowMs = Date.now();

      if (action === 'taken') {
        tx.update(reminderRef, {
          status: 'taken',
          takenAt: FieldValue.serverTimestamp(),
          confirmedBy: req.user.uid,
          snoozedUntil: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(eventRef, {
          eventId,
          reminderId,
          userId: ownerId,
          medicineId: existing.medicineId,
          scheduleId: existing.scheduleId,
          eventType: 'taken',
          actorId: req.user.uid,
          previousStatus: existing.status,
          newStatus: 'taken',
          metadata: {},
          timestamp: FieldValue.serverTimestamp(),
        });
        return { status: 'taken', reminderId };
      }

      if (action === 'skipped') {
        tx.update(reminderRef, {
          status: 'skipped',
          skippedAt: FieldValue.serverTimestamp(),
          confirmedBy: req.user.uid,
          skipReason,
          snoozedUntil: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(eventRef, {
          eventId,
          reminderId,
          userId: ownerId,
          medicineId: existing.medicineId,
          scheduleId: existing.scheduleId,
          eventType: 'skipped',
          actorId: req.user.uid,
          previousStatus: existing.status,
          newStatus: 'skipped',
          metadata: { skipReason },
          timestamp: FieldValue.serverTimestamp(),
        });
        return { status: 'skipped', reminderId };
      }

      // Snooze action
      const currentSnoozes = Number(existing.snoozeCount || 0);
      if (currentSnoozes >= prefs.maxSnoozeAttempts) {
        const err = new Error(
          `Maximum snooze limit (${prefs.maxSnoozeAttempts}) reached for this reminder.`
        );
        err.status = 400;
        err.code = 'MAX_SNOOZE_REACHED';
        throw err;
      }

      const minutes =
        Number.isFinite(requestedSnoozeMinutes) &&
        requestedSnoozeMinutes >= 1 &&
        requestedSnoozeMinutes <= 60
          ? Math.round(requestedSnoozeMinutes)
          : prefs.snoozeDurationMinutes;
      const snoozedUntilMs = nowMs + minutes * 60000;

      tx.update(reminderRef, {
        status: 'snoozed',
        snoozedUntil: Timestamp.fromMillis(snoozedUntilMs),
        snoozeCount: currentSnoozes + 1,
        notificationStatus: 'pending',
        notificationAttempts: 0,
        nextRetryAt: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(eventRef, {
        eventId,
        reminderId,
        userId: ownerId,
        medicineId: existing.medicineId,
        scheduleId: existing.scheduleId,
        eventType: 'snoozed',
        actorId: req.user.uid,
        previousStatus: existing.status,
        newStatus: 'snoozed',
        metadata: {
          snoozeMinutes: minutes,
          snoozeCount: currentSnoozes + 1,
          snoozedUntilIso: new Date(snoozedUntilMs).toISOString(),
        },
        timestamp: FieldValue.serverTimestamp(),
      });

      return {
        status: 'snoozed',
        reminderId,
        snoozeCount: currentSnoozes + 1,
        snoozedUntil: new Date(snoozedUntilMs).toISOString(),
      };
    });

    res.json({ message: `Reminder updated to ${result.status}.`, ...result });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'ACTION_FAILED' });
    }
    next(error);
  }
});

/**
 * GET /api/reminders/preferences
 */
router.get('/preferences', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const snap = await adminDb.collection('reminderPreferences').doc(req.user.uid).get();
    const preferences = sanitizeReminderPreferences(snap.exists ? snap.data() : {}, 'UTC');
    res.json({ preferences: { userId: req.user.uid, ...preferences } });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/reminders/preferences
 */
router.put('/preferences', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const preferences = sanitizeReminderPreferences(req.body || {}, 'UTC');
    await adminDb
      .collection('reminderPreferences')
      .doc(req.user.uid)
      .set(
        {
          userId: req.user.uid,
          ...preferences,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    res.json({
      message: 'Reminder preferences saved.',
      preferences: { userId: req.user.uid, ...preferences },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/reminders/tokens
 * Registers an FCM web push token strictly for the authenticated user.
 */
router.post('/tokens', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const token = sanitizeText(req.body?.token, 512);
    const deviceLabel = sanitizeText(req.body?.deviceLabel, 140) || 'Web Browser';
    if (token.length < 10) {
      return res.status(400).json({ error: 'Valid FCM device token is required.', code: 'INVALID_TOKEN' });
    }

    const tokenId = makeTokenDocId(req.user.uid, token);
    await adminDb.collection('notificationTokens').doc(tokenId).set(
      {
        tokenId,
        userId: req.user.uid,
        token,
        platform: 'web',
        deviceLabel,
        active: true,
        lastUsedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    res.status(201).json({ message: 'Notification device registered.', tokenId });
  } catch (error) {
    next(error);
  }
});

/**
 * DELETE /api/reminders/tokens/:tokenId
 */
router.delete('/tokens/:tokenId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const tokenId = sanitizeText(req.params.tokenId, 160);
    const ref = adminDb.collection('notificationTokens').doc(tokenId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Notification token not found.', code: 'TOKEN_NOT_FOUND' });
    }
    if (snap.data().userId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized token access.', code: 'TOKEN_FORBIDDEN' });
    }
    await ref.delete();
    res.json({ message: 'Notification device removed.' });
  } catch (error) {
    next(error);
  }
});

export default router;
