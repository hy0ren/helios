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

  H.on('start', build);
  H.on('navigate', ({ section, page }) => { if (section === 'command' && page !== 'inbox') lastCmd = page; paint(); });
  H.on('notify', paint);
})();
