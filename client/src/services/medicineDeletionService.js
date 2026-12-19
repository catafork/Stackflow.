import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import { toMillis } from '../utils/patientValidation';
import { ensureFreshVerifiedToken } from './authService';
import { buildAuditLogEntry } from './medicineAuditService';
import { createNotificationRecord } from './notificationService';
import { cleanupFutureUnconfirmedReminders } from './reminderService';
import { invalidateCacheKey, invalidateCachePrefix } from '../utils/requestCache';

function generateDeletionRequestId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `DEL-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

/**
 * Subscribe to pending & recent deletion confirmation requests for medicines YOU own.
 */
export function subscribeToIncomingDeletionRequests(ownerId, onData, onError) {
  if (!ownerId) return () => {};
  const q = query(
    collection(db, 'medicineDeletionRequests'),
    where('ownerId', '==', ownerId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

/**
 * Subscribe to deletion requests YOU submitted for another family member's medicines.
 */
export function subscribeToOutgoingDeletionRequests(requesterUid, onData, onError) {
  if (!requesterUid) return () => {};
  const q = query(
    collection(db, 'medicineDeletionRequests'),
    where('requestedBy', '==', requesterUid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

/**
 * Direct deletion ONLY when the medicine owner deletes their OWN medicine.
 * Connected family members cannot call this (enforced both here and in Firestore Rules).
 */
export async function deleteOwnMedicine({ medicine, ownerUid }) {
  if (!medicine || !ownerUid) throw new Error('Medicine and signed-in owner are required.');
  if (medicine.patientId !== ownerUid) {
    throw new Error(
      'You cannot directly delete another person’s medicine. Submit a deletion confirmation request instead.'
    );
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const medicineId = medicine.docId || medicine.medicineId;
  const schSnap = await withTimeout(
    getDocs(query(collection(db, 'medicineSchedules'), where('medicineId', '==', medicineId))),
    10000
  ).catch(() => null);

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: ownerUid,
    pharmacistId: ownerUid,
    actionType: 'medicine_deleted',
    previousValues: {
      medicineName: medicine.medicineName,
      strength: medicine.strength,
      status: medicine.status,
    },
    updatedValues: { deleted: true },
    summary: `Deleted ${medicine.medicineName} (${medicine.strength})`,
  });

  const batch = writeBatch(db);
  batch.delete(doc(db, 'medicines', medicineId));
  if (schSnap) {
    schSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
  }
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 14000, 'Deleting medicine timed out.');
  invalidateCacheKey(`medicines:doc:${medicineId}`);
  invalidateCachePrefix(`medicines:patient:${ownerUid}`);
  invalidateCachePrefix(`medicines:page:${ownerUid}`);
  invalidateCachePrefix(`connected-care:${ownerUid}`);

  cleanupFutureUnconfirmedReminders({ userId: ownerUid, medicineId }).catch(() => {});
  return { deleted: true, medicineId };
}

/**
 * When a connected family member attempts to delete ANOTHER person's medicine:
 * - Does NOT delete the medicine.
 * - Creates a pending `medicineDeletionRequests/{requestId}` awaiting owner confirmation.
 * - Logs an immutable audit entry and sends a real-time notification to the medicine owner.
 */
export async function requestMedicineDeletion({
  medicine,
  requesterUid,
  requesterName = 'A family member',
  reason = '',
}) {
  if (!medicine || !requesterUid) throw new Error('Medicine and requester are required.');
  const ownerId = medicine.patientId;
  if (!ownerId || ownerId === requesterUid) {
    throw new Error('Use direct delete for your own medicine.');
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const medicineId = medicine.docId || medicine.medicineId;

  // Check for existing pending request from this requester for the same medicine
  const existingSnap = await withTimeout(
    getDocs(
      query(
        collection(db, 'medicineDeletionRequests'),
        where('requestedBy', '==', requesterUid),
        where('status', '==', 'pending')
      )
    ),
    8000
  ).catch(() => null);

  if (existingSnap?.docs?.some((d) => d.data().medicineId === medicineId)) {
    throw new Error(
      `A deletion confirmation request for ${medicine.medicineName} is already pending owner approval.`
    );
  }

  const requestId = generateDeletionRequestId();
  const cleanReason = String(reason || '').trim().slice(0, 240);

  const requestPayload = {
    requestId,
    medicineId,
    medicineName: medicine.medicineName || 'Medicine',
    medicineStrength: medicine.strength || '',
    dosageInstructions: medicine.dosageInstructions || '',
    ownerId,
    requestedBy: requesterUid,
    requestedByName: requesterName,
    reason: cleanReason,
    status: 'pending',
    resolvedBy: null,
    resolvedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: ownerId,
    pharmacistId: requesterUid,
    actionType: 'medicine_deletion_requested',
    previousValues: { medicineName: medicine.medicineName, status: medicine.status },
    updatedValues: { requestId, status: 'pending', reason: cleanReason },
    summary: `${requesterName} requested deletion of ${medicine.medicineName} (awaiting owner confirmation)`,
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'medicineDeletionRequests', requestId), requestPayload);
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  try {
    await withTimeout(
      batch.commit(),
      14000,
      'Submitting deletion confirmation request timed out.'
    );
  } catch (err) {
    if (err?.code === 'permission-denied') {
      throw new Error(
        'Permission denied while submitting deletion request. Please make sure the latest firestore.rules are published.'
      );
    }
    throw err;
  }

  // Real-time notification straight into owner's Notification Bell Popover!
  createNotificationRecord({
    recipientId: ownerId,
    actorId: requesterUid,
    title: 'Confirm Medicine Deletion',
    message: `${requesterName} wants to delete ${medicine.medicineName}${
      medicine.strength ? ` (${medicine.strength})` : ''
    }${cleanReason ? ` — "${cleanReason}"` : ''}. Open Medicines to confirm or keep it.`,
    category: 'medicine_update',
    eventType: 'medicine_deletion_requested',
    actionUrl: '/medicines',
    entityRef: { type: 'medicine_deletion_request', id: requestId, medicineId, ownerId },
    dedupeKey: `del_req_${requestId}`,
  }).catch(() => {});

  return {
    ...requestPayload,
    id: requestId,
    createdAt: new Date(),
  };
}

/**
 * Medicine OWNER confirms the deletion request:
 * Atomically deletes the medicine + its schedules, marks request `approved`,
 * logs `medicine_deletion_approved`, cleans up unconfirmed reminders, and notifies requester.
 */
export async function approveMedicineDeletionRequest({
  requestRecord,
  ownerUid,
  ownerName = 'The medicine owner',
}) {
  if (!requestRecord || !ownerUid) throw new Error('Deletion request and owner UID are required.');
  if (requestRecord.ownerId !== ownerUid) {
    throw new Error('Only the medicine owner can confirm this deletion.');
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const requestId = requestRecord.id || requestRecord.requestId;
  const medicineId = requestRecord.medicineId;

  const schSnap = await withTimeout(
    getDocs(query(collection(db, 'medicineSchedules'), where('medicineId', '==', medicineId))),
    10000
  ).catch(() => null);

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: ownerUid,
    pharmacistId: ownerUid,
    actionType: 'medicine_deletion_approved',
    previousValues: { medicineName: requestRecord.medicineName, requestId },
    updatedValues: { deleted: true, approvedBy: ownerUid },
    summary: `${ownerName} confirmed deletion of ${requestRecord.medicineName}`,
  });

  const batch = writeBatch(db);
  batch.delete(doc(db, 'medicines', medicineId));
  if (schSnap) {
    schSnap.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
  }
  batch.update(doc(db, 'medicineDeletionRequests', requestId), {
    status: 'approved',
    resolvedBy: ownerUid,
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 14000, 'Confirming medicine deletion timed out.');
  invalidateCacheKey(`medicines:doc:${medicineId}`);
  invalidateCachePrefix(`medicines:patient:${ownerUid}`);
  invalidateCachePrefix(`medicines:page:${ownerUid}`);
  invalidateCachePrefix(`connected-care:${ownerUid}`);

  cleanupFutureUnconfirmedReminders({ userId: ownerUid, medicineId }).catch(() => {});

  createNotificationRecord({
    recipientId: requestRecord.requestedBy,
    actorId: ownerUid,
    title: 'Medicine Deletion Confirmed',
    message: `${ownerName} confirmed and deleted ${requestRecord.medicineName}.`,
    category: 'medicine_update',
    eventType: 'medicine_deletion_approved',
    actionUrl: '/medicines',
    entityRef: { type: 'medicine_deletion_request', id: requestId, medicineId, ownerId: ownerUid },
    dedupeKey: `del_app_${requestId}`,
  }).catch(() => {});

  return { approved: true, medicineId, requestId };
}

/**
 * Medicine OWNER rejects the deletion request — medicine remains 100% untouched.
 */
export async function rejectMedicineDeletionRequest({
  requestRecord,
  ownerUid,
  ownerName = 'The medicine owner',
}) {
  if (!requestRecord || !ownerUid) throw new Error('Deletion request and owner UID are required.');
  if (requestRecord.ownerId !== ownerUid) {
    throw new Error('Only the medicine owner can reject this deletion.');
  }
  await ensureFreshVerifiedToken(auth?.currentUser);

  const requestId = requestRecord.id || requestRecord.requestId;
  const medicineId = requestRecord.medicineId;

  const auditEntry = buildAuditLogEntry({
    medicineId,
    patientId: ownerUid,
    pharmacistId: ownerUid,
    actionType: 'medicine_deletion_rejected',
    previousValues: { medicineName: requestRecord.medicineName, requestId },
    updatedValues: { deleted: false, rejectedBy: ownerUid },
    summary: `${ownerName} kept ${requestRecord.medicineName} and declined deletion request`,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'medicineDeletionRequests', requestId), {
    status: 'rejected',
    resolvedBy: ownerUid,
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'medicineAuditLogs', auditEntry.logId), auditEntry);

  await withTimeout(batch.commit(), 14000, 'Rejecting deletion request timed out.');

  createNotificationRecord({
    recipientId: requestRecord.requestedBy,
    actorId: ownerUid,
    title: 'Medicine Deletion Declined',
    message: `${ownerName} chose to keep ${requestRecord.medicineName}.`,
    category: 'medicine_update',
    eventType: 'medicine_deletion_rejected',
    actionUrl: '/medicines',
    entityRef: { type: 'medicine_deletion_request', id: requestId, medicineId, ownerId: ownerUid },
    dedupeKey: `del_rej_${requestId}`,
  }).catch(() => {});

  return { rejected: true, medicineId, requestId };
}

/**
 * Requester cancels their own pending deletion request before the owner acts.
 */
export async function cancelMedicineDeletionRequest({ requestRecord, requesterUid }) {
  if (!requestRecord || !requesterUid) return;
  const requestId = requestRecord.id || requestRecord.requestId;
  await withTimeout(
    updateDoc(doc(db, 'medicineDeletionRequests', requestId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    }),
    10000
  );
}
