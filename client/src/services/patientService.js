import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { db, storage } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import {
  generatePatientId,
  normalizePhone,
  parseLegacyEmergencyContact,
  toMillis,
} from '../utils/patientValidation';
import { updateUserProfile } from './userService';

const ALLOWED_PATIENT_SELF_FIELDS = new Set([
  'fullName',
  'dateOfBirth',
  'gender',
  'phoneNumber',
  'email',
  'address',
  'profileImage',
  'emergencyContact',
]);

/**
 * Generates a unique patientId directly without probing non-existent Firestore docs.
 */
function createUniquePatientId() {
  return generatePatientId();
}

/**
 * Uploads a patient profile picture to Firebase Storage with strict file type & size checks.
 */
export function uploadPatientPicture(patientDocId, file, onProgress) {
  if (!file) {
    return Promise.reject(new Error('Please select an image file.'));
  }
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
  if (!allowedTypes.includes(file.type)) {
    return Promise.reject(new Error('Only JPG, PNG, WebP, or GIF images are allowed.'));
  }
  if (file.size > 5 * 1024 * 1024) {
    return Promise.reject(new Error('Profile picture must be smaller than 5 MB.'));
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const storageRef = ref(storage, `patientPictures/${patientDocId}/avatar_${Date.now()}.${ext}`);
  const uploadTask = uploadBytesResumable(storageRef, file, { contentType: file.type });

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      async () => {
        try {
          const url = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

/**
 * Fetches public contact summary of an approved pharmacist by UID (no duplicated pharmacist fields in patients).
 */
export async function getPharmacistSummary(pharmacistId) {
  if (!pharmacistId) return null;
  const snap = await getDoc(doc(db, 'users', pharmacistId));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    userId: data.userId || snap.id,
    fullName: data.fullName || 'Unknown Pharmacist',
    pharmacyName: data.pharmacyName || 'Licensed Pharmacy',
    email: data.email || '',
    phoneNumber: data.professionalInformation?.pharmacyPhone || data.phoneNumber || '',
    pharmacyAddress: data.professionalInformation?.pharmacyAddress || '',
    specialization: data.professionalInformation?.specialization || '',
    accountStatus: data.accountStatus || '',
  };
}

/**
 * Lists approved pharmacists for authorized reassignment workflows.
 */
export async function listApprovedPharmacists() {
  const q = query(
    collection(db, 'users'),
    where('role', '==', 'pharmacist'),
    where('accountStatus', '==', 'approved')
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      userId: data.userId || d.id,
      fullName: data.fullName || '',
      pharmacyName: data.pharmacyName || '',
      email: data.email || '',
      phoneNumber: data.professionalInformation?.pharmacyPhone || data.phoneNumber || '',
      specialization: data.professionalInformation?.specialization || '',
    };
  });
}

/**
 * Loads patients visible to a pharmacist (assigned only) or admin (all), with cursor pagination.
 */
export async function fetchPatientsForPharmacist({
  pharmacistId,
  isAdmin = false,
  pageSize = 50,
  lastDoc = null,
}) {
  const constraints = [];
  if (!isAdmin) {
    constraints.push(where('assignedPharmacistId', '==', pharmacistId));
  }
  if (lastDoc) {
    constraints.push(startAfter(lastDoc));
  }
  constraints.push(limit(pageSize));

  const q = query(collection(db, 'patients'), ...constraints);
  const snap = await getDocs(q);

  const patients = snap.docs.map((d) => ({ docId: d.id, ...d.data() }));
  const nextCursor = snap.docs.length === pageSize ? snap.docs[snap.docs.length - 1] : null;

  return {
    patients,
    lastDoc: nextCursor,
    hasMore: snap.docs.length === pageSize,
  };
}

/**
 * Checks whether a duplicate patient already exists in the current authorized patient list.
 */
export function findDuplicatePatient(existingPatients, { phoneNumber, email, excludeDocId = null }) {
  const targetPhone = normalizePhone(phoneNumber);
  const targetEmail = (email || '').trim().toLowerCase();

  return (
    existingPatients.find((p) => {
      if (excludeDocId && (p.docId === excludeDocId || p.patientId === excludeDocId)) {
        return false;
      }
      if (targetPhone && normalizePhone(p.phoneNumber) === targetPhone) {
        return true;
      }
      if (targetEmail && p.email && p.email.trim().toLowerCase() === targetEmail) {
        return true;
      }
      return false;
    }) || null
  );
}

/**
 * Approved pharmacist (or admin) creates a new patient record + initial assignment history atomically.
 */
export async function createPatientRecord({
  formValues,
  photoFile = null,
  createdBy,
  assignedPharmacistId,
  existingPatients = [],
  onUploadProgress = null,
}) {
  const duplicate = findDuplicatePatient(existingPatients, {
    phoneNumber: formValues.phoneNumber,
    email: formValues.email,
  });
  if (duplicate) {
    throw new Error(
      `A patient with matching phone or email already exists (${duplicate.fullName} · ${duplicate.patientId}).`
    );
  }

  const patientId = await createUniquePatientId();
  let profileImage = formValues.profileImage || '';

  if (photoFile) {
    profileImage = await uploadPatientPicture(patientId, photoFile, onUploadProgress);
  }

  const assignmentId = `${patientId}_${Date.now()}`;
  const patientData = {
    patientId,
    userId: formValues.userId || null,
    fullName: formValues.fullName.trim(),
    dateOfBirth: formValues.dateOfBirth,
    gender: formValues.gender || '',
    phoneNumber: formValues.phoneNumber.trim(),
    normalizedPhone: normalizePhone(formValues.phoneNumber),
    email: (formValues.email || '').trim().toLowerCase(),
    address: formValues.address.trim(),
    profileImage,
    emergencyContact: {
      name: formValues.emergencyContactName.trim(),
      phoneNumber: formValues.emergencyContactPhone.trim(),
      relationship: formValues.emergencyContactRelationship.trim(),
    },
    assignedPharmacistId,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy,
  };

  const assignmentData = {
    assignmentId,
    patientId,
    pharmacistId: assignedPharmacistId,
    assignedAt: serverTimestamp(),
    assignedBy: createdBy,
    status: 'active',
    endedAt: null,
    reason: 'Initial patient registration',
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'patients', patientId), patientData);
  batch.set(doc(db, 'patientAssignments', assignmentId), assignmentData);
  await withTimeout(batch.commit(), 15000, 'Saving the new patient record timed out.');

  const now = new Date();
  return {
    docId: patientId,
    ...patientData,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Fetches a single patient record by document ID, along with its assigned pharmacist summary.
 */
export async function getPatientById(patientDocId) {
  const snap = await getDoc(doc(db, 'patients', patientDocId));
  if (!snap.exists()) return null;
  return { docId: snap.id, ...snap.data() };
}

/**
 * Approved assigned pharmacist (or admin) updates patient personal & emergency details.
 */
export async function updatePatientByPharmacist({
  patientDocId,
  formValues,
  photoFile = null,
  existingPatients = [],
  onUploadProgress = null,
}) {
  const duplicate = findDuplicatePatient(existingPatients, {
    phoneNumber: formValues.phoneNumber,
    email: formValues.email,
    excludeDocId: patientDocId,
  });
  if (duplicate) {
    throw new Error(
      `Another patient already uses this phone number or email (${duplicate.fullName} · ${duplicate.patientId}).`
    );
  }

  let profileImage = formValues.profileImage || '';
  if (photoFile) {
    profileImage = await uploadPatientPicture(patientDocId, photoFile, onUploadProgress);
  }

  const updates = {
    fullName: formValues.fullName.trim(),
    dateOfBirth: formValues.dateOfBirth,
    gender: formValues.gender || '',
    phoneNumber: formValues.phoneNumber.trim(),
    normalizedPhone: normalizePhone(formValues.phoneNumber),
    email: (formValues.email || '').trim().toLowerCase(),
    address: formValues.address.trim(),
    profileImage,
    emergencyContact: {
      name: formValues.emergencyContactName.trim(),
      phoneNumber: formValues.emergencyContactPhone.trim(),
      relationship: formValues.emergencyContactRelationship.trim(),
    },
    updatedAt: serverTimestamp(),
  };

  await withTimeout(
    updateDoc(doc(db, 'patients', patientDocId), updates),
    15000,
    'Saving patient updates timed out.'
  );
  const existing = existingPatients.find(
    (p) => p.docId === patientDocId || p.patientId === patientDocId
  );
  if (existing) {
    return { ...existing, ...updates, updatedAt: new Date() };
  }
  return getPatientById(patientDocId);
}

/**
 * Toggles patient status (active / inactive) without deleting any medical or historical records.
 */
export async function setPatientStatus(patientDocId, status, actorUid) {
  if (!['active', 'inactive'].includes(status)) {
    throw new Error('Status must be active or inactive.');
  }

  await withTimeout(
    updateDoc(doc(db, 'patients', patientDocId), {
      status,
      statusUpdatedAt: serverTimestamp(),
      statusUpdatedBy: actorUid,
      updatedAt: serverTimestamp(),
    }),
    15000,
    'Updating patient status timed out.'
  );

  return getPatientById(patientDocId);
}

/**
 * Fetches pharmacist assignment history for a patient (sorted newest first).
 */
export async function getPatientAssignments(patientDocId) {
  const q = query(collection(db, 'patientAssignments'), where('patientId', '==', patientDocId));
  const snap = await getDocs(q);
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  items.sort((a, b) => toMillis(b.assignedAt) - toMillis(a.assignedAt));
  return items;
}

/**
 * Reassigns a patient to another verified approved pharmacist and records assignment history.
 */
export async function reassignPatientPharmacist({
  patientDocId,
  newPharmacistId,
  assignedBy,
  reason = 'Pharmacist reassignment',
}) {
  const targetPharm = await getPharmacistSummary(newPharmacistId);
  if (!targetPharm || targetPharm.accountStatus !== 'approved') {
    throw new Error('Selected pharmacist is not an approved pharmacist account.');
  }

  const activeAssignmentsSnap = await getDocs(
    query(collection(db, 'patientAssignments'), where('patientId', '==', patientDocId))
  );

  const batch = writeBatch(db);
  activeAssignmentsSnap.forEach((docSnap) => {
    const data = docSnap.data();
    if (data.status === 'active') {
      batch.update(docSnap.ref, {
        status: 'ended',
        endedAt: serverTimestamp(),
      });
    }
  });

  const newAssignmentId = `${patientDocId}_${Date.now()}`;
  batch.set(doc(db, 'patientAssignments', newAssignmentId), {
    assignmentId: newAssignmentId,
    patientId: patientDocId,
    pharmacistId: newPharmacistId,
    assignedAt: serverTimestamp(),
    assignedBy,
    status: 'active',
    endedAt: null,
    reason: reason.trim() || 'Pharmacist reassignment',
  });

  batch.update(doc(db, 'patients', patientDocId), {
    assignedPharmacistId: newPharmacistId,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return targetPharm;
}

/**
 * Resolves (or initializes once) the user's own care profile at patients/{uid}.
 * Works identically for every verified user regardless of editable profile tag.
 */
export async function getOrInitializeOwnPatientRecord(uid, userProfile) {
  const directRef = doc(db, 'patients', uid);
  const directSnap = await withTimeout(getDoc(directRef), 12000).catch(() => null);
  if (directSnap?.exists()) {
    return { docId: directSnap.id, ...directSnap.data() };
  }

  if (!userProfile) {
    return null;
  }

  const ec = parseLegacyEmergencyContact(userProfile.emergencyContact);
  const initialRecord = {
    patientId: uid,
    userId: uid,
    fullName: userProfile.fullName || 'Medi Reminder User',
    dateOfBirth: userProfile.dateOfBirth || '',
    gender: userProfile.gender || '',
    phoneNumber: userProfile.phoneNumber || '',
    normalizedPhone: normalizePhone(userProfile.phoneNumber || ''),
    email: (userProfile.email || '').toLowerCase(),
    address: userProfile.address || '',
    profileImage: userProfile.profileImage || '',
    emergencyContact: ec,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: uid,
  };

  await withTimeout(setDoc(directRef, initialRecord), 12000);
  const now = new Date();
  return { docId: uid, ...initialRecord, createdAt: now, updatedAt: now };
}

/**
 * Updates a connected user's care profile when explicitly granted `editProfile: true`.
 */
export async function updateConnectedCareProfile({
  ownerId,
  updates,
  photoFile = null,
  onUploadProgress = null,
}) {
  const safeUpdates = {};
  for (const [key, val] of Object.entries(updates)) {
    if (ALLOWED_PATIENT_SELF_FIELDS.has(key) && val !== undefined) {
      safeUpdates[key] = val;
    }
  }
  if (photoFile) {
    safeUpdates.profileImage = await uploadPatientPicture(ownerId, photoFile, onUploadProgress);
  }
  safeUpdates.updatedAt = serverTimestamp();
  await withTimeout(
    updateDoc(doc(db, 'patients', ownerId), safeUpdates),
    15000,
    'Saving connected care profile updates timed out.'
  );
  return getPatientById(ownerId);
}

/**
 * Patient self-service update (strictly permitted personal fields; also keeps users/{uid} in sync).
 */
export async function updateOwnPatientProfile({
  uid,
  patientDocId,
  updates,
  photoFile = null,
  onUploadProgress = null,
}) {
  const safeUpdates = {};
  for (const [key, val] of Object.entries(updates)) {
    if (ALLOWED_PATIENT_SELF_FIELDS.has(key) && val !== undefined) {
      safeUpdates[key] = val;
    }
  }

  if (photoFile) {
    safeUpdates.profileImage = await uploadPatientPicture(patientDocId, photoFile, onUploadProgress);
  }

  safeUpdates.updatedAt = serverTimestamp();
  await withTimeout(
    updateDoc(doc(db, 'patients', patientDocId), safeUpdates),
    15000,
    'Saving your personal patient details timed out.'
  );

  // Sync shared fields with Category 1 users/{uid} profile in parallel/fast path
  const userSync = {};
  if (safeUpdates.fullName) userSync.fullName = safeUpdates.fullName;
  if (safeUpdates.phoneNumber) userSync.phoneNumber = safeUpdates.phoneNumber;
  if (safeUpdates.dateOfBirth !== undefined) userSync.dateOfBirth = safeUpdates.dateOfBirth;
  if (safeUpdates.address !== undefined) userSync.address = safeUpdates.address;
  if (safeUpdates.profileImage !== undefined) userSync.profileImage = safeUpdates.profileImage;
  if (safeUpdates.emergencyContact) {
    const ec = safeUpdates.emergencyContact;
    userSync.emergencyContact = [ec.name, ec.phoneNumber].filter(Boolean).join(' - ');
  }
  if (Object.keys(userSync).length > 0) {
    await updateUserProfile(uid, userSync);
  }

  return getPatientById(patientDocId);
}

/**
 * Syncs a Category 2 patientAccess/{patientDocId}_{familyId} document when a patient approves/revokes family access.
 */
export async function upsertPatientAccessRecord({
  patientDocId,
  patientUserId,
  familyMemberId,
  familyName = '',
  familyEmail = '',
  relationship = 'Family Member',
  accessStatus = 'active',
  grantedBy,
  permissions = {
    viewBasicInfo: true,
    viewEmergencyContact: true,
    viewAssignedPharmacist: true,
    viewMedicines: true,
  },
}) {
  const accessId = `${patientDocId}_${familyMemberId}`;
  const isRevoked = accessStatus === 'revoked' || accessStatus === 'declined';

  await setDoc(
    doc(db, 'patientAccess', accessId),
    {
      accessId,
      patientId: patientDocId,
      patientUserId: patientUserId || patientDocId,
      familyMemberId,
      familyName,
      familyEmail,
      relationship,
      accessStatus,
      permissions,
      grantedAt: serverTimestamp(),
      grantedBy,
      revokedAt: isRevoked ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

/**
 * Updates granular family visibility permissions or revokes access on an existing patientAccess record.
 */
export async function updatePatientAccessPermissions(accessId, { permissions, accessStatus }) {
  const payload = { updatedAt: serverTimestamp() };
  if (permissions) payload.permissions = permissions;
  if (accessStatus) {
    payload.accessStatus = accessStatus;
    payload.revokedAt = accessStatus === 'revoked' ? serverTimestamp() : null;
  }
  await updateDoc(doc(db, 'patientAccess', accessId), payload);
}

/**
 * Lists patientAccess records for a patient so they can inspect and manage family access permissions.
 */
export async function getPatientAccessForPatient(patientUserId) {
  const q = query(collection(db, 'patientAccess'), where('patientUserId', '==', patientUserId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Loads all authorized patients connected to a family member via patientAccess (plus Category 1 fallback).
 */
export async function getAuthorizedPatientsForFamily(familyMemberId) {
  const accessSnap = await getDocs(
    query(collection(db, 'patientAccess'), where('familyMemberId', '==', familyMemberId))
  );

  const accessRecords = accessSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const connected = [];

  for (const access of accessRecords) {
    if (!['active', 'approved'].includes(access.accessStatus)) {
      connected.push({
        patient: null,
        assignedPharmacist: null,
        access,
      });
      continue;
    }

    try {
      const patientSnap = await getDoc(doc(db, 'patients', access.patientId));
      if (!patientSnap.exists()) {
        // Fallback to Category 1 users/{patientId} if patient hasn't initialized their patients doc yet
        const userSnap = await getDoc(doc(db, 'users', access.patientId));
        if (!userSnap.exists()) continue;
        const u = userSnap.data();
        const fallbackPatient = {
          docId: userSnap.id,
          patientId: u.userId || userSnap.id,
          fullName: u.fullName,
          dateOfBirth: u.dateOfBirth || '',
          gender: u.gender || '',
          phoneNumber: u.phoneNumber || '',
          email: u.email || '',
          address: u.address || '',
          profileImage: u.profileImage || '',
          emergencyContact: parseLegacyEmergencyContact(u.emergencyContact),
          assignedPharmacistId: null,
          status: u.accountStatus || 'active',
          createdAt: u.createdAt || null,
          updatedAt: u.updatedAt || null,
        };
        connected.push({
          patient: fallbackPatient,
          assignedPharmacist: null,
          access,
        });
        continue;
      }

      const rawPatient = { docId: patientSnap.id, ...patientSnap.data() };
      const perms = access.permissions || {
        viewBasicInfo: true,
        viewEmergencyContact: true,
        viewAssignedPharmacist: true,
      };

      const assignedPharmacist =
        perms.viewAssignedPharmacist && rawPatient.assignedPharmacistId
          ? await getPharmacistSummary(rawPatient.assignedPharmacistId).catch(() => null)
          : null;

      connected.push({
        patient: {
          ...rawPatient,
          emergencyContact: perms.viewEmergencyContact ? rawPatient.emergencyContact : null,
          assignedPharmacistId: perms.viewAssignedPharmacist ? rawPatient.assignedPharmacistId : null,
        },
        assignedPharmacist,
        access,
      });
    } catch {
      // Skip any record if access was revoked mid-flight
    }
  }

  return connected;
}

/**
 * Fetches one authorized patient detail view for a family member strictly respecting patientAccess permissions.
 */
export async function getAuthorizedPatientDetailForFamily(patientDocId, familyMemberId) {
  const accessId = `${patientDocId}_${familyMemberId}`;
  const accessSnap = await getDoc(doc(db, 'patientAccess', accessId));
  if (!accessSnap.exists()) {
    return null;
  }

  const access = { id: accessSnap.id, ...accessSnap.data() };
  if (!['active', 'approved'].includes(access.accessStatus)) {
    return { patient: null, assignedPharmacist: null, access };
  }

  const patient = await getPatientById(patientDocId);
  if (!patient) return null;

  const perms = access.permissions || {
    viewBasicInfo: true,
    viewEmergencyContact: true,
    viewAssignedPharmacist: true,
  };

  const assignedPharmacist =
    perms.viewAssignedPharmacist && patient.assignedPharmacistId
      ? await getPharmacistSummary(patient.assignedPharmacistId).catch(() => null)
      : null;

  return {
    patient: {
      ...patient,
      emergencyContact: perms.viewEmergencyContact ? patient.emergencyContact : null,
      assignedPharmacistId: perms.viewAssignedPharmacist ? patient.assignedPharmacistId : null,
    },
    assignedPharmacist,
    access,
  };
}
