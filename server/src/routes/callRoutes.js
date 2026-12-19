import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import { requireVerifiedEmail, verifyFirebaseToken } from '../middleware/authMiddleware.js';
import { buildIceServerConfig, VALID_CALL_TYPES } from '../utils/callValidation.js';
import { sanitizeNotificationPreferences } from '../utils/notificationTypes.js';
import { sanitizeText } from '../utils/validation.js';

const router = Router();

const callApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many call requests. Please wait a moment and try again.',
    code: 'CALL_RATE_LIMITED',
  },
});

const callNotifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many call invitations sent. Please wait before trying again.',
    code: 'CALL_NOTIFY_RATE_LIMITED',
  },
});

router.use(verifyFirebaseToken, requireVerifiedEmail, callApiLimiter);

/**
 * Verifies live accepted connection AND explicit `sendMessages` communication permission.
 * Profile tags (Patient / Family Member / Pharmacist) NEVER grant or deny calling access.
 */
async function verifyCallPermissionBetween(uidA, uidB) {
  if (!uidA || !uidB || uidA === uidB || !adminDb) return false;
  const [abSnap, baSnap] = await Promise.all([
    adminDb.collection('patientAccess').doc(`${uidA}_${uidB}`).get(),
    adminDb.collection('patientAccess').doc(`${uidB}_${uidA}`).get(),
  ]);

  return [abSnap, baSnap].some(
    (snap) =>
      snap.exists &&
      snap.data()?.accessStatus === 'active' &&
      Boolean(snap.data()?.permissions?.sendMessages)
  );
}

/**
 * GET /api/calls/ice-servers
 * Returns STUN and authenticated, short-lived server-generated TURN credentials.
 * Never exposes TURN_SHARED_SECRET to the frontend.
 */
router.get('/ice-servers', (req, res) => {
  const config = buildIceServerConfig(req.user.uid, process.env);
  res.json({
    iceServers: config.iceServers,
    turnConfigured: config.turnConfigured,
    ttlSeconds: config.ttlSeconds,
  });
});

/**
 * POST /api/calls/notify
 * Sends a privacy-safe incoming-call FCM push notification to the authorized receiver.
 * Checks live connection + communication permission, prevents duplicates, ignores expired calls,
 * and automatically deactivates invalid FCM tokens.
 */
router.post('/notify', callNotifyLimiter, async (req, res, next) => {
  try {
    const callerId = req.user.uid;
    const callId = sanitizeText(req.body?.callId, 120);
    const receiverId = sanitizeText(req.body?.receiverId, 128);
    const callType = VALID_CALL_TYPES.has(req.body?.callType) ? req.body.callType : null;

    if (!callId || !receiverId || receiverId === callerId || !callType) {
      return res.status(400).json({
        error: 'Valid callId, receiverId, and callType (voice or video) are required.',
        code: 'INVALID_CALL_NOTIFICATION',
      });
    }

    if (!hasAdminCredentials || !adminDb || !adminApp) {
      return res.status(200).json({
        pushed: false,
        reason: 'admin_sdk_unconfigured',
        message: 'Realtime Firestore call signaling is active; backend FCM push requires Admin SDK credentials.',
      });
    }

    const allowed = await verifyCallPermissionBetween(callerId, receiverId);
    if (!allowed) {
      return res.status(403).json({
        error: 'Calling requires an accepted connection with Private Messaging & Calling enabled.',
        code: 'CALL_FORBIDDEN',
      });
    }

    const callRef = adminDb.collection('calls').doc(callId);
    const callSnap = await callRef.get();
    if (!callSnap.exists) {
      return res.status(404).json({
        error: 'Call record was not found.',
        code: 'CALL_NOT_FOUND',
      });
    }

    const callData = callSnap.data();
    if (callData.callerId !== callerId || callData.receiverId !== receiverId) {
      return res.status(403).json({
        error: 'You are not authorized to notify for this call.',
        code: 'CALL_ACTOR_MISMATCH',
      });
    }

    if (callData.status !== 'ringing') {
      return res.status(200).json({ pushed: false, reason: 'call_not_ringing' });
    }

    const expiresAtMs =
      typeof callData.expiresAt?.toMillis === 'function'
        ? callData.expiresAt.toMillis()
        : Number(callData.expiresAtMs || 0);

    if (expiresAtMs && Date.now() > expiresAtMs) {
      return res.status(200).json({ pushed: false, reason: 'call_expired' });
    }

    // Deduplication check so client + Firestore trigger never double-notify
    if (callData.fcmNotifiedAt) {
      return res.status(200).json({ pushed: false, reason: 'duplicate_prevented' });
    }

    const [prefsSnap, callerSnap, tokensSnap] = await Promise.all([
      adminDb.collection('notificationPreferences').doc(receiverId).get(),
      adminDb.collection('users').doc(callerId).get(),
      adminDb
        .collection('notificationTokens')
        .where('userId', '==', receiverId)
        .where('active', '==', true)
        .get(),
    ]);

    const prefs = sanitizeNotificationPreferences(prefsSnap.exists ? prefsSnap.data() : {});
    if (prefs.messageNotifications === false) {
      return res.status(200).json({ pushed: false, reason: 'disabled_by_user_preferences' });
    }

    const tokenDocs = tokensSnap.docs.filter(
      (d) => typeof d.data()?.token === 'string' && d.data().token.length >= 10
    );
    if (tokenDocs.length === 0) {
      await callRef.update({
        fcmNotifiedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return res.status(200).json({ pushed: false, reason: 'no_active_tokens' });
    }

    const callerName = callerSnap.exists
      ? callerSnap.data().fullName || req.user.name || 'Connected User'
      : req.user.name || 'Connected User';
    const label = callType === 'video' ? 'Video Call' : 'Voice Call';
    const title = prefs.hideSensitivePushPreviews
      ? `Medi Reminder — Incoming ${label}`
      : `Incoming ${label} from ${callerName}`;
    const body = prefs.hideSensitivePushPreviews
      ? `A connected user is starting a ${label.toLowerCase()}. Open Medi Reminder to answer.`
      : `${callerName} is calling you on Medi Reminder. Open to answer or decline.`;

    const actionUrl = `/messages?user=${encodeURIComponent(callerId)}&callId=${encodeURIComponent(callId)}`;

    const response = await getMessaging(adminApp).sendEachForMulticast({
      tokens: tokenDocs.map((d) => d.data().token),
      notification: { title, body },
      data: {
        type: 'incoming_call',
        callId,
        callType,
        callerId,
        callerName: prefs.hideSensitivePushPreviews ? 'Connected User' : callerName,
        expiresAtMs: String(expiresAtMs || Date.now() + 45000),
        url: actionUrl,
      },
      webpush: {
        headers: {
          Urgency: 'high',
          TTL: '45',
        },
        fcmOptions: { link: actionUrl },
        notification: {
          title,
          body,
          tag: `call_${callId}`,
          renotify: true,
          requireInteraction: true,
        },
      },
    });

    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);
    const batch = adminDb.batch();
    response.responses.forEach((entry, idx) => {
      if (!entry.success && invalidCodes.has(entry.error?.code)) {
        batch.update(tokenDocs[idx].ref, {
          active: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
    batch.update(callRef, {
      fcmNotifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    return res.status(200).json({
      pushed: response.successCount > 0,
      successCount: response.successCount,
      failureCount: response.failureCount,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/calls/:callId/cleanup
 * Removes temporary WebRTC SDP offers/answers and ICE candidate subcollections
 * once a call finishes, while preserving clean Call History metadata.
 */
router.post('/:callId/cleanup', async (req, res, next) => {
  try {
    const uid = req.user.uid;
    const callId = sanitizeText(req.params.callId, 120);
    if (!callId) {
      return res.status(400).json({ error: 'Invalid call ID.', code: 'INVALID_CALL_ID' });
    }

    if (!hasAdminCredentials || !adminDb) {
      return res.status(200).json({ cleaned: false, reason: 'admin_sdk_unconfigured' });
    }

    const callRef = adminDb.collection('calls').doc(callId);
    const callSnap = await callRef.get();
    if (!callSnap.exists) {
      return res.status(404).json({ error: 'Call not found.', code: 'CALL_NOT_FOUND' });
    }

    const data = callSnap.data();
    if (data.callerId !== uid && data.receiverId !== uid) {
      return res.status(403).json({
        error: 'Only call participants may clean up call signaling data.',
        code: 'CALL_CLEANUP_FORBIDDEN',
      });
    }

    const [offerSnap, answerSnap] = await Promise.all([
      callRef.collection('offerCandidates').limit(250).get(),
      callRef.collection('answerCandidates').limit(250).get(),
    ]);

    const batch = adminDb.batch();
    offerSnap.forEach((docSnap) => batch.delete(docSnap.ref));
    answerSnap.forEach((docSnap) => batch.delete(docSnap.ref));
    batch.update(callRef, {
      offer: null,
      answer: null,
      signalingCleanedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    res.json({
      cleaned: true,
      deletedCandidates: offerSnap.size + answerSnap.size,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
