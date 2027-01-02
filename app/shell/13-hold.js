/* A message sent while the Mac can't be reached stays in its box, as a draft, and goes out when the Mac is back.
   H.hold(ta, send)     at the start of a composer's send(): true = held, so stop there. send() runs again on reconnect
   H.hold.cancel(ta)    the box is going away or now holds something else
   Nothing leaves the box until it can really go, so a reload or a crash never loses it. Editing the text lets go of it. */
(function () {
  'use strict';
  const H = window.Helios, C = H.conn, held = new Map();   /* textarea -> { text, send, bar, edited } */
  const count = () => { C.queued = [...held.values()].map(x => x.text); C.repaint(); };
  function cancel(ta) {
    const h = held.get(ta);
    if (!h) return;
    held.delete(ta); h.bar.remove(); ta.removeEventListener('input', h.edited); count();
  }
  H.hold = (ta, send) => {
    cancel(ta);
    if (!H.live || !C.readOnly) return false;
    const bar = document.createElement('div');
    bar.className = 'hold-bar';
    bar.innerHTML = `<span role="status"></span>${H.h.button('Don’t send', { variant: 'ghost', size: 'sm' })}`;
    bar.querySelector('button').onclick = () => { cancel(ta); ta.focus(); };
    ta.closest('.composer').before(bar);
    bar.firstChild.textContent = 'Sends when your Mac is back';   /* after it is in the page, so a screen reader says it */
    const edited = () => cancel(ta);
    ta.addEventListener('input', edited);
    held.set(ta, { text: ta.value, send, bar, edited });
    count();
    return true;
  };
  H.hold.cancel = cancel;
  H.on('conn', () => {
    if (C.readOnly || C.state === 'syncing') return;
    for (const [ta, h] of [...held]) { cancel(ta); if (ta.value === h.text) h.send(); }
  });
})();
