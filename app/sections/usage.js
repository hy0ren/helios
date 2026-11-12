/* Usage: every subscription's limits, when they reset, and any resets you have banked. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const clock = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const date = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : Math.floor(m / 1440) + 'd ago'; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function card(t) {
    const windows = t.windows.map(w => `<div class="us-win"><div class="us-wh"><b>${esc(w.label)}</b><span class="num">${w.usedPct}% used, ${100 - w.usedPct}% left</span></div>${h.progress(w.usedPct, { size: 'sm', label: `${t.name} ${w.label} usage` })}<p class="us-reset">${w.resetsAt ? `Resets in ${H.usage.untilText(w.resetsAt)}, ${esc(clock(w.resetsAt))}` : 'This window has already reset'}</p></div>`).join('');
    const banked = !t.bankedKnown ? (t.status === 'ok' ? `<p class="us-note">${esc(t.name)} doesn’t report banked resets.</p>` : '') :
      t.banked.length ? `<h3 class="us-sub">${t.banked.length} banked ${t.banked.length === 1 ? 'reset' : 'resets'}</h3>` + t.banked.map(b => `<div class="us-bank"><span>${esc(b.title)}</span>${b.expiresAt ? `<span class="faint">Expires ${esc(date(b.expiresAt))}</span>` : ''}</div>`).join('') : '<p class="us-note">No banked resets.</p>';
    const facts = [t.plan && `${cap(t.plan)} plan`, t.credits && `${t.credits} credits`, t.seenAt && `Read ${ago(t.seenAt)}`].filter(Boolean).join(' · ');
    return h.panel(esc(t.name), esc(t.status === 'ok' ? facts : H.usage.short[t.status]), (windows || `<p class="us-note">${esc(t.note || 'Nothing to show yet.')}</p>`) + banked + (t.status === 'ok' && t.note ? `<p class="us-note">${esc(t.note)}</p>` : ''), { status: t.status === 'ok' ? (t.windows.some(w => w.usedPct >= 90) ? 'warn' : 'ok') : 'off' });
  }
  const view = { live: true,
    render() {
      const d = H.usage.get(), status = H.usage.status(), loading = status === 'loading';
      return h.pageHead('Usage', d ? `Your coding subscriptions, read ${ago(d.at)}.` : 'Your coding subscriptions.', h.button(loading ? 'Refreshing…' : 'Refresh', { size: 'sm', attrs: `data-us="refresh"${loading ? ' disabled' : ''}` })) +
        `<div class="us-grid">${d ? d.tools.map(card).join('') : h.panel('', '', status === 'error' ? h.empty('Usage couldn’t be loaded.') : h.skeletonRows(4), { status: 'none' })}</div>` +
        `<p class="us-foot">Helios reads these from each tool’s own app on this Mac. Nothing here spends any of your limits.</p>`;
    },
    mount(el) {
      const off = H.on('usage', () => H.rerender());
      if (H.usage.status() === 'idle') H.usage.load();
      const tick = setInterval(() => H.rerender(), 60000);
      const click = e => {
        const button = e.target.closest('[data-us="refresh"]'); if (!button) return;
        button.disabled = true; button.textContent = 'Refreshing…';
        H.usage.load(true);
        if (!H.live) H.rerender();
      };
      el.addEventListener('click', click);
      return () => { off(); clearInterval(tick); };
    } };
  H.addViews('command', { usage: view });
})();
