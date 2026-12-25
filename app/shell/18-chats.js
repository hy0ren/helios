/* The Chats section lists the real saved chats (the same store the Helios panel writes to), newest first. */
(function () {
  'use strict';
  const H = window.Helios;
  const deleting = new Set();
  H.trashChat = async id => {
    if (!H.live || deleting.has(id)) return;
    deleting.add(id);
    try {
      await H.call('DELETE', '/api/chats/' + encodeURIComponent(id));
      H.toast('Moved chat to Trash', { action: { label: 'View Trash', run: () => H.navigate('command', 'trash') } });
    } catch (e) { H.toast(e.message); }
    finally { deleting.delete(id); }
  };
  H.on('start', () => {
    document.querySelector('#tree').addEventListener('click', e => {
      const button = e.target.closest('[data-chat-trash]');
      if (!button) return;
      e.preventDefault(); button.disabled = true;
      H.trashChat(button.dataset.chatTrash).finally(() => { button.disabled = false; });
    });
  });
  /* project sessions (harness notes in the same store) list under Projects, never as chats */
  const chats = pids => H.data.list('chats').filter(c => !pids.has(c.id) && c.type !== 'harness').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  H.chatsTree = () => {
    const sec = H.sections.find(s => s.id === 'chats'), projects = H.workspace && H.workspace.projects ? H.workspace.projects() : [], pids = new Set(projects.map(p => p.id));
    const state = {}, BADGE = { run: { text: 'Working', tone: 'run' }, you: { text: 'Needs you', tone: 'need' } };
    const groupWorking = H.prefs?.flag('workingGroup');
    if (H.workspace) H.workspace.windows().forEach(w => { if (w.leaf.kind !== 'sub') state[w.leaf.id] = BADGE[w.pane.state()]; });
    const list = chats(pids);
    /* pinned chats lead Recent; archived ones wait, closed, at its end */
    const row = c => ({ id: c.id, label: c.title || 'Untitled chat', icon: c.pinned ? 'pin' : 'message', kind: 'note', badge: state[c.id] });
    const open = list.filter(c => !c.archived).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)), shelved = list.filter(c => c.archived);
    sec.tree = [{ group: true, label: 'Recent', items: [...open.map(row), ...(shelved.length
      ? [{ group: true, key: 'archived-chats', label: 'Archived chats', defaultClosed: true, items: shelved.map(row) }] : [])] }];
    /* Linked checkouts share their project's folder row. Regular directories keep their own. */
    const organization = H.workspace?.projectOrganization?.() || [];
    const archived = new Set(organization.filter(p => p.archived).map(p => p.folder));
    const pinned = new Set(organization.filter(p => p.pinned && !p.archived).map(p => p.folder));
    const dirs = new Map([...pinned].map(folder => [folder, []]));
    projects.forEach(p => {
      const folder = p.projectRoot || p.cwd;
      if (p.sideOf || archived.has(folder)) return;
      if (!dirs.has(folder)) dirs.set(folder, []);
      const badge = p.workspaceState === 'working' ? BADGE.run : p.workspaceState === 'attention' ? BADGE.you
        : !p.workspaceState ? state[p.id] || ({ thinking:BADGE.run, running:BADGE.run, waiting:BADGE.you })[p.state] : undefined;
      dirs.get(folder).push({ id: p.id, label: p.title, icon: p.pinned && !p.archived && !p.snoozedUntil ? 'pin' : 'terminal',
        kind: 'note', badge, activityAt: p.workspaceActivityAt ?? (Date.parse(p.updatedAt) || 0),
        pinned: !!p.pinned, archived: !!p.archived, settled: !!p.settled, snoozedUntil: p.snoozedUntil });
    });
    const tail = (d, n) => String(d).split('/').filter(Boolean).slice(-n).join('/') || String(d);
    const name = d => { let n = 1; while (n < String(d).split('/').length && [...dirs.keys()].some(o => o !== d && tail(o, n) === tail(d, n))) n++; return tail(d, n); };
    const folders = [...dirs].map(([d, items]) => {
      const current = items.filter(i => !i.archived && !i.settled && !i.snoozedUntil);
      const isWorking = i => groupWorking && !i.pinned && i.badge === BADGE.run;
      const working = current.filter(isWorking);
      const active = current.filter(i => !isWorking(i)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (groupWorking ? b.activityAt - a.activityAt : 0));
      const settled = items.filter(i => i.settled && !i.archived && !i.snoozedUntil);
      const snoozed = items.filter(i => i.snoozedUntil && !i.archived);
      const saved = items.filter(i => i.archived);
      return { group: true, key: 'folder:' + d, label: name(d), icon: pinned.has(d) ? 'pin' : 'folder', tip: d,
        badge: current.find(i => i.badge === BADGE.you)?.badge || current.find(i => i.badge)?.badge,
        items: [...active, { add: 'ws-project:' + d, label: 'New session' }, ...(working.length
          ? [{ group: true, key: 'working-sessions:' + d, label: 'Working', defaultClosed: true, items: working }] : []), ...(settled.length
          ? [{ group: true, key: 'settled-sessions:' + d, label: 'Settled chats', defaultClosed: true, items: settled }] : []), ...(snoozed.length
          ? [{ group: true, key: 'snoozed-sessions:' + d, label: 'Snoozed chats', defaultClosed: true, items: snoozed }] : []), ...(saved.length
          ? [{ group: true, key: 'archived-sessions:' + d, label: 'Archived sessions', defaultClosed: true, items: saved }] : [])] };
    });
    if (H.workspace && H.workspace.newProject) sec.tree.unshift({ group: true, label: 'Projects', items: folders.concat(
      { add: 'ws-project', label: 'New project' }, { add: 'ws-organize-projects', label: 'Organize projects' },
      { add: 'ws-github-inbox', label: 'GitHub inbox' }) });
    if (H.workspace) sec.tree.unshift({ add: 'ws-chat', label: 'New chat' }, { add: 'ws-invisible', label: 'New invisible chat' });
    sec.def = (open[0] || list[0])?.id || 'start';
    if (H.buildTree && H.current.section) H.buildTree(false, false);
    if (!H.workspace && H.current.section === 'chats' && H.current.page !== 'start' && !list.some(c => c.id === H.current.page)) H.navigate('chats', sec.def);
  };
  H.on('data', ({ type }) => { if (type === 'chats' && H.live) H.chatsTree(); });
  H.on('prefs', ({ key }) => { if (key === 'workingGroup' && H.live) H.chatsTree(); });
  /* the start page lists the same chats as Recent, with where each one left off */
  const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  const last = c => c.sub || (Array.isArray(c.messages) && c.messages.length ? String(c.messages[c.messages.length - 1].text || '').slice(0, 140) : '');
  H.addViews('chats', { start: { live: true, render: () => {
    const { h } = H, pids = new Set(H.workspace?.projects?.().map(p => p.id) || []), list = chats(pids).filter(c => !c.archived);
    const start = h.button('New chat', { variant: 'primary', icon: 'plus', attrs: 'data-start-chat' });
    if (!list.length) return h.pageHead('Chats', 'Everything you talk about with Helios, in one place.') + h.empty('No chats yet. Start one here or in the Helios panel.', start);
    return h.pageHead('Chats', 'Everything you talk about with Helios, in one place.', start) + h.group('', list.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)).map(c =>
      h.lrow(h.esc(c.title || 'Untitled chat'), h.esc(last(c)), `<span class="num">${when(c.updatedAt)}</span>`,
        { href: '#/chats/' + encodeURIComponent(c.id), cls: 'ch-row', lead: `<span class="ch-ic">${H.icon(c.pinned ? 'pin' : 'message')}</span>` })).join(''));
  },
    mount(el) { el.addEventListener('click', e => { if (e.target.closest('[data-start-chat]')) H.panel.ask('', { title: 'New chat' }); }); } } });
})();
