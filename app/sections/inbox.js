/* Command center > Notifications: the history behind the sidebar bell, read from Helios.notify (shell/25-notify.js).
   Grouped Needs you / Today / Earlier, filter chips, Mark all read; every row clicks through to its page. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews || !H.notify) return;
  const h = H.h, esc = h.esc, N = H.notify;
  const S = H.state.inbox || (H.state.inbox = { filter: 'all' });
  const FILTERS = [['all', 'All'], ['need', 'Needs you'], ['agents', 'Agents'], ['system', 'System']];
  const DOT = { need: 'need', done: 'ok', warn: 'warn', info: 'run' };
  const KIND = { agent: 'agent', job: 'job' };
  /* approvals the shell can grant from here; anything else opens its page */
  const ACTS = { apps: ['Review', 'Review applications|Open source app to send'], mcp: ['Approve', 'Approve install|See what it can access'] };

  const needs = (n) => n.tone === 'need' && !N.resolved(n);
  const pass = {
    all: () => true,
    need: needs,
    agents: (n) => n.source === 'agent' || n.source === 'job',
    system: (n) => n.source === 'connector' || n.source === 'system'
  };

  function row(n) {
    const act = ACTS[n.approve];
    const trail = N.resolved(n) ? h.pill('Approved', 'done')
      : act && needs(n) ? h.button(act[0], { variant: 'primary', size: 'sm', attrs: `data-nf-act="${n.approve}" data-id="${n.id}"` }) : '';
    const when = n.day === 'Today' ? n.time : `${n.day} ${n.time}`;
    return `<div class="row click nf-row${n.read ? ' read' : ''}" tabindex="0" role="link" data-id="${n.id}"` +
      `${h.ai(`${n.title}\n${n.by}, ${when}. ${n.detail || ''}`, KIND[n.source], act && needs(n) ? act[1] : '')}>` +
      `<span class="row-lead"><span class="nf-dot ${DOT[n.tone] || 'run'}"></span></span>` +
      `<span class="nf-when"><span class="num">${esc(when)}</span><span>${esc(n.by)}</span></span>` +
      `<span class="row-main"><span class="row-title">${n.read ? '' : '<span class="sr-only">Unread: </span>'}${esc(n.title)}</span>` +
      `${n.detail ? `<span class="row-meta">${esc(n.detail)}</span>` : ''}</span>` +
      `${trail ? `<span class="row-trail">${trail}</span>` : ''}</div>`;
  }
  const rows = (list) => `<div class="rows">${list.map(row).join('')}</div>`;
  const unreadOf = (list) => list.filter(n => !n.read).length;

  const inbox = {
    live: true,   /* everything comes from the notifications collection via H.notify */
    render() {
      const all = N.list(), shown = all.filter(pass[S.filter] || pass.all);
      const need = shown.filter(needs), rest = shown.filter(n => !needs(n));
      const today = rest.filter(n => n.day === 'Today'), earlier = rest.filter(n => n.day !== 'Today');
      const c = N.unread(), waiting = all.filter(needs).length;

      const chips = `<div class="chips nf-chips" role="group" aria-label="Show">` + FILTERS.map(([k, l]) =>
        `<button class="chip" type="button" data-nf-filter="${k}" aria-pressed="${S.filter === k}">${l} <span class="count num">${all.filter(pass[k]).length}</span></button>`).join('') + `</div>`;
      const body = !shown.length
        ? h.panel('', '', h.empty(S.filter === 'need' ? 'Nothing needs you right now. Approvals and sign-ins show up here first.' : 'Nothing here yet. Agent finishes, approvals and connector alerts show up here.',
          S.filter === 'all' ? '' : h.button('Show all', { attrs: 'data-nf-filter="all"' })), { status: 'off' })
        : (need.length ? h.panel('Needs you', `${need.length} waiting`, rows(need),
            { status: 'you', head: h.button('Open Jobs', { variant: 'ghost', size: 'sm', attrs: 'data-nf-go="jobs"' }) }) : '') +
          (today.length ? h.panel('Today', unreadOf(today) ? `${unreadOf(today)} unread` : 'All read', rows(today), { status: unreadOf(today) ? 'run' : 'ok' }) : '') +
          (earlier.length ? h.panel('Earlier', 'This week', rows(earlier), { status: 'none' }) : '');

      return h.pageHead('Notifications',
        c ? `${waiting ? `${waiting} need${waiting === 1 ? 's' : ''} you, ` : ''}${c} unread since this morning’s briefing.` : 'You’re caught up. New finishes and approvals land here.',
        (N.canPush && N.canPush() ? h.button('Turn on phone alerts', { attrs: 'data-nf-act="push"' }) : '') +
        h.button('Mark all read', { icon: 'check', attrs: `data-nf-act="all"${c ? '' : ' disabled'}` })) +
        chips + `<div class="stack nf-list">${body}</div>`;
    },
    mount(el) {
      const open = (r) => {
        const n = N.list().find(x => x.id === r.dataset.id);
        if (!n) return;
        if (!n.read) N.markRead(n.id);
        if (n.link) H.navigate(n.link[0], n.link[1]);
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-nf-filter],[data-nf-act],[data-nf-go],.nf-row');
        if (!t) return;
        const a = t.dataset.nfAct;
        if (t.dataset.nfFilter) { S.filter = t.dataset.nfFilter; H.rerender(); }
        else if (t.dataset.nfGo) H.navigate('command', 'jobs');
        else if (a === 'all') N.markRead();
        else if (a === 'push') N.enablePush().then(ok => { H.toast(ok ? 'Phone alerts are on' : 'Phone alerts are off. You can turn them on in iPhone Settings, Notifications, Helios.'); H.rerender(); }, () => H.toast('Couldn’t turn on phone alerts'));
        else if (a === 'apps') {
          N.markRead(t.dataset.id);
          (H.state.command || (H.state.command = {})).jobFilter = { tool: 'all', status: 'need' };
          H.navigate('command', 'jobs');
        } else if (a === 'mcp' && H.approveMcp) { N.markRead(t.dataset.id); H.approveMcp(N.sync); }
        else if (!a) open(t);
      });
      el.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('nf-row')) { e.preventDefault(); open(e.target); }
      });
    }
  };

  /* the page follows the store while it is open (subscribed once, at load) */
  H.on('notify', () => { if (H.current.section === 'command' && H.current.page === 'inbox') H.rerender(); });
  H.addViews('command', { inbox });
})();
