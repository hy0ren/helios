/* Helios service worker: home-screen install and web push only. No caching: Helios is live data from the Mac. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
/* A push carries {title, body, url}: url is a Helios route like #/command/jobs. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* a malformed push still shows something */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Helios', { body: d.body || '', icon: '/icons/helios-192.png', data: { url: /^#\/[a-z0-9-]+\//.test(d.url || '') ? d.url : '#/command/inbox' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = '/' + e.notification.data.url;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === self.location.origin);
    return open ? open.navigate(url).then(c => (c || open).focus()) : self.clients.openWindow(url);
  }));
});
