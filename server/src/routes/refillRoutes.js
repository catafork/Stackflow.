import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import {
  dispatchNotification,
  dispatchToAuthorizedConnectedUsers,
} from '../services/notificationDispatcher.js';
import {
  buildRefillNotificationDedupeKey,
  computeInventoryProjection,
  generateAdjustmentId,
  generateRefillId,
  VALID_ADJUSTMENT_TYPES,
} from '../utils/refillEngine.js';
import { getTodayIsoInTimezone } from '../utils/reminderEngine.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const refillLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 150,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many inventory requests. Please wait a moment and try again.',
    code: 'REFILL_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail, refillLimiter);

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

async function authorizeRefillAccess(callerUid, ownerId, requireWrite = false) {
  if (callerUid === ownerId) return { allowed: true, canWrite: true };
  const snap = await adminDb.collection('patientAccess').doc(`${ownerId}_${callerUid}`).get();
  if (!snap.exists) return { allowed: false, canWrite: false };
  const data = snap.data();
  if (data.accessStatus !== 'active') return { allowed: false, canWrite: false };
  const perms = data.permissions || {};
  const canWrite = Boolean(perms.manageRefills);
  const canView = canWrite || Boolean(perms.viewRefillInfo);
  return {
    allowed: requireWrite ? canWrite : canView,
    canWrite,
  };
}

async function emitRefillAlerts({ ownerId, actorUid, medicineId, medicineName, lastRefillDate, projection }) {
  if (!['refill_soon', 'refill_required', 'out_of_stock'].includes(projection.refillStatus)) return;
  const dedupeKey = buildRefillNotificationDedupeKey({
    medicineId,
    lastRefillDate,
    refillStatus: projection.refillStatus,
  });

  const eventType =
    projection.refillStatus === 'out_of_stock'
      ? 'refill_out_of_stock'
      : projection.refillStatus === 'refill_required'
        ? 'refill_required'
        : 'refill_soon';

  const title =
    projection.refillStatus === 'out_of_stock'
      ? `Out of Stock: ${medicineName}`
      : projection.refillStatus === 'refill_required'
        ? `Refill Required: ${medicineName}`
        : `Refill Soon: ${medicineName}`;

  const message =
    projection.refillStatus === 'out_of_stock'
      ? `Available supply reached 0 ${projection.unit}.`
      : `${projection.availableQuantity} ${projection.unit} remaining${
          projection.estimatedDaysRemaining !== null
            ? ` (~${projection.estimatedDaysRemaining} estimated days)`
            : ''
        }.`;

  await dispatchNotification({
    recipientId: ownerId,
    actorId: actorUid,
    title,
    message,
    category: 'refill',
    eventType,
    actionUrl: '/refills',
    entityRef: { type: 'inventory', id: medicineId, ownerId },
    dedupeKey,
    sendPush: true,
  });

  await dispatchToAuthorizedConnectedUsers({
    ownerId,
    actorId: actorUid,
    title: 'Care Refill Alert',
    message: `A tracked medicine reached ${projection.refillStatus.replace(/_/g, ' ')} status.`,
    category: 'refill',
    eventType: `family_${eventType}`,
    actionUrl: `/refills?ownerId=${ownerId}`,
    entityRef: { type: 'inventory', id: medicineId, ownerId },
    requiredPermissions: ['viewRefillInfo'],
    dedupeSuffix: dedupeKey,
  });
}

/**
 * GET /api/refills?ownerId=...
 */
router.get('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const ownerId = sanitizeText(req.query.ownerId, 128) || req.user.uid;
    const authz = await authorizeRefillAccess(req.user.uid, ownerId, false);
    if (!authz.allowed) {
      return res.status(403).json({
        error: 'Refill information access requires explicit View Refill Info permission.',
        code: 'REFILL_FORBIDDEN',
      });
    }

    const [medsSnap, schSnap, invSnap, refillSnap, adjSnap, prefSnap] = await Promise.all([
      adminDb.collection('medicines').where('patientId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineSchedules').where('patientId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineInventory').where('userId', '==', ownerId).limit(150).get(),
      adminDb.collection('medicineRefillHistory').where('userId', '==', ownerId).limit(100).get(),
      adminDb.collection('inventoryAdjustments').where('userId', '==', ownerId).limit(100).get(),
      adminDb.collection('reminderPreferences').doc(ownerId).get(),
    ]);

    const timezone = prefSnap.exists ? prefSnap.data().timezone || 'UTC' : 'UTC';
    const todayIso = getTodayIsoInTimezone(timezone);
    const medicines = medsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const schedules = schSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const medMap = {};
    for (const m of medicines) medMap[m.id] = m;

    const inventory = invSnap.docs.map((d) => {
      const inv = d.data();
      const med = medMap[inv.medicineId || d.id] || null;
      return {
        id: d.id,
        ...inv,
        ...computeInventoryProjection({ inventory: inv, medicine: med, schedules, todayIso, timezone }),
      };
    });

    res.json({
      ownerId,
      canWrite: authz.canWrite,
      inventory,
      refillHistory: refillSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      adjustments: adjSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/refills/:medicineId/refill
 */
router.post('/:medicineId/refill', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const medicineId = sanitizeText(req.params.medicineId, 128);
    const quantityAdded = Number(req.body?.quantityAdded);
    const notes = sanitizeText(req.body?.notes, 240);
    if (!Number.isFinite(quantityAdded) || quantityAdded <= 0) {
      return res.status(400).json({ error: 'quantityAdded must be greater than 0.', code: 'INVALID_QUANTITY' });
    }

    const medSnap = await adminDb.collection('medicines').doc(medicineId).get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine not found.', code: 'MEDICINE_NOT_FOUND' });
    }
    const medicine = { id: medSnap.id, ...medSnap.data() };
    const ownerId = medicine.patientId;
    const authz = await authorizeRefillAccess(req.user.uid, ownerId, true);
    if (!authz.allowed) {
      return res.status(403).json({ error: 'Manage Refills permission required.', code: 'REFILL_FORBIDDEN' });
    }

    const [schSnap, prefSnap] = await Promise.all([
      adminDb.collection('medicineSchedules').where('medicineId', '==', medicineId).get(),
      adminDb.collection('reminderPreferences').doc(ownerId).get(),
    ]);
    const schedules = schSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const timezone = prefSnap.exists ? prefSnap.data().timezone || 'UTC' : 'UTC';
    const todayIso = getTodayIsoInTimezone(timezone);
    const refillDate = sanitizeText(req.body?.refillDate, 20) || todayIso;

    const invRef = adminDb.collection('medicineInventory').doc(medicineId);
    const result = await adminDb.runTransaction(async (tx) => {
      const invSnap = await tx.get(invRef);
      if (!invSnap.exists) {
        throw Object.assign(new Error('Inventory tracking not configured for this medicine.'), {
          status: 404,
        });
      }
      const existing = invSnap.data();
      const prevQty = Math.max(0, Number(existing.availableQuantity ?? 0));
      const nextQty = Math.round((prevQty + quantityAdded) * 100) / 100;
      const projection = computeInventoryProjection({
        inventory: { ...existing, availableQuantity: nextQty },
        medicine,
        schedules,
        todayIso,
        timezone,
      });

      tx.update(invRef, {
        availableQuantity: projection.availableQuantity,
        lastRefillDate: refillDate,
        lastRefillQuantity: quantityAdded,
        estimatedDailyConsumption: projection.estimatedDailyConsumption,
        estimatedDaysRemaining: projection.estimatedDaysRemaining,
        estimatedRunOutDate: projection.estimatedRunOutDate,
        nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
        refillStatus: projection.refillStatus,
        updatedBy: req.user.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const refillId = generateRefillId();
      tx.set(adminDb.collection('medicineRefillHistory').doc(refillId), {
        refillId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName,
        quantityAdded,
        unit: existing.unit || 'tablets',
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        refillDate,
        notes,
        recordedBy: req.user.uid,
        timestamp: FieldValue.serverTimestamp(),
      });

      const adjustmentId = generateAdjustmentId();
      tx.set(adminDb.collection('inventoryAdjustments').doc(adjustmentId), {
        adjustmentId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName,
        adjustmentType: 'purchased',
        quantityDelta: quantityAdded,
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        unit: existing.unit || 'tablets',
        notes: notes || `Marked refilled (+${quantityAdded})`,
        actorId: req.user.uid,
        timestamp: FieldValue.serverTimestamp(),
      });

      return { refillId, projection };
    });

    await emitRefillAlerts({
      ownerId,
      actorUid: req.user.uid,
      medicineId,
      medicineName: medicine.medicineName,
      lastRefillDate: refillDate,
      projection: result.projection,
    });

    res.status(201).json({ message: 'Medicine refill recorded.', ...result });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/refills/:medicineId/adjust
 */
router.post('/:medicineId/adjust', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const medicineId = sanitizeText(req.params.medicineId, 128);
    const adjustmentType = sanitizeText(req.body?.adjustmentType, 40);
    const amount = Number(req.body?.amount);
    const notes = sanitizeText(req.body?.notes, 240);

    if (!VALID_ADJUSTMENT_TYPES.has(adjustmentType)) {
      return res.status(400).json({ error: 'Invalid adjustmentType.', code: 'INVALID_ADJUSTMENT_TYPE' });
    }
    if (!Number.isFinite(amount) || amount < 0 || (adjustmentType !== 'correction' && amount <= 0)) {
      return res.status(400).json({ error: 'Invalid quantity amount.', code: 'INVALID_QUANTITY' });
    }

    const medSnap = await adminDb.collection('medicines').doc(medicineId).get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine not found.', code: 'MEDICINE_NOT_FOUND' });
    }
    const medicine = { id: medSnap.id, ...medSnap.data() };
    const ownerId = medicine.patientId;
    const authz = await authorizeRefillAccess(req.user.uid, ownerId, true);
    if (!authz.allowed) {
      return res.status(403).json({ error: 'Manage Refills permission required.', code: 'REFILL_FORBIDDEN' });
    }

    const [schSnap, prefSnap] = await Promise.all([
      adminDb.collection('medicineSchedules').where('medicineId', '==', medicineId).get(),
      adminDb.collection('reminderPreferences').doc(ownerId).get(),
    ]);
    const schedules = schSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const timezone = prefSnap.exists ? prefSnap.data().timezone || 'UTC' : 'UTC';
    const todayIso = getTodayIsoInTimezone(timezone);

    const invRef = adminDb.collection('medicineInventory').doc(medicineId);
    const result = await adminDb.runTransaction(async (tx) => {
      const invSnap = await tx.get(invRef);
      if (!invSnap.exists) {
        throw Object.assign(new Error('Inventory tracking not configured for this medicine.'), {
          status: 404,
        });
      }
      const existing = invSnap.data();
      const prevQty = Math.max(0, Number(existing.availableQuantity ?? 0));
      let nextQty = prevQty;
      if (adjustmentType === 'purchased') nextQty = prevQty + amount;
      else if (adjustmentType === 'consumed' || adjustmentType === 'damaged_or_lost') {
        nextQty = Math.max(0, prevQty - amount);
      } else nextQty = Math.max(0, amount);
      nextQty = Math.round(nextQty * 100) / 100;

      const projection = computeInventoryProjection({
        inventory: { ...existing, availableQuantity: nextQty },
        medicine,
        schedules,
        todayIso,
        timezone,
      });

      tx.update(invRef, {
        availableQuantity: projection.availableQuantity,
        estimatedDailyConsumption: projection.estimatedDailyConsumption,
        estimatedDaysRemaining: projection.estimatedDaysRemaining,
        estimatedRunOutDate: projection.estimatedRunOutDate,
        nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
        refillStatus: projection.refillStatus,
        updatedBy: req.user.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });

      const adjustmentId = generateAdjustmentId();
      tx.set(adminDb.collection('inventoryAdjustments').doc(adjustmentId), {
        adjustmentId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName,
        adjustmentType,
        quantityDelta: Math.round((projection.availableQuantity - prevQty) * 100) / 100,
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        unit: existing.unit || 'tablets',
        notes,
        actorId: req.user.uid,
        timestamp: FieldValue.serverTimestamp(),
      });

      return { adjustmentId, projection, lastRefillDate: existing.lastRefillDate || '' };
    });

    await emitRefillAlerts({
      ownerId,
      actorUid: req.user.uid,
      medicineId,
      medicineName: medicine.medicineName,
      lastRefillDate: result.lastRefillDate,
      projection: result.projection,
    });

    res.json({ message: 'Inventory quantity adjusted.', ...result });
  } catch (error) {
    next(error);
  }
});

export default router;
