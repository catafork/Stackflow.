import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  listAll,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { auth, db, storage } from '../firebase/firebaseConfig';
import { getFriendlyAuthError } from '../utils/authErrors';
import { withTimeout } from '../utils/firestoreHelpers';
import { dedupeCachedRequest, invalidateCacheKey } from '../utils/requestCache';

const ALLOWED_PROFILE_TAGS = new Set(['patient', 'family_member', 'pharmacist']);

const IMMUTABLE_PROFILE_KEYS = new Set([
  'userId',
  'accountStatus',
  'verificationStatus',
  'createdAt',
  'reviewedAt',
  'reviewedBy',
]);

export async function getUserProfile(uid, { forceRefresh = false } = {}) {
  if (!uid) return null;
  return dedupeCachedRequest(
    `userProfile:${uid}`,
    async () => {
      const snap = await withTimeout(
        getDoc(doc(db, 'users', uid)),
        12000,
        'Timed out loading your profile from Cloud Firestore. Please verify Cloud Firestore Database is enabled in Firebase Console and check your connection.'
      );
      return snap.exists() ? snap.data() : null;
    },
    { ttlMs: 30000, forceRefresh }
  );
}

export async function getPharmacistApplication() {
  return null;
}

/**
 * Creates a user profile where profileTag (Patient / Family Member / Pharmacist)
 * is an editable display label only. All registered accounts start active with equal capabilities.
 */
export async function createUserProfile(uid, payload) {
  const tag = payload.profileTag || payload.role || 'patient';
  if (!ALLOWED_PROFILE_TAGS.has(tag)) {
    throw new Error('Invalid profile tag selected.');
  }

  const profileData = {
    userId: uid,
    fullName: payload.fullName.trim(),
    email: payload.email.trim(),
    phoneNumber: payload.phoneNumber.trim(),
    profileImage: payload.profileImage || '',
    profileTag: tag,
    role: tag,
    accountStatus: 'active',
    emailVerified: Boolean(payload.emailVerified),
    authProvider: payload.authProvider || 'password',
    dateOfBirth: payload.dateOfBirth?.trim() || '',
    emergencyContact: payload.emergencyContact?.trim() || '',
    address: payload.address?.trim() || '',
    relationship: payload.relationship?.trim() || '',
    pharmacyName: payload.pharmacyName?.trim() || '',
    professionalInformation: {
      licenseNumber: payload.licenseNumber?.trim() || '',
      specialization: payload.specialization?.trim() || '',
      pharmacyAddress: payload.pharmacyAddress?.trim() || '',
      pharmacyPhone: payload.pharmacyPhone?.trim() || '',
      yearsOfExperience: String(payload.yearsOfExperience || '').trim(),
      notes: payload.professionalNotes?.trim() || '',
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await withTimeout(
    setDoc(doc(db, 'users', uid), profileData),
    15000,
    'Saving your profile to Cloud Firestore timed out. Please verify Cloud Firestore Database is created and firestore.rules are published in Firebase Console.'
  );

  invalidateCacheKey(`userProfile:${uid}`);

  const now = new Date();
  return {
    ...profileData,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Updates user profile fields including the editable profileTag (Patient / Family Member / Pharmacist).
 * Administrative accountStatus and userId are never modifiable from the client.
 */
export async function updateUserProfile(uid, updates) {
  const safeUpdates = {};
  for (const [key, value] of Object.entries(updates)) {
    if (IMMUTABLE_PROFILE_KEYS.has(key) || value === undefined) continue;
    if (key === 'profileTag' || key === 'role') {
      if (ALLOWED_PROFILE_TAGS.has(value)) {
        safeUpdates.profileTag = value;
        safeUpdates.role = value;
      }
      continue;
    }
    safeUpdates[key] = value;
  }

  await withTimeout(
    updateDoc(doc(db, 'users', uid), {
      ...safeUpdates,
      updatedAt: serverTimestamp(),
    }),
    15000,
    'Saving profile changes timed out. Please check your connection and Firestore Database rules.'
  );

  invalidateCacheKey(`userProfile:${uid}`);

  return {
    ...safeUpdates,
    updatedAt: new Date(),
  };
}

export async function syncEmailVerifiedFlag(uid, emailVerified) {
  await updateDoc(doc(db, 'users', uid), {
    emailVerified: Boolean(emailVerified),
    updatedAt: serverTimestamp(),
  });
  invalidateCacheKey(`userProfile:${uid}`);
}

export function uploadProfilePicture(uid, file, onProgress) {
  if (!file) {
    return Promise.reject(new Error('Please select an image file.'));
  }
  if (!file.type.startsWith('image/')) {
    return Promise.reject(new Error('Only image files (PNG, JPG, WebP) are allowed.'));
  }
  if (file.size > 5 * 1024 * 1024) {
    return Promise.reject(new Error('Profile picture must be smaller than 5 MB.'));
  }

  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const fileRef = ref(storage, `profilePictures/${uid}/avatar_${Date.now()}.${extension}`);
  const task = uploadBytesResumable(fileRef, file, { contentType: file.type });

  return new Promise((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (error) => reject(error),
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          await updateUserProfile(uid, { profileImage: downloadUrl });
          resolve(downloadUrl);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

function makeInviteCode(length = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * Any verified active user can generate a secure invitation code with configurable
 * expiration hours and usage limit (`maxUses`: 0 = unlimited, 1..25 = capped).
 */
export async function generateCareInviteCode(
  ownerId,
  ownerName,
  ownerTag = 'patient',
  ownerEmail = '',
  options = {}
) {
  if (auth?.currentUser) {
    try {
      const tokenRes = await withTimeout(auth.currentUser.getIdTokenResult(), 4000);
      if (auth.currentUser.emailVerified && !tokenRes.claims?.email_verified) {
        await withTimeout(auth.currentUser.getIdToken(true), 5000);
      }
    } catch {
      // Proceed with current token
    }
  }

  const expiresInHours = Math.min(Math.max(Number(options.expiresInHours) || 48, 1), 720);
  const rawMaxUses = options.maxUses !== undefined ? Number(options.maxUses) : 1;
  const maxUses = Number.isFinite(rawMaxUses) && rawMaxUses >= 0 ? Math.min(Math.round(rawMaxUses), 25) : 1;

  const code = makeInviteCode(10);
  const expiresAtDate = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
  const expiresAt = Timestamp.fromDate(expiresAtDate);

  try {
    await withTimeout(
      setDoc(doc(db, 'careInvites', code), {
        inviteCode: code,
        ownerId,
        patientId: ownerId,
        ownerName: ownerName || 'Medi Reminder User',
        patientName: ownerName || 'Medi Reminder User',
        ownerEmail: ownerEmail || auth?.currentUser?.email || '',
        ownerPhoto: options.ownerPhoto || '',
        ownerTag,
        active: true,
        maxUses,
        usesCount: 0,
        expiresInHours,
        createdAt: serverTimestamp(),
        expiresAt,
      }),
      15000,
      'Creating your invite code timed out. Please check your connection and try again.'
    );
  } catch (error) {
    if (error?.code === 'permission-denied') {
      throw new Error(
        'Permission denied while generating invite code. Please ensure your email is verified and the latest firestore.rules are published in Firebase Console.'
      );
    }
    throw new Error(getFriendlyAuthError(error, 'Could not generate invite code.'));
  }

  return {
    inviteCode: code,
    expiresAt: expiresAtDate,
    expiresInHours,
    maxUses,
    usesCount: 0,
    active: true,
  };
}

export function classifyInviteStatus(invite, nowMs = Date.now()) {
  if (!invite) return 'expired';
  const expMs =
    typeof invite.expiresAt?.toMillis === 'function'
      ? invite.expiresAt.toMillis()
      : invite.expiresAt instanceof Date
        ? invite.expiresAt.getTime()
        : 0;
  if (expMs > 0 && expMs < nowMs) return 'expired';
  const maxUses = Number(invite.maxUses || 0);
  const usesCount = Number(invite.usesCount || 0);
  if (maxUses > 0 && usesCount >= maxUses) return 'used';
  if (invite.active === false) return 'revoked';
  return 'active';
}

export async function getAllCareInvites(ownerId) {
  const q = query(collection(db, 'careInvites'), where('patientId', '==', ownerId));
  const snap = await withTimeout(getDocs(q), 12000);
  const nowMs = Date.now();
  return snap.docs
    .map((d) => {
      const data = d.data();
      return { ...data, computedStatus: classifyInviteStatus(data, nowMs) };
    })
    .sort((a, b) => {
      const aMs = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : 0;
      const bMs = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : 0;
      return bMs - aMs;
    });
}

export async function getActiveCareInvites(ownerId) {
  const all = await getAllCareInvites(ownerId);
  return all.filter((inv) => inv.computedStatus === 'active');
}

export async function deactivateCareInvite(inviteCode) {
  await withTimeout(
    updateDoc(doc(db, 'careInvites', inviteCode), {
      active: false,
      updatedAt: serverTimestamp(),
    }),
    10000
  );
}

export async function deleteUserRecordsClient(uid) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', uid));
  batch.delete(doc(db, 'userSettings', uid));
  batch.delete(doc(db, 'privacySettings', uid));

  const [ownedAccess, grantedAccess, invites, emergencyContacts] = await Promise.all([
    getDocs(query(collection(db, 'patientAccess'), where('ownerId', '==', uid))).catch(() => ({
      docs: [],
    })),
    getDocs(query(collection(db, 'patientAccess'), where('granteeId', '==', uid))).catch(() => ({
      docs: [],
    })),
    getDocs(query(collection(db, 'careInvites'), where('patientId', '==', uid))).catch(() => ({
      docs: [],
    })),
    getDocs(query(collection(db, 'emergencyContacts'), where('ownerId', '==', uid))).catch(() => ({
      docs: [],
    })),
  ]);

  ownedAccess.docs.forEach((d) => batch.delete(d.ref));
  grantedAccess.docs.forEach((d) => batch.delete(d.ref));
  invites.docs.forEach((d) => batch.delete(d.ref));
  emergencyContacts.docs.forEach((d) => batch.delete(d.ref));

  await batch.commit();

  try {
    const folderRef = ref(storage, `profilePictures/${uid}`);
    const list = await listAll(folderRef);
    await Promise.all(list.items.map((item) => deleteObject(item)));
  } catch {
    // Non-fatal if storage bucket has no user images or isn't initialized yet
  }
}

export { deleteDoc };
