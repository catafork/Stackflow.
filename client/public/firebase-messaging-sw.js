/* eslint-disable no-undef */
/**
 * Medi Reminder — Firebase Cloud Messaging Background Service Worker.
 * Receives background push notifications when the app tab is minimized or inactive.
 * Note: Web browsers may still limit delivery or sound if the browser process is completely closed
 * or OS Focus/Do Not Disturb modes suppress web notifications.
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
    const title = payload.notification?.title || 'Medi Reminder — Medicine Reminder';
    const body =
      payload.notification?.body || 'You have a scheduled medicine reminder due now.';
    const reminderId = payload.data?.reminderId || 'medi-alarm-reminder';

    self.registration.showNotification(title, {
      body,
      icon: '/medi_reminder_logo.svg',
      badge: '/medi_reminder_logo.svg',
      tag: reminderId,
      renotify: true,
      requireInteraction: true,
      data: {
        url: payload.data?.url || '/reminders',
        reminderId,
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
