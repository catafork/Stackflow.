import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import {
  detectDuplicateSchedule,
  generateScheduleId,
  normalizeDaysOfWeek,
  normalizeTimes,
} from '../utils/medicineValidation';
import { ensureFreshVerifiedToken } from './authService';
import { buildAuditLogEntry } from './medicineAuditService';
import { notifyAuthorizedConnectedUsers } from './notificationService';
import { cleanupFutureUnconfirmedReminders } from './reminderService';

function sortSchedulesChronologically(list) {
  return [...list].sort((a, b) => {
    const startCmp = (a.startDate || '').localeCompare(b.startDate || '');
    if (startCmp !== 0) return startCmp;
    const aFirst = (a.scheduledTimes?.[0] || '99:99');
    const bFirst = (b.scheduledTimes?.[0] || '99:99');
    return aFirst.localeCompare(bFirst);
  });
}

export async function fetchSchedulesForPharmacist({
  pharmacistId,
  isAdmin = false,
  pageSize = 120,
}) {
  const constraints = [];
  if (!isAdmin) {
    constraints.push(where('pharmacistId', '==', pharmacistId));
  }
  constraints.push(limit(pageSize));

  const snap = await withTimeout(
    getDocs(query(collection(db, 'medicineSchedules'), ...constraints)),
    12000,
    'Loading medicine schedules timed out.'
  );
  return sortSchedulesChronologically(snap.docs.map((d) => ({ docId: d.id, ...d.data() })));
}

export async function fetchSchedulesForMedicine(medicineId) {
  if (!medicineId) return [];
  const snap = await withTimeout(
    getDocs(
      query(collection(db, 'medicineSchedules'), where('medicineId', '==', medicineId), limit(50))
    ),
    12000
  );
  return sortSchedulesChronologically(snap.docs.map((d) => ({ docId: d.id, ...d.data() })));
}

export async function fetchSchedulesForPatient(patientId) {
  if (!patientId) return [];
  const snap = await withTimeout(
    getDocs(
      query(collection(db, 'medicineSchedules'), where('patientId', '==', patientId), limit(100))
    ),
    12000
  );
  return sortSchedulesChronologically(snap.docs.map((d) => ({ docId: d.id, ...d.data() })));
}

export async function fetchSchedulesForOwners(ownerIds = []) {
  const uniqueIds = [...new Set(ownerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const results = await Promise.all(
    uniqueIds.map((ownerId) => fetchSchedulesForPatient(ownerId).catch(() => []))
  );
  return sortSchedulesChronologically(results.flat());
}

export function subscribeToPatientSchedules(patientId, onData, onError) {
  if (!patientId) return () => {};
  const q = query(
    collection(db, 'medicineSchedules'),
    where('patientId', '==', patientId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(sortSchedulesChronologically(snap.docs.map((d) => ({ docId: d.id, ...d.data() }))));
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function createMedicineSchedule({
  medicine,
  formValues,
  existingSchedules = [],
  createdBy,
}) {
  await ensureFreshVerifiedToken(auth?.currentUser);
  if (medicine.status !== 'active') {
    throw new Error('Cannot create an active schedule for a completed or discontinued medicine.');
  }

  const scheduledTimes = normalizeTimes(formValues.scheduledTimes);
  const daysOfWeek = normalizeDaysOfWeek(formValues.daysOfWeek || []);
  const candidate = {
    scheduledTimes,
    daysOfWeek,
    startDate: formValues.startDate,
    endDate: formValues.endDate || '',
  };

  const dup = detectDuplicateSchedule(existingSchedules, candidate);
  if (dup) {
    throw new Error(
      `A matching schedule (${dup.scheduleId}) already exists for the same time(s) and date range.`
    );
  }

  const scheduleId = generateScheduleId();
  const medicineId = medicine.docId || medicine.medicineId;
  const scheduleData = {
    scheduleId,
    medicineId,
    patientId: medicine.patientId,
    pharmacistId: medicine.pharmacistId,
    frequency: formValues.frequency.trim(),
    customFrequency:
      formValues.frequency === 'Custom' ? formValues.customFrequency?.trim() || '' : '',
    scheduledTimes,
    daysOfWeek,
    startDate: formValues.startDate,
    endDate: formValues.endDate || '',
    dosageInstructions: formValues.dosageInstructions?.trim() || medicine.dosageInstructions,
    timezone: formValues.timezone.trim(),
    instructions: formValues.instructions?.trim() || '',
    requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
    status: 'active',
    createdBy,
    updatedBy: createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const auditEntry = buildAuditLogEntry({
    medicineId,
    scheduleId,
    patientId: medicine.patientId,
    pharmacistId: medicine.pharmacistId,
    actionType: 'schedule_created',
    previousValues: null,
    updatedValues: {
      frequency: scheduleData.frequency,
      scheduledTimes,
      daysOfWeek,
      startDate: scheduleData.startDate,
      endDate: scheduleData.endDate,
      timezone: scheduleData.timezone,
      status: 'active',
    },
    summary: `Created schedule (${scheduledTimes.join(', ')}) for ${medicine.medicineName}`,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'medicineSchedules', scheduleId), scheduleData);
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 15000, 'Saving medicine schedule timed out.');

  notifyAuthorizedConnectedUsers({
    ownerId: medicine.patientId,
    actorId: createdBy,
    title: 'Medicine Schedule Created',
    message: `A new medicine reminder schedule was added (${scheduledTimes.join(', ')}).`,
    category: 'medicine_update',
    eventType: 'schedule_created',
    actionUrl: `/connected/${medicine.patientId}`,
    entityRef: { type: 'schedule', id: scheduleId, ownerId: medicine.patientId },
    requiredPermissions: ['viewMedicineSchedules', 'viewMedicines'],
    dedupeSuffix: `${scheduleId}_created`,
  }).catch(() => {});

  const now = new Date();
  return {
    docId: scheduleId,
    ...scheduleData,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateMedicineSchedule({
  existingSchedule,
  medicine,
  formValues,
  existingSchedules = [],
  updatedBy,
}) {
  const scheduleId = existingSchedule.docId || existingSchedule.scheduleId;
  const scheduledTimes = normalizeTimes(formValues.scheduledTimes);
  const daysOfWeek = normalizeDaysOfWeek(formValues.daysOfWeek || []);

  const dup = detectDuplicateSchedule(
    existingSchedules,
    {
      scheduledTimes,
      daysOfWeek,
      startDate: formValues.startDate,
      endDate: formValues.endDate || '',
    },
    scheduleId
  );
  if (dup) {
    throw new Error(`Another active schedule (${dup.scheduleId}) already covers these exact times.`);
  }

  const updates = {
    frequency: formValues.frequency.trim(),
    customFrequency:
      formValues.frequency === 'Custom' ? formValues.customFrequency?.trim() || '' : '',
    scheduledTimes,
    daysOfWeek,
    startDate: formValues.startDate,
    endDate: formValues.endDate || '',
    dosageInstructions:
      formValues.dosageInstructions?.trim() || existingSchedule.dosageInstructions || '',
    timezone: formValues.timezone.trim(),
    instructions: formValues.instructions?.trim() || '',
    requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
    status: formValues.status || existingSchedule.status || 'active',
    updatedBy,
    updatedAt: serverTimestamp(),
  };

  const auditEntry = buildAuditLogEntry({
    medicineId: existingSchedule.medicineId,
    scheduleId,
    patientId: existingSchedule.patientId,
    pharmacistId: existingSchedule.pharmacistId,
    actionType: 'schedule_updated',
    previousValues: {
      frequency: existingSchedule.frequency,
      scheduledTimes: existingSchedule.scheduledTimes,
      startDate: existingSchedule.startDate,
      endDate: existingSchedule.endDate,
      timezone: existingSchedule.timezone,
      status: existingSchedule.status,
    },
    updatedValues: {
      frequency: updates.frequency,
      scheduledTimes: updates.scheduledTimes,
      startDate: updates.startDate,
      endDate: updates.endDate,
      timezone: updates.timezone,
      status: updates.status,
    },
    summary: `Updated schedule (${scheduledTimes.join(', ')}) for ${medicine?.medicineName || existingSchedule.medicineId}`,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'medicineSchedules', scheduleId), updates);
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 15000, 'Saving schedule updates timed out.');

  // Clean up unconfirmed future reminders so they regenerate cleanly for the updated times/status
  cleanupFutureUnconfirmedReminders({
    userId: existingSchedule.patientId,
    scheduleId,
  }).catch(() => {});

  notifyAuthorizedConnectedUsers({
    ownerId: existingSchedule.patientId,
    actorId: updatedBy,
    title: 'Medicine Schedule Updated',
    message: `A medicine reminder schedule was updated. Open Medi Reminder to view the latest times.`,
    category: 'medicine_update',
    eventType: 'schedule_updated',
    actionUrl: `/connected/${existingSchedule.patientId}`,
    entityRef: { type: 'schedule', id: scheduleId, ownerId: existingSchedule.patientId },
    requiredPermissions: ['viewMedicineSchedules', 'viewMedicines'],
    dedupeSuffix: `${scheduleId}_upd_${Math.floor(Date.now() / 60000)}`,
  }).catch(() => {});

  return {
    ...existingSchedule,
    ...updates,
    updatedAt: new Date(),
  };
}

export async function updateScheduleStatus({
  existingSchedule,
  medicineName = '',
  status,
  updatedBy,
}) {
  if (!['active', 'paused', 'completed', 'discontinued'].includes(status)) {
    throw new Error('Invalid schedule status.');
  }

  const scheduleId = existingSchedule.docId || existingSchedule.scheduleId;
  const actionType =
    status === 'paused'
      ? 'schedule_paused'
      : status === 'discontinued'
        ? 'schedule_discontinued'
        : 'schedule_updated';

  const auditEntry = buildAuditLogEntry({
    medicineId: existingSchedule.medicineId,
    scheduleId,
    patientId: existingSchedule.patientId,
    pharmacistId: existingSchedule.pharmacistId,
    actionType,
    previousValues: { status: existingSchedule.status },
    updatedValues: { status },
    summary: `Schedule ${scheduleId} for ${medicineName || existingSchedule.medicineId} set to ${status}`,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'medicineSchedules', scheduleId), {
    status,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 15000, 'Updating schedule status timed out.');

  if (status === 'paused' || status === 'completed' || status === 'discontinued') {
    cleanupFutureUnconfirmedReminders({
      userId: existingSchedule.patientId,
      scheduleId,
    }).catch(() => {});
  }

  return {
    ...existingSchedule,
    status,
    updatedBy,
    updatedAt: new Date(),
  };
}
