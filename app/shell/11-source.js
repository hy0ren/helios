/* Live source: the brain's collections replace the fixtures unless mock mode (?mock=1 or file://).
   On start: H.data.load for every collection. SSE `data` {type} reloads that collection; every SSE reconnect
   reloads all of them (events may have been missed). /api/health every 5 s drives H.conn:
   SSE open + health ok -> nominal (offline when internet:false); SSE closed or health failing 10 s -> unreachable. */
(function () {
  'use strict';
  const H = window.Helios;
  H.live = !H.auth.mock();
  if (!H.live) return;
  H.booting = true;   /* until the first load lands: pages show skeletons, not a misleading "nothing here yet" */
  const TYPES = ['agents', 'mail', 'events', 'proposals', 'chats', 'jobs', 'knowledge', 'connectors', 'runs', 'people', 'tools', 'projects', 'spaces', 'training', 'accounts', 'cards', 'holdings', 'transactions', 'notifications', 'notes'];
  let signedOut = false;
  const get = async (path, signal) => {
    const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal, headers: H.auth.headers() });
    /* session gone (expired or signed out): drop the token and reload, which goes back through the sign-in gate */
    if (r.status === 401 && !signedOut) { signedOut = true; H.auth.forget(); location.reload(); }
    if (!r.ok) throw new Error(path + ': Helios answered ' + r.status);
    return r.json();
  };
  const brain = { list: (type) => get('/api/' + type) };
  const reload = () => Promise.allSettled(TYPES.map(t => H.data.load(t, brain)));   /* load() keeps old rows and records the error on failure */

  let es, sseOpen = false, healthOk = false, internet = true, downSince = 0, opened = false;
  function settle() {
    if (sseOpen && healthOk) { downSince = 0; H.conn.syncedAt = Date.now(); H.conn.set(internet ? 'nominal' : 'offline'); return; }
    if (!downSince) { downSince = Date.now(); setTimeout(settle, 10000); }
    else if (Date.now() - downSince >= 10000) H.conn.set('unreachable');
  }
  function connect() {
    es = new EventSource('/api/stream');
    es.onopen = () => { sseOpen = true; if (opened) { H.emit('source', { type: 'reconnect' }); reload(); } opened = true; settle(); };
    es.onerror = () => { sseOpen = false; settle(); };
    es.addEventListener('data', (e) => {
      let type; try { type = JSON.parse(e.data).type; } catch { return; }
      if (TYPES.includes(type)) { H.emit('source', { type }); H.data.load(type, brain); }
    });
  }
  async function poll() {
    try { const j = await get('/api/health', AbortSignal.timeout(4000)); healthOk = true; internet = j.internet !== false; H.conn.health = j; H.emit('health', j); }
    catch { healthOk = false; }
    if (es.readyState === EventSource.CLOSED && healthOk) connect();   /* a non-200 answer stops EventSource retrying */
    settle();
  }
  /* Writes to the brain (calendar edits, approvals, sends): session header, brain's own error text on failure. */
  H.call = async (method, path, body, headers) => {
    const r = await fetch(path, { method, credentials: 'same-origin', cache: 'no-store',
      headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers(), headers), body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Helios answered ' + r.status);
    return j;
  };
  H.on('data', ({ type }) => {
    if (type !== 'jobs') return;
    const node = H.sections.find(x => x.id === 'command').tree.find(n => n.id === 'jobs'), n = H.data.list('jobs').filter(j => j.st === 'run').length, text = n ? n + ' running' : '';
    if ((node.badge?.text || '') === text) return;
    if (text) node.badge = { text, tone: 'run' }; else delete node.badge;
    if (H.current.section && H.buildTree) H.buildTree(false);
  });
  H.on('health', j => {
    const gb = v => v / 1e9, set = (g, used, total, big, unit, what) => { if (!g) return; const f = used / total; g.dataset.frac = f; const s = g.querySelector('svg'); if (s) s.innerHTML = H.gaugeSvg(f, true); const v = g.querySelector('.v'); if (v) v.innerHTML = `${big}<small>of ${unit}</small>`; g.dataset.tip = what; g.dataset.ai = what; };
    const [mem, disk] = document.querySelectorAll('#side-foot .gauge'), st = j.studio;
    if (!st) return;
    set(mem, st.memUsed, st.memTotal, Math.round(gb(st.memUsed)), Math.round(gb(st.memTotal)) + ' GB', `Memory: ${Math.round(gb(st.memUsed))} of ${Math.round(gb(st.memTotal))} GB in use`);
    const tb = gb(st.diskTotal) >= 1000, fmt = v => tb ? (gb(v) / 1000).toFixed(1) : Math.round(gb(v));
    set(disk, st.diskUsed, st.diskTotal, fmt(st.diskUsed), fmt(st.diskTotal) + (tb ? ' TB' : ' GB'), `Storage: ${fmt(st.diskUsed)} of ${fmt(st.diskTotal)} ${tb ? 'TB' : 'GB'} in use`);
  });
  H.source = { reload, poll };
  H.on('start', () => {
    /* live: no sample data anywhere (a page still built on prototype content carries its own Sample badge) */
    document.querySelectorAll('.tb-sample').forEach(n => n.remove());
    const clear = (nodes) => nodes.forEach(n => { delete n.badge; clear(n.items || n.kids || []); });
    H.sections.forEach(sec => clear(sec.tree));   /* the sidebar's sample badges; real ones are set from live data below */
    TYPES.forEach(t => H.data.replace(t, []));   /* never show a fixture as live data, even if a load fails */
    const booted = () => { if (H.booting) { H.booting = false; if (H.current.section) H.rerender(); } };
    reload().then(booted); setTimeout(booted, 6000);   /* a hung request must not hold the whole app on a skeleton */
    connect(); poll(); setInterval(poll, 5000);
  });
})();
