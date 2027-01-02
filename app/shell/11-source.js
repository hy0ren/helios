/* Live source: the brain's collections replace the fixtures unless mock mode (?mock=1 or file://).
   On start: H.data.load for every collection. SSE `data` events reload their collection; every SSE reconnect
   reloads all of them (events may have been missed). /api/health every 5 s drives H.conn:
   SSE open + health ok -> nominal (offline when internet:false); SSE closed or health failing 10 s -> unreachable. */
(function () {
  'use strict';
  const H = window.Helios;
  H.live = !H.auth.mock();
  if (!H.live) return;
  H.booting = true;   /* until the first load lands: pages show skeletons, not a misleading "nothing here yet" */
  const TYPES = ['agents', 'mail', 'events', 'proposals', 'chats', 'jobs', 'knowledge', 'connectors', 'runs', 'people', 'tools', 'projects', 'spaces', 'training', 'accounts', 'cards', 'holdings', 'transactions', 'notifications', 'notes'];
  const AWAY = 'Can’t reach the Mac Studio. Check your connection and try again';
  let signedOut = false;
  function expired() {
    if (signedOut) return;
    signedOut = true;
    H.auth.forget();
    location.reload();
  }
  H.auth.expired = expired;
  const get = async (path, signal) => {
    const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal, headers: H.auth.headers() });
    /* session gone (expired or signed out): drop the token and reload, which goes back through the sign-in gate */
    if (r.status === 401) { expired(); throw new Error(path + ': Helios answered 401'); }
    if (!r.ok) throw new Error(path + ': Helios answered ' + r.status);
    return r.json();
  };
  const brain = { list: (type) => get('/api/' + type) };
  const reload = () => Promise.allSettled(TYPES.map(t => H.data.load(t, brain)));   /* load() keeps old rows and records the error on failure */
  const refreshes = new Map();
  function queueRefresh(type) {
    if (signedOut) return;
    const active = refreshes.get(type);
    if (active) { active.pending = true; return; }
    const refresh = { pending: false, timer: setTimeout(flush, 50) };
    refreshes.set(type, refresh);
    H.data.load(type, brain);
    function flush() {
      if (!refresh.pending || signedOut) { refreshes.delete(type); return; }
      refresh.pending = false;
      refresh.timer = setTimeout(flush, 50);
      H.data.load(type, brain);
    }
  }

  let es, sseOpen = false, healthOk = false, internet = true, downSince = 0, opened = false;
  function settle() {
    if (sseOpen && healthOk) { downSince = 0; H.conn.syncedAt = Date.now(); H.conn.set(internet ? 'nominal' : 'offline'); return; }
    if (!healthOk && navigator.onLine === false) { downSince ||= Date.now(); H.conn.set('unreachable'); return; }   /* this device knows it has no network: no need to wait and see */
    if (!downSince) { downSince = Date.now(); setTimeout(settle, 10000); }
    else if (Date.now() - downSince >= 10000) H.conn.set('unreachable');
  }
  function connect() {
    es = new EventSource('/api/stream');
    es.onopen = () => {
      sseOpen = true;
      if (opened) {
        for (const refresh of refreshes.values()) clearTimeout(refresh.timer);
        refreshes.clear();
        H.emit('source', { type: 'reconnect' });
        reload();
      }
      opened = true;
      settle();
    };
    es.onerror = () => { sseOpen = false; H.voice?.studio({ state: 'standing-by' }); settle(); };
    es.addEventListener('voice', e => {
      let event; try { event = JSON.parse(e.data); } catch { return; }
      H.voice?.studio(event);
    });
    es.addEventListener('data', (e) => {
      let type; try { type = JSON.parse(e.data).type; } catch { return; }
      H.emit('source', { type });   /* sections with their own API (Comms) refetch on their type */
      if (TYPES.includes(type)) queueRefresh(type);
    });
  }
  /* A phone that slept comes back with streams that look open and are dead: reopen them all, each from where it was. */
  const muxes = [];
  function restart() { es.close(); sseOpen = false; connect(); muxes.forEach(m => m.reconnect()); }
  let healthRequest, polledAt = Date.now();
  function poll() {
    const slept = Date.now() - polledAt > 90000; polledAt = Date.now();   /* hidden, asleep or frozen for a while */
    if (slept) restart();
    return healthRequest ||= checkHealth().finally(() => { healthRequest = null; });
  }
  async function checkHealth() {
    try { const j = await get('/api/health', AbortSignal.timeout(4000)); healthOk = true; internet = j.internet !== false; H.conn.health = j; H.emit('health', j); }
    catch { healthOk = false; }
    if (es.readyState === EventSource.CLOSED && healthOk) connect();   /* a non-200 answer stops EventSource retrying */
    settle();
  }
  /* Writes to the brain (calendar edits, approvals, sends): session header, brain's own error text on failure. */
  H.call = async (method, path, body, headers, signal) => {
    const r = await fetch(path, { method, signal, credentials: 'same-origin', cache: 'no-store',
      headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers(), headers), body: body === undefined ? undefined : JSON.stringify(body) })
      .catch(e => { throw e instanceof TypeError ? Object.assign(new TypeError(AWAY), { away: true }) : e; });   /* the browser's own words are "Failed to fetch" */
    if (r.status === 401) { expired(); throw new Error('Signed out'); }
    const j = await r.json().catch(e => { if (signal?.aborted) throw e; return {}; });
    if (!r.ok) throw Object.assign(new Error(j.error || 'Helios answered ' + r.status), { status: r.status, now: j.now });   /* now: what the brain holds, when a save was refused as out of date */
    return j;
  };
  /* Many live streams over one connection: a browser holds at most six to the brain, so sixteen windows can't each keep one.
     follow(id, after, on) calls on(event, data) for that id's events after seq `after`, and on('gone') if the brain doesn't have it.
     The one connection reopens whenever what is followed changes, each id from its last seq; a dropped one after 1s, 2s, then every 5s. */
  H.mux = (url, param) => {
    const subs = new Map();   /* id -> Set of { seq, on } */
    let ctl = null, timer = 0, tries = 0;
    const later = ms => { clearTimeout(timer); timer = setTimeout(open, ms); };
    function frame(raw) {
      let event = 'message';
      const data = [];
      raw.split('\n').forEach(l => {
        if (l.startsWith('event:')) event = l.slice(6).trim();
        else if (l.startsWith('data:')) data.push(l.slice(5).trimStart());
      });
      if (!data.length) return;
      let p;
      try { p = JSON.parse(data.join('\n')); } catch { return; }
      const set = subs.get(p.id);
      if (!set) return;
      if (event === 'gone') { subs.delete(p.id); set.forEach(s => s.on('gone')); return; }
      if (p.live) { set.forEach(s => { try { s.on(event, p.data); } catch (err) { setTimeout(() => { throw err; }); } }); return; }   /* live-only (a model's reasoning): shown now, no seq of its own */
      set.forEach(s => { if (p.seq > s.seq) { s.seq = p.seq; try { s.on(event, p.data, p.replay === true); } catch (err) { setTimeout(() => { throw err; }); } } });   /* a render bug surfaces, the stream goes on */
    }
    function open() {
      clearTimeout(timer); ctl?.abort(); ctl = null;
      if (!subs.size || signedOut) return;
      const mine = ctl = new AbortController(), q = [...subs].map(([id, set]) => id + ':' + Math.min(...[...set].map(s => s.seq))).join(',');
      (async () => {
        try {
          const r = await fetch(url + '?' + param + '=' + q, { credentials: 'same-origin', cache: 'no-store', headers: H.auth.headers(), signal: mine.signal });
          if (r.status === 401) { if (ctl === mine) ctl = null; expired(); return; }
          if (!r.ok) throw new Error('Helios answered ' + r.status);
          tries = 0;
          const reader = r.body.getReader(), dec = new TextDecoder();
          let buf = '';
          for (;;) {
            const c = await reader.read();
            buf += dec.decode(c.value, { stream: !c.done });
            buf = buf.replace(/\r\n?/g, '\n');
            let at;
            while ((at = buf.indexOf('\n\n')) >= 0) { const raw = buf.slice(0, at); buf = buf.slice(at + 2); frame(raw); }
            if (c.done) { if (buf.trim()) frame(buf); break; }
          }
        } catch (e) { /* dropped, or reopened on purpose */ }
        if (ctl === mine && !signedOut) { ctl = null; later([1000, 2000, 5000][Math.min(tries++, 2)]); }
      })();
    }
    const mux = {
      follow(id, after, on) {
        const s = { seq: after, on };
        if (!subs.has(id)) subs.set(id, new Set());
        subs.get(id).add(s); later(0);
        return () => { const set = subs.get(id); if (!set || !set.delete(s)) return; if (!set.size) subs.delete(id); later(0); };
      },
      reconnect: () => later(0)
    };
    muxes.push(mux);
    return mux;
  };
  const setTreeBadge = (secId, pageId, text, tone) => {
    const sec = H.sections.find(x => x.id === secId);
    const node = sec && sec.tree.flatMap(n => n.items || [n]).find(n => n.id === pageId);
    if (!node || (node.badge?.text || '') === text) return;
    if (text) node.badge = { text, tone }; else delete node.badge;
    if (H.current.section && H.buildTree) H.buildTree(false);
  };
  H.on('data', ({ type }) => {
    if (type === 'jobs') {
      const n = H.data.list('jobs').filter(j => j.st === 'run').length;
      setTreeBadge('briefing', 'jobs', n ? n + ' running' : '', 'run');
    } else if (type === 'tools') {
      const st = H.data.list('tools').filter(t => !t.outside).flatMap(t => t.st || []);
      const n = st.filter(s => s === 'diff' || s === 'miss' || s === 'wait').length;
      setTreeBadge('plugins', 'overview', n ? `${n} to sync` : '', 'need');
    } else if (type === 'connectors') {
      const n = H.data.list('connectors').filter(c => c.need).length;
      setTreeBadge('connectors', 'health', n ? `${n} ${n === 1 ? 'issue' : 'issues'}` : '', 'need');
    }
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
    connect(); poll();
    // Keep the event stream alive, but let background tabs sleep between visits.
    let timer;
    function visibility() {
      clearInterval(timer);
      if (!document.hidden) { poll(); timer = setInterval(poll, 5000); }
    }
    document.addEventListener('visibilitychange', visibility);
    visibility();
    addEventListener('offline', poll);
    addEventListener('online', () => { if (!sseOpen || H.conn.readOnly) restart(); poll(); });
  });
})();
