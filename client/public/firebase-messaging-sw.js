/* eslint-disable no-undef */
/**
 * Medi Reminder — Firebase Cloud Messaging Background Service Worker.
 * Handles background push notifications for medicine reminders, care alerts,
 * messages, and incoming voice/video calls when the app tab is minimized or inactive.
 *
 * Platform Limitation: Web browsers cannot guarantee native-style incoming call
 * rings when the browser process is completely closed or OS Do Not Disturb blocks web push.
 */
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.0.0/firebase-messaging-compat.js');

const params = new URL(self.location.href).searchParams;
const apiKey = params.get('apiKey');
const projectId = params.get('projectId');
const messagingSenderId = params.get('messagingSenderId');
const appId = params.get('appId');

if (apiKey && projectId && messagingSenderId && appId) {
  firebase.initializeApp({
    apiKey,
    projectId,
    messagingSenderId,
    appId,
  });

  const messaging = firebase.messaging();

  messaging.onBackgroundMessage((payload) => {
    const data = payload.data || {};

    // Incoming Voice / Video Call Push Notification
    if (data.type === 'incoming_call') {
      const expiresAtMs = Number(data.expiresAtMs || 0);
      if (expiresAtMs && Date.now() > expiresAtMs) {
        return; // Do not show notification for an expired call
      }
      const callId = data.callId || `call_${Date.now()}`;
      const isVideo = data.callType === 'video';
      const title =
        payload.notification?.title ||
        `Medi Reminder — Incoming ${isVideo ? 'Video Call' : 'Voice Call'}`;
      const body =
        payload.notification?.body ||
        `Tap to open Medi Reminder and answer this ${isVideo ? 'video' : 'voice'} call.`;

      self.registration.showNotification(title, {
        body,
        icon: '/medi_reminder_logo.svg',
        badge: '/medi_reminder_logo.svg',
        tag: `call_${callId}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [250, 150, 250, 150, 250],
        data: {
          type: 'incoming_call',
          callId,
          url: data.url || '/messages',
        },
      });
      return;
    }

    const title = payload.notification?.title || 'Medi Reminder — Medicine Reminder';
    const body =
      payload.notification?.body || 'You have a scheduled medicine reminder due now.';
    const tagId = data.reminderId || data.notificationId || 'medi-reminder-notification';

    self.registration.showNotification(title, {
      body,
      icon: '/medi_reminder_logo.svg',
      badge: '/medi_reminder_logo.svg',
      tag: tagId,
      renotify: true,
      requireInteraction: true,
      data: {
        url: data.url || '/reminders',
        reminderId: data.reminderId || '',
      },
    });
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/reminders';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
