/* Rumah push notifications.
 * Imported into the generated service worker (vite.config.ts > workbox.importScripts).
 * The Google Sheet sends an encrypted Web Push message every morning; this shows it,
 * even when Rumah is closed (iPhone: iOS 16.4+, opened from the Home Screen). */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const scope = self.registration.scope;
  event.waitUntil(
    self.registration.showNotification(data.title || 'Rumah', {
      body: data.body || '',
      tag: data.tag || 'rumah',
      icon: new URL('icon-192.png', scope).href,
      badge: new URL('icon-192.png', scope).href,
      data: { url: new URL(data.url || '', scope).href },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  const url = (event.notification.data && event.notification.data.url) || scope;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of windows) {
        if (c.url.startsWith(scope)) {
          await c.focus();
          try {
            await c.navigate(url);
          } catch (e) {
            /* focusing is enough */
          }
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// Lets the app check that the running service worker can show notifications.
self.addEventListener('message', (event) => {
  if (event.data === 'rumah-push-ping' && event.ports && event.ports[0]) event.ports[0].postMessage('rumah-push-ready');
});
