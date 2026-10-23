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
    markRead(id) { LIST.forEach(n => { if (id == null || n.id === id) n.read = true; }); changed(); },
    sync: changed   /* after shared state (an approval) changes what counts as unread */
  };

  const toast = H.toast;
  H.toast = (msg, opts) => { H.notify.push({ title: String(msg), read: true }); return toast(msg, opts); };

  H.on('start', sync);
  H.on('render', sync);   /* catches approvals undone elsewhere without a toast */
})();
