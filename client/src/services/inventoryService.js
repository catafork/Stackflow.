import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import { getBrowserTimezone } from '../utils/medicineValidation';
import {
  buildRefillNotificationDedupeKey,
  computeInventoryProjection,
  shouldTriggerRefillNotification,
} from '../utils/refillEngine';
import { getTodayIsoInTimezone, toMillisSafe } from '../utils/reminderEngine';
import { ensureFreshVerifiedToken } from './authService';
import {
  createNotificationRecord,
  notifyAuthorizedConnectedUsers,
} from './notificationService';

function makeId(prefix) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

export function subscribeToUserInventory(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'medicineInventory'),
    where('userId', '==', userId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(b.updatedAt) - toMillisSafe(a.updatedAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeToRefillHistory(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'medicineRefillHistory'),
    where('userId', '==', userId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(b.timestamp) - toMillisSafe(a.timestamp));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeToInventoryAdjustments(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'inventoryAdjustments'),
    where('userId', '==', userId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(b.timestamp) - toMillisSafe(a.timestamp));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export async function fetchUserInventoryOnce(userId) {
  if (!userId) return [];
  const snap = await withTimeout(
    getDocs(query(collection(db, 'medicineInventory'), where('userId', '==', userId), limit(150))),
    10000
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function emitRefillNotificationsIfNeeded({
  ownerId,
  actorUid,
  medicineId,
  medicineName,
  lastRefillDate,
  projection,
}) {
  if (!shouldTriggerRefillNotification(projection.refillStatus)) return;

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

  const detailStr =
    projection.refillStatus === 'out_of_stock'
      ? `Available supply reached 0 ${projection.unit}. Please arrange a refill.`
      : projection.estimatedDaysRemaining !== null
        ? `${projection.availableQuantity} ${projection.unit} remaining (~${projection.estimatedDaysRemaining} estimated days, run-out est. ${projection.estimatedRunOutDate}).`
        : `${projection.availableQuantity} ${projection.unit} remaining (threshold reached).`;

  // Notify medicine owner
  await createNotificationRecord({
    recipientId: ownerId,
    actorId: actorUid,
    title,
    message: detailStr,
    category: 'refill',
    eventType,
    actionUrl: '/refills',
    entityRef: { type: 'inventory', id: medicineId, ownerId },
    dedupeKey,
  });

  // Notify authorized connected users who hold receiveCareUpdates + viewRefillInfo
  await notifyAuthorizedConnectedUsers({
    ownerId,
    actorId: actorUid,
    title: `Care Refill Alert (${projection.refillStatusLabel})`,
    message: `A tracked medicine reached "${projection.refillStatusLabel}" status. Open Refill Monitoring to view authorized details.`,
    category: 'refill',
    eventType: `family_${eventType}`,
    actionUrl: `/refills?ownerId=${ownerId}`,
    entityRef: { type: 'inventory', id: medicineId, ownerId },
    requiredPermissions: ['viewRefillInfo'],
    dedupeSuffix: dedupeKey,
  });
}

/**
 * Creates or updates a medicine inventory configuration & threshold settings.
 * Logs an immutable adjustment entry whenever initial setup or quantity changes occur.
 */
export async function saveMedicineInventory({
  medicine,
  schedules = [],
  formValues,
  actorUid,
  existingInventory = null,
  timezone = null,
}) {
  if (!medicine || !actorUid) throw new Error('Medicine and signed-in user are required.');
  await ensureFreshVerifiedToken(auth?.currentUser);

  const tz = timezone || getBrowserTimezone();
  const todayIso = getTodayIsoInTimezone(tz);
  const medicineId = medicine.docId || medicine.medicineId;
  const ownerId = medicine.patientId || medicine.ownerId;
  const availableQuantity = Math.max(0, Number(formValues.availableQuantity) || 0);
  const manualDaily =
    formValues.manualDailyConsumption !== '' &&
    formValues.manualDailyConsumption !== null &&
    formValues.manualDailyConsumption !== undefined &&
    Number(formValues.manualDailyConsumption) > 0
      ? Number(formValues.manualDailyConsumption)
      : null;

  const lastRefillDate =
    formValues.lastRefillDate !== undefined
      ? formValues.lastRefillDate || ''
      : existingInventory?.lastRefillDate || '';

  const projection = computeInventoryProjection({
    inventory: {
      availableQuantity,
      unit: formValues.unit || existingInventory?.unit || 'tablets',
      quantityPerDose: Number(formValues.quantityPerDose) || 1,
      manualDailyConsumption: manualDaily,
      thresholdType: formValues.thresholdType || 'days',
      thresholdDays: Number(formValues.thresholdDays) || 5,
      thresholdQuantity: Number(formValues.thresholdQuantity) || 10,
    },
    medicine,
    schedules,
    todayIso,
    timezone: tz,
  });

  const payload = {
    inventoryId: medicineId,
    medicineId,
    userId: ownerId,
    medicineName: medicine.medicineName || existingInventory?.medicineName || 'Medicine',
    availableQuantity: projection.availableQuantity,
    unit: projection.unit,
    quantityPerDose: projection.quantityPerDose,
    manualDailyConsumption: manualDaily,
    thresholdType: projection.thresholdType,
    thresholdDays: projection.thresholdDays,
    thresholdQuantity: projection.thresholdQuantity,
    autoDeductOnTaken: Boolean(formValues.autoDeductOnTaken),
    lastRefillDate,
    lastRefillQuantity: existingInventory?.lastRefillQuantity ?? null,
    estimatedDailyConsumption: projection.estimatedDailyConsumption,
    estimatedDaysRemaining: projection.estimatedDaysRemaining,
    estimatedRunOutDate: projection.estimatedRunOutDate,
    nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
    refillStatus: projection.refillStatus,
    updatedBy: actorUid,
    updatedAt: serverTimestamp(),
  };

  const invRef = doc(db, 'medicineInventory', medicineId);
  const existingSnap = existingInventory
    ? { exists: () => true, data: () => existingInventory }
    : await withTimeout(getDoc(invRef), 8000).catch(() => null);
  const isCreate = !existingSnap?.exists?.();
  const prevQty = isCreate ? 0 : Number(existingSnap.data()?.availableQuantity ?? 0);

  const batch = writeBatch(db);
  if (isCreate) {
    batch.set(invRef, { ...payload, createdAt: serverTimestamp() });
  } else {
    batch.update(invRef, payload);
  }

  if (isCreate || prevQty !== projection.availableQuantity) {
    const adjustmentId = makeId('ADJ');
    batch.set(doc(db, 'inventoryAdjustments', adjustmentId), {
      adjustmentId,
      inventoryId: medicineId,
      medicineId,
      userId: ownerId,
      medicineName: payload.medicineName,
      adjustmentType: isCreate ? 'initial_setup' : 'correction',
      quantityDelta: Math.round((projection.availableQuantity - prevQty) * 100) / 100,
      previousQuantity: prevQty,
      newQuantity: projection.availableQuantity,
      unit: projection.unit,
      notes: String(formValues.notes || (isCreate ? 'Initial inventory setup' : 'Inventory settings updated')).slice(0, 240),
      actorId: actorUid,
      timestamp: serverTimestamp(),
    });
  }

  await withTimeout(batch.commit(), 14000, 'Saving medicine inventory timed out.');

  emitRefillNotificationsIfNeeded({
    ownerId,
    actorUid,
    medicineId,
    medicineName: payload.medicineName,
    lastRefillDate,
    projection,
  }).catch(() => {});

  return { ...payload, projection };
}

/**
 * Atomically records a Medicine Refill transaction, updates available quantity & last refill date,
 * recalculates estimated run-out date, and preserves permanent refill + adjustment history.
 */
export async function markMedicineAsRefilled({
  medicine,
  schedules = [],
  quantityAdded,
  refillDate = '',
  notes = '',
  actorUid,
  timezone = null,
}) {
  const added = Number(quantityAdded);
  if (!medicine || !actorUid || !Number.isFinite(added) || added <= 0) {
    throw new Error('Enter a valid refill quantity greater than 0.');
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const tz = timezone || getBrowserTimezone();
  const todayIso = getTodayIsoInTimezone(tz);
  const cleanRefillDate = refillDate || todayIso;
  const medicineId = medicine.docId || medicine.medicineId;
  const ownerId = medicine.patientId || medicine.ownerId;
  const invRef = doc(db, 'medicineInventory', medicineId);

  const result = await withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(invRef);
      if (!snap.exists()) {
        throw new Error('Set up inventory tracking for this medicine before recording a refill.');
      }
      const existing = snap.data();
      const prevQty = Math.max(0, Number(existing.availableQuantity ?? 0));
      const newQty = Math.round((prevQty + added) * 100) / 100;

      const projection = computeInventoryProjection({
        inventory: {
          ...existing,
          availableQuantity: newQty,
        },
        medicine,
        schedules,
        todayIso,
        timezone: tz,
      });

      tx.update(invRef, {
        availableQuantity: projection.availableQuantity,
        lastRefillDate: cleanRefillDate,
        lastRefillQuantity: added,
        estimatedDailyConsumption: projection.estimatedDailyConsumption,
        estimatedDaysRemaining: projection.estimatedDaysRemaining,
        estimatedRunOutDate: projection.estimatedRunOutDate,
        nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
        refillStatus: projection.refillStatus,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });

      const refillId = makeId('RFL');
      tx.set(doc(db, 'medicineRefillHistory', refillId), {
        refillId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName || existing.medicineName || 'Medicine',
        quantityAdded: added,
        unit: existing.unit || 'tablets',
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        refillDate: cleanRefillDate,
        notes: String(notes || '').trim().slice(0, 240),
        recordedBy: actorUid,
        timestamp: serverTimestamp(),
      });

      const adjustmentId = makeId('ADJ');
      tx.set(doc(db, 'inventoryAdjustments', adjustmentId), {
        adjustmentId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName || existing.medicineName || 'Medicine',
        adjustmentType: 'purchased',
        quantityDelta: added,
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        unit: existing.unit || 'tablets',
        notes: String(notes || `Marked refilled (+${added})`).trim().slice(0, 240),
        actorId: actorUid,
        timestamp: serverTimestamp(),
      });

      return { refillId, newQuantity: projection.availableQuantity, projection, existing };
    }),
    14000,
    'Recording medicine refill timed out.'
  );

  emitRefillNotificationsIfNeeded({
    ownerId,
    actorUid,
    medicineId,
    medicineName: medicine.medicineName || result.existing.medicineName,
    lastRefillDate: cleanRefillDate,
    projection: result.projection,
  }).catch(() => {});

  return result;
}

/**
 * Atomically adjusts available medicine quantity (purchased, consumed, damaged/lost, correction)
 * and logs an immutable `inventoryAdjustments` audit entry.
 */
export async function adjustMedicineQuantity({
  medicine,
  schedules = [],
  adjustmentType,
  amount,
  notes = '',
  actorUid,
  timezone = null,
}) {
  const num = Number(amount);
  if (!medicine || !actorUid || !Number.isFinite(num) || num < 0) {
    throw new Error('Enter a valid non-negative quantity.');
  }
  if (adjustmentType !== 'correction' && num <= 0) {
    throw new Error('Adjustment quantity must be greater than 0.');
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const tz = timezone || getBrowserTimezone();
  const todayIso = getTodayIsoInTimezone(tz);
  const medicineId = medicine.docId || medicine.medicineId;
  const ownerId = medicine.patientId || medicine.ownerId;
  const invRef = doc(db, 'medicineInventory', medicineId);

  const result = await withTimeout(
    runTransaction(db, async (tx) => {
      const snap = await tx.get(invRef);
      if (!snap.exists()) {
        throw new Error('Set up inventory tracking for this medicine before adjusting quantity.');
      }
      const existing = snap.data();
      const prevQty = Math.max(0, Number(existing.availableQuantity ?? 0));

      let nextQty = prevQty;
      if (adjustmentType === 'purchased') {
        nextQty = prevQty + num;
      } else if (adjustmentType === 'consumed' || adjustmentType === 'damaged_or_lost') {
        nextQty = Math.max(0, prevQty - num);
      } else {
        nextQty = Math.max(0, num);
      }
      nextQty = Math.round(nextQty * 100) / 100;
      const delta = Math.round((nextQty - prevQty) * 100) / 100;

      const projection = computeInventoryProjection({
        inventory: { ...existing, availableQuantity: nextQty },
        medicine,
        schedules,
        todayIso,
        timezone: tz,
      });

      tx.update(invRef, {
        availableQuantity: projection.availableQuantity,
        estimatedDailyConsumption: projection.estimatedDailyConsumption,
        estimatedDaysRemaining: projection.estimatedDaysRemaining,
        estimatedRunOutDate: projection.estimatedRunOutDate,
        nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
        refillStatus: projection.refillStatus,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });

      const adjustmentId = makeId('ADJ');
      tx.set(doc(db, 'inventoryAdjustments', adjustmentId), {
        adjustmentId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine.medicineName || existing.medicineName || 'Medicine',
        adjustmentType,
        quantityDelta: delta,
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        unit: existing.unit || 'tablets',
        notes: String(notes || '').trim().slice(0, 240),
        actorId: actorUid,
        timestamp: serverTimestamp(),
      });

      return { adjustmentId, newQuantity: projection.availableQuantity, projection, existing };
    }),
    14000,
    'Adjusting medicine inventory timed out.'
  );

  emitRefillNotificationsIfNeeded({
    ownerId,
    actorUid,
    medicineId,
    medicineName: medicine.medicineName || result.existing.medicineName,
    lastRefillDate: result.existing.lastRefillDate || '',
    projection: result.projection,
  }).catch(() => {});

  return result;
}

/**
 * Optional, configurable deduction triggered ONLY after a user explicitly confirms
 * a dose as Taken (never on scheduled, skipped, or missed doses).
 */
export async function applyConfirmedDoseDeductionIfEnabled({
  medicineId,
  ownerId,
  actorUid,
  timezone = null,
}) {
  if (!medicineId || !ownerId || !actorUid) return null;
  try {
    const invRef = doc(db, 'medicineInventory', medicineId);
    const invSnap = await withTimeout(getDoc(invRef), 6000);
    if (!invSnap.exists()) return null;
    const inv = invSnap.data();
    if (!inv.autoDeductOnTaken) return null;

    const tz = timezone || getBrowserTimezone();
    const todayIso = getTodayIsoInTimezone(tz);
    const [medSnap, schSnap] = await Promise.all([
      getDoc(doc(db, 'medicines', medicineId)).catch(() => null),
      getDocs(query(collection(db, 'medicineSchedules'), where('medicineId', '==', medicineId))).catch(
        () => null
      ),
    ]);
    const medicine = medSnap?.exists() ? { docId: medSnap.id, ...medSnap.data() } : null;
    const schedules = schSnap ? schSnap.docs.map((d) => ({ docId: d.id, ...d.data() })) : [];

    const deductRes = await runTransaction(db, async (tx) => {
      const fresh = await tx.get(invRef);
      if (!fresh.exists()) return null;
      const current = fresh.data();
      if (!current.autoDeductOnTaken) return null;

      const perDose = Math.max(0.01, Number(current.quantityPerDose) || 1);
      const prevQty = Math.max(0, Number(current.availableQuantity ?? 0));
      const nextQty = Math.max(0, Math.round((prevQty - perDose) * 100) / 100);
      const delta = Math.round((nextQty - prevQty) * 100) / 100;

      const projection = computeInventoryProjection({
        inventory: { ...current, availableQuantity: nextQty },
        medicine,
        schedules,
        todayIso,
        timezone: tz,
      });

      tx.update(invRef, {
        availableQuantity: projection.availableQuantity,
        estimatedDailyConsumption: projection.estimatedDailyConsumption,
        estimatedDaysRemaining: projection.estimatedDaysRemaining,
        estimatedRunOutDate: projection.estimatedRunOutDate,
        nextEstimatedRefillDate: projection.nextEstimatedRefillDate,
        refillStatus: projection.refillStatus,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });

      const adjustmentId = makeId('ADJ');
      tx.set(doc(db, 'inventoryAdjustments', adjustmentId), {
        adjustmentId,
        inventoryId: medicineId,
        medicineId,
        userId: ownerId,
        medicineName: medicine?.medicineName || current.medicineName || 'Medicine',
        adjustmentType: 'confirmed_dose_taken',
        quantityDelta: delta,
        previousQuantity: prevQty,
        newQuantity: projection.availableQuantity,
        unit: current.unit || 'tablets',
        notes: 'Auto-deducted from confirmed Taken dose',
        actorId: actorUid,
        timestamp: serverTimestamp(),
      });

      return { projection, current };
    });

    if (deductRes?.projection) {
      emitRefillNotificationsIfNeeded({
        ownerId,
        actorUid,
        medicineId,
        medicineName: medicine?.medicineName || deductRes.current.medicineName,
        lastRefillDate: deductRes.current.lastRefillDate || '',
        projection: deductRes.projection,
      }).catch(() => {});
    }

    return deductRes;
  } catch {
    // Non-fatal: Taken confirmation already succeeded
    return null;
  }
}
