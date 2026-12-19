import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, firebaseProjectId } from '../firebase/firebaseConfig';
import { getFriendlyAuthError } from '../utils/authErrors';
import { withTimeout } from '../utils/firestoreHelpers';
import { toMillis } from '../utils/patientValidation';
import { EMPTY_PERMISSIONS, sanitizePermissions } from '../utils/validation';
import { createNotificationRecord } from './notificationService';

function generateConnectionEventId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `CEV-${Date.now().toString(36).toUpperCase()}-${suffix}`;
}

async function ensureFreshToken() {
  if (!auth?.currentUser) return;
  try {
    const tokenRes = await withTimeout(auth.currentUser.getIdTokenResult(), 4000);
    if (auth.currentUser.emailVerified && !tokenRes.claims?.email_verified) {
      await withTimeout(auth.currentUser.getIdToken(true), 5000);
    }
  } catch {
    // Proceed with current token
  }
}

function parseFirestoreRestValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) {
    const date = new Date(v.timestampValue);
    return { toDate: () => date, toMillis: () => date.getTime() };
  }
  if ('nullValue' in v) return null;
  return undefined;
}

async function fetchInviteViaRest(cleanCode) {
  if (!firebaseProjectId || !auth?.currentUser) return null;
  const idToken = await auth.currentUser.getIdToken();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/(default)/documents/careInvites/${encodeURIComponent(cleanCode)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return { exists: () => false, data: () => null };
    }
    if (res.status === 403) {
      const err = new Error(
        'Permission denied while looking up invite code. Make sure your email is verified and the latest firestore.rules are published.'
      );
      err.code = 'permission-denied';
      throw err;
    }
    if (!res.ok) {
      throw new Error(`Firestore returned HTTP ${res.status} while looking up invite code.`);
    }
    const json = await res.json();
    const fields = json.fields || {};
    const parsed = {};
    for (const [k, v] of Object.entries(fields)) {
      parsed[k] = parseFirestoreRestValue(v);
    }
    return { exists: () => true, data: () => parsed };
  } finally {
    clearTimeout(timer);
  }
}

function sortByRecent(list) {
  return [...list].sort(
    (a, b) =>
      Math.max(toMillis(b.updatedAt), toMillis(b.requestedAt)) -
      Math.max(toMillis(a.updatedAt), toMillis(a.requestedAt))
  );
}

/**
 * Any verified user submits an invite code to request a connection with another user.
 * Enforces expiration, usage limits (`maxUses`), duplicate prevention, least-privilege
 * initial `EMPTY_PERMISSIONS`, immutable `connectionEvents`, and real-time owner notification.
 */
export async function requestConnectionWithInviteCode({
  inviteCode,
  requesterUid,
  requesterProfile,
  relationship = 'Care Connection',
}) {
  const cleanCode = (inviteCode || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleanCode) {
    throw new Error('Please enter an invite code.');
  }

  await ensureFreshToken();

  let inviteSnap;
  try {
    inviteSnap = await withTimeout(
      getDoc(doc(db, 'careInvites', cleanCode)),
      10000,
      'Looking up invite code timed out.'
    );
  } catch (error) {
    if (error?.code === 'firestore/timeout' || error?.code === 'unavailable') {
      try {
        inviteSnap = await fetchInviteViaRest(cleanCode);
      } catch (restError) {
        throw new Error(
          getFriendlyAuthError(
            restError,
            'Looking up invite code timed out. Please check your internet connection and try again.'
          )
        );
      }
    } else {
      throw new Error(
        getFriendlyAuthError(
          error,
          'Could not look up that invite code. Please verify your email and Firestore rules.'
        )
      );
    }
  }

  if (!inviteSnap || !inviteSnap.exists()) {
    throw new Error('Invite code not found. Double-check the code and try again.');
  }

  const invite = inviteSnap.data();
  if (!invite.active) {
    throw new Error('This invite code has been deactivated or already used.');
  }
  if (invite.expiresAt && invite.expiresAt.toDate() < new Date()) {
    throw new Error('This invite code has expired. Ask the user to generate a new one.');
  }
  const maxUses = Number(invite.maxUses || 0);
  const usesCount = Number(invite.usesCount || 0);
  if (maxUses > 0 && usesCount >= maxUses) {
    throw new Error('This invite code has reached its usage limit. Ask the user for a new code.');
  }

  const ownerId = invite.ownerId || invite.patientId;
  if (!ownerId || ownerId === requesterUid) {
    throw new Error('You cannot connect your account to itself.');
  }

  const accessId = `${ownerId}_${requesterUid}`;
  const accessRef = doc(db, 'patientAccess', accessId);

  const existingSnap = await withTimeout(getDoc(accessRef), 4000).catch(() => null);
  if (existingSnap?.exists()) {
    const existing = existingSnap.data();
    if (existing.accessStatus === 'active') {
      throw new Error(
        `You are already connected with ${existing.ownerName || invite.ownerName || 'this user'}.`
      );
    }
    if (existing.accessStatus === 'pending') {
      throw new Error(
        `A connection request to ${existing.ownerName || invite.ownerName || 'this user'} is already awaiting approval.`
      );
    }
  }

  const granteeName =
    requesterProfile?.fullName || auth?.currentUser?.displayName || 'Medi Reminder User';
  const payload = {
    accessId,
    ownerId,
    patientId: ownerId,
    patientUserId: ownerId,
    ownerName: invite.ownerName || invite.patientName || 'Medi Reminder User',
    ownerEmail: invite.ownerEmail || '',
    ownerPhoto: invite.ownerPhoto || '',
    ownerTag: invite.ownerTag || 'patient',
    granteeId: requesterUid,
    familyMemberId: requesterUid,
    granteeName,
    granteeEmail: requesterProfile?.email || auth?.currentUser?.email || '',
    granteePhoto: requesterProfile?.profileImage || '',
    granteeTag: requesterProfile?.profileTag || requesterProfile?.role || 'patient',
    relationship: relationship.trim() || 'Care Connection',
    inviteCode: cleanCode,
    accessStatus: 'pending',
    permissions: { ...EMPTY_PERMISSIONS },
    requestedAt: serverTimestamp(),
    grantedAt: null,
    grantedBy: null,
    revokedAt: null,
    updatedAt: serverTimestamp(),
  };

  const eventId = generateConnectionEventId();
  const batch = writeBatch(db);
  batch.set(accessRef, payload);
  batch.set(doc(db, 'connectionEvents', eventId), {
    eventId,
    accessId,
    ownerId,
    granteeId: requesterUid,
    actorId: requesterUid,
    eventType: 'request_sent',
    metadata: { relationship: payload.relationship, inviteCode: cleanCode },
    timestamp: serverTimestamp(),
  });

  try {
    await withTimeout(
      batch.commit(),
      18000,
      'Sending connection request timed out. Please check your connection and try again.'
    );
  } catch (error) {
    if (error?.code === 'permission-denied') {
      throw new Error(
        'Permission denied while sending connection request. Please confirm the latest firestore.rules are published in Firebase Console.'
      );
    }
    throw error;
  }

  // Increment invite usage counter best-effort (and deactivate when cap reached)
  const nextUses = usesCount + 1;
  updateDoc(doc(db, 'careInvites', cleanCode), {
    usesCount: nextUses,
    active: maxUses > 0 && nextUses >= maxUses ? false : true,
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  // Notify owner in real time
  createNotificationRecord({
    recipientId: ownerId,
    actorId: requesterUid,
    title: 'New Connection Request',
    message: `${granteeName} (${payload.relationship}) requested to connect using your invite code.`,
    category: 'connection',
    eventType: 'connection_request',
    actionUrl: '/connections',
    entityRef: { type: 'connection', id: accessId, ownerId },
    dedupeKey: `conn_req_${accessId}_${Math.floor(Date.now() / 60000)}`,
  }).catch(() => {});

  return {
    accessId,
    ownerName: payload.ownerName,
    message: `Connection request sent to ${payload.ownerName}. They can approve it and choose your permissions.`,
  };
}

export function subscribeToIncomingConnections(ownerId, onData, onError) {
  if (!ownerId) return () => {};
  const q = query(collection(db, 'patientAccess'), where('ownerId', '==', ownerId));
  return onSnapshot(
    q,
    (snap) => {
      onData(sortByRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
    },
    (err) => onError?.(err)
  );
}

export function subscribeToOutgoingConnections(granteeId, onData, onError) {
  if (!granteeId) return () => {};
  const q = query(collection(db, 'patientAccess'), where('granteeId', '==', granteeId));
  return onSnapshot(
    q,
    (snap) => {
      onData(sortByRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
    },
    (err) => onError?.(err)
  );
}

export function subscribeToConnectionRecord(ownerId, granteeId, onData, onError) {
  if (!ownerId || !granteeId) return () => {};
  const accessRef = doc(db, 'patientAccess', `${ownerId}_${granteeId}`);
  return onSnapshot(
    accessRef,
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    (err) => onError?.(err)
  );
}

export async function getIncomingConnections(ownerId) {
  if (!ownerId) return [];
  const snap = await withTimeout(
    getDocs(query(collection(db, 'patientAccess'), where('ownerId', '==', ownerId))),
    12000
  );
  return sortByRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

export async function getOutgoingConnections(granteeId) {
  if (!granteeId) return [];
  const snap = await withTimeout(
    getDocs(query(collection(db, 'patientAccess'), where('granteeId', '==', granteeId))),
    12000
  );
  return sortByRecent(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
}

export async function getConnectionRecord(ownerId, granteeId) {
  if (!ownerId || !granteeId) return null;
  const snap = await withTimeout(
    getDoc(doc(db, 'patientAccess', `${ownerId}_${granteeId}`)),
    10000
  );
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Fetches latest authorized reminder activity for a connected user card (when permitted).
 */
export async function fetchLatestAuthorizedActivity(ownerId) {
  if (!ownerId) return null;
  try {
    const snap = await withTimeout(
      getDocs(query(collection(db, 'reminderEvents'), where('userId', '==', ownerId), limit(15))),
      6000
    );
    if (snap.empty) return null;
    const sorted = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp));
    return sorted[0] || null;
  } catch {
    return null;
  }
}

/**
 * Owner approves a pending request with explicit user-chosen permissions.
 */
export async function approveConnectionRequest(accessId, ownerId, permissions, connMeta = null) {
  const cleanPerms = sanitizePermissions(permissions);
  const granteeId = connMeta?.granteeId || connMeta?.familyMemberId || accessId.split('_')[1];
  const eventId = generateConnectionEventId();

  const batch = writeBatch(db);
  batch.update(doc(db, 'patientAccess', accessId), {
    accessStatus: 'active',
    permissions: cleanPerms,
    grantedBy: ownerId,
    grantedAt: serverTimestamp(),
    revokedAt: null,
    updatedAt: serverTimestamp(),
  });
  if (granteeId) {
    batch.set(doc(db, 'connectionEvents', eventId), {
      eventId,
      accessId,
      ownerId,
      granteeId,
      actorId: ownerId,
      eventType: 'accepted',
      metadata: { grantedCount: Object.values(cleanPerms).filter(Boolean).length },
      timestamp: serverTimestamp(),
    });
  }

  await withTimeout(batch.commit(), 12000, 'Approving connection timed out.');

  if (granteeId) {
    const ownerName = connMeta?.ownerName || auth?.currentUser?.displayName || 'A user';
    createNotificationRecord({
      recipientId: granteeId,
      actorId: ownerId,
      title: 'Connection Request Accepted',
      message: `${ownerName} accepted your connection request and configured your access permissions.`,
      category: 'connection',
      eventType: 'connection_accepted',
      actionUrl: `/connected/${ownerId}`,
      entityRef: { type: 'connection', id: accessId, ownerId },
      dedupeKey: `conn_acc_${accessId}_${Math.floor(Date.now() / 60000)}`,
    }).catch(() => {});
  }

  return cleanPerms;
}

/**
 * Owner modifies granted permissions at any time, logging the event and notifying the connected user.
 */
export async function updateConnectionPermissions(accessId, permissions, connMeta = null) {
  await ensureFreshToken();
  const cleanPerms = sanitizePermissions(permissions);
  const ownerId = connMeta?.ownerId || auth?.currentUser?.uid;
  const granteeId = connMeta?.granteeId || connMeta?.familyMemberId || accessId.split('_')[1];
  const eventId = generateConnectionEventId();

  await withTimeout(
    updateDoc(doc(db, 'patientAccess', accessId), {
      accessStatus: 'active',
      permissions: cleanPerms,
      revokedAt: null,
      updatedAt: serverTimestamp(),
    }),
    12000,
    'Updating permissions timed out.'
  );

  if (ownerId && granteeId) {
    setDoc(doc(db, 'connectionEvents', eventId), {
      eventId,
      accessId,
      ownerId,
      granteeId,
      actorId: ownerId,
      eventType: 'permissions_updated',
      metadata: { grantedCount: Object.values(cleanPerms).filter(Boolean).length },
      timestamp: serverTimestamp(),
    }).catch(() => {});

    const ownerName = connMeta?.ownerName || auth?.currentUser?.displayName || 'A connected user';
    createNotificationRecord({
      recipientId: granteeId,
      actorId: ownerId,
      title: 'Permissions Updated',
      message: `${ownerName} updated your access permissions.`,
      category: 'connection',
      eventType: 'permission_updated',
      actionUrl: `/connected/${ownerId}`,
      entityRef: { type: 'connection', id: accessId, ownerId },
      dedupeKey: `perm_upd_${accessId}_${Math.floor(Date.now() / 15000)}`,
    }).catch(() => {});
  }

  return cleanPerms;
}

/**
 * Owner rejects a request or revokes an active connection (immediately clearing all permissions).
 */
export async function revokeOrDeclineConnection(accessId, status = 'revoked', connMeta = null) {
  const nextStatus = status === 'declined' ? 'declined' : 'revoked';
  const ownerId = connMeta?.ownerId || auth?.currentUser?.uid;
  const granteeId = connMeta?.granteeId || connMeta?.familyMemberId || accessId.split('_')[1];
  const eventId = generateConnectionEventId();

  const batch = writeBatch(db);
  batch.update(doc(db, 'patientAccess', accessId), {
    accessStatus: nextStatus,
    permissions: { ...EMPTY_PERMISSIONS },
    revokedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (ownerId && granteeId) {
    batch.set(doc(db, 'connectionEvents', eventId), {
      eventId,
      accessId,
      ownerId,
      granteeId,
      actorId: ownerId,
      eventType: nextStatus === 'declined' ? 'rejected' : 'revoked',
      metadata: {},
      timestamp: serverTimestamp(),
    });
  }

  await withTimeout(batch.commit(), 12000, 'Updating connection status timed out.');

  if (ownerId && granteeId) {
    const ownerName = connMeta?.ownerName || auth?.currentUser?.displayName || 'A user';
    createNotificationRecord({
      recipientId: granteeId,
      actorId: ownerId,
      title: nextStatus === 'declined' ? 'Connection Request Declined' : 'Access Revoked',
      message:
        nextStatus === 'declined'
          ? `${ownerName} declined your connection request.`
          : `${ownerName} revoked your access to their Medi Reminder profile.`,
      category: 'connection',
      eventType: nextStatus === 'declined' ? 'connection_rejected' : 'connection_revoked',
      actionUrl: '/connections',
      entityRef: { type: 'connection', id: accessId, ownerId },
      dedupeKey: `conn_${nextStatus}_${accessId}_${Math.floor(Date.now() / 60000)}`,
    }).catch(() => {});
  }
}

/**
 * Connected user cancels their own pending request OR leaves/removes an active connection.
 */
export async function leaveConnectionAsGrantee(accessId, connMeta = null, nextStatus = 'revoked') {
  const cleanStatus = nextStatus === 'cancelled' ? 'cancelled' : 'revoked';
  const ownerId = connMeta?.ownerId || accessId.split('_')[0];
  const granteeId = connMeta?.granteeId || auth?.currentUser?.uid;
  const eventId = generateConnectionEventId();

  const batch = writeBatch(db);
  batch.update(doc(db, 'patientAccess', accessId), {
    accessStatus: cleanStatus,
    revokedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (ownerId && granteeId) {
    batch.set(doc(db, 'connectionEvents', eventId), {
      eventId,
      accessId,
      ownerId,
      granteeId,
      actorId: granteeId,
      eventType: cleanStatus === 'cancelled' ? 'cancelled' : 'removed',
      metadata: {},
      timestamp: serverTimestamp(),
    });
  }

  await withTimeout(batch.commit(), 12000, 'Removing connection timed out.');

  if (ownerId && granteeId && cleanStatus === 'revoked') {
    const granteeName = connMeta?.granteeName || auth?.currentUser?.displayName || 'A connected user';
    createNotificationRecord({
      recipientId: ownerId,
      actorId: granteeId,
      title: 'Connection Removed',
      message: `${granteeName} removed their connection to your profile.`,
      category: 'connection',
      eventType: 'connection_removed',
      actionUrl: '/connections',
      entityRef: { type: 'connection', id: accessId, ownerId },
      dedupeKey: `conn_rem_${accessId}_${Math.floor(Date.now() / 60000)}`,
    }).catch(() => {});
  }
}

/**
 * Allows ANY connected family member to independently grant/update permissions
 * for their OWN account (`patientAccess/{ownerUid}_{targetPerson.uid}`).
 * Example: When Ram connects with Shyam, Ram controls `Ram_Shyam` ("Permissions you grant to Shyam")
 * AND Shyam independently controls `Shyam_Ram` ("Permissions you grant to Ram").
 */
export async function upsertOwnerPermissionsForConnectedUser({
  ownerUid,
  ownerProfile,
  targetPerson,
  permissions,
}) {
  if (!ownerUid || !targetPerson?.uid || ownerUid === targetPerson.uid) {
    throw new Error('Invalid family connection reference.');
  }

  await ensureFreshToken();
  const cleanPerms = sanitizePermissions(permissions);
  const accessId = `${ownerUid}_${targetPerson.uid}`;
  const eventId = generateConnectionEventId();

  // Direct merge write works seamlessly whether `patientAccess/{owner}_{grantee}`
  // already exists (update) or is being created for the first time (create),
  // without requiring an extra `getDoc` read or blocking on audit-log writes.
  await withTimeout(
    setDoc(
      doc(db, 'patientAccess', accessId),
      {
        accessId,
        ownerId: ownerUid,
        patientId: ownerUid,
        ownerName: ownerProfile?.fullName || auth?.currentUser?.displayName || 'Medi Reminder User',
        ownerEmail: ownerProfile?.email || auth?.currentUser?.email || '',
        ownerPhoto: ownerProfile?.profileImage || '',
        ownerTag: ownerProfile?.profileTag || ownerProfile?.role || 'patient',
        granteeId: targetPerson.uid,
        familyMemberId: targetPerson.uid,
        granteeName: targetPerson.name || 'Family Member',
        granteeEmail: targetPerson.email || '',
        granteePhoto: targetPerson.photo || '',
        granteeTag: targetPerson.tag || 'family_member',
        relationship: targetPerson.relationship || 'Family Member',
        accessStatus: 'active',
        permissions: cleanPerms,
        grantedBy: ownerUid,
        requestedAt: serverTimestamp(),
        grantedAt: serverTimestamp(),
        revokedAt: null,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ),
    12000,
    'Saving permissions timed out.'
  );

  // Record audit event & notification non-blockingly so saving permissions never fails on them
  setDoc(doc(db, 'connectionEvents', eventId), {
    eventId,
    accessId,
    ownerId: ownerUid,
    granteeId: targetPerson.uid,
    actorId: ownerUid,
    eventType: 'permissions_updated',
    metadata: { grantedCount: Object.values(cleanPerms).filter(Boolean).length },
    timestamp: serverTimestamp(),
  }).catch(() => {});

  const ownerName = ownerProfile?.fullName || auth?.currentUser?.displayName || 'A connected user';
  createNotificationRecord({
    recipientId: targetPerson.uid,
    actorId: ownerUid,
    title: 'Permissions Updated',
    message: `${ownerName} updated the permissions granted to you.`,
    category: 'connection',
    eventType: 'permission_updated',
    actionUrl: `/connected/${ownerUid}`,
    entityRef: { type: 'connection', id: accessId, ownerId: ownerUid },
    dedupeKey: `perm_upd_${accessId}_${Math.floor(Date.now() / 15000)}`,
  }).catch(() => {});

  return { accessId, permissions: cleanPerms };
}
