/* Usage: every subscription's limits, when they reset, and any resets you have banked. One column, one group per tool. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const clock = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  const date = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : Math.floor(m / 1440) + 'd ago'; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const meter = (pct, label) => h.meter(pct / 100, { thin: true, cls: 'us-meter', attrs: `role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(label)}"` });
  function win(t, w) {
    const reading = w.resetsAt ? `Resets in ${H.usage.untilText(w.resetsAt)}, ${clock(w.resetsAt)}` : 'This window has already reset';
    const trail = `<span class="num us-pct${w.usedPct >= 90 ? ' hot' : ''}">${w.usedPct}% used, ${100 - w.usedPct}% left</span>${meter(w.usedPct, `${t.name} ${w.label} usage`)}`;
    return h.lrow(esc(w.label), esc(reading), trail);
  }
  function card(t) {
    const facts = [t.plan && `${cap(t.plan)} plan`, t.credits && `${t.credits} credits`].filter(Boolean).join(', ');
    const rows = t.windows.map(w => win(t, w)).join('') || h.lrow(esc(t.note || 'Nothing to show yet.'), '', '');
    const banked = !t.bankedKnown ? (t.status === 'ok' ? h.lrow('Banked resets', esc(t.name) + ' doesn’t report banked resets.', '') : '')
      : t.banked.length ? t.banked.map(b => h.lrow(esc(b.title), b.expiresAt ? 'Expires ' + esc(date(b.expiresAt)) : '', '')).join('')
      : h.lrow('Banked resets', 'None banked.', '');
    const sub = t.status === 'ok' ? (t.note || '') : H.usage.short[t.status];
    const actions = [facts && `<span class="us-plan">${esc(facts)}</span>`].filter(Boolean).join('');
    return h.group(esc(t.name), rows + banked, { sub: esc(sub), actions });
  }
  const view = { live: true,
    render() {
      const d = H.usage.get(), status = H.usage.status(), loading = status === 'loading';
      return h.pageHead('Usage', d ? `Your coding subscriptions, read ${ago(d.at)}.` : 'Your coding subscriptions.', h.button(loading ? 'Refreshing…' : 'Refresh', { size: 'sm', attrs: `data-us="refresh"${loading ? ' disabled' : ''}` })) +
        '<div class="u-col">' +
        (d ? d.tools.map(card).join('') : h.group('', status === 'error' ? h.empty('Helios couldn’t read your usage just now. Try Refresh in a moment.') : h.skeletonRows(4))) +
        `<p class="us-foot">Helios reads these from each tool’s own app on this Mac. Nothing here spends any of your limits.</p></div>`;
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
