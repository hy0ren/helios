/* Helios connection and sync status: one status for the whole frame.
   H.conn.state       'nominal' | 'syncing' | 'unreachable' | 'offline'
   H.conn.set(s)      change state (emits 'conn'); 'syncing' remembers the state to return to
   H.conn.sync()      "Sync now": a short syncing pass, then back to the settled state
   H.conn.queue(lbl)  call before running a command; true = queued (Studio unreachable), so don't run it now
   H.conn.syncedAt / H.conn.queued / H.conn.readOnly
   Live mode: shell/11-source.js drives the state from the brain (SSE + /api/health); H.conn.health is the last /api/health.
   Mock demo: '#/command/overview?conn=offline' (or unreachable, syncing), or Simulate in the chip's popover.
   The frame owns this status: titlebar chip + popover, a banner over the main sheet, the rail sync button.
   <html data-conn="…"> lets a page style itself (read-only etc.) without its own indicator. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = H.h.esc;
  const STATES = ['nominal', 'syncing', 'unreachable', 'offline'];
  const MIN = 60000;

  const C = H.conn = {
    state: 'nominal',
    settled: 'nominal',                   /* where 'syncing' returns to */
    syncedAt: Date.now() - 2 * MIN,       /* vault + connectors */
    queued: [],
    get readOnly() { return C.settled === 'unreachable'; },
    set(s) {
      if (!STATES.includes(s) || s === C.state) return;
      const was = C.settled;
      C.state = s;
      if (s !== 'syncing') C.settled = s;
      if (s === 'nominal' && was === 'unreachable') C.syncedAt = Date.now();
      if (s !== 'unreachable' && s !== 'syncing' && C.queued.length) {
        H.toast && H.toast(`Sent ${C.queued.length} queued ${C.queued.length === 1 ? 'command' : 'commands'}`);
        C.queued = [];
      }
      paint();
      H.emit('conn', C);
    },
    upFor(sec) { const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600); return d ? `${d}d ${h}h` : `${h}h ${Math.floor(sec % 3600 / 60)}m`; },
    queue(label) {
      if (C.settled !== 'unreachable') return false;
      C.queued.push(String(label || 'Command'));
      H.toast && H.toast(`Queued. It goes to the Mac Studio when it’s reachable`);
      paint();
      H.emit('conn', C);
      return true;
    },
    sync() {
      if (C.state === 'syncing') return;
      if (H.source) { H.source.reload(); H.source.poll(); }   /* live: ask the brain again; mock: the simulated pass below */
      const back = C.settled;
      C.set('syncing');
      setTimeout(() => {
        if (C.state !== 'syncing') return;   /* someone picked another state meanwhile */
        if (back !== 'unreachable') C.syncedAt = Date.now();
        C.set(back);
        if (!H.toast) return;
        if (back === 'unreachable') H.toast('Still can’t reach the Mac Studio. Showing cached data');
        else if (back === 'offline') H.toast('Synced the vault. Connectors wait for the internet');
        else H.toast('Vault and connectors synced just now');
      }, 1400);
    }
  };

  /* ---------- copy per state ---------- */
  const ago = (t) => {
    const m = Math.round((Date.now() - t) / MIN);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    return 'at ' + new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };
  const short = (t) => { const m = Math.round((Date.now() - t) / MIN); return m < 1 ? 'now' : m < 60 ? m + 'm' : Math.floor(m / 60) + 'h'; };
  const LOCAL = 'Helios General';
  const VIEW = {
    nominal: { dot: 'ok', label: 'Studio online', word: 'Online' },
    syncing: { dot: 'run', label: 'Syncing', word: 'Syncing' },
    unreachable: { dot: 'warn', label: 'Studio unreachable', word: 'No link' },
    offline: { dot: 'need', label: 'Offline, local models', word: 'Offline' }
  };
  function summary() {
    const s = C.settled, q = C.queued.length;
    if (C.state === 'syncing') return 'Syncing the vault and connectors with the Mac Studio.';
    if (s === 'unreachable') return `Can’t reach the Mac Studio over Tailscale. Showing data cached ${ago(C.syncedAt)}, read only.` +
      (q ? ` ${q} queued ${q === 1 ? 'command goes' : 'commands go'} out when it’s back.` : ' Commands you give now wait and go out when it’s back.');
    if (H.live) return s === 'offline' ? 'The Mac Studio has no internet. Vault data still syncs.' : `Mac Studio reachable, synced ${ago(C.syncedAt)}.`;
    if (s === 'offline') return `The Mac Studio has no internet. Agents are running on ${LOCAL} until the internet is back.`;
    return `Mac Studio reachable, cloud agents online, synced ${ago(C.syncedAt)}.`;
  }
  /* popover rows: [label, value, dot]. Live mode shows only what the brain reports; the rest says so. */
  const NOT_YET = 'Not connected yet';
  function rows() {
    const s = C.settled, un = s === 'unreachable', off = s === 'offline';
    if (H.live) return [
      ['Mac Studio', un ? 'Unreachable' : C.health ? 'Online, up ' + C.upFor(C.health.studio.uptime) : 'Online', un ? 'warn' : 'ok'],
      ['Internet', un ? 'Unknown' : off ? 'No internet' : C.health ? 'Online' : '—', un ? 'off' : off ? 'need' : C.health ? 'ok' : 'off'],
      ['Tailscale link', NOT_YET, 'off'],
      ['Cloud agents', NOT_YET, 'off'],
      ['Local models', NOT_YET, 'off'],
      ['Vault', un ? `Cached ${ago(C.syncedAt)}` : `Synced ${ago(C.syncedAt)}`, un ? 'off' : 'ok'],
      ['Connectors', NOT_YET, 'off']
    ].concat(C.queued.length ? [['Queued', `${C.queued.length} waiting to send`, 'need']] : []);
    return [
      ['Mac Studio', un ? 'Unreachable' : C.health ? 'Online, up ' + C.upFor(C.health.studio.uptime) : 'Online, up 4 days', un ? 'warn' : 'ok'],
      ['Tailscale link', un ? `No route from this phone, last seen ${ago(C.syncedAt)}` : 'Connected, 18 ms', un ? 'warn' : 'ok'],
      ['Cloud agents', un ? 'Unknown' : off ? 'Paused, no internet' : 'Claude Code and Codex online', un ? 'off' : off ? 'need' : 'ok'],
      ['Local models', un ? 'Unknown' : off ? `${LOCAL}, answering` : `${LOCAL}, loaded`, un ? 'off' : off ? 'run' : 'ok'],
      ['Vault', un ? `Cached ${ago(C.syncedAt)}` : `Synced ${ago(C.syncedAt)}`, un ? 'off' : 'ok'],
      ['Connectors', un ? `Cached ${ago(C.syncedAt)}` : off ? `Waiting for the internet, last ${ago(C.syncedAt)}` : `13 synced ${ago(C.syncedAt)}`, un ? 'off' : off ? 'need' : 'ok']
    ].concat(C.queued.length ? [['Queued', `${C.queued.length} waiting to send`, 'need']] : []);
  }

  /* ---------- paint the frame ---------- */
  let chip, banner, pop;
  function paint() {
    const v = VIEW[C.state], text = summary();
    document.documentElement.dataset.conn = C.settled;
    if (chip) {
      chip.dataset.conn = C.state;
      chip.innerHTML = `<span class="dot ${v.dot}"></span><span class="tc-l">${v.label}</span> <span class="tc-w">${v.word}</span> ` +
        (C.state === 'nominal' ? `<span class="tc-t num">${short(C.syncedAt)}</span>` : '') + H.icon('chevron-down', 'tc-c');
      chip.setAttribute('aria-label', v.label + (C.state === 'nominal' ? ' ' + short(C.syncedAt) : ''));
      chip.setAttribute('aria-description', text);
      chip.dataset.tip = text;
      chip.dataset.ai = `Connection status: ${v.label}\n${text}`;
    }
    const sync = $('#rail-sync');
    if (sync) {
      const t = C.settled === 'unreachable' ? `Studio unreachable, cached ${ago(C.syncedAt)}` : C.state === 'syncing' ? 'Syncing' : `Synced ${ago(C.syncedAt)}, click to sync now`;
      sync.dataset.conn = C.state; sync.dataset.tip = t; sync.setAttribute('aria-label', 'Sync now. ' + t);
    }
    if (banner) {
      const on = C.settled !== 'nominal', stale = !on && !!C.health?.restartNeeded;
      banner.hidden = !on && !stale;
      if (stale) {
        banner.dataset.conn = 'restart';
        banner.innerHTML = `<span class="dot need"></span><b>Helios needs a restart</b><span class="cb-t">The brain is older than its code, so some saves may fail until you restart it.</span>`;
      } else if (on) {
        const un = C.settled === 'unreachable';
        banner.dataset.conn = C.settled;
        banner.innerHTML = `<span class="dot ${un ? 'warn' : 'need'}"></span><b>${un ? 'Studio unreachable' : 'Offline'}</b>` +
          `<span class="cb-t">${esc(text.replace(/^[^.]*\. /, ''))}</span>` +
          `<span class="cb-act"><button type="button" class="btn btn-ghost sm" data-cb="details">Details</button>` +
          `<button type="button" class="btn btn-secondary sm" data-cb="sync"${C.state === 'syncing' ? ' disabled' : ''}>${un ? 'Retry' : 'Sync now'}</button></span>`;
      }
    }
    if (pop) fillPop();
  }

  /* ---------- popover ---------- */
  function fillPop() {
    const act = document.activeElement, inPop = pop.contains(act), key = inPop ? act.dataset.cp : null;
    const v = VIEW[C.state];
    pop.innerHTML = `<div class="cp-head"><span class="dot ${v.dot}"></span><b>${v.label}</b></div><p class="cp-sum">${esc(summary())}</p>` +
      `<dl class="cp-rows">${rows().map(([l, val, d]) => `<div><dt>${l}</dt><dd><span class="dot ${d}"></span>${esc(val)}</dd></div>`).join('')}</dl>` +
      `<div class="cp-foot">${H.live ? '' : '<button type="button" class="btn btn-ghost sm" data-cp="sim" aria-haspopup="menu">Simulate</button>'}` +
      `<button type="button" class="btn btn-secondary sm" data-cp="sync"${C.state === 'syncing' ? ' disabled' : ''}>${C.settled === 'unreachable' ? 'Retry' : 'Sync now'}</button></div>`;
    /* the rebuild destroys the focused button: put focus back on its twin, or on the first enabled one */
    if (inPop) (pop.querySelector(`[data-cp="${key}"]:not([disabled])`) || pop.querySelector('button:not([disabled])'))?.focus();
  }
  function closePop(refocus) {
    if (!pop) return;
    const p = pop; pop = null;
    chip.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    H.motion ? H.motion.exit(p, () => p.remove()) : p.remove();
    if (refocus) chip.focus();
  }
  const outside = (e) => { if (pop && !pop.contains(e.target) && !chip.contains(e.target) && !e.target.closest('.menu')) closePop(); };
  function openPop() {
    if (pop) { closePop(true); return; }
    pop = document.createElement('div');
    pop.className = 'conn-pop float';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Connection and sync');
    fillPop();
    ($('#layer') || document.body).appendChild(pop);
    const r = chip.getBoundingClientRect();
    pop.style.top = (r.bottom + 6) + 'px';
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + 'px';
    chip.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cp]'); if (!b) return;
      if (b.dataset.cp === 'sync') C.sync();
      else H.popMenu && H.popMenu(b, [['nominal', 'Studio reachable, cloud online'], ['syncing', 'Transient sync pass'], ['unreachable', 'Phone can’t reach the Studio'], ['offline', 'Studio up, internet down']]
        .map(([id, sub]) => ({ id, label: VIEW[id].label, sub, checked: C.state === id })), (it) => { C.set(it.id); if (pop) pop.querySelector('[data-cp="sim"]').focus(); });
    });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(true); } });
    if (H.motion) H.motion.enter(pop);
    pop.querySelector('[data-cp="sync"]').focus();
  }

  H.on('health', paint);
  H.on('start', () => {
    chip = $('#tb-conn');
    const main = $('#main-sheet');
    if (main) {
      banner = document.createElement('div');
      banner.className = 'conn-banner'; banner.id = 'conn-banner'; banner.hidden = true;
      banner.setAttribute('role', 'status');
      main.insertBefore(banner, main.firstChild);
      banner.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cb]'); if (!b) return;
        if (b.dataset.cb === 'sync') C.sync(); else if (!pop) openPop();
      });
    }
    if (chip) chip.addEventListener('click', openPop);
    paint();
    setInterval(() => { if (!pop && !(banner && banner.contains(document.activeElement))) paint(); }, 30000);   /* keeps "N min ago" honest; never rebuilds under focus */
  });
  /* ?conn=offline in the hash flips the state, for review */
  let fromQuery = null;
  H.on('render', (d) => {
    const q = d && d.query && d.query.conn;
    if (q && q !== fromQuery && !H.live) { fromQuery = q; C.set(q); }   /* live: the brain owns the state */
  });
})();
