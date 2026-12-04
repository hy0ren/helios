(function () {
  'use strict';
  const H = window.Helios, h = H.h;
  const href = id => '#/pillars/' + encodeURIComponent(id);
  const covers = new Set(['professional', 'social', 'romantic', 'financial', 'wellness']);

  function pillar(node) {
    const cover = covers.has(node.id) ? node.id : 'custom';
    const title = `<a class="pillar-title" href="${href(node.id)}" data-pillar-page="${h.esc(node.id)}">` +
      `<img class="pillar-cover" src="icons/pillars/${cover}.jpg" alt="" width="500" height="400" decoding="async">` +
      `<span class="pillar-name"><span>${h.esc(node.label)}</span>${h.icon('chevron-right', 's16 chev')}</span></a>`;
    const links = node.kids.map(page => `<li>${h.lrow(h.esc(page.label), '', '', {
      href: href(page.id), attrs: `data-pillar-page="${h.esc(page.id)}"`
    })}</li>`).join('');
    return `<section class="pillar-group"><h2>${title}</h2>` + (links ? `<ul class="pillar-pages">${links}</ul>` :
      `<p class="pillar-empty">${node.id === 'romantic' ? 'No profiles yet.' : 'No pages yet.'}</p>`) + '</section>';
  }

  H.addViews('pillars', {
    overview: {
      live: true,
      render() {
        const nodes = H.sections.find(s => s.id === 'pillars').tree.filter(n => n.kids);
        const add = h.button('<span>New pillar</span>', { variant: 'primary', icon: 'plus', attrs: 'data-new-pillar' });
        return h.pageHead('Pillars', '', `<ui-button>${add}</ui-button>`) +
          `<nav class="pillar-directory" aria-label="Pillar pages">${nodes.map(pillar).join('')}</nav>`;
      },
      mount(el) {
        el.querySelector('[data-new-pillar]').addEventListener('click', H.dialogs.addPillar);
      }
    }
  });
})();
