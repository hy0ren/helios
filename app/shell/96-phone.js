/* Helios on a phone (under 640px): the icon rail becomes a bottom tab bar.
   Command, Notifications (with the unread dot), Agents, Chats, and More for every other section.
   Tapping the tab you are already on opens that section's page list, like the rail does on a narrow window. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.on) return;
  const TABS = [
    { id: 'command', label: 'Command', icon: 'command' },
    { id: 'inbox', label: 'Alerts', icon: 'bell', sec: 'command', page: 'inbox' },
    { id: 'agents', label: 'Agents', icon: 'agents' },
    { id: 'chats', label: 'Chats', icon: 'message' },
    { id: 'more', label: 'More', icon: 'more' }
  ];
  const MAIN = ['command', 'agents', 'chats'];
  let nav, lastCmd = 'overview';

  const which = () => {
    const { section, page } = H.current;
    if (section === 'command') return page === 'inbox' ? 'inbox' : 'command';
    return MAIN.includes(section) ? section : 'more';
  };

  function paint() {
    if (!nav) return;
    const on = which();
    nav.querySelectorAll('.ph-tab').forEach(b => {
      if (b.dataset.tab === on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    const n = H.notify && H.notify.unread ? H.notify.unread() : 0;
    const bell = nav.querySelector('[data-tab="inbox"]');
    bell.querySelector('.ph-dot').hidden = !n;
    bell.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
  }

  function pages() { document.getElementById('side').classList.toggle('tree-open'); }

  function more(b) {
    if (!H.popMenu) return;
    const items = H.sections.filter(s => !MAIN.includes(s.id))
      .map(s => ({ label: s.label, icon: s.icon, id: s.id, checked: s.id === H.current.section }));
    const T = window.HeliosTheme;
    if (T) items.push({ label: 'Theme', icon: 'moon', id: '_theme', sub: T.NAMES[T.get()] });
    H.popMenu(b, items, (it) => {
      if (it.id !== '_theme') { H.navigate(it.id); return; }
      /* same choices as the rail's avatar menu, which is hidden on a phone */
      H.popMenu(b, ['helios', 'luna', 'apollo', 'auto'].map(id => ({ id, label: T.NAMES[id], checked: T.get() === id })), (t) => {
        T.set(t.id);
        H.toast(t.id === 'auto' ? `Theme follows the clock: ${T.NAMES[T.resolved()]} now` : `Switched to ${t.label}`);
      });
    });
  }

  function build() {
    nav = document.createElement('nav');
    nav.className = 'ph-tabs';
    nav.setAttribute('aria-label', 'Sections');
    nav.innerHTML = TABS.map(t =>
      `<button type="button" class="ph-tab" data-tab="${t.id}"${t.id === 'more' ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>` +
      `<span class="ph-ic">${H.icon(t.icon)}${t.id === 'inbox' ? '<span class="ph-dot" hidden></span>' : ''}</span><span class="ph-l">${t.label}</span></button>`).join('');
    document.getElementById('app').appendChild(nav);
    nav.addEventListener('click', (e) => {
      e.stopPropagation();   /* the core closes the page list on any click outside the rail; this bar stands in for the rail */
      const b = e.target.closest('.ph-tab');
      if (!b) return;
      const t = b.dataset.tab, here = which() === t;
      if (t === 'more') { more(b); return; }
      if (here && t !== 'inbox') { pages(); return; }
      document.getElementById('side').classList.remove('tree-open');
      if (t === 'inbox') H.navigate('command', 'inbox');
      else if (t === 'command') H.navigate('command', lastCmd);
      else H.navigate(t);
    });
    paint();
  }

  /* Swipe a sheet down to close it, the way iOS sheets work: it follows the finger 1:1 from where it was grabbed,
     resists being pulled up (rubber band), and on release projects the flick's momentum to decide close or stay.
     The CSS transition then runs from wherever the sheet is, at a duration matched to the finger's speed. */
  const PHONE = matchMedia('(max-width:639px)');
  const project = (v, d = 0.998) => (v / 1000) * d / (1 - d);
  const rubber = (x, dim, c = 0.55) => (x * dim * c) / (dim + c * Math.abs(x));
  function sheetDrag(sheet, handle, isOpen, close) {
    let g = null;
    sheet.addEventListener('pointerdown', (e) => {
      if (!PHONE.matches || e.button || !isOpen() || !e.target.closest(handle) || e.target.closest('input,textarea,select')) return;
      g = { id: e.pointerId, y0: e.clientY, live: false, hist: [{ y: e.clientY, t: e.timeStamp }] };
    });
    sheet.addEventListener('pointermove', (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dy = e.clientY - g.y0;
      if (!g.live) {
        if (Math.abs(dy) < 10) return;   /* hysteresis: a tap or a scroll isn't a drag */
        g.live = true; sheet.setPointerCapture(e.pointerId); sheet.classList.add('dragging-sheet');
      }
      g.hist.push({ y: e.clientY, t: e.timeStamp }); if (g.hist.length > 5) g.hist.shift();
      sheet.style.transform = `translateY(${dy < 0 ? rubber(dy, sheet.offsetHeight) : dy}px)`;
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return;
      const s = g; g = null;
      if (!s.live) return;
      /* a press that became a drag doesn't also click the button it started on: the click follows this pointerup in the same turn */
      const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener('click', swallow, true); setTimeout(() => removeEventListener('click', swallow, true), 0);
      const a = s.hist[0], b = s.hist[s.hist.length - 1];
      const v = e.type === 'pointercancel' || b.t <= a.t ? 0 : (b.y - a.y) / (b.t - a.t) * 1000;   /* px/s */
      const dy = Math.max(0, e.clientY - s.y0), h = sheet.offsetHeight;
      const shut = dy + project(v) > h / 3;
      /* hand the finger's speed to the animation: the faster the flick, the shorter the rest of the move */
      const left = shut ? h - dy : dy, speed = Math.abs(v);
      sheet.style.transitionDuration = speed > 200 ? `${Math.round(Math.min(380, Math.max(140, left / speed * 1000 * 2)))}ms` : '';
      if (!shut && speed > 200) sheet.classList.add('flung');
      sheet.classList.remove('dragging-sheet');
      sheet.style.transform = '';
      if (shut) close();
      const tidy = () => { sheet.style.transitionDuration = ''; sheet.classList.remove('flung'); };
      sheet.addEventListener('transitionend', tidy, { once: true }); setTimeout(tidy, 500);
    };
    sheet.addEventListener('pointerup', end);
    sheet.addEventListener('pointercancel', end);
  }

  H.on('start', build);
  H.on('start', () => {
    const side = document.getElementById('side'), wrap = document.getElementById('panel-wrap');
    if (side) sheetDrag(side, '.side-head', () => side.classList.contains('tree-open'), () => side.classList.remove('tree-open'));
    if (wrap && H.panel) sheetDrag(wrap, '.hp-head', () => H.panel.isOpen(), () => H.panel.close());
  });
  H.on('navigate', ({ section, page }) => { if (section === 'command' && page !== 'inbox') lastCmd = page; paint(); });
  H.on('notify', paint);
})();
