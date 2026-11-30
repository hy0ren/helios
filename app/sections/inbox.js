/* Command center > Notifications: the history behind the sidebar bell, read from Helios.notify (shell/25-notify.js).
   Grouped Needs you / Today / Earlier, a segmented filter, Mark all read; every row clicks through to its page. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews || !H.notify) return;
  const h = H.h, esc = h.esc, N = H.notify;
  const S = H.state.inbox || (H.state.inbox = { filter: 'all' });
  const FILTERS = [['all', 'All'], ['need', 'Needs you'], ['agents', 'Agents'], ['system', 'System']];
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

  /* first: the first Needs you row may carry the primary action; the rest get a secondary one */
  function row(n, first) {
    const act = ACTS[n.approve], asks = act && needs(n);
    const trail = N.resolved(n) ? `<span class="nf-done">Approved</span>`
      : asks ? h.button(act[0], { variant: first ? 'primary' : 'secondary', size: 'sm', attrs: `data-nf-act="${n.approve}" data-id="${n.id}"` }) : '';
    /* a connector that needs you gets a plain Reconnect that opens Linked accounts */
    const reconnect = needs(n) && !act && n.source === 'connector' ? h.button('Reconnect', { variant: 'secondary', size: 'sm', attrs: 'data-nf-reconnect' }) : '';
    const when = n.day === 'Today' ? n.time : `${n.day} ${n.time}`;
    return h.lrow(`${n.read ? '' : '<span class="sr-only">Unread: </span>'}${esc(n.title)}`,
      `${esc(n.by)}, ${esc(when)}${n.detail ? '. ' + esc(n.detail) : ''}`, trail + reconnect,
      { cls: 'nf-row click' + (n.read ? ' read' : ''), lead: needs(n) ? `<span class="nf-dot need"></span>` : '',
        attrs: `tabindex="0" role="link" data-id="${n.id}"${h.ai(`${n.title}\n${n.by}, ${when}. ${n.detail || ''}`, KIND[n.source], asks ? act[1] : '')}` });
  }
  const rows = (list, primary) => list.map((n, i) => row(n, primary && i === 0)).join('');
  const unreadOf = (list) => list.filter(n => !n.read).length;

  const inbox = {
    live: true,   /* everything comes from the notifications collection via H.notify */
    render() {
      const all = N.list(), shown = all.filter(pass[S.filter] || pass.all);
      const need = shown.filter(needs), rest = shown.filter(n => !needs(n));
      const today = rest.filter(n => n.day === 'Today'), earlier = rest.filter(n => n.day !== 'Today');
      const c = N.unread(), waiting = all.filter(needs).length;

      const seg = `<div class="seg nf-seg" role="group" aria-label="Show">` + FILTERS.map(([k, l]) =>
        `<button type="button" data-nf-filter="${k}" aria-pressed="${S.filter === k}">${l}</button>`).join('') + `</div>`;
      const body = !shown.length
        ? h.group('', h.empty(S.filter === 'need' ? 'Nothing needs you right now. Approvals and sign-ins show up here first.' : 'Nothing here yet. When an agent finishes or needs an approval, it shows up here.',
          S.filter === 'all' ? '' : h.button('Show all', { attrs: 'data-nf-filter="all"' })))
        : (need.length ? h.group('Needs you', rows(need, true), { sub: `${need.length} waiting`,
            actions: h.button('Open Jobs', { variant: 'ghost', size: 'sm', attrs: 'data-nf-go="jobs"' }) }) : '') +
          (today.length ? h.group('Today', rows(today), { sub: unreadOf(today) ? `${unreadOf(today)} unread` : 'All read' }) : '') +
          (earlier.length ? h.group('Earlier', rows(earlier), { sub: 'This week' }) : '');

      return h.pageHead('Notifications',
        c ? `${waiting ? `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you. ` : ''}${c} ${c === 1 ? 'is' : 'are'} unread since this morning’s briefing.` : 'You’re caught up. New finishes and approvals land here.',
        (N.canPush && N.canPush() ? h.button('Turn on phone alerts', { attrs: 'data-nf-act="push"' }) : '') +
        h.button('Mark all read', { icon: 'check', attrs: `data-nf-act="all"${c ? '' : ' disabled'}` })) +
        `<div class="u-col">${seg}<div class="nf-list">${body}</div></div>`;
    },
    mount(el) {
      const open = (r) => {
        const n = N.list().find(x => x.id === r.dataset.id);
        if (!n) return;
        if (!n.read) N.markRead(n.id);
        if (n.link) H.navigate(n.link[0], n.link[1]);
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-nf-filter],[data-nf-act],[data-nf-go],[data-nf-reconnect],.nf-row');
        if (!t) return;
        const a = t.dataset.nfAct;
        if (t.dataset.nfFilter) { S.filter = t.dataset.nfFilter; H.rerender(); }
        else if (t.dataset.nfGo) H.navigate('briefing', 'jobs');
        else if (t.hasAttribute('data-nf-reconnect')) H.navigate('connectors', 'linked');
        else if (a === 'all') N.markRead();
        else if (a === 'push') N.enablePush().then(ok => { H.toast(ok ? 'Phone alerts are on' : 'Phone alerts are off. You can turn them on in iPhone Settings, Notifications, Helios.'); H.rerender(); }, () => H.toast('Couldn’t turn on phone alerts'));
        else if (a === 'apps') {
          N.markRead(t.dataset.id);
          (H.state.command || (H.state.command = {})).jobFilter = { tool: 'all', status: 'need' };
          H.navigate('briefing', 'jobs');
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
