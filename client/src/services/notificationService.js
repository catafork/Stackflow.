import {
  collection,
  deleteDoc,
  doc,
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
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app, auth, db } from '../firebase/firebaseConfig';
import { withTimeout } from '../utils/firestoreHelpers';
import {
  buildNotificationId,
  sanitizeNotificationPreferences,
  VALID_NOTIFICATION_CATEGORIES,
} from '../utils/notificationTypes';
import { toMillisSafe } from '../utils/reminderEngine';
import { sanitizePermissions } from '../utils/validation';

function buildServiceWorkerUrl() {
  const params = new URLSearchParams({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
    appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
  });
  return `/firebase-messaging-sw.js?${params.toString()}`;
}

async function hashTokenSuffix(token) {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
  }
  return token.replace(/[^A-Za-z0-9]/g, '').slice(-16) || 'web';
}

export function getBrowserNotificationStatus() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { supported: false, permission: 'unsupported' };
  }
  return {
    supported: true,
    permission: Notification.permission,
  };
}

export function hasFcmVapidKey() {
  return Boolean(import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim());
}

export async function requestBrowserNotificationPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    throw new Error('This browser does not support Web Notifications.');
  }
  return Notification.requestPermission();
}

/**
 * Registers a real Firebase Cloud Messaging (FCM) web push token in
 * `notificationTokens/{uid}_{hash}` when supported and VITE_FIREBASE_VAPID_KEY is set.
 */
export async function registerFcmDeviceToken(userId) {
  if (!userId) throw new Error('User must be signed in to register notifications.');

  const permission = await requestBrowserNotificationPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Browser notifications are blocked for this site. Enable notifications in your browser site settings.'
        : 'Notification permission was dismissed.'
    );
  }

  const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim();
  if (!vapidKey) {
    return {
      mode: 'browser_only',
      permission: 'granted',
      tokenId: null,
      message:
        'Browser notifications enabled! To also receive background Firebase Cloud Messaging (FCM) pushes, add VITE_FIREBASE_VAPID_KEY from Firebase Console → Project Settings → Cloud Messaging → Web Push certificates.',
    };
  }

  const messagingSupported = await isSupported().catch(() => false);
  if (!messagingSupported || !('serviceWorker' in navigator) || !app) {
    return {
      mode: 'browser_only',
      permission: 'granted',
      tokenId: null,
      message:
        'Browser notifications enabled (FCM push service worker is not supported in this browser).',
    };
  }

  const registration = await navigator.serviceWorker.register(buildServiceWorkerUrl());
  const messaging = getMessaging(app);
  const fcmToken = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: registration,
  });

  if (!fcmToken) {
    throw new Error('Could not obtain an FCM registration token from this browser.');
  }

  const suffix = await hashTokenSuffix(fcmToken);
  const tokenId = `${userId}_${suffix}`;
  const deviceLabel = navigator.userAgent?.slice(0, 120) || 'Web Browser';

  await withTimeout(
    setDoc(
      doc(db, 'notificationTokens', tokenId),
      {
        tokenId,
        userId,
        token: fcmToken,
        platform: 'web',
        deviceLabel,
        active: true,
        lastUsedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true }
    ),
    12000,
    'Saving notification device token timed out.'
  );

  return {
    mode: 'fcm_registered',
    permission: 'granted',
    tokenId,
    message: 'Web Push notifications (FCM) enabled and registered for this device.',
  };
}

export async function listUserNotificationTokens(userId) {
  if (!userId) return [];
  const snap = await withTimeout(
    getDocs(query(collection(db, 'notificationTokens'), where('userId', '==', userId))),
    10000
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function removeNotificationToken(tokenId) {
  if (!tokenId) return;
  await withTimeout(deleteDoc(doc(db, 'notificationTokens', tokenId)), 10000);
}

export async function subscribeToForegroundFcmMessages(onPayload) {
  if (!app) return () => {};
  const supported = await isSupported().catch(() => false);
  if (!supported) return () => {};
  const messaging = getMessaging(app);
  return onMessage(messaging, (payload) => {
    onPayload?.(payload);
  });
}

export function showBrowserReminderNotification({ title, body, tag, onClick = null }) {
  if (typeof window === 'undefined' || !('Notification' in window)) return null;
  if (Notification.permission !== 'granted') return null;
  try {
    const notif = new Notification(title, {
      body,
      tag,
      renotify: true,
      requireInteraction: true,
    });
    if (onClick) {
      notif.onclick = () => {
        window.focus();
        onClick();
        notif.close();
      };
    }
    return notif;
  } catch {
    return null;
  }
}

// ============================================================================
// Centralized Notification Center & Permission-Aware Dispatch
// ============================================================================

export function subscribeToNotifications(userId, onData, onError) {
  if (!userId) return () => {};
  const q = query(
    collection(db, 'notifications'),
    where('userId', '==', userId),
    limit(150)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt));
      onData(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeToNotificationPreferences(userId, onData, onError) {
  if (!userId) return () => {};
  return onSnapshot(
    doc(db, 'notificationPreferences', userId),
    (snap) => {
      onData(sanitizeNotificationPreferences(snap.exists() ? snap.data() : {}));
    },
    (err) => onError?.(err)
  );
}

export async function saveNotificationPreferences(userId, rawPrefs) {
  if (!userId) throw new Error('Sign in required to save notification preferences.');
  const clean = sanitizeNotificationPreferences(rawPrefs);
  await withTimeout(
    setDoc(
      doc(db, 'notificationPreferences', userId),
      {
        userId,
        ...clean,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ),
    12000,
    'Saving notification preferences timed out.'
  );
  return { userId, ...clean, updatedAt: new Date() };
}

/**
 * Idempotently creates a structured notification document in `notifications/{notificationId}`.
 * Uses deterministic IDs from `dedupeKey` to prevent duplicate alerts.
 */
export async function createNotificationRecord({
  recipientId,
  actorId = null,
  title,
  message,
  category = 'connection',
  eventType = 'update',
  actionUrl = '/notifications',
  entityRef = null,
  dedupeKey = null,
}) {
  const actor = actorId || auth?.currentUser?.uid;
  if (!recipientId || !actor || !VALID_NOTIFICATION_CATEGORIES.has(category)) return null;

  const notificationId = buildNotificationId(
    recipientId,
    dedupeKey || `${eventType}_${Date.now()}`
  );

  const payload = {
    notificationId,
    userId: recipientId,
    actorId: actor,
    title: String(title || 'Medi Reminder Update').slice(0, 160),
    message: String(message || 'Open Medi Reminder to review this update.').slice(0, 500),
    category,
    eventType,
    read: false,
    readAt: null,
    actionUrl: actionUrl || '/notifications',
    entityRef: entityRef || null,
    pushStatus: 'pending',
    pushAttempts: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await withTimeout(setDoc(doc(db, 'notifications', notificationId), payload), 10000);
    return payload;
  } catch {
    // Non-fatal: e.g., duplicate dedupeKey already created or rules not yet published
    return null;
  }
}

/**
 * Permission-aware notification fan-out for authorized connected users.
 * Verifies:
 *  1. Connection is accepted (`accessStatus === 'active'`)
 *  2. Connected user was explicitly granted `receiveCareUpdates: true`
 *  3. Connected user holds at least one of `requiredPermissions` (if specified)
 */
export async function notifyAuthorizedConnectedUsers({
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
  if (!ownerId || !actorId) return 0;

  try {
    const snap = await withTimeout(
      getDocs(query(collection(db, 'patientAccess'), where('ownerId', '==', ownerId))),
      10000
    );

    const targets = snap.docs
      .map((d) => d.data())
      .filter((conn) => {
        if (conn.accessStatus !== 'active') return false;
        const recipientId = conn.granteeId || conn.familyMemberId;
        if (!recipientId || recipientId === actorId) return false;
        const perms = sanitizePermissions(conn.permissions);
        if (!perms.receiveCareUpdates) return false;
        if (requiredPermissions.length > 0) {
          return requiredPermissions.some((key) => Boolean(perms[key]));
        }
        return true;
      });

    let sent = 0;
    await Promise.all(
      targets.map(async (conn) => {
        const recipientId = conn.granteeId || conn.familyMemberId;
        const created = await createNotificationRecord({
          recipientId,
          actorId,
          title,
          message,
          category,
          eventType,
          actionUrl: actionUrl || `/connected/${ownerId}`,
          entityRef: entityRef || { type: 'user', id: ownerId, ownerId },
          dedupeKey: `${eventType}_${ownerId}_${dedupeSuffix || Date.now()}`,
        });
        if (created) sent += 1;
      })
    );
    return sent;
  } catch {
    return 0;
  }
}

export async function markNotificationRead(notificationId) {
  if (!notificationId) return;
  await withTimeout(
    updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      readAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    10000
  );
}

export async function markAllNotificationsRead(notifications = []) {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return 0;

  const batch = writeBatch(db);
  for (const n of unread.slice(0, 400)) {
    const id = n.id || n.notificationId;
    batch.update(doc(db, 'notifications', id), {
      read: true,
      readAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await withTimeout(batch.commit(), 12000);
  return unread.length;
}

export async function deleteNotificationRecord(notificationId) {
  if (!notificationId) return;
  await withTimeout(deleteDoc(doc(db, 'notifications', notificationId)), 10000);
}
