/* Map: notes, people, projects and chats as a graph, with the same thing as lists for the keyboard and screen readers.
   Titles here can be private: no data-ai on this page, no path in the address, and nothing goes to a chat (30-panel.js, desktop/companion.mjs). */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc, LIMIT = 500, EVERY = 5000;
  const KIND = { project: 'Project', person: 'Person', chat: 'Chat', note: 'Note' }, TYPE = { project: 'projects', person: 'people', chat: 'chats' };
  const SOURCES = ['notes', 'people', 'projects', 'chats', 'reconnect'];
  const phone = matchMedia('(max-width:639px)');
  const S = () => H.state.map ||= { data: null, text: '', at: 0, selected: null, focus: null, all: false, query: '', show: { projects: true, people: true, chats: true, unconnected: false }, positions: new Map() };
  const count = (n, word) => n.toLocaleString('en-US') + ' ' + word + (n === 1 ? '' : 's');
  const box = (id, label, on) => `<label class="map-check"><ui-checkbox data-map-show="${id}" aria-label="${label}"${on ? ' default-checked' : ''}><ui-checkbox-indicator aria-hidden="true">${h.icon('check', 's14')}</ui-checkbox-indicator></ui-checkbox>${label}</label>`;
  const row = (n, act = '') => `<li><button type="button" class="map-note" data-path="${esc(n.path)}"><span>${esc(n.title)}</span><small>${esc(n.record || KIND[n.kind])}</small></button>${act}</li>`;
  const fix = (act, label, n) => h.button(label, { variant: 'ghost', size: 'sm', attrs: `data-map-fix="${act}" data-to="${esc(n.path)}" aria-label="${label}: ${esc(n.title)}"` });

  function page() {
    const { show, query } = S();
    return `<div class="map-cols">
      <div class="map-find">
        <input class="input" type="search" data-map-search aria-label="Search the map" placeholder="Search" autocomplete="off" spellcheck="false" value="${esc(query)}">
        <p class="map-found" role="status"></p><ul class="map-list" data-found></ul>
        <fieldset class="map-show"><legend>Show</legend>${box('projects', 'Projects', show.projects)}${box('people', 'People', show.people)}${box('chats', 'Chats', show.chats)}${box('unconnected', 'Unconnected', show.unconnected)}</fieldset>
      </div>
      <div class="map-graph">
        <div class="map-stage"><canvas aria-hidden="true"></canvas><div class="map-none" hidden></div></div>
        <div class="map-foot"><p class="map-status" role="status"></p>
          <div class="map-zoom" role="group" aria-label="Map view">${h.button('Show all', { size: 'sm', attrs: 'data-map="all" hidden' })}${h.button('', { variant: 'icon', icon: 'plus', attrs: 'data-map="in" aria-label="Zoom in" data-tip="Zoom in"' })}${h.button('', { variant: 'icon', icon: 'minus', attrs: 'data-map="out" aria-label="Zoom out" data-tip="Zoom out"' })}${h.button('Fit', { size: 'sm', attrs: 'data-map="fit"' })}</div></div>
        <ul class="map-key" aria-label="Key"><li><i class="k-project"></i>Project</li><li><i class="k-person"></i>Person</li><li><i class="k-note"></i>Note</li><li><i class="k-chat"></i>Chat</li><li><i class="k-line"></i>Linked or cited</li><li><i class="k-dash"></i>Mentioned</li></ul>
      </div>
      <section class="map-about" aria-label="Details"></section>
    </div>`;
  }

  function mount(el) {
    const root = el.querySelector('.map-root');
    if (!H.live) { root.innerHTML = h.empty('Connect to the brain to see your notes on the map.'); return; }
    const s = S(), off = new AbortController(), $ = sel => root.querySelector(sel);
    let graph = null, near = null, timer = 0, busy = false, stale = false;
    const number = path => s.data.nodes.findIndex(n => n.path === path);
    const chosen = () => { const n = s.selected === null ? -1 : number(s.selected); return n < 0 ? null : n; };

    /* Replace a list only when it changed, and give focus back to the same row. */
    const drawn = new WeakMap();
    function fill(node, html) {
      if (drawn.get(node) === html) return;
      const at = node.contains(document.activeElement) ? document.activeElement : null;
      node.innerHTML = html; drawn.set(node, html);
      if (!at) return;
      const { path, map } = at.dataset, same = [...node.querySelectorAll('button')].find(b => path ? b.dataset.path === path : map && b.dataset.map === map);
      (same || node.querySelector('h2') || $('[data-map-search]')).focus({ preventScroll: true });
    }

    function find() {
      const words = s.query.trim().toLowerCase().split(/\s+/).filter(Boolean), whole = words.join(' ');
      const rank = n => { const t = n.title.toLowerCase(); return t === whole ? 0 : t.startsWith(whole) ? 1 : 2; };
      const order = s.data.nodes.map((n, i) => [n, near.get(i).size]).filter(([n, links]) => words.length ? words.every(w => n.title.toLowerCase().includes(w)) : links);
      order.sort(([a, x], [b, y]) => (words.length ? rank(a) - rank(b) : 0) || y - x || (a.path < b.path ? -1 : 1));
      const top = order.slice(0, words.length ? 20 : 8);
      $('.map-found').textContent = !words.length ? top.length ? 'Most connected' : '' : order.length > top.length ? `${top.length} of ${count(order.length, 'result')}` : order.length ? count(order.length, 'result') : 'No notes with that title.';
      fill($('[data-found]'), top.map(([n]) => row(n)).join(''));
    }

    function details() {
      const n = chosen();
      if (n === null) return fill($('.map-about'), '<p class="map-hint">Choose a note to see its connections.</p>');
      const groups = { 'Added by you': new Set(), Linked: new Set(), 'Cited by': new Set(), Cites: new Set(), Mentions: new Set(), 'Mentioned in': new Set() }, note = s.data.nodes[n];
      for (const [from, to, why] of s.data.links) {
        if (from !== n && to !== n) continue;
        groups[why === 'added' ? 'Added by you' : why === 'linked' ? 'Linked' : why === 'cited' ? from === n ? 'Cites' : 'Cited by' : from === n ? 'Mentions' : 'Mentioned in'].add(from === n ? to : from);
      }
      for (const [from, to] of s.data.hidden || []) if (from === n || to === n) (groups['Hidden by you'] ||= new Set()).add(from === n ? to : from);
      const act = { 'Added by you': ['part', 'Remove'], Mentions: ['hide', 'Not related'], 'Mentioned in': ['hide', 'Not related'], 'Hidden by you': ['show', 'Show again'] };
      const byTitle = set => [...set].map(i => s.data.nodes[i]).sort((a, b) => a.title.localeCompare(b.title) || (a.path < b.path ? -1 : 1));
      fill($('.map-about'), `<h2 tabindex="-1">${esc(note.title)}</h2><p class="map-kind">${esc(note.record || KIND[note.kind])}</p>
        <div class="map-acts">${h.button('Open', { size: 'sm', attrs: 'data-map="open"' })}${h.button('Focus', { size: 'sm', attrs: `data-map="focus" aria-pressed="${!!s.focus}"` })}${h.button(s.joining ? 'Cancel' : 'Connect', { size: 'sm', attrs: 'data-map="join"' })}</div><p class="map-hint" role="status" data-map-note>${esc(s.note || '')}</p>` +
        (Object.entries(groups).filter(([, set]) => set.size).map(([name, set]) => `<h3>${name} <span class="num">(${set.size.toLocaleString('en-US')})</span></h3>${/^Mention/.test(name) ? '<p class="map-hint">Found by name, so it can be wrong. Low confidence until you verify the connection.</p>' : ''}<ul class="map-list">${byTitle(set).map(n => row(n, act[name] ? fix(...act[name], n) : '')).join('')}</ul>`).join('')
          || '<p class="map-hint">Nothing connects to this yet.</p>'));
    }

    function paint() {
      const n = chosen(), shown = { ...s.show, limit: s.all ? 0 : LIMIT, focus: s.focus ? n : null, selected: n };
      const picked = H.mapGraph.pick(s.data, shown), focused = shown.focus !== null, some = picked.nodes.length;
      graph.show(s.data, picked, n);
      const total = s.show.unconnected && !focused ? H.mapGraph.pick(s.data, { ...shown, limit: 0 }).nodes.length : picked.connected;
      const word = s.show.unconnected && !focused ? 'note' : 'connected note', seen = Math.min(some, total);
      $('.map-status').textContent = focused ? `Showing ${count(some, 'note')} within two steps of ${s.data.nodes[n].title}.`
        : seen < total ? `Showing ${seen.toLocaleString('en-US')} of ${count(total, word)}.` : `Showing ${count(total, word)}.`;
      const all = $('[data-map="all"]'); all.hidden = focused || total <= LIMIT; all.textContent = s.all ? `Show ${LIMIT}` : 'Show all';
      const none = $('.map-none'); none.hidden = some > 0;
      if (!some) fill(none, !s.data.nodes.length ? h.empty('No notes in the vault yet.') : s.data.links.length ? h.empty('Everything is hidden. Turn a kind back on to see it.')
        : h.empty('None of your notes are connected yet.', h.button('Show unconnected', { attrs: 'data-map="unconnected"' })));
    }

    function draw() {
      if (!graph) {
        root.innerHTML = page();
        graph = H.mapGraph.mount($('canvas'), { positions: s.positions, onSelect: n => select(s.data.nodes[n].path) });
        root.querySelectorAll('[data-map-show]').forEach(check => check.addEventListener('checkedchange', e => { s.show[check.dataset.mapShow] = e.detail.value === true; paint(); }));
      }
      near = H.mapGraph.neighbours(s.data);
      if (chosen() === null) s.selected = null;
      /* the phone opens as the list, with the graph focused on one note */
      if (phone.matches && s.selected === null && s.data.links.length) { s.selected = s.data.nodes.reduce((best, n, i) => near.get(i).size > near.get(best).size ? i : best, 0); s.selected = s.data.nodes[s.selected].path; s.focus ??= true; }
      find(); details(); paint();
    }
    /* Corrections are saved by the brain, then the map is read again. */
    async function correct(action, to, from = s.selected) {
      try { await H.call('POST', '/api/map', { action, from, to }); s.note = { hide: 'Hidden. The notes themselves haven’t changed.', show: 'Shown again.', join: 'Connected.', part: 'Removed.' }[action]; }
      catch (e) { s.note = e.message; }
      if (off.signal.aborted) return;
      await load(); if (graph) { details(); $('.map-about h2')?.focus(); }
    }
    function select(path, move) {
      if (s.joining && path !== s.joining) { const from = s.joining; s.joining = null; s.selected = from; void correct('join', path, from); return; }
      s.note = '';
      s.selected = path; details(); paint();
      if (move) { graph.center(chosen()); $('.map-about h2').focus(); }
    }
    function open() {
      const { path, title, kind, id, record } = s.data.nodes[chosen()];
      const route = { Mission:'command/missions?mission=', Decision:'command/timeline?decision=', Meeting:'briefing/meetings?meeting=' }[record];
      if (route) { location.hash = '/' + route + encodeURIComponent(path.split('/').pop().slice(0,-3)); return; }
      if (!id || !H.data.list(TYPE[kind]).some(r => r.id === id)) return H.readNote({ path, title, snippet: '' });
      if (kind === 'person') H.people.open(id); else H.navigate(TYPE[kind], id);
    }

    async function load() {
      clearTimeout(timer); timer = 0;
      if (document.hidden && s.data) { stale = true; return; }
      busy = true; stale = false; s.at = Date.now();
      const data = await H.call('GET', '/api/map', undefined, undefined, off.signal).catch(() => null), text = JSON.stringify(data);
      busy = false;
      if (off.signal.aborted) return;
      if (stale) soon();
      if (data && (text !== s.text || !graph)) { s.data = data; s.text = text; draw(); }
      /* a failed refresh leaves the map as it was */
      if (!data && !graph) root.innerHTML = h.empty('Couldn’t load the map.', h.button('Try again', { icon: 'refresh', attrs: 'data-map="retry"' }));
    }
    /* several saves at once ask once, and at most every 5 seconds */
    function soon() {
      if (busy) { stale = true; return; }
      timer ||= setTimeout(load, Math.max(300, s.at + EVERY - Date.now()));
    }

    root.addEventListener('input', e => { if (e.target.matches('[data-map-search]')) { s.query = e.target.value; find(); } });
    root.addEventListener('click', e => {
      const change = e.target.closest('[data-map-fix]')?.dataset;
      if (change) return void correct(change.mapFix, change.to);
      const note = e.target.closest('[data-path]'), act = e.target.closest('[data-map]')?.dataset.map;
      if (note) return select(note.dataset.path, true);
      if (act === 'open') open();
      else if (act === 'focus') { s.focus = !s.focus; graph.fit(); details(); paint(); }
      else if (act === 'join') { s.joining = s.joining ? null : s.selected; s.note = s.joining ? 'Search for the note to connect it to, then choose it.' : ''; details(); if (s.joining) $('[data-map-search]').focus(); }
      else if (act === 'in') graph.zoom(1.4);
      else if (act === 'out') graph.zoom(1 / 1.4);
      else if (act === 'fit') graph.fit();
      else if (act === 'all') { s.all = !s.all; paint(); }
      else if (act === 'unconnected') { $('[data-map-show="unconnected"]').checked = true; s.show.unconnected = true; paint(); $('[data-map-search]').focus(); }
      else if (act === 'retry') { root.innerHTML = h.skeletonRows(6); load(); }
    });
    const stop = H.on('source', ({ type }) => { if (SOURCES.includes(type)) soon(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && stale) soon(); }, { signal: off.signal });
    if (s.data) { draw(); if (Date.now() - s.at > EVERY) load(); else soon(); } else load();
    return () => { off.abort(); stop(); clearTimeout(timer); graph?.destroy(); };
  }

  H.addViews('map', { all: {
    live: true,
    renderOnData: false,
    render: () => h.pageHead('Map', 'How your notes, people, projects and chats connect.') + `<div class="map-root">${H.live ? h.skeletonRows(6) : ''}</div>`,
    mount,
  } });
})();
