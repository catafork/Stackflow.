import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import {
  generateMedicineId,
  normalizeTimes,
  shouldAutoCompleteMedicine,
} from '../utils/medicineValidation';
import { toMillis } from '../utils/patientValidation';
import {
  dedupeCachedRequest,
  invalidateCacheKey,
  invalidateCachePrefix,
} from '../utils/requestCache';
import { ensureFreshVerifiedToken } from './authService';
import { buildAuditLogEntry } from './medicineAuditService';
import { notifyAuthorizedConnectedUsers } from './notificationService';
import { cleanupFutureUnconfirmedReminders } from './reminderService';

function createUniqueMedicineId() {
  return generateMedicineId();
}

export async function fetchMedicinesForPharmacist({
  pharmacistId,
  isAdmin = false,
  pageSize = 60,
  lastDoc = null,
}) {
  const constraints = [];
  if (!isAdmin) {
    constraints.push(where('pharmacistId', '==', pharmacistId));
  }
  if (lastDoc) {
    constraints.push(startAfter(lastDoc));
  }
  constraints.push(limit(pageSize));

  const snap = await withTimeout(
    getDocs(query(collection(db, 'medicines'), ...constraints)),
    12000,
    'Loading medicines timed out.'
  );

  const medicines = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
  medicines.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

  return {
    medicines,
    lastDoc: snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchMedicinesForPatient(patientId, { forceRefresh = false } = {}) {
  if (!patientId) return [];
  return dedupeCachedRequest(
    `medicines:patient:${patientId}`,
    async () => {
      const snap = await withTimeout(
        getDocs(query(collection(db, 'medicines'), where('patientId', '==', patientId), limit(100))),
        12000,
        'Loading patient medicines timed out.'
      );
      const list = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      return list;
    },
    { ttlMs: 20000, forceRefresh }
  );
}

/**
 * Cursor-paginated medicines query for large datasets (default 30 per page).
 * First page is deduplicated & briefly cached; subsequent pages stream via startAfter(lastDoc).
 */
export async function fetchMedicinesPageForPatient({
  patientId,
  pageSize = 30,
  lastDoc = null,
  forceRefresh = false,
}) {
  if (!patientId) return { medicines: [], lastDoc: null, hasMore: false };

  const runQuery = async () => {
    const constraints = [where('patientId', '==', patientId)];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    constraints.push(limit(pageSize));

    const snap = await withTimeout(
      getDocs(query(collection(db, 'medicines'), ...constraints)),
      12000,
      'Loading medicines timed out.'
    );
    const medicines = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
    medicines.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    return {
      medicines,
      lastDoc: snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null,
      hasMore: snap.docs.length === pageSize,
    };
  };

  if (!lastDoc) {
    return dedupeCachedRequest(
      `medicines:page:${patientId}:${pageSize}`,
      runQuery,
      { ttlMs: 20000, forceRefresh }
    );
  }
  return runQuery();
}

export function subscribeToPatientMedicines(patientId, onData, onError) {
  if (!patientId) return () => {};
  const q = query(collection(db, 'medicines'), where('patientId', '==', patientId), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function fetchMedicinesByPrescription(prescriptionId, pharmacistId, isAdmin = false) {
  if (!prescriptionId || !prescriptionId.trim()) return [];
  const constraints = [where('prescriptionId', '==', prescriptionId.trim())];
  if (!isAdmin && pharmacistId) {
    constraints.push(where('pharmacistId', '==', pharmacistId));
  }
  const snap = await withTimeout(
    getDocs(query(collection(db, 'medicines'), ...constraints, limit(50))),
    10000
  );
  return snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
}

export async function getMedicineById(medicineId, { forceRefresh = false } = {}) {
  if (!medicineId) return null;
  return dedupeCachedRequest(
    `medicines:doc:${medicineId}`,
    async () => {
      const snap = await withTimeout(
        getDoc(doc(db, 'medicines', medicineId)),
        12000,
        'Loading medicine details timed out.'
      );
      return snap.exists() ? { docId: snap.id, ...snap.data() } : null;
    },
    { ttlMs: 20000, forceRefresh }
  );
}

export async function fetchMedicinesForOwners(ownerIds = []) {
  const uniqueIds = [...new Set(ownerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const results = await Promise.all(
    uniqueIds.map((ownerId) => fetchMedicinesForPatient(ownerId).catch(() => []))
  );
  const merged = results.flat();
  merged.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  return merged;
}

export async function createMedicineRecord({
  formValues,
  pharmacistId,
  createdBy,
  canManagePrescriptions = true,
}) {
  await ensureFreshVerifiedToken(auth?.currentUser);
  const medicineId = createUniqueMedicineId();
  const actorId = createdBy || pharmacistId;
  const ownerId = formValues.patientId.trim();

  const prescribingInformation = canManagePrescriptions
    ? {
        prescriberName: formValues.prescriberName?.trim() || '',
        clinicName: formValues.clinicName?.trim() || '',
        prescriptionDate: formValues.prescriptionDate || '',
        verifiedByPharmacist: Boolean(formValues.verifiedByPharmacist),
        notes: formValues.prescribingNotes?.trim() || '',
      }
    : {
        prescriberName: '',
        clinicName: '',
        prescriptionDate: '',
        verifiedByPharmacist: false,
        notes: '',
      };

  const medicineData = {
    medicineId,
    patientId: ownerId,
    ownerId,
    pharmacistId: actorId,
    medicineName: formValues.medicineName.trim(),
    genericName: formValues.genericName?.trim() || '',
    description: formValues.description?.trim() || '',
    strength: formValues.strength.trim(),
    dosageInstructions: formValues.dosageInstructions.trim(),
    administrationRoute: formValues.administrationRoute.trim(),
    frequency: formValues.frequency.trim(),
    customFrequency:
      formValues.frequency === 'Custom' ? formValues.customFrequency?.trim() || '' : '',
    administrationTimes: normalizeTimes(formValues.administrationTimes || []),
    startDate: formValues.startDate,
    endDate: formValues.endDate || '',
    specialInstructions: formValues.specialInstructions?.trim() || '',
    requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
    prescribingInformation,
    prescriptionId: canManagePrescriptions ? formValues.prescriptionId?.trim() || '' : '',
    status: 'active',
    createdBy: actorId,
    updatedBy: actorId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: medicineData.patientId,
    pharmacistId: actorId,
    actionType: 'medicine_created',
    previousValues: null,
    updatedValues: {
      medicineName: medicineData.medicineName,
      strength: medicineData.strength,
      dosageInstructions: medicineData.dosageInstructions,
      frequency: medicineData.frequency,
      startDate: medicineData.startDate,
      endDate: medicineData.endDate,
      prescriptionId: medicineData.prescriptionId,
      status: 'active',
    },
    summary: `Added ${medicineData.medicineName} (${medicineData.strength})`,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'medicines', medicineId), medicineData);
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  try {
    await withTimeout(
      batch.commit(),
      15000,
      'Saving medicine record timed out. Please verify your Firestore rules are published.'
    );
  } catch (error) {
    if (error?.code === 'permission-denied') {
      throw new Error(
        'Missing or insufficient permissions while saving this medicine. Please make sure the latest firestore.rules are published in Firebase Console and you have Edit Medicine Records permission for this profile.'
      );
    }
    throw error;
  }

  invalidateCachePrefix(`medicines:patient:${ownerId}`);
  invalidateCachePrefix(`medicines:page:${ownerId}`);
  invalidateCachePrefix(`connected-care:${ownerId}`);

  const now = new Date();
  return {
    docId: medicineId,
    ...medicineData,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateMedicineRecord({
  existingMedicine,
  formValues,
  updatedBy,
  canManagePrescriptions = true,
}) {
  const medicineId = existingMedicine.docId || existingMedicine.medicineId;

  const updates = {
    medicineName: formValues.medicineName.trim(),
    genericName: formValues.genericName?.trim() || '',
    description: formValues.description?.trim() || '',
    strength: formValues.strength.trim(),
    dosageInstructions: formValues.dosageInstructions.trim(),
    administrationRoute: formValues.administrationRoute.trim(),
    frequency: formValues.frequency.trim(),
    customFrequency:
      formValues.frequency === 'Custom' ? formValues.customFrequency?.trim() || '' : '',
    administrationTimes: normalizeTimes(
      formValues.administrationTimes ?? existingMedicine.administrationTimes ?? []
    ),
    startDate: formValues.startDate,
    endDate: formValues.endDate || '',
    specialInstructions: formValues.specialInstructions?.trim() || '',
    requiresPharmacistReview: Boolean(formValues.requiresPharmacistReview),
    updatedBy,
    updatedAt: serverTimestamp(),
  };

  // Only mutate prescription fields when the caller is owner or explicitly granted managePrescriptions
  if (canManagePrescriptions) {
    const incomingPrescriptionId = formValues.prescriptionId?.trim();
    updates.prescriptionId = incomingPrescriptionId || existingMedicine.prescriptionId || '';
    updates.prescribingInformation = {
      prescriberName: formValues.prescriberName?.trim() || '',
      clinicName: formValues.clinicName?.trim() || '',
      prescriptionDate: formValues.prescriptionDate || '',
      verifiedByPharmacist: Boolean(
        formValues.verifiedByPharmacist ??
          existingMedicine.prescribingInformation?.verifiedByPharmacist ??
          true
      ),
      notes: formValues.prescribingNotes?.trim() || '',
    };
  }

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: existingMedicine.patientId,
    pharmacistId: updatedBy,
    actionType: 'medicine_updated',
    previousValues: {
      medicineName: existingMedicine.medicineName,
      strength: existingMedicine.strength,
      dosageInstructions: existingMedicine.dosageInstructions,
      frequency: existingMedicine.frequency,
      startDate: existingMedicine.startDate,
      endDate: existingMedicine.endDate,
      prescriptionId: existingMedicine.prescriptionId || '',
    },
    updatedValues: {
      medicineName: updates.medicineName,
      strength: updates.strength,
      dosageInstructions: updates.dosageInstructions,
      frequency: updates.frequency,
      startDate: updates.startDate,
      endDate: updates.endDate,
      prescriptionId: updates.prescriptionId ?? existingMedicine.prescriptionId ?? '',
    },
    summary: `Updated ${updates.medicineName} (${updates.strength})`,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'medicines', medicineId), updates);
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 15000, 'Saving medicine changes timed out.');
  invalidateCacheKey(`medicines:doc:${medicineId}`);
  invalidateCachePrefix(`medicines:patient:${existingMedicine.patientId}`);
  invalidateCachePrefix(`medicines:page:${existingMedicine.patientId}`);
  invalidateCachePrefix(`connected-care:${existingMedicine.patientId}`);

  return {
    ...existingMedicine,
    ...updates,
    updatedAt: new Date(),
  };
}

export async function updateMedicineStatus({
  existingMedicine,
  status,
  reason = '',
  updatedBy,
}) {
  if (!['active', 'completed', 'discontinued'].includes(status)) {
    throw new Error('Status must be active, completed, or discontinued.');
  }

  const medicineId = existingMedicine.docId || existingMedicine.medicineId;
  const actionType =
    status === 'completed'
      ? 'medicine_completed'
      : status === 'discontinued'
        ? 'medicine_discontinued'
        : 'medicine_updated';

  const statusUpdate = {
    status,
    updatedBy,
    updatedAt: serverTimestamp(),
  };
  if (status === 'discontinued') {
    statusUpdate.discontinuedAt = serverTimestamp();
    statusUpdate.discontinuedReason = reason.trim();
  } else if (status === 'completed') {
    statusUpdate.completedAt = serverTimestamp();
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'medicines', medicineId), statusUpdate);

  // When completing or discontinuing a medicine, preserve & close any active/paused schedules
  if (status === 'completed' || status === 'discontinued') {
    const schSnap = await withTimeout(
      getDocs(query(collection(db, 'medicineSchedules'), where('medicineId', '==', medicineId))),
      10000
    );
    schSnap.forEach((docSnap) => {
      const sData = docSnap.data();
      if (sData.status === 'active' || sData.status === 'paused') {
        batch.update(docSnap.ref, {
          status,
          updatedBy,
          updatedAt: serverTimestamp(),
        });
      }
    });
  }

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: existingMedicine.patientId,
    pharmacistId: existingMedicine.pharmacistId,
    actionType,
    previousValues: { status: existingMedicine.status },
    updatedValues: { status, reason: reason.trim() },
    summary: `${existingMedicine.medicineName} marked as ${status}${reason.trim() ? ` — ${reason.trim()}` : ''}`,
  });

  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);
  await withTimeout(batch.commit(), 15000, 'Updating medicine status timed out.');
  invalidateCacheKey(`medicines:doc:${medicineId}`);
  invalidateCachePrefix(`medicines:patient:${existingMedicine.patientId}`);
  invalidateCachePrefix(`medicines:page:${existingMedicine.patientId}`);
  invalidateCachePrefix(`connected-care:${existingMedicine.patientId}`);

  if (status === 'completed' || status === 'discontinued') {
    cleanupFutureUnconfirmedReminders({
      userId: existingMedicine.patientId,
      medicineId,
    }).catch(() => {});

    notifyAuthorizedConnectedUsers({
      ownerId: existingMedicine.patientId,
      actorId: updatedBy,
      title: status === 'discontinued' ? 'Medicine Discontinued' : 'Medicine Course Completed',
      message: `A medicine record was marked as ${status}. Open Medi Reminder to view updated schedules.`,
      category: 'medicine_update',
      eventType: status === 'discontinued' ? 'medicine_discontinued' : 'medicine_completed',
      actionUrl: `/connected/${existingMedicine.patientId}`,
      entityRef: { type: 'medicine', id: medicineId, ownerId: existingMedicine.patientId },
      requiredPermissions: ['viewMedicines', 'viewMedicineSchedules'],
      dedupeSuffix: `${medicineId}_${status}`,
    }).catch(() => {});
  }

  return {
    ...existingMedicine,
    ...statusUpdate,
    updatedAt: new Date(),
  };
}

/**
 * Automatically updates active medicines whose prescribed endDate has passed to 'completed'
 * when neither the medicine nor its schedules require pharmacist review.
 */
export async function syncExpiredMedicinesToCompleted({
  medicines = [],
  schedules = [],
  updatedBy,
}) {
  const eligible = medicines.filter((med) => shouldAutoCompleteMedicine(med, schedules));
  if (eligible.length === 0) return [];

  const completedList = [];
  for (const med of eligible) {
    try {
      const updated = await updateMedicineStatus({
        existingMedicine: med,
        status: 'completed',
        reason: `Automatically completed after prescribed end date (${med.endDate})`,
        updatedBy,
      });
      completedList.push(updated);
    } catch {
      // Non-fatal per item; pharmacist can still manually review or update
    }
  }
  return completedList;
}
