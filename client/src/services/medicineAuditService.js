import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import { generateAuditLogId } from '../utils/medicineValidation';
import { toMillis } from '../utils/patientValidation';

export function buildAuditLogEntry({
  medicineId,
  scheduleId = null,
  patientId,
  pharmacistId,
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
    pharmacistId,
    actionType,
    previousValues,
    updatedValues,
    summary,
    timestamp: serverTimestamp(),
  };
}

export async function recordMedicineAuditLog(entryPayload) {
  const entry = buildAuditLogEntry(entryPayload);
  await withTimeout(
    setDoc(doc(db, 'medicineAuditLogs', entry.logId), entry),
    12000,
    'Recording medicine audit log timed out.'
  );
  return { ...entry, timestamp: new Date() };
}

export async function fetchAuditLogsForPharmacist({
  pharmacistId,
  isAdmin = false,
  pageSize = 60,
}) {
  const constraints = [];
  if (!isAdmin) {
    constraints.push(where('pharmacistId', '==', pharmacistId));
  }
  constraints.push(limit(pageSize));

  const snap = await withTimeout(
    getDocs(query(collection(db, 'medicineAuditLogs'), ...constraints)),
    12000,
    'Loading medicine audit history timed out.'
  );
  const logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  logs.sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  return logs;
}

export async function fetchAuditLogsForMedicine(medicineId) {
  const snap = await withTimeout(
    getDocs(
      query(collection(db, 'medicineAuditLogs'), where('medicineId', '==', medicineId), limit(50))
    ),
    12000
  );
  const logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  logs.sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  return logs;
}

export async function fetchAuditLogsForPatient(patientId) {
  const snap = await withTimeout(
    getDocs(
      query(collection(db, 'medicineAuditLogs'), where('patientId', '==', patientId), limit(50))
    ),
    12000
  );
  const logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  logs.sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  return logs;
}

export async function fetchAuditLogsForOwners(ownerIds = []) {
  const uniqueIds = [...new Set(ownerIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const results = await Promise.all(
    uniqueIds.map((ownerId) => fetchAuditLogsForPatient(ownerId).catch(() => []))
  );
  const merged = results.flat();
  merged.sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
  return merged;
}
