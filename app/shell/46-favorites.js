/* Favorite pages stay on this device; chats are excluded so invisible chats are never recorded. */
(function () {
  'use strict';
  const H = window.Helios, key = 'helios.navigation.favorites', esc = H.h.esc;
  let items = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(saved)) items = saved.filter(x => x && typeof x.section === 'string' && x.section !== 'chats' && typeof x.page === 'string').slice(0, 30);
  } catch (_) {}
  const page = item => H.sections.some(s => s.id === item.section) ? H.listPages(item.section).find(p => p.id === item.page) : null;
  const canToggle = () => H.current.section !== 'chats' && !!page(H.current);
  const contains = () => items.some(x => x.section === H.current.section && x.page === H.current.page);
  function toggle() {
    if (!canToggle()) return;
    if (contains()) items = items.filter(x => x.section !== H.current.section || x.page !== H.current.page);
    else if (items.length < 30) items.push({ section: H.current.section, page: H.current.page });
    else { H.toast('You can keep up to 30 favorite pages'); return; }
    try { localStorage.setItem(key, JSON.stringify(items)); } catch (_) { H.toast('Favorite changed for this visit'); }
    H.buildTree(false, false);
  }
  function html() {
    const rows = items.flatMap(item => {
      const p = page(item), section = H.sections.find(s => s.id === item.section);
      if (!p || !section || section.hidden) return [];
      const href = '#/' + item.section + '/' + encodeURIComponent(item.page);
      return [`<a class="t-row favorite-row" data-favorite-section="${esc(item.section)}" data-favorite-page="${esc(item.page)}" href="${esc(href)}">${H.icon('star')}<span class="t-label">${esc(p.label)}</span><span class="favorite-section">${esc(section.label)}</span></a>`];
    }).join('');
    return `<div class="favorite-group"><div class="favorite-head"><span>Favorites</span><button type="button" data-favorite-current ${canToggle() ? '' : 'disabled '}aria-label="${contains() ? 'Remove current page from favorites' : 'Add current page to favorites'}">${H.icon('star')}</button></div>${rows || '<p class="favorite-empty">Add a page to keep it here.</p>'}</div>`;
  }
  H.favorites = { html, toggle, contains, canToggle };
})();
