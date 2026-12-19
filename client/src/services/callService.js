import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import {
  DEFAULT_CALL_RING_TIMEOUT_MS,
  generateCallId,
  isCallExpired,
  TERMINAL_CALL_STATUSES,
  toCallMillis,
  VALID_CALL_TYPES,
} from '../utils/callValidation';
import { withTimeout } from '../utils/firestoreHelpers';
import { apiService } from './apiService';

const DEFAULT_FALLBACK_ICE_SERVERS = [
  {
    urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
  },
];

/**
 * Fetches WebRTC STUN + authenticated short-lived TURN credentials from the trusted server.
 * Falls back safely to public STUN servers if the Express API is unreachable locally.
 */
export async function fetchIceServers(firebaseUser) {
  try {
    if (!firebaseUser?.getIdToken) {
      return { iceServers: DEFAULT_FALLBACK_ICE_SERVERS, turnConfigured: false, ttlSeconds: 0 };
    }
    const token = await firebaseUser.getIdToken();
    const res = await withTimeout(apiService.getCallIceServers(token), 6000);
    if (Array.isArray(res?.iceServers) && res.iceServers.length > 0) {
      return {
        iceServers: res.iceServers,
        turnConfigured: Boolean(res.turnConfigured),
        ttlSeconds: Number(res.ttlSeconds || 0),
      };
    }
  } catch {
    // Graceful fallback to STUN-only when backend API isn't running
  }
  return { iceServers: DEFAULT_FALLBACK_ICE_SERVERS, turnConfigured: false, ttlSeconds: 0 };
}

/**
 * Best-effort presence check: verifies if the user already has a non-expired active call.
 */
export async function checkUserBusyInCall(uid) {
  if (!uid) return false;
  try {
    const activeStatuses = ['ringing', 'accepted', 'connecting', 'connected'];
    const [asCaller, asReceiver] = await Promise.all([
      getDocs(
        query(
          collection(db, 'calls'),
          where('callerId', '==', uid),
          where('status', 'in', activeStatuses),
          limit(5)
        )
      ),
      getDocs(
        query(
          collection(db, 'calls'),
          where('receiverId', '==', uid),
          where('status', 'in', activeStatuses),
          limit(5)
        )
      ),
    ]);

    const nowMs = Date.now();
    const docs = [...asCaller.docs, ...asReceiver.docs];
    return docs.some((d) => {
      const data = d.data();
      if (TERMINAL_CALL_STATUSES.has(data.status)) return false;
      if (isCallExpired(data, nowMs)) return false;
      // Ignore stale calls older than 2 hours that were abandoned without clean disconnect
      const createdMs = toCallMillis(data.createdAt) || Number(data.createdAtMs || 0);
      if (createdMs && nowMs - createdMs > 2 * 60 * 60 * 1000) return false;
      return true;
    });
  } catch {
    return false;
  }
}

/**
 * Creates a call invitation document in `calls/{callId}` containing the WebRTC SDP offer.
 * Firestore Security Rules verify accepted connection + `sendMessages` permission independently.
 */
export async function createCallInvite({
  callId = generateCallId(),
  callerId,
  callerName,
  callerPhoto = '',
  receiverId,
  receiverName,
  receiverPhoto = '',
  callType = 'voice',
  offer,
  ringTimeoutMs = DEFAULT_CALL_RING_TIMEOUT_MS,
}) {
  if (!callerId || !receiverId || callerId === receiverId) {
    throw new Error('A valid connected recipient is required to place a call.');
  }
  if (!VALID_CALL_TYPES.has(callType)) {
    throw new Error('Call type must be voice or video.');
  }
  if (!offer?.sdp || !offer?.type) {
    throw new Error('A valid WebRTC offer is required to initiate a call.');
  }

  const nowMs = Date.now();
  const expiresAtMs = nowMs + ringTimeoutMs;

  const payload = {
    callId,
    callerId,
    callerName: String(callerName || 'Connected User').slice(0, 120),
    callerPhoto: String(callerPhoto || '').slice(0, 500),
    receiverId,
    receiverName: String(receiverName || 'Connected User').slice(0, 120),
    receiverPhoto: String(receiverPhoto || '').slice(0, 500),
    callType,
    status: 'ringing',
    offer: {
      type: offer.type,
      sdp: offer.sdp,
    },
    answer: null,
    createdAt: serverTimestamp(),
    createdAtMs: nowMs,
    acceptedAt: null,
    connectedAt: null,
    endedAt: null,
    endedBy: null,
    rejectionReason: '',
    durationSeconds: 0,
    expiresAt: Timestamp.fromMillis(expiresAtMs),
    expiresAtMs,
    hiddenFor: {},
    updatedAt: serverTimestamp(),
  };

  try {
    await withTimeout(
      setDoc(doc(db, 'calls', callId), payload),
      12000,
      'Creating call invitation timed out. Check your internet connection.'
    );
  } catch (err) {
    if (err?.code === 'permission-denied') {
      throw new Error(
        'Calling is not permitted for this connection. Confirm both users are connected with Private Messaging enabled and the latest firestore.rules are published.'
      );
    }
    throw err;
  }

  return { id: callId, ...payload };
}

/**
 * Triggers server-side FCM incoming-call push notification (best-effort; Firestore realtime
 * signaling already delivers incoming calls immediately when the app is open).
 */
export async function notifyIncomingCallPush(firebaseUser, { callId, receiverId, callType }) {
  if (!firebaseUser?.getIdToken || !callId || !receiverId) return;
  try {
    const token = await firebaseUser.getIdToken();
    await apiService.notifyIncomingCall(token, { callId, receiverId, callType });
  } catch {
    // Non-fatal: Firestore listener & optional Cloud Function handle delivery too
  }
}

/**
 * Subscribes to active ringing incoming calls for the logged-in user.
 */
export function subscribeToIncomingCalls(userId, onCalls, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'calls'),
    where('receiverId', '==', userId),
    where('status', '==', 'ringing'),
    limit(10)
  );

  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      const calls = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((c) => !isCallExpired(c, nowMs))
        .sort(
          (a, b) =>
            (toCallMillis(b.createdAt) || b.createdAtMs || 0) -
            (toCallMillis(a.createdAt) || a.createdAtMs || 0)
        );
      onCalls(calls);
    },
    (err) => onError?.(err)
  );
}

/**
 * Subscribes to a single call document for live SDP answer and state transitions.
 */
export function subscribeToCallDoc(callId, onData, onError) {
  if (!callId) return () => {};
  return onSnapshot(
    doc(db, 'calls', callId),
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    (err) => onError?.(err)
  );
}

/**
 * Stores a single WebRTC ICE candidate in `calls/{callId}/{offerCandidates|answerCandidates}`.
 */
export async function addIceCandidateDoc(callId, subcollectionName, candidate) {
  if (!callId || !candidate) return;
  const serialized =
    typeof candidate.toJSON === 'function' ? candidate.toJSON() : { ...candidate };
  if (!serialized?.candidate) return;
  await addDoc(collection(db, 'calls', callId, subcollectionName), {
    candidate: serialized.candidate,
    sdpMid: serialized.sdpMid ?? null,
    sdpMLineIndex: serialized.sdpMLineIndex ?? null,
    usernameFragment: serialized.usernameFragment ?? null,
    createdAt: serverTimestamp(),
  });
}

/**
 * Listens for newly added remote ICE candidates.
 */
export function subscribeToIceCandidates(callId, subcollectionName, onCandidate, onError) {
  if (!callId) return () => {};
  const seen = new Set();
  return onSnapshot(
    collection(db, 'calls', callId, subcollectionName),
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type === 'added' && !seen.has(change.doc.id)) {
          seen.add(change.doc.id);
          const data = change.doc.data();
          if (data?.candidate) {
            onCandidate({
              candidate: data.candidate,
              sdpMid: data.sdpMid ?? null,
              sdpMLineIndex: data.sdpMLineIndex ?? null,
              usernameFragment: data.usernameFragment ?? undefined,
            });
          }
        }
      });
    },
    (err) => onError?.(err)
  );
}

/**
 * Saves receiver's SDP answer and marks the call as `accepted`.
 */
export async function answerCallInvite(callId, answer) {
  if (!callId || !answer?.sdp || !answer?.type) {
    throw new Error('A valid WebRTC answer is required.');
  }
  await withTimeout(
    updateDoc(doc(db, 'calls', callId), {
      answer: {
        type: answer.type,
        sdp: answer.sdp,
      },
      status: 'accepted',
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    10000
  );
}

/**
 * Updates call status and lifecycle timestamps safely.
 */
export async function updateCallStatus(callId, patch = {}) {
  if (!callId) return;
  const updatePayload = {
    ...patch,
    updatedAt: serverTimestamp(),
  };
  if (patch.status === 'connected' && !patch.connectedAt) {
    updatePayload.connectedAt = serverTimestamp();
  }
  if (TERMINAL_CALL_STATUSES.has(patch.status) && !patch.endedAt) {
    updatePayload.endedAt = serverTimestamp();
  }
  try {
    await withTimeout(updateDoc(doc(db, 'calls', callId), updatePayload), 8000);
  } catch {
    // Ignore benign races when peer already terminated the call
  }
}

/**
 * Cleans up temporary SDP blobs & ICE candidate subcollections after a call ends,
 * while preserving clean Call History metadata.
 */
export async function cleanupCallSignaling(callId, firebaseUser = null) {
  if (!callId) return;

  // Prefer server cleanup when Express API is available
  if (firebaseUser?.getIdToken) {
    try {
      const token = await firebaseUser.getIdToken();
      await apiService.cleanupCallSignaling(token, callId);
      return;
    } catch {
      // Fall back to direct authorized Firestore cleanup below
    }
  }

  try {
    const callRef = doc(db, 'calls', callId);
    const [offerSnap, answerSnap] = await Promise.all([
      getDocs(query(collection(db, 'calls', callId, 'offerCandidates'), limit(150))),
      getDocs(query(collection(db, 'calls', callId, 'answerCandidates'), limit(150))),
    ]);

    const batch = writeBatch(db);
    offerSnap.docs.forEach((d) => batch.delete(d.ref));
    answerSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.update(callRef, {
      offer: null,
      answer: null,
      signalingCleanedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch {
    // Best-effort cleanup; scheduled Cloud Function also sweeps expired calls
    try {
      const [offerSnap, answerSnap] = await Promise.all([
        getDocs(query(collection(db, 'calls', callId, 'offerCandidates'), limit(50))),
        getDocs(query(collection(db, 'calls', callId, 'answerCandidates'), limit(50))),
      ]);
      await Promise.all([
        ...offerSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
        ...answerSnap.docs.map((d) => deleteDoc(d.ref).catch(() => {})),
      ]);
    } catch {
      // Ignore
    }
  }
}

/**
 * Fetches a single call doc on demand (e.g. when opened from an FCM notification link).
 */
export async function getCallById(callId) {
  if (!callId) return null;
  const snap = await getDoc(doc(db, 'calls', callId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Real-time Call History listener merging outgoing (`callerId == userId`)
 * and incoming (`receiverId == userId`) calls, excluding entries soft-removed by this user.
 * No call recordings are ever stored.
 */
export function subscribeToCallHistory(userId, onData, onError) {
  if (!userId) return () => {};

  let outgoing = [];
  let incoming = [];

  const emit = () => {
    const byId = new Map();
    for (const c of [...outgoing, ...incoming]) {
      if (c?.hiddenFor?.[userId]) continue;
      byId.set(c.id || c.callId, c);
    }
    const merged = Array.from(byId.values()).sort((a, b) => {
      const aMs = toCallMillis(a.createdAt) || Number(a.createdAtMs || 0);
      const bMs = toCallMillis(b.createdAt) || Number(b.createdAtMs || 0);
      return bMs - aMs;
    });
    onData(merged.slice(0, 60));
  };

  const unsubOut = onSnapshot(
    query(collection(db, 'calls'), where('callerId', '==', userId), limit(50)),
    (snap) => {
      outgoing = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emit();
    },
    (err) => onError?.(err)
  );

  const unsubIn = onSnapshot(
    query(collection(db, 'calls'), where('receiverId', '==', userId), limit(50)),
    (snap) => {
      incoming = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emit();
    },
    (err) => onError?.(err)
  );

  return () => {
    unsubOut();
    unsubIn();
  };
}

/**
 * Soft-removes a call record from the current user's Call History without deleting
 * the other participant's call log.
 */
export async function hideCallFromHistory(callId, userId) {
  if (!callId || !userId) return;
  await updateDoc(doc(db, 'calls', callId), {
    [`hiddenFor.${userId}`]: true,
    updatedAt: serverTimestamp(),
  });
}
