(function () {
  'use strict';
  const H = window.Helios, h = H.h;
  const href = id => '#/pillars/' + encodeURIComponent(id);
  const covers = new Set(['professional', 'social', 'romantic', 'financial', 'wellness']);
  const sampleEvents = H.fixtures.calendar().events;
  const eventTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

  function agenda() {
    const { plot, daysEnding, dateText } = H.pillarPlot;
    const today = H.live ? H.pillarPlot.localDay() : '2026-10-20';
    const end = new Date(Date.parse(today + 'T12:00:00Z') + 6 * 86400000).toISOString().slice(0, 10);
    const events = H.data.collection('events', sampleEvents);
    const state = (H.state.pillarsOverview ||= { todayOnly: false });
    const points = (state.todayOnly ? [today] : daysEnding(end, 7)).map(date => {
      const list = events.filter(e => e.date === date).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.s - b.s);
      return { id: date, label: dateText(date, { month: 'short', day: 'numeric', weekday: 'long' }),
        short: dateText(date, { weekday: 'short' }), value: list.length, compact: date.slice(-2).replace(/^0/, ''),
        reading: list.length ? `${list.length} ${list.length === 1 ? 'event' : 'events'}` : 'No events',
        body: (list.length ? `<ul class="pillar-agenda-events">${list.map(e => `<li><time>${e.allDay ? 'All day' : eventTime.format(e.s * 60000)}</time>
          <span>${h.esc(e.title)}${e.loc ? ` · ${h.esc(e.loc)}` : ''}</span></li>`).join('')}</ul>` : '') +
          '<a href="#/briefing/calendar">Open calendar</a>' };
    });
    const controls = `<div class="pillar-plot-ranges" role="group" aria-label="Show agenda for">${[['today', 'Today'], ['week', 'Next 7 days']]
      .map(([key, label]) => `<ui-button>${h.button(label, { size: 'sm', variant: 'ghost',
        attrs: `data-agenda-scope="${key}" aria-pressed="${state.todayOnly === (key === 'today')}"` })}</ui-button>`).join('')}</div>`;
    return plot({ id: 'agenda', title: 'Your agenda', kind: 'days', points, initial: today, controls });
  }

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
          `<nav class="pillar-directory" aria-label="Pillar pages">${nodes.map(pillar).join('')}</nav>` + agenda();
      },
      mount(el) {
        el.querySelector('[data-new-pillar]').addEventListener('click', H.dialogs.addPillar);
        el.addEventListener('click', e => {
          const scope = e.target.closest('[data-agenda-scope]');
          if (!scope) return;
          H.state.pillarsOverview.todayOnly = scope.dataset.agendaScope === 'today';
          H.rerender();
        });
      }
    }
  });
})();
