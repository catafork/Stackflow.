import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { dispatchNotification } from '../services/notificationDispatcher.js';
import {
  buildConversationId,
  generateServerMessageId,
  getSortedParticipantIds,
  validateMessagePayload,
} from '../utils/messageValidation.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const messageReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many messaging requests. Please try again shortly.',
    code: 'MESSAGE_READ_RATE_LIMITED',
  },
});

const messageSendLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'You are sending messages too quickly. Please wait a minute before sending more.',
    code: 'MESSAGE_SEND_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail, messageReadLimiter);

function ensureAdminSdk(res) {
  if (!hasAdminCredentials || !adminDb) {
    res.status(503).json({
      error: 'Server Admin SDK credentials are not configured.',
      code: 'ADMIN_SDK_UNCONFIGURED',
    });
    return false;
  }
  return true;
}

/**
 * Verifies live accepted connection AND explicit `sendMessages` permission on Firestore.
 * Never checks Patient / Family Member / Pharmacist profile tags.
 */
async function verifyMessagingAccess(uidA, uidB) {
  if (!uidA || !uidB || uidA === uidB) return { allowed: false, connection: null };

  const [abSnap, baSnap] = await Promise.all([
    adminDb.collection('patientAccess').doc(`${uidA}_${uidB}`).get(),
    adminDb.collection('patientAccess').doc(`${uidB}_${uidA}`).get(),
  ]);

  const candidates = [
    abSnap.exists ? abSnap.data() : null,
    baSnap.exists ? baSnap.data() : null,
  ].filter(Boolean);

  const authorized = candidates.find(
    (c) => c.accessStatus === 'active' && Boolean(c.permissions?.sendMessages)
  );
  return { allowed: Boolean(authorized), connection: authorized || null };
}

/**
 * GET /api/messages/conversations
 * Returns only conversations where the authenticated user currently has active messaging access.
 */
router.get('/conversations', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const uid = req.user.uid;

    const snap = await adminDb
      .collection('conversations')
      .where('participantIds', 'array-contains', uid)
      .limit(100)
      .get();

    const authorized = [];
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const participants = Array.isArray(data.participantIds) ? data.participantIds : [];
      const peerId = participants.find((id) => id !== uid);
      if (!peerId) continue;

      const access = await verifyMessagingAccess(uid, peerId);
      if (!access.allowed) continue;

      authorized.push({
        id: docSnap.id,
        ...data,
        peerId,
        unreadCount: Number(data.unreadCounts?.[uid] || 0),
      });
    }

    authorized.sort(
      (a, b) => (b.lastMessageAt?.toMillis?.() || 0) - (a.lastMessageAt?.toMillis?.() || 0)
    );

    res.json({
      conversations: authorized,
      totalUnread: authorized.reduce((sum, c) => sum + c.unreadCount, 0),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/messages/conversations/:peerId/messages
 * Paginated conversation history (`limit`, `beforeMessageId`), strictly gated by live permission.
 */
router.get('/conversations/:peerId/messages', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const uid = req.user.uid;
    const peerId = sanitizeText(req.params.peerId, 128);
    if (!peerId || peerId === uid) {
      return res.status(400).json({ error: 'Invalid conversation peer.', code: 'INVALID_PEER' });
    }

    const access = await verifyMessagingAccess(uid, peerId);
    if (!access.allowed) {
      return res.status(403).json({
        error: 'Messaging access requires an active connection with Send messages enabled.',
        code: 'MESSAGING_FORBIDDEN',
      });
    }

    const conversationId = buildConversationId(uid, peerId);
    const limitNum = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const beforeId = sanitizeText(req.query.beforeMessageId, 120);

    let q = adminDb
      .collection('conversations')
      .doc(conversationId)
      .collection('messages')
      .orderBy('createdAt', 'desc');

    if (beforeId) {
      const cursorSnap = await adminDb
        .collection('conversations')
        .doc(conversationId)
        .collection('messages')
        .doc(beforeId)
        .get();
      if (cursorSnap.exists) {
        q = q.startAfter(cursorSnap);
      }
    }

    const snap = await q.limit(limitNum).get();
    const messages = snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
    const oldestMessageId = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1].id : null;

    res.json({
      conversationId,
      messages,
      oldestMessageId,
      hasMore: snap.docs.length >= limitNum,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/messages/conversations/:peerId/messages
 * Validates connection & `sendMessages` permission, content/size, sender identity,
 * prevents duplicates via optional `messageId`, and dispatches Category 8 notification.
 */
router.post('/conversations/:peerId/messages', messageSendLimiter, async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const uid = req.user.uid;
    const peerId = sanitizeText(req.params.peerId, 128);
    if (!peerId || peerId === uid) {
      return res.status(400).json({ error: 'Invalid message recipient.', code: 'INVALID_RECIPIENT' });
    }

    const check = validateMessagePayload(req.body || {});
    if (!check.valid) {
      return res.status(400).json({ error: check.error, code: 'INVALID_MESSAGE' });
    }

    const access = await verifyMessagingAccess(uid, peerId);
    if (!access.allowed) {
      return res.status(403).json({
        error: 'Messaging access requires an active connection with Send messages enabled.',
        code: 'MESSAGING_FORBIDDEN',
      });
    }

    const conversationId = buildConversationId(uid, peerId);
    const participantIds = getSortedParticipantIds(uid, peerId);
    const clientMsgId = sanitizeText(req.body?.messageId, 90).replace(/[^A-Za-z0-9_-]/g, '');
    const messageId = clientMsgId.length >= 8 ? clientMsgId : generateServerMessageId();

    const convRef = adminDb.collection('conversations').doc(conversationId);
    const msgRef = convRef.collection('messages').doc(messageId);

    const existingMsg = await msgRef.get();
    if (existingMsg.exists) {
      return res.status(200).json({
        message: { id: existingMsg.id, ...existingMsg.data() },
        duplicate: true,
      });
    }

    const [convSnap, senderSnap, peerSnap] = await Promise.all([
      convRef.get(),
      adminDb.collection('users').doc(uid).get(),
      adminDb.collection('users').doc(peerId).get(),
    ]);

    const senderData = senderSnap.exists ? senderSnap.data() : {};
    const peerData = peerSnap.exists ? peerSnap.data() : {};
    const senderName = senderData.fullName || req.user.name || 'Medi Reminder User';

    const senderMeta = {
      name: senderName,
      photo: senderData.profileImage || '',
      profileTag: senderData.profileTag || senderData.role || 'patient',
    };
    const peerMeta = {
      name: peerData.fullName || 'Medi Reminder User',
      photo: peerData.profileImage || '',
      profileTag: peerData.profileTag || peerData.role || 'patient',
    };

    const messageDoc = {
      messageId,
      conversationId,
      senderId: uid,
      senderName,
      recipientId: peerId,
      text: check.value.text,
      messageType: check.value.messageType,
      medicineContext: check.value.medicineContext,
      location: check.value.location || null,
      read: false,
      readAt: null,
      readBy: null,
      status: 'sent',
      createdAt: FieldValue.serverTimestamp(),
      clientCreatedAtMs: Date.now(),
    };

    const batch = adminDb.batch();
    batch.set(msgRef, messageDoc);

    const previewText =
      check.value.messageType === 'location'
        ? 'Shared a Google Maps location'
        : check.value.text.slice(0, 160);
    if (!convSnap.exists) {
      batch.set(convRef, {
        conversationId,
        participantIds,
        participants: {
          [uid]: senderMeta,
          [peerId]: peerMeta,
        },
        lastMessageId: messageId,
        lastMessageText: previewText,
        lastMessageType: check.value.messageType,
        lastMessageSenderId: uid,
        lastMessageAt: FieldValue.serverTimestamp(),
        unreadCounts: {
          [uid]: 0,
          [peerId]: 1,
        },
        lastReadAt: {
          [uid]: FieldValue.serverTimestamp(),
          [peerId]: null,
        },
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      batch.update(convRef, {
        [`participants.${uid}`]: senderMeta,
        [`participants.${peerId}`]: peerMeta,
        lastMessageId: messageId,
        lastMessageText: previewText,
        lastMessageType: check.value.messageType,
        lastMessageSenderId: uid,
        lastMessageAt: FieldValue.serverTimestamp(),
        [`unreadCounts.${peerId}`]: FieldValue.increment(1),
        [`unreadCounts.${uid}`]: 0,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();

    // Reuse centralized Category 8 dispatcher (respects recipient's messageNotifications & push preview prefs)
    await dispatchNotification({
      recipientId: peerId,
      actorId: uid,
      title:
        check.value.messageType === 'location'
          ? `Location Shared by ${senderName}`
          : `New Message from ${senderName}`,
      message:
        check.value.messageType === 'location'
          ? `${senderName} shared a location with you. Open Messages to view.`
          : `${senderName} sent you a private care message. Open Messages to read.`,
      category: 'message',
      eventType: 'new_message',
      actionUrl: `/messages?user=${uid}`,
      entityRef: { type: 'message', id: messageId, conversationId, senderId: uid },
      dedupeKey: `msg_${messageId}`,
      sendPush: true,
    });

    res.status(201).json({
      message: { id: messageId, ...messageDoc },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/messages/conversations/:peerId/read
 * Marks unread incoming messages as read and clears recipient's unread count.
 */
router.post('/conversations/:peerId/read', async (req, res, next) => {
  try {
    if (!ensureAdminSdk(res)) return;
    const uid = req.user.uid;
    const peerId = sanitizeText(req.params.peerId, 128);
    if (!peerId || peerId === uid) {
      return res.status(400).json({ error: 'Invalid conversation peer.', code: 'INVALID_PEER' });
    }

    const access = await verifyMessagingAccess(uid, peerId);
    if (!access.allowed) {
      return res.status(403).json({
        error: 'Messaging access requires an active connection with Send messages enabled.',
        code: 'MESSAGING_FORBIDDEN',
      });
    }

    const conversationId = buildConversationId(uid, peerId);
    const convRef = adminDb.collection('conversations').doc(conversationId);
    const unreadSnap = await convRef
      .collection('messages')
      .where('recipientId', '==', uid)
      .where('read', '==', false)
      .limit(200)
      .get();

    const batch = adminDb.batch();
    unreadSnap.forEach((docSnap) => {
      batch.update(docSnap.ref, {
        read: true,
        readAt: FieldValue.serverTimestamp(),
        readBy: uid,
        status: 'read',
      });
    });

    const convSnap = await convRef.get();
    if (convSnap.exists) {
      batch.update(convRef, {
        [`unreadCounts.${uid}`]: 0,
        [`lastReadAt.${uid}`]: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (!unreadSnap.empty || convSnap.exists) {
      await batch.commit();
    }

    res.json({ message: 'Conversation marked as read.', updated: unreadSnap.size });
  } catch (error) {
    next(error);
  }
});

export default router;
