/* Helios notifications: one shared list behind the sidebar bell and Command center > Notifications.
   Helios.notify: push(n), list(), unread(), markRead(id?), and Helios.emit('notify') on every change.
   n: {id, day ('Today' | 'Mon' ...), time, title, detail, tone need|done|warn|info, source agent|job|connector|system, by, link [section, page], read, approve?}
   Every Helios.toast is also recorded (as read, since Daniel just saw it): toasts disappear, the history does not. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.toast) return;
  let seq = 0;
  const make = (n) => Object.assign({ createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),provenance:{kind:'user',ref:'notifications'}, id: 'n-' + crypto.randomUUID(), day: 'Today', time: 'Just now', tone: 'info', source: 'system', by: 'Helios', read: false }, n);

  /* newest first; the prototype clock is 9:52 AM, Tuesday Oct 20 */
  const LIST = H.data.collection('notifications', H.fixtures.notifications);

  /* an approval Daniel already gave elsewhere (Overview, Jobs, Plugins) no longer needs him */
  seq = LIST.length;
  const resolved = (n) => n.approve === 'mcp' && !!(H.state.command && H.state.command.mcpApproved);
  const unread = () => LIST.filter(n => !n.read && !resolved(n)).length;

  /* bell dot and label, plus the tree badge on Command center > Notifications (rebuilt only when the count moves) */
  let shown = -1;
  function sync() {
    const c = unread(), bell = document.getElementById('side-bell');
    if (bell) {
      bell.setAttribute('aria-label', c ? `Alerts, ${c} new` : 'Alerts');
      const dot = bell.querySelector('.side-bell-dot');
      if (dot) dot.hidden = !c;
    }
    const hit = H.findPage && H.findPage('command', 'inbox');
    if (hit) hit.node.badge = c ? { text: `${c} new`, tone: 'need' } : undefined;
    if (c !== shown && H.current && H.current.section === 'command') H.buildTree(false);
    shown = c;
  }
  const changed = () => { sync(); H.emit('notify'); };

  H.notify = {
    list: () => LIST.slice(),
    unread,
    resolved,
    push(n) { const x = make(n); LIST.unshift(x); changed(); return x; },
    /* one id, or every notification when id is omitted */
    markRead(id) {
      const ids = LIST.filter(n => !n.read && (id == null || n.id === id)).map(n => n.id);
      LIST.forEach(n => { if (id == null || n.id === id) n.read = true; }); changed();
      /* live: the brain records it (one notify.read event), so read state survives reloads and reaches the phone */
      if (H.live && ids.length) fetch('/api/notifications/read', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers()), body: JSON.stringify(id == null ? {} : { ids }) }).catch(() => {});
    },
    sync: changed   /* after shared state (an approval) changes what counts as unread */
  };

  const toast = H.toast;
  H.toast = (msg, opts) => { H.notify.push({ title: String(msg), read: true }); return toast(msg, opts); };

  /* Web push on the paired phone (or any browser off the Mac): the service worker shows alerts that need Daniel, finished
     jobs and warnings. iOS asks for permission only from a tap, so the Notifications page offers the button. */
  const pushable = () => H.live && location.protocol === 'https:' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const b64 = (s) => { const p = (s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(p), c => c.charCodeAt(0)); };
  H.notify.canPush = () => pushable() && Notification.permission === 'default';
  H.notify.enablePush = async () => {
    if (!pushable()) return false;
    if (await Notification.requestPermission() !== 'granted') return false;
    const reg = await navigator.serviceWorker.register('/sw.js');
    const auth = H.auth.headers(), key = await (await fetch('/api/push/key', { credentials: 'same-origin', headers: auth })).json();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key.publicKey) });
    const r = await fetch('/api/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: Object.assign({ 'content-type': 'application/json' }, auth), body: JSON.stringify(sub.toJSON()) });
    return r.ok;
  };
  H.on('start', () => {
    if (H.live && window.isSecureContext && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  });

  H.on('data', ({ type }) => { if (type === 'notifications' && H.data.status(type).status === 'ready') changed(); });
  H.on('start', sync);
  H.on('render', sync);   /* catches approvals undone elsewhere without a toast */
})();
