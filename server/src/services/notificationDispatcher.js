import { FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, adminDb, hasAdminCredentials } from '../config/firebaseAdmin.js';
import {
  buildNotificationId,
  buildPrivacySafePushContent,
  isNotificationEnabledForEvent,
  sanitizeNotificationPreferences,
  VALID_NOTIFICATION_CATEGORIES,
} from '../utils/notificationTypes.js';

/**
 * Centralized, permission-aware, privacy-safe notification dispatcher for the Express backend.
 */
export async function dispatchNotification({
  recipientId,
  actorId = 'system',
  title,
  message,
  category = 'connection',
  eventType = 'update',
  actionUrl = '/notifications',
  entityRef = null,
  dedupeKey = null,
  sendPush = true,
}) {
  if (!hasAdminCredentials || !adminDb || !recipientId || !VALID_NOTIFICATION_CATEGORIES.has(category)) {
    return { created: false, pushed: false };
  }

  const prefsSnap = await adminDb.collection('notificationPreferences').doc(recipientId).get();
  const prefs = sanitizeNotificationPreferences(prefsSnap.exists ? prefsSnap.data() : {});

  if (!isNotificationEnabledForEvent(eventType, category, prefs)) {
    return { created: false, pushed: false, reason: 'disabled_by_user_preferences' };
  }

  const notificationId = buildNotificationId(recipientId, dedupeKey || `${eventType}_${Date.now()}`);
  const ref = adminDb.collection('notifications').doc(notificationId);

  const existing = await ref.get();
  if (existing.exists) {
    return { created: false, pushed: false, reason: 'duplicate_prevented' };
  }

  await ref.set({
    notificationId,
    userId: recipientId,
    actorId,
    title: String(title).slice(0, 160),
    message: String(message).slice(0, 500),
    category,
    eventType,
    read: false,
    readAt: null,
    actionUrl,
    entityRef,
    pushStatus: sendPush ? 'pending' : 'skipped',
    pushAttempts: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  if (!sendPush || !adminApp) {
    return { created: true, pushed: false, notificationId };
  }

  const tokensSnap = await adminDb
    .collection('notificationTokens')
    .where('userId', '==', recipientId)
    .where('active', '==', true)
    .get();

  const tokenDocs = tokensSnap.docs.filter((d) => typeof d.data().token === 'string' && d.data().token.length >= 10);
  if (tokenDocs.length === 0) {
    await ref.update({ pushStatus: 'skipped', updatedAt: FieldValue.serverTimestamp() });
    return { created: true, pushed: false, notificationId };
  }

  const pushCopy = buildPrivacySafePushContent({
    title,
    message,
    category,
    eventType,
    hideSensitivePushPreviews: prefs.hideSensitivePushPreviews,
  });

  try {
    const response = await getMessaging(adminApp).sendEachForMulticast({
      tokens: tokenDocs.map((d) => d.data().token),
      notification: pushCopy,
      data: {
        notificationId,
        category,
        eventType,
        url: actionUrl,
      },
      webpush: {
        fcmOptions: { link: actionUrl },
        notification: {
          title: pushCopy.title,
          body: pushCopy.body,
          tag: notificationId,
        },
      },
    });

    const invalidCodes = new Set([
      'messaging/registration-token-not-registered',
      'messaging/invalid-registration-token',
    ]);
    const batch = adminDb.batch();
    response.responses.forEach((res, idx) => {
      if (!res.success && invalidCodes.has(res.error?.code)) {
        batch.update(tokenDocs[idx].ref, { active: false, updatedAt: FieldValue.serverTimestamp() });
      }
    });
    batch.update(ref, {
      pushStatus: response.successCount > 0 ? 'sent' : 'failed',
      pushAttempts: 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();

    return { created: true, pushed: response.successCount > 0, notificationId };
  } catch (err) {
    await ref.update({
      pushStatus: 'failed',
      pushAttempts: 1,
      lastPushError: String(err.message || err).slice(0, 300),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { created: true, pushed: false, notificationId, error: err.message };
  }
}

/**
 * Fans out a family/care notification strictly after verifying:
 * 1. Accepted connection (`accessStatus === 'active'`)
 * 2. Granted `receiveCareUpdates: true` + required view permission
 * 3. Recipient's own `notificationPreferences` enabled
 */
export async function dispatchToAuthorizedConnectedUsers({
  ownerId,
  actorId,
  title,
  message,
  category = 'family',
  eventType = 'family_update',
  actionUrl = null,
  entityRef = null,
  requiredPermissions = ['viewReminderStatuses', 'viewReminderHistory'],
  dedupeSuffix = '',
}) {
  if (!hasAdminCredentials || !adminDb || !ownerId) return { dispatched: 0 };

  const snap = await adminDb
    .collection('patientAccess')
    .where('ownerId', '==', ownerId)
    .where('accessStatus', '==', 'active')
    .get();

  let dispatched = 0;
  for (const docSnap of snap.docs) {
    const conn = docSnap.data();
    const recipientId = conn.granteeId || conn.familyMemberId;
    if (!recipientId || recipientId === actorId) continue;
    const perms = conn.permissions || {};
    if (!perms.receiveCareUpdates) continue;
    if (requiredPermissions.length > 0 && !requiredPermissions.some((k) => Boolean(perms[k]))) {
      continue;
    }

    const res = await dispatchNotification({
      recipientId,
      actorId,
      title,
      message,
      category,
      eventType,
      actionUrl: actionUrl || `/connected/${ownerId}`,
      entityRef: entityRef || { type: 'user', id: ownerId, ownerId },
      dedupeKey: `${eventType}_${ownerId}_${dedupeSuffix || Date.now()}`,
      sendPush: true,
    });
    if (res.created) dispatched += 1;
  }

  return { dispatched };
}
