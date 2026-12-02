/* The usage button by Sync: hover for a summary of each coding subscription, click for the full page. */
(function () {
  'use strict';
  const H = window.Helios;
  const SAMPLE = { at: new Date().toISOString(), tools: [
    { tool: 'claude', name: 'Claude', status: 'ok', plan: 'max', windows: [{ label: '5 hours', usedPct: 32, resetsAt: new Date(Date.now() + 9e6).toISOString() }, { label: 'Weekly', usedPct: 18, resetsAt: new Date(Date.now() + 3e8).toISOString() }], banked: [], bankedKnown: false },
    { tool: 'codex', name: 'Codex', status: 'ok', plan: 'plus', windows: [{ label: '5 hours', usedPct: 4, resetsAt: new Date(Date.now() + 14e6).toISOString() }, { label: 'Weekly', usedPct: 1, resetsAt: new Date(Date.now() + 4e8).toISOString() }], banked: [{ title: 'Full reset (Weekly + 5 hr)', expiresAt: new Date(Date.now() + 2e9).toISOString() }], bankedKnown: true },
    { tool: 'cursor', name: 'Cursor', status: 'signed-out', windows: [], banked: [], bankedKnown: false, note: 'Run cursor-agent login to connect it.' },
    { tool: 'antigravity', name: 'Antigravity', status: 'unavailable', windows: [], banked: [], bankedKnown: false, note: 'Installed, but Antigravity’s command line doesn’t report quota limits. Check usage in Antigravity.' } ] };
  let data = null, loaded = 0, loading = null, failed = false;
  function load(fresh = false) {
    if (!H.live) { data = SAMPLE; return Promise.resolve(data); }
    if (loading && (!fresh || loading.fresh)) return loading.promise;
    const current = { fresh }; loading = current;
    current.promise = (async () => {
      try {
        const reading = await H.call('GET', '/api/usage' + (fresh ? '?fresh=1' : ''));
        if (loading === current) { data = reading; loaded = Date.now(); failed = false; }
      } catch (_) { if (loading === current) failed = true; }
      if (loading === current) { loading = null; H.emit('usage', data); }
      return data;
    })();
    return current.promise;
  }
  const status = () => loading ? 'loading' : failed ? 'error' : data ? 'ready' : 'idle';
  const untilText = (iso) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60000); if (m <= 0) return 'soon'; if (m < 60) return m + ' min'; if (m < 1440) return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; return Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h'; };
  const short = { 'not-linked': 'No reading yet', 'signed-out': 'Not signed in', 'not-installed': 'Not installed', unavailable: 'Not reported' };
  const line = (t) => t.status !== 'ok' ? short[t.status] : t.windows.map(w => (w.label === '5 hours' ? '5h' : w.label === 'Weekly' ? 'Week' : w.label) + ' ' + w.usedPct + '%').join(' · ');
  H.usage = { load, get: () => data, status, untilText, short };
  let pop;
  const build = () => { pop.innerHTML = '<b class="up-h">Usage</b>' + (data ? data.tools.map(t => { const e = H.h.esc; const reset = t.windows[0] && t.windows[0].resetsAt; return `<div class="up-row"><span>${e(t.name)}</span><span class="num">${e(line(t))}</span>${reset ? `<small>5-hour limit resets in ${untilText(reset)}${t.banked.length ? ` · ${t.banked.length} banked` : ''}</small>` : ''}</div>`; }).join('') : `<div class="up-row"><span>${status() === 'error' ? 'Usage couldn’t be loaded.' : 'Reading your limits…'}</span></div>`) + '<small class="up-f">Click for details</small>'; };
  function show(b) {
    if (!pop) { pop = document.createElement('div'); pop.className = 'usage-pop'; pop.setAttribute('role', 'status'); document.body.append(pop); }
    build(); const r = b.getBoundingClientRect(); pop.style.left = (r.right + 10) + 'px'; pop.style.bottom = Math.max(8, innerHeight - r.bottom) + 'px'; pop.hidden = false;
    if (!data || Date.now() - loaded > 60000) load().then(() => { if (pop && !pop.hidden) build(); });
  }
  const hide = () => { if (pop) pop.hidden = true; };
  H.on('start', () => {
    const b = document.getElementById('rail-usage'); if (!b) return;
    ['pointerenter', 'focus'].forEach(k => b.addEventListener(k, () => show(b)));
    ['pointerleave', 'blur', 'click'].forEach(k => b.addEventListener(k, hide));
    load(); setInterval(load, 300000);
  });
})();
