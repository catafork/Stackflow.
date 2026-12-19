import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { checkUserPermission } from '../utils/accessControl.js';
import {
  generateAuditLogId,
  generateMedicineId,
  generateScheduleId,
  hasDuplicateActiveSchedule,
  MEDICINE_STATUSES,
  SCHEDULE_STATUSES,
  validateMedicinePayload,
  validateSchedulePayload,
} from '../utils/medicineValidation.js';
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

function isTokenAdmin(req) {
  return req.user?.role === 'admin';
}

function createAuditPayload({
  medicineId,
  scheduleId = null,
  patientId,
  actorId,
  actionType,
  previousValues = null,
  updatedValues = null,
  summary = '',
}) {
  const logId = generateAuditLogId();
  return {
    logId,
    medicineId,
    scheduleId,
    patientId,
    pharmacistId: actorId,
    actorId,
    actionType,
    previousValues,
    updatedValues,
    summary,
    timestamp: FieldValue.serverTimestamp(),
  };
}

async function getAuthorizedOwnerIdsForGrantee(uid, permissionKeys) {
  const accessSnap = await adminDb
    .collection('patientAccess')
    .where('granteeId', '==', uid)
    .get();

  const keys = Array.isArray(permissionKeys) ? permissionKeys : [permissionKeys];
  return accessSnap.docs
    .map((d) => d.data())
    .filter(
      (a) =>
        a.accessStatus === 'active' &&
        keys.some((k) => Boolean(a.permissions?.[k]))
    )
    .map((a) => a.ownerId || a.patientId)
    .filter(Boolean);
}

/**
 * GET /api/medicines/audit/logs
 * Returns immutable medicine audit logs for the caller's own records plus any
 * connected owner who granted viewReminderHistory, viewMedicines, or editMedicines.
 */
router.get('/audit/logs', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const limitNum = Math.min(Math.max(Number(req.query.limit) || 50, 1), 150);
    const ownerFilter = sanitizeText(req.query.patientId, 128);

    if (isTokenAdmin(req)) {
      let q = adminDb.collection('medicineAuditLogs');
      if (ownerFilter) q = q.where('patientId', '==', ownerFilter);
      const snap = await q.limit(limitNum).get();
      return res.json({ logs: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }

    if (ownerFilter) {
      const check = await checkUserPermission(ownerFilter, uid, [
        'viewReminderHistory',
        'viewMedicines',
        'editMedicines',
      ]);
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to view reminder history for this user.',
          code: 'AUDIT_ACCESS_DENIED',
        });
      }
      const snap = await adminDb
        .collection('medicineAuditLogs')
        .where('patientId', '==', ownerFilter)
        .limit(limitNum)
        .get();
      return res.json({ logs: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }

    const connectedOwners = await getAuthorizedOwnerIdsForGrantee(uid, [
      'viewReminderHistory',
      'viewMedicines',
      'editMedicines',
    ]);
    const ownerIds = [...new Set([uid, ...connectedOwners])];
    const logs = [];

    for (const ownerId of ownerIds) {
      const snap = await adminDb
        .collection('medicineAuditLogs')
        .where('patientId', '==', ownerId)
        .limit(limitNum)
        .get();
      snap.forEach((docSnap) => logs.push({ id: docSnap.id, ...docSnap.data() }));
    }

    res.json({ logs: logs.slice(0, limitNum) });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/medicines
 * Lists medicines for the caller and/or authorized connected users based solely on
 * ownership and granted permissions (viewMedicines or editMedicines).
 */
router.get('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const limitNum = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const ownerFilter = sanitizeText(req.query.patientId, 128);

    if (isTokenAdmin(req)) {
      let q = adminDb.collection('medicines');
      if (ownerFilter) q = q.where('patientId', '==', ownerFilter);
      const snap = await q.limit(limitNum).get();
      return res.json({ medicines: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }

    if (ownerFilter) {
      const check = await checkUserPermission(ownerFilter, uid, [
        'viewMedicines',
        'editMedicines',
      ]);
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to view medicines for this user.',
          code: 'MEDICINE_ACCESS_DENIED',
        });
      }
      const snap = await adminDb
        .collection('medicines')
        .where('patientId', '==', ownerFilter)
        .limit(limitNum)
        .get();
      return res.json({ medicines: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
    }

    const connectedOwners = await getAuthorizedOwnerIdsForGrantee(uid, [
      'viewMedicines',
      'editMedicines',
    ]);
    const ownerIds = [...new Set([uid, ...connectedOwners])];
    const medicines = [];

    for (const ownerId of ownerIds) {
      const snap = await adminDb
        .collection('medicines')
        .where('patientId', '==', ownerId)
        .limit(limitNum)
        .get();
      snap.forEach((docSnap) => medicines.push({ id: docSnap.id, ...docSnap.data() }));
    }

    return res.json({ medicines: medicines.slice(0, limitNum) });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/medicines
 * Allowed for the owner themselves OR a connected user with `editMedicines: true`.
 * Setting prescription fields on another user's record also requires `managePrescriptions: true`.
 */
router.post('/', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const payloadWithDefaultOwner = {
      ...req.body,
      patientId: sanitizeText(req.body?.patientId, 128) || uid,
    };

    const { valid, errors, sanitized } = validateMedicinePayload(payloadWithDefaultOwner, {
      isUpdate: false,
    });
    if (!valid) {
      return res.status(400).json({
        error: 'Please correct the highlighted medicine fields.',
        code: 'VALIDATION_ERROR',
        errors,
      });
    }

    const ownerId = sanitized.patientId;
    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(ownerId, uid, 'editMedicines');
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to add medicines for this user.',
          code: 'MEDICINE_CREATE_DENIED',
        });
      }
      if (
        !check.isOwner &&
        (sanitized.prescriptionId || sanitized.prescribingInformation) &&
        !check.access?.permissions?.managePrescriptions
      ) {
        return res.status(403).json({
          error: 'You do not have permission to manage prescriptions for this user.',
          code: 'PRESCRIPTION_PERMISSION_DENIED',
        });
      }
    }

    const medicineId = generateMedicineId();
    const medicineDoc = {
      medicineId,
      ...sanitized,
      patientId: ownerId,
      ownerId,
      pharmacistId: uid,
      status: 'active',
      createdBy: uid,
      updatedBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const auditDoc = createAuditPayload({
      medicineId,
      patientId: ownerId,
      actorId: uid,
      actionType: 'medicine_created',
      previousValues: null,
      updatedValues: {
        medicineName: sanitized.medicineName,
        strength: sanitized.strength,
        dosageInstructions: sanitized.dosageInstructions,
        frequency: sanitized.frequency,
        startDate: sanitized.startDate,
        endDate: sanitized.endDate,
        prescriptionId: sanitized.prescriptionId,
        status: 'active',
      },
      summary: `Added ${sanitized.medicineName} (${sanitized.strength})`,
    });

    const batch = adminDb.batch();
    batch.set(adminDb.collection('medicines').doc(medicineId), medicineDoc);
    batch.set(adminDb.collection('medicineAuditLogs').doc(auditDoc.logId), auditDoc);
    await batch.commit();

    const created = await adminDb.collection('medicines').doc(medicineId).get();
    res.status(201).json({
      message: 'Medicine record saved successfully.',
      medicine: { id: created.id, ...created.data() },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/medicines/:medicineId
 * Allowed for the owner OR connected user granted viewMedicines/editMedicines.
 */
router.get('/:medicineId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const medSnap = await adminDb.collection('medicines').doc(req.params.medicineId).get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine record not found.', code: 'MEDICINE_NOT_FOUND' });
    }

    const med = medSnap.data();
    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(med.patientId, req.user.uid, [
        'viewMedicines',
        'editMedicines',
      ]);
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You are not authorized to view this medicine record.',
          code: 'MEDICINE_ACCESS_DENIED',
        });
      }
    }

    const schSnap = await adminDb
      .collection('medicineSchedules')
      .where('medicineId', '==', med.medicineId)
      .get();

    res.json({
      medicine: { id: medSnap.id, ...med },
      schedules: schSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/medicines/:medicineId
 * Allowed for the owner OR connected user with `editMedicines: true`.
 * Modifying prescription fields on another user's record also requires `managePrescriptions: true`.
 */
router.patch('/:medicineId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;

    const uid = req.user.uid;
    const medRef = adminDb.collection('medicines').doc(req.params.medicineId);
    const medSnap = await medRef.get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine record not found.', code: 'MEDICINE_NOT_FOUND' });
    }

    const existing = medSnap.data();
    let canManagePrescriptions = true;

    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(existing.patientId, uid, 'editMedicines');
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to edit this medicine record.',
          code: 'MEDICINE_EDIT_DENIED',
        });
      }
      canManagePrescriptions =
        check.isOwner || Boolean(check.access?.permissions?.managePrescriptions);
    }

    const merged = {
      ...existing,
      ...req.body,
      patientId: existing.patientId,
      status: existing.status,
    };

    const { valid, errors, sanitized } = validateMedicinePayload(merged, { isUpdate: true });
    if (!valid) {
      return res.status(400).json({ error: 'Validation failed.', code: 'VALIDATION_ERROR', errors });
    }

    const prescriptionChanging =
      sanitized.prescriptionId !== (existing.prescriptionId || '') ||
      sanitized.prescribingInformation !== (existing.prescribingInformation || '');

    if (prescriptionChanging && !canManagePrescriptions) {
      return res.status(403).json({
        error: 'You do not have permission to manage prescriptions for this user.',
        code: 'PRESCRIPTION_PERMISSION_DENIED',
      });
    }

    const preservedPrescriptionId =
      sanitized.prescriptionId || existing.prescriptionId || '';

    const updates = {
      medicineName: sanitized.medicineName,
      genericName: sanitized.genericName,
      description: sanitized.description,
      strength: sanitized.strength,
      dosageInstructions: sanitized.dosageInstructions,
      administrationRoute: sanitized.administrationRoute,
      frequency: sanitized.frequency,
      customFrequency: sanitized.customFrequency,
      administrationTimes: sanitized.administrationTimes,
      startDate: sanitized.startDate,
      endDate: sanitized.endDate,
      specialInstructions: sanitized.specialInstructions,
      requiresPharmacistReview: sanitized.requiresPharmacistReview,
      prescribingInformation: canManagePrescriptions
        ? sanitized.prescribingInformation
        : existing.prescribingInformation || '',
      prescriptionId: canManagePrescriptions
        ? preservedPrescriptionId
        : existing.prescriptionId || '',
      updatedBy: uid,
      updatedAt: FieldValue.serverTimestamp(),
    };

    const auditDoc = createAuditPayload({
      medicineId: existing.medicineId,
      patientId: existing.patientId,
      actorId: uid,
      actionType: 'medicine_updated',
      previousValues: {
        medicineName: existing.medicineName,
        strength: existing.strength,
        dosageInstructions: existing.dosageInstructions,
        frequency: existing.frequency,
        startDate: existing.startDate,
        endDate: existing.endDate,
        prescriptionId: existing.prescriptionId,
      },
      updatedValues: {
        medicineName: updates.medicineName,
        strength: updates.strength,
        dosageInstructions: updates.dosageInstructions,
        frequency: updates.frequency,
        startDate: updates.startDate,
        endDate: updates.endDate,
        prescriptionId: updates.prescriptionId,
      },
      summary: `Updated ${updates.medicineName} (${updates.strength})`,
    });

    const batch = adminDb.batch();
    batch.update(medRef, updates);
    batch.set(adminDb.collection('medicineAuditLogs').doc(auditDoc.logId), auditDoc);
    await batch.commit();

    const updated = await medRef.get();
    res.json({ message: 'Medicine updated.', medicine: { id: updated.id, ...updated.data() } });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/medicines/:medicineId/status
 * Allowed for the owner OR connected user with `editMedicines: true`.
 */
router.patch('/:medicineId/status', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const status = sanitizeText(req.body?.status, 30);
    const reason = sanitizeText(req.body?.reason, 300);

    if (!MEDICINE_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid medicine status.', code: 'INVALID_STATUS' });
    }

    const medRef = adminDb.collection('medicines').doc(req.params.medicineId);
    const medSnap = await medRef.get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine not found.', code: 'MEDICINE_NOT_FOUND' });
    }

    const existing = medSnap.data();
    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(existing.patientId, req.user.uid, 'editMedicines');
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to change this medicine status.',
          code: 'STATUS_CHANGE_DENIED',
        });
      }
    }

    const actionType =
      status === 'completed'
        ? 'medicine_completed'
        : status === 'discontinued'
          ? 'medicine_discontinued'
          : 'medicine_updated';

    const statusUpdate = {
      status,
      updatedBy: req.user.uid,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (status === 'discontinued') {
      statusUpdate.discontinuedAt = FieldValue.serverTimestamp();
      statusUpdate.discontinuedReason = reason;
    } else if (status === 'completed') {
      statusUpdate.completedAt = FieldValue.serverTimestamp();
    }

    const batch = adminDb.batch();
    batch.update(medRef, statusUpdate);

    if (status === 'discontinued' || status === 'completed') {
      const schSnap = await adminDb
        .collection('medicineSchedules')
        .where('medicineId', '==', existing.medicineId)
        .get();
      schSnap.forEach((docSnap) => {
        const sData = docSnap.data();
        if (sData.status === 'active' || sData.status === 'paused') {
          batch.update(docSnap.ref, {
            status,
            updatedBy: req.user.uid,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    }

    const auditDoc = createAuditPayload({
      medicineId: existing.medicineId,
      patientId: existing.patientId,
      actorId: req.user.uid,
      actionType,
      previousValues: { status: existing.status },
      updatedValues: { status, reason },
      summary: `${existing.medicineName} marked as ${status}${reason ? ` (${reason})` : ''}`,
    });
    batch.set(adminDb.collection('medicineAuditLogs').doc(auditDoc.logId), auditDoc);
    await batch.commit();

    const updated = await medRef.get();
    res.json({
      message: `Medicine marked as ${status}.`,
      medicine: { id: updated.id, ...updated.data() },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/medicines/:medicineId/schedules
 * Allowed for the owner OR connected user with `editMedicines: true`.
 */
router.post('/:medicineId/schedules', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const medSnap = await adminDb.collection('medicines').doc(req.params.medicineId).get();
    if (!medSnap.exists) {
      return res.status(404).json({ error: 'Medicine not found.', code: 'MEDICINE_NOT_FOUND' });
    }

    const medicine = medSnap.data();
    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(medicine.patientId, req.user.uid, 'editMedicines');
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to create schedules for this medicine.',
          code: 'SCHEDULE_CREATE_DENIED',
        });
      }
    }

    if (medicine.status !== 'active') {
      return res.status(400).json({
        error: 'Cannot add an active schedule to a completed or discontinued medicine.',
        code: 'MEDICINE_NOT_ACTIVE',
      });
    }

    const { valid, errors, sanitized } = validateSchedulePayload(req.body, medicine);
    if (!valid) {
      return res.status(400).json({ error: 'Validation failed.', code: 'VALIDATION_ERROR', errors });
    }

    const existingSnap = await adminDb
      .collection('medicineSchedules')
      .where('medicineId', '==', medicine.medicineId)
      .get();
    const existingSchedules = existingSnap.docs.map((d) => d.data());
    if (hasDuplicateActiveSchedule(existingSchedules, sanitized)) {
      return res.status(409).json({
        error: 'A matching active schedule already exists for this medicine and time window.',
        code: 'DUPLICATE_SCHEDULE',
      });
    }

    const scheduleId = generateScheduleId();
    const scheduleDoc = {
      scheduleId,
      medicineId: medicine.medicineId,
      patientId: medicine.patientId,
      pharmacistId: req.user.uid,
      ...sanitized,
      createdBy: req.user.uid,
      updatedBy: req.user.uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const auditDoc = createAuditPayload({
      medicineId: medicine.medicineId,
      scheduleId,
      patientId: medicine.patientId,
      actorId: req.user.uid,
      actionType: 'schedule_created',
      previousValues: null,
      updatedValues: {
        scheduledTimes: sanitized.scheduledTimes,
        frequency: sanitized.frequency,
        startDate: sanitized.startDate,
        endDate: sanitized.endDate,
        timezone: sanitized.timezone,
        status: sanitized.status,
      },
      summary: `Created schedule (${sanitized.scheduledTimes.join(', ')}) for ${medicine.medicineName}`,
    });

    const batch = adminDb.batch();
    batch.set(adminDb.collection('medicineSchedules').doc(scheduleId), scheduleDoc);
    batch.set(adminDb.collection('medicineAuditLogs').doc(auditDoc.logId), auditDoc);
    await batch.commit();

    const created = await adminDb.collection('medicineSchedules').doc(scheduleId).get();
    res.status(201).json({
      message: 'Medicine schedule created.',
      schedule: { id: created.id, ...created.data() },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PATCH /api/medicines/schedules/:scheduleId
 * Allowed for the owner OR connected user with `editMedicines: true`.
 */
router.patch('/schedules/:scheduleId', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const schRef = adminDb.collection('medicineSchedules').doc(req.params.scheduleId);
    const schSnap = await schRef.get();
    if (!schSnap.exists) {
      return res.status(404).json({ error: 'Schedule not found.', code: 'SCHEDULE_NOT_FOUND' });
    }

    const existing = schSnap.data();
    if (!isTokenAdmin(req)) {
      const check = await checkUserPermission(existing.patientId, req.user.uid, 'editMedicines');
      if (!check.allowed) {
        return res.status(403).json({
          error: 'You do not have permission to modify this schedule.',
          code: 'SCHEDULE_EDIT_DENIED',
        });
      }
    }

    const medSnap = await adminDb.collection('medicines').doc(existing.medicineId).get();
    const medicine = medSnap.exists ? medSnap.data() : null;

    const merged = { ...existing, ...req.body };
    const { valid, errors, sanitized } = validateSchedulePayload(merged, medicine);
    if (!valid || !SCHEDULE_STATUSES.includes(sanitized.status)) {
      return res.status(400).json({ error: 'Validation failed.', code: 'VALIDATION_ERROR', errors });
    }

    const actionType =
      sanitized.status === 'paused' && existing.status !== 'paused'
        ? 'schedule_paused'
        : sanitized.status === 'discontinued' && existing.status !== 'discontinued'
          ? 'schedule_discontinued'
          : 'schedule_updated';

    const auditDoc = createAuditPayload({
      medicineId: existing.medicineId,
      scheduleId: existing.scheduleId,
      patientId: existing.patientId,
      actorId: req.user.uid,
      actionType,
      previousValues: {
        scheduledTimes: existing.scheduledTimes,
        startDate: existing.startDate,
        endDate: existing.endDate,
        timezone: existing.timezone,
        status: existing.status,
      },
      updatedValues: {
        scheduledTimes: sanitized.scheduledTimes,
        startDate: sanitized.startDate,
        endDate: sanitized.endDate,
        timezone: sanitized.timezone,
        status: sanitized.status,
      },
      summary: `Updated schedule ${existing.scheduleId} (${sanitized.status})`,
    });

    const batch = adminDb.batch();
    batch.update(schRef, {
      ...sanitized,
      updatedBy: req.user.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(adminDb.collection('medicineAuditLogs').doc(auditDoc.logId), auditDoc);
    await batch.commit();

    const updated = await schRef.get();
    res.json({ message: 'Schedule updated.', schedule: { id: updated.id, ...updated.data() } });
  } catch (error) {
    next(error);
  }
});

export default router;
