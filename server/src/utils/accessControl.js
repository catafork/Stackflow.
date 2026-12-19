import { adminDb } from '../config/firebaseAdmin.js';

/**
 * Evaluates user-controlled access strictly from ownership or explicit granted permissions
 * in patientAccess/{ownerId}_{actorUid}. Never checks profileTag/role labels.
 */
export async function getAccessRecord(ownerId, actorUid) {
  if (!ownerId || !actorUid || !adminDb) return null;
  const snap = await adminDb.collection('patientAccess').doc(`${ownerId}_${actorUid}`).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}

export async function checkUserPermission(ownerId, actorUid, permissionKey = null) {
  if (!ownerId || !actorUid) {
    return { allowed: false, isOwner: false, access: null };
  }
  if (ownerId === actorUid) {
    return { allowed: true, isOwner: true, access: null };
  }

  const access = await getAccessRecord(ownerId, actorUid);
  if (!access || access.accessStatus !== 'active') {
    return { allowed: false, isOwner: false, access };
  }

  if (!permissionKey) {
    return { allowed: true, isOwner: false, access };
  }

  const keys = Array.isArray(permissionKey) ? permissionKey : [permissionKey];
  const granted = keys.some((k) => Boolean(access.permissions?.[k]));
  return { allowed: granted, isOwner: false, access };
}
