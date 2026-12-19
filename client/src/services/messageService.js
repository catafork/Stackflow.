import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import {
  buildConversationId,
  generateMessageId,
  getSortedParticipantIds,
  MESSAGE_PAGE_SIZE,
  validateMessagePayload,
} from '../utils/messageValidation';
import { createNotificationRecord } from './notificationService';

// Lightweight client-side burst rate limiter (defense-in-depth alongside server rate limiting)
const SEND_WINDOW_MS = 30 * 1000;
const MAX_SENDS_PER_WINDOW = 15;
const recentSendTimestamps = [];

function enforceClientRateLimit() {
  const now = Date.now();
  while (recentSendTimestamps.length > 0 && now - recentSendTimestamps[0] > SEND_WINDOW_MS) {
    recentSendTimestamps.shift();
  }
  if (recentSendTimestamps.length >= MAX_SENDS_PER_WINDOW) {
    throw new Error('You are sending messages too quickly. Please wait a few seconds and try again.');
  }
  recentSendTimestamps.push(now);
}

function buildParticipantMeta(profile = {}, fallbackName = 'Medi Reminder User') {
  return {
    name: String(profile?.fullName || profile?.name || fallbackName).slice(0, 120),
    photo: String(profile?.profileImage || profile?.photo || '').slice(0, 500),
    profileTag: String(profile?.profileTag || profile?.role || 'patient').slice(0, 30),
  };
}

/**
 * Real-time listener on a single canonical 1-to-1 conversation document.
 */
export function subscribeToConversationDoc(conversationId, onData, onError) {
  if (!conversationId) return () => {};
  return onSnapshot(
    doc(db, 'conversations', conversationId),
    (snap) => {
      onData(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    (err) => onError?.(err)
  );
}

/**
 * Real-time listener for the most recent `pageSize` messages in a conversation.
 * Avoids loading entire conversation history at once; older pages load lazily via `fetchOlderMessages`.
 */
export function subscribeToLatestMessages(
  conversationId,
  pageSize = MESSAGE_PAGE_SIZE,
  onData,
  onError
) {
  if (!conversationId) return () => {};
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  );

  return onSnapshot(
    q,
    (snap) => {
      const docsDesc = snap.docs;
      const oldestDoc = docsDesc.length > 0 ? docsDesc[docsDesc.length - 1] : null;
      const messagesAsc = docsDesc
        .map((d) => ({ id: d.id, ...d.data(), _hasPendingWrites: d.metadata?.hasPendingWrites }))
        .reverse();
      onData({
        messages: messagesAsc,
        oldestDoc,
        hasMore: docsDesc.length >= pageSize,
      });
    },
    (err) => onError?.(err)
  );
}

/**
 * Cursor-based pagination for loading earlier messages in a conversation.
 */
export async function fetchOlderMessages(
  conversationId,
  cursorDoc,
  pageSize = MESSAGE_PAGE_SIZE
) {
  if (!conversationId || !cursorDoc) {
    return { messages: [], oldestDoc: null, hasMore: false };
  }
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    startAfter(cursorDoc),
    limit(pageSize)
  );
  const snap = await withTimeout(getDocs(q), 12000, 'Loading earlier messages timed out.');
  const docsDesc = snap.docs;
  const oldestDoc = docsDesc.length > 0 ? docsDesc[docsDesc.length - 1] : null;
  const messagesAsc = docsDesc.map((d) => ({ id: d.id, ...d.data() })).reverse();

  return {
    messages: messagesAsc,
    oldestDoc,
    hasMore: docsDesc.length >= pageSize,
  };
}

/**
 * Sends a 1-to-1 message with deterministic message ID (prevents duplicates on retries),
 * updates conversation metadata & unread counter atomically, and triggers an idempotent
 * notification in Category 8 (`notifications` collection).
 */
export async function sendConversationMessage({
  currentUid,
  currentProfile,
  peerUid,
  peerProfile,
  text,
  messageType = 'text',
  medicineContext = null,
  location = null,
  existingMessageId = null,
}) {
  if (!currentUid || !peerUid || currentUid === peerUid) {
    throw new Error('A valid connected recipient is required.');
  }

  const check = validateMessagePayload({ text, messageType, medicineContext, location });
  if (!check.valid) {
    throw new Error(check.error);
  }

  enforceClientRateLimit();

  const conversationId = buildConversationId(currentUid, peerUid);
  const participantIds = getSortedParticipantIds(currentUid, peerUid);
  const messageId = existingMessageId || generateMessageId();
  const senderMeta = buildParticipantMeta(currentProfile);
  const peerMeta = buildParticipantMeta(peerProfile);

  const convRef = doc(db, 'conversations', conversationId);
  const msgRef = doc(db, 'conversations', conversationId, 'messages', messageId);

  const existingConv = await withTimeout(getDoc(convRef), 8000).catch(() => null);
  const convExists = Boolean(existingConv?.exists?.());

  const messagePayload = {
    messageId,
    conversationId,
    senderId: currentUid,
    senderName: senderMeta.name,
    recipientId: peerUid,
    text: check.value.text,
    messageType: check.value.messageType,
    medicineContext: check.value.medicineContext,
    location: check.value.location || null,
    read: false,
    readAt: null,
    readBy: null,
    status: 'sent',
    createdAt: serverTimestamp(),
    clientCreatedAtMs: Date.now(),
  };

  const previewText =
    check.value.messageType === 'location'
      ? 'Shared a Google Maps location'
      : check.value.text.slice(0, 160);
  const batch = writeBatch(db);
  batch.set(msgRef, messagePayload);

  if (!convExists) {
    batch.set(convRef, {
      conversationId,
      participantIds,
      participants: {
        [currentUid]: senderMeta,
        [peerUid]: peerMeta,
      },
      lastMessageId: messageId,
      lastMessageText: previewText,
      lastMessageType: check.value.messageType,
      lastMessageSenderId: currentUid,
      lastMessageAt: serverTimestamp(),
      unreadCounts: {
        [currentUid]: 0,
        [peerUid]: 1,
      },
      lastReadAt: {
        [currentUid]: serverTimestamp(),
        [peerUid]: null,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(convRef, {
      [`participants.${currentUid}`]: senderMeta,
      [`participants.${peerUid}`]: peerMeta,
      lastMessageId: messageId,
      lastMessageText: previewText,
      lastMessageType: check.value.messageType,
      lastMessageSenderId: currentUid,
      lastMessageAt: serverTimestamp(),
      [`unreadCounts.${peerUid}`]: increment(1),
      [`unreadCounts.${currentUid}`]: 0,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await withTimeout(
      batch.commit(),
      14000,
      'Sending message timed out. Check your internet connection and retry.'
    );
  } catch (err) {
    if (err?.code === 'permission-denied') {
      throw new Error(
        'Messaging access is not active for this connection. Confirm both users are connected with "Send messages" enabled and the latest firestore.rules are published.'
      );
    }
    throw err;
  }

  // Trigger centralized Category 8 notification with deterministic dedupeKey matching Cloud Function
  const notifTitle =
    check.value.messageType === 'location'
      ? `Location Shared by ${senderMeta.name}`
      : check.value.messageType === 'medicine_reminder'
        ? `Medicine Reminder Message from ${senderMeta.name}`
        : check.value.messageType === 'missed_reminder'
          ? `Missed Dose Check-in from ${senderMeta.name}`
          : `New Message from ${senderMeta.name}`;

  createNotificationRecord({
    recipientId: peerUid,
    actorId: currentUid,
    title: notifTitle,
    message:
      check.value.messageType === 'location'
        ? `${senderMeta.name} shared a location with you. Open Messages to view.`
        : `${senderMeta.name} sent you a private care message. Open Messages to read.`,
    category: 'message',
    eventType: 'new_message',
    actionUrl: `/messages?user=${currentUid}`,
    entityRef: { type: 'message', id: messageId, conversationId, senderId: currentUid },
    dedupeKey: `msg_${messageId}`,
  }).catch(() => {});

  return {
    ...messagePayload,
    id: messageId,
    createdAt: new Date(),
  };
}

/**
 * Marks unread incoming messages as read (read receipts) and resets recipient's unread counter.
 */
export async function markConversationAsRead({
  conversationId,
  currentUid,
  unreadMessages = [],
  conversationExists = false,
}) {
  if (!conversationId || !currentUid) return 0;

  const toMark = unreadMessages.filter(
    (m) => m.senderId !== currentUid && m.recipientId === currentUid && !m.read
  );
  if (toMark.length === 0 && !conversationExists) return 0;

  const batch = writeBatch(db);
  for (const m of toMark.slice(0, 100)) {
    const id = m.id || m.messageId;
    batch.update(doc(db, 'conversations', conversationId, 'messages', id), {
      read: true,
      readAt: serverTimestamp(),
      readBy: currentUid,
      status: 'read',
    });
  }

  if (conversationExists) {
    batch.update(doc(db, 'conversations', conversationId), {
      [`unreadCounts.${currentUid}`]: 0,
      [`lastReadAt.${currentUid}`]: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await withTimeout(batch.commit(), 10000);
    return toMark.length;
  } catch {
    return 0;
  }
}

// ============================================================================
// Lightweight Presence (Honest Online / Last Seen)
// ============================================================================

export async function updateUserPresence(userId, online = true) {
  if (!userId) return;
  try {
    await withTimeout(
      setDoc(
        doc(db, 'userPresence', userId),
        {
          userId,
          online: Boolean(online),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ),
      6000
    );
  } catch {
    // Non-fatal: presence is best-effort
  }
}

export function subscribeToUserPresence(peerUid, onData) {
  if (!peerUid) return () => {};
  return onSnapshot(
    doc(db, 'userPresence', peerUid),
    (snap) => {
      onData(snap.exists() ? snap.data() : null);
    },
    () => {
      onData(null);
    }
  );
}
