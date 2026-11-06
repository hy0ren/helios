/* Live source: the brain's collections replace the fixtures unless mock mode (?mock=1 or file://).
   On start: H.data.load for every collection. SSE `data` {type} reloads that collection; every SSE reconnect
   reloads all of them (events may have been missed). /api/health every 5 s drives H.conn:
   SSE open + health ok -> nominal (offline when internet:false); SSE closed or health failing 10 s -> unreachable. */
(function () {
  'use strict';
  const H = window.Helios;
  H.live = !H.auth.mock();
  if (!H.live) return;
  const TYPES = ['agents', 'mail', 'events', 'proposals', 'chats', 'jobs', 'knowledge', 'connectors', 'runs', 'people', 'tools', 'projects', 'training', 'accounts', 'cards', 'holdings', 'transactions', 'notifications', 'notes'];
  let signedOut = false;
  const get = async (path, signal) => {
    const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store', signal, headers: H.auth.headers() });
    /* session gone (expired or signed out): drop the token and reload, which goes back through the sign-in gate */
    if (r.status === 401 && !signedOut) { signedOut = true; H.auth.forget(); location.reload(); }
    if (!r.ok) throw new Error(path + ': Helios answered ' + r.status);
    return r.json();
  };
  const brain = { list: (type) => get('/api/' + type) };
  const reload = () => TYPES.forEach(t => H.data.load(t, brain));   /* load() keeps old rows and records the error on failure */

  let es, sseOpen = false, healthOk = false, internet = true, downSince = 0, opened = false;
  function settle() {
    if (sseOpen && healthOk) { downSince = 0; H.conn.syncedAt = Date.now(); H.conn.set(internet ? 'nominal' : 'offline'); return; }
    if (!downSince) { downSince = Date.now(); setTimeout(settle, 10000); }
    else if (Date.now() - downSince >= 10000) H.conn.set('unreachable');
  }
  function connect() {
    es = new EventSource('/api/stream');
    es.onopen = () => { sseOpen = true; if (opened) { H.emit('source', { type: 'reconnect' }); reload(); } opened = true; settle(); };
    es.onerror = () => { sseOpen = false; H.voice?.studio({ state: 'standing-by' }); settle(); };
    es.addEventListener('voice', (e) => {
      let data; try { data = JSON.parse(e.data); } catch { return; }
      H.voice?.studio(data);
    });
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
  H.source = { reload, poll };
  H.on('start', () => {
    /* live: no sample data anywhere (a page still built on prototype content carries its own Sample badge) */
    document.querySelectorAll('.tb-sample').forEach(n => n.remove());
    TYPES.forEach(t => H.data.replace(t, []));   /* never show a fixture as live data, even if a load fails */
    reload(); connect(); poll(); setInterval(poll, 5000);
  });
})();
