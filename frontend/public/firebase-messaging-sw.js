/* eslint-disable no-restricted-globals */
/**
 * HSG Telangana Portal — Firebase Cloud Messaging Web Push Service Worker
 * Handles standard FCM v1 Web Push notifications cleanly without external CDN script dependencies.
 */

self.addEventListener('push', (event) => {
  if (!event || !event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: 'HSG Telangana Portal', body: event.data.text() } };
  }

  const notification = payload.notification || {};
  const data = payload.data || {};
  const title = notification.title || data.title || 'HSG Telangana Portal';
  const body =
    notification.body ||
    data.body ||
    'Open the HSG Telangana portal to review attendance updates.';

  const targetRoute = data.route || '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/logos/hsg-telangana-logo.png',
      badge: '/icons/icon-192.png',
      data: { route: targetRoute },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = (event.notification && event.notification.data && event.notification.data.route) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.focus();
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(route);
      }
      return undefined;
    })
  );
});
