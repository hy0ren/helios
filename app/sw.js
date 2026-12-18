/* Home-screen recovery and web push. Only the worker's static recovery screen is available offline. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

function reconnectScreen() {
  const nonce = crypto.randomUUID();
  const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Helios is reconnecting</title>
<style nonce="${nonce}">
  * { box-sizing: border-box }
  body { margin: 0; min-height: 100svh; display: grid; place-items: center; padding: 24px; background: #10131a; color: #f3f5f9; font: 1rem/1.5 system-ui, sans-serif }
  main { width: min(100%, 28rem) }
  h1 { margin: 0; font-size: 1.5rem; font-weight: 600 }
  p { margin: 12px 0 24px; color: #b5bfce }
  button { min-height: 44px; padding: 0 16px; border: 1px solid #465366; border-radius: 6px; background: #1c2330; color: inherit; font: inherit; cursor: pointer }
  button:hover { background: #283447 }
  button:focus-visible { outline: 2px solid #8ccbff; outline-offset: 3px }
</style>
<main>
  <h1>Can’t reach Helios</h1>
  <p>This page will reopen when your Mac is reachable.</p>
  <button type="button">Try again</button>
</main>
<script nonce="${nonce}">
  document.querySelector('button').onclick = () => location.reload();
  let checking = false;
  async function check() {
    if (checking || !navigator.onLine) return;
    checking = true;
    try {
      const response = await fetch('/api/auth/session', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if ((response.ok || response.status === 401) && response.headers.get('content-type')?.includes('application/json')) location.reload();
    } catch {} finally { checking = false; }
  }
  addEventListener('online', check);
  setInterval(check, 5000);
</script>
</html>`;
  return new Response(html, {status:503, headers:{
    'content-type':'text/html; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff',
    'content-security-policy':`default-src 'none'; connect-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  }});
}

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !['/', '/index.html'].includes(url.pathname)) return;
  event.respondWith((async () => {
    try {
      // Revalidate the shell with the brain on every navigation so an outage still shows recovery.
      const response = await fetch(request, {cache:'no-cache', signal:AbortSignal.timeout(7000)});
      if (![502, 503, 504].includes(response.status)) return response;
    } catch {}
    return reconnectScreen();
  })());
});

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
