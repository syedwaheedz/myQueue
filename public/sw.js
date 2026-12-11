// myQueue service worker: shows token alerts sent by the notify-turn function.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch (_) { msg = { body: event.data && event.data.text() }; }
  const title = typeof msg.title === 'string' ? msg.title.slice(0, 80) : 'myQueue';
  const body = typeof msg.body === 'string' ? msg.body.slice(0, 200) : 'Your turn is near.';
  const url = msg.data && typeof msg.data.url === 'string' && msg.data.url.startsWith('/') ? msg.data.url : '/';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'myqueue-' + url,
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 150, 300, 150, 300],
    data: { url },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).pathname === url.split('?')[0] && 'focus' in c) return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
