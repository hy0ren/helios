/* US stock sentiment and a market-cap-weighted S&P 500 treemap. Provider snapshots are shared by both views. */
(function () {
  const H = window.Helios, h = H.h, mk = H.mk, esc = h.esc;
  const state = { sentiment: null, heatmap: null }, fmt = n => mk.fmt.number(n, 0);
  const stamp = iso => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const pct = n => n == null ? 'No change data' : `${n > 0 ? '+' : ''}${mk.fmt.number(n, 2)}%`;
  const tone = n => n == null ? 'missing' : n <= -3 ? 'down3' : n <= -1 ? 'down2' : n < -.05 ? 'down1' : n <= .05 ? 'flat' : n < 1 ? 'up1' : n < 3 ? 'up2' : 'up3';
  const note = (v, minutes = 5) => v.status === 'stale' ? `Couldn’t refresh. Showing the last good snapshot, fetched ${stamp(v.fetchedAt)}.` : `Fetched ${stamp(v.fetchedAt)}. Checks every ${minutes} minutes while visible.`;
  function empty(kind, source) {
    return h.empty(`${source} ${kind} is unavailable right now. Helios will check again while this page is open.`);
  }
  function sentiment() {
    const v = state.sentiment, d = v?.data;
    let body = !v ? h.skeletonRows(3) : !d ? empty('Fear & Greed', 'FearGreedChart') : `<div class="mm-fg"><div class="mm-fg-main"><div class="mm-score"${h.ai(`FearGreedChart US sentiment index\n${fmt(d.score)} out of 100.`, 'metric')} tabindex="0"><b class="num" data-mood-score>${fmt(d.score)}</b><span>${esc(d.rating)}<small>out of 100</small></span></div>` +
      `<div class="mm-scale" role="meter" aria-label="FearGreedChart US Fear and Greed" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.score}" aria-valuetext="${esc(d.rating)}"><i style="left:${Math.max(0, Math.min(100, d.score))}%"></i></div><div class="mm-scale-labels"><span>Extreme fear</span><span>Neutral</span><span>Extreme greed</span></div></div>` +
      `<div class="mm-history">${[['Previous close', d.previousClose], ['1 week ago', d.week], ['1 month ago', d.month], ['1 year ago', d.year]].map(([label, n]) => `<span class="stat-card">${label}<b class="num">${n == null ? '—' : fmt(n)}</b></span>`).join('')}</div><p class="mm-meta">Provider snapshot as of ${esc(stamp(d.asOf))}.</p><p class="mm-meta">${esc(note(v, 15))}</p>`;
    return h.panel('Fear & Greed', 'US stocks', body, { status: v?.status === 'stale' ? 'warn' : 'none', cls: 'mm-sentiment', foot: '<a href="https://feargreedchart.com/" target="_blank" rel="noopener noreferrer">FearGreedChart</a>. Independent five-signal US stock index.' });
  }
  const rowsOf = () => state.heatmap?.data?.rows || [];
  function moversPanel(compact) {
    const rows = rowsOf().filter(r => r.pct != null), up = rows.filter(r => r.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 5), down = rows.filter(r => r.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, 5);
    const list = (title, picks) => `<div class="mm-mv-col"><p class="mm-mv-h">${title}</p>${picks.length ? picks.map(r => `<a class="mm-mv" href="${esc(mk.href(r.symbol))}"><b>${esc(r.symbol)}</b>${compact ? '' : `<span>${esc(r.name)}</span>`}${h.delta(r.pct)}</a>`).join('') : '<p class="mm-meta">None today.</p>'}</div>`;
    return h.panel('Biggest movers', 'S&P 500 companies', !state.heatmap ? h.skeletonRows(5) : rows.length ? `<div class="mm-mv-cols">${list('Gainers', up)}${list('Decliners', down)}</div>` : empty('movers', 'Finviz'), { status: 'none', cls: compact ? 'mm-movers mm-compact' : 'mm-movers' });
  }
  function sectorPanel() {
    const by = groups(rowsOf(), 'sector').map(s => { const known = s.rows.filter(r => r.pct != null); return { name: s.name, value: s.value, up: known.filter(r => r.pct > 0).length, down: known.filter(r => r.pct < 0).length, avg: weighted(s.rows) }; }).sort((a, b) => b.value - a.value);
    if (!by.length) return '';
    return h.panel('Sectors', 'Largest first', `<table class="table"><thead><tr><th>Sector</th><th class="r">Up</th><th class="r">Down</th><th class="r">Average change</th></tr></thead><tbody>${by.map(s => `<tr><td><button type="button" class="mm-sec" data-sector-pick="${esc(s.name)}" aria-pressed="false">${esc(s.name)}</button></td><td class="r num">${s.up}</td><td class="r num">${s.down}</td><td class="r">${s.avg == null ? '—' : h.delta(s.avg)}</td></tr>`).join('')}</tbody></table>`, { status: 'none', cls: 'mm-sectors', foot: 'Average change is weighted by market capitalization. Select a sector to show only it on the map.' });
  }
  function mapPanel(full) {
    const v = state.heatmap, rows = v?.data?.rows;
    const body = !v ? h.skeletonRows(6) : !rows ? empty('S&P 500 map', 'Finviz') :
      `<div class="mm-map-controls"><span>Daily change, previous close</span><label>Sector <select class="input" data-map-sector aria-label="Heat map sector"><option value="">All sectors</option>${[...new Set(rows.map(r => r.sector))].sort().map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label></div><div class="mm-breadth" data-map-breadth></div>` +
      `<div class="mm-map-wrap"><div class="mm-map${full ? ' mm-map-full' : ''}" data-map-canvas role="group" aria-label="S&P 500 companies, sized by market capitalization"></div><div class="mm-tip liquid" data-map-tip role="tooltip" hidden></div></div>` +
      `<div class="mm-foot"><div class="mm-legend" aria-label="Daily percentage change color legend"><div class="mm-legend-scale"><div class="mm-legend-bar">${['down3', 'down2', 'down1', 'flat', 'up1', 'up2', 'up3'].map(t => `<i data-tone="${t}"></i>`).join('')}</div><div class="mm-legend-labels"><span>−3%</span><span>0%</span><span>+3%</span></div></div><span class="mm-legend-missing"><i data-tone="missing"></i>No data</span></div>` +
      `<p class="mm-meta" data-map-count>${rows.length} companies. Area is market cap, color is today’s change.</p></div><p class="mm-meta">${esc(note(v))}</p>`;
    return h.panel(full ? 'Every company, by sector' : 'S&P 500 heat map', 'Daily performance', body,   /* full: the page title already names the map */
      { status: v?.status === 'stale' ? 'warn' : 'none', cls: 'mm-heatmap', head: full ? '' : '<a class="btn sm" href="#/briefing/heatmap">Expand map</a>', foot: '<a href="https://finviz.com/map.ashx?t=sec" target="_blank" rel="noopener noreferrer">Finviz</a>. Quotes may be delayed. Sector and industry groups; sizes use company market cap, not index weights.' });
  }

  // Squarified treemap: each row is packed along the short edge, minimizing the worst tile aspect ratio.
  function layout(items, box) {
    const total = items.reduce((n, x) => n + x.value, 0), area = box.w * box.h;
    if (!total || area <= 0) return [];
    const pending = items.map(x => ({ ...x, area: x.value / total * area })).sort((a, b) => b.area - a.area), out = [];
    let { x, y, w, h: height } = box, row = [];
    const worst = (r, side) => { const sum = r.reduce((s, v) => s + v.area, 0), a = r.map(v => v.area); return Math.max(side * side * Math.max(...a) / (sum * sum), sum * sum / (side * side * Math.min(...a))); };
    function place() {
      const sum = row.reduce((n, v) => n + v.area, 0), vertical = w >= height, side = vertical ? height : w, thick = sum / side;
      let offset = 0;
      for (const item of row) { const length = item.area / thick; out.push({ ...item, x: vertical ? x : x + offset, y: vertical ? y + offset : y, w: vertical ? thick : length, h: vertical ? length : thick }); offset += length; }
      if (vertical) { x += thick; w = Math.max(0, w - thick); } else { y += thick; height = Math.max(0, height - thick); }
      row = [];
    }
    while (pending.length) {
      const next = pending[0], side = Math.min(w, height);
      if (!row.length || worst([...row, next], side) <= worst(row, side)) row.push(pending.shift()); else place();
    }
    if (row.length) place(); return out;
  }
  const groups = (rows, key) => [...new Set(rows.map(r => r[key]))].map(name => { const members = rows.filter(r => r[key] === name); return { name, rows: members, value: members.reduce((n, r) => n + r.marketCap, 0) }; });
  const weighted = rows => { const known = rows.filter(r => r.pct != null), cap = known.reduce((n, r) => n + r.marketCap, 0); return cap ? known.reduce((n, r) => n + r.pct * r.marketCap, 0) / cap : null; };
  const bounds = b =>`left:${b.x}px;top:${b.y}px;width:${Math.max(0, b.w)}px;height:${Math.max(0, b.h)}px;`;
  function draw(canvas) {
    const all = state.heatmap?.data?.rows; if (!all || !canvas.isConnected || !canvas.clientWidth) return;
    const sector = canvas.closest('.mm-heatmap').querySelector('[data-map-sector]').value, rows = sector ? all.filter(r => r.sector === sector) : all;
    const known = rows.filter(r => r.pct != null), up = known.filter(r => r.pct > .05).length, down = known.filter(r => r.pct < -.05).length, flat = known.length - up - down;
    canvas.closest('.mm-heatmap').querySelector('[data-map-breadth]').innerHTML = `<div class="segbar mm-breadth-bar" aria-hidden="true">${[[up, 'go up'], [flat, 'flat'], [down, 'stop down']].filter(p => p[0] > 0).map(([n, t]) => `<i class="${t}" style="flex:${n}"></i>`).join('')}</div><p><b class="num">${up}</b> up, <b class="num">${down}</b> down, <b class="num">${flat}</b> unchanged${sector ? ` in ${esc(sector)}` : ''}</p>`;
    const width = canvas.clientWidth, height = canvas.clientHeight, html = [];
    for (const s0 of layout(groups(rows, 'sector'), { x: 0, y: 0, w: width, h: height })) {
      // A 2px inset on each side leaves a 4px gutter of map background between sectors.
      const s = { ...s0, x: s0.x + 2, y: s0.y + 2, w: Math.max(0, s0.w - 4), h: Math.max(0, s0.h - 4) }, avg = weighted(s.rows), sign = avg > 0 ? '+' : avg < 0 ? '−' : '';
      const head = s.w > 85 && s.h > 45 ? 20 : 0;
      if (head) html.push(`<span class="mm-sector" style="${bounds({ ...s, h: head })}"><span class="mm-sector-name">${esc(s.name)}</span>${avg == null ? '' :` <em class="num ${avg > 0 ? 'up' : avg < 0 ? 'down' : ''}">${sign}${Math.abs(avg).toFixed(2)}%</em>`}</span>`);
      for (const g of layout(groups(s.rows, 'industry'), { x: s.x, y: s.y + head, w: s.w, h: Math.max(0, s.h - head) })) {
        const gh = g.w > 100 && g.h > 65 ? 15 : 0;
        if (gh) html.push(`<span class="mm-industry" style="${bounds({ ...g, h: gh })}">${esc(g.name)}</span>`);
        for (const b of layout(g.rows.map(r => ({ row: r, value: r.marketCap })), { x: g.x, y: g.y + gh, w: g.w, h: Math.max(0, g.h - gh) })) {
          const r = b.row, label = `${r.symbol}, ${r.name}, ${pct(r.pct)}, ${r.sector}, ${r.industry}`, readable = b.w >= 34 && b.h >= 18, detail = b.w >= 48 && b.h >= 38;
          html.push(`<a class="mm-tile" data-symbol="${esc(r.symbol)}" data-tone="${tone(r.pct)}" href="${esc(mk.href(r.symbol))}" style="${bounds(b)}--mm-font:${Math.max(11, Math.min(18, Math.min(b.w / 5, b.h / 3.6)))}px" aria-label="${esc(label)}"${h.ai(`${r.symbol}\nDaily change ${pct(r.pct)}. Market cap ${mk.fmt.compact(r.marketCap)}.`, 'metric')}>${readable ? `<span>${esc(r.symbol)}</span>${detail ? `<b class="num">${pct(r.pct)}</b>` : ''}` : ''}</a>`);
        }
      }
    }
    // Keep keyboard focus on a company across refreshes and responsive relayout.
    const focused = canvas.contains(document.activeElement) ? document.activeElement.dataset.symbol : null;
    canvas.innerHTML = html.join(''); canvas.parentNode.querySelector('[data-map-tip]').hidden = true;
    if (focused) [...canvas.querySelectorAll('[data-symbol]')].find(n => n.dataset.symbol === focused)?.focus({ preventScroll: true });
    canvas.closest('.mm-heatmap').querySelector('[data-map-count]').textContent = `${rows.length} companies. Area is market cap, color is today’s change.`;
  }
  mk.drawMaps = root => root.querySelectorAll('[data-map-canvas]').forEach(draw);
  function sample() {
    state.sentiment = { source: 'FearGreedChart', status: 'ok', fetchedAt: '2026-11-09T15:00:00Z', data: { score: 38, rating: 'Fear', asOf: '2026-11-09T14:55:00Z', previousClose: 42, week: 48, month: 61, year: 50 } };
    const sectors = ['Technology', 'Financial', 'Communication services', 'Consumer cyclical', 'Healthcare', 'Industrials', 'Consumer defensive', 'Energy', 'Utilities', 'Real estate', 'Basic materials'];
    const leaders = ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'BRK-B', 'AVGO', 'TSLA', 'JPM', 'LLY'];
    state.heatmap = { source: 'Finviz', status: 'ok', fetchedAt: '2026-11-09T15:00:00Z', data: { rows: Array.from({ length: 503 }, (_, i) => ({ symbol: leaders[i] || `S${i}`, name: leaders[i] || `Sample company ${i}`, sector: sectors[i < 3 ? 0 : i % 11], industry: i % 2 ? 'Services' : 'Products', marketCap: i < 11 ? 5e12 / (1 + i * .4) : 2e11 / (1 + i / 25), pct: +(Math.sin(i * 2.1) * 3.5).toFixed(2) })) } };
  }
  mk.mood = (full = false) => {
    if (!H.live && !state.heatmap) sample();
    const gauge = `<div data-mood-slot="sentiment">${sentiment()}</div>`, left = `<div class="mm-left">${gauge}<div data-mood-slot="movers">${moversPanel(true)}</div></div>`, map = `<div data-mood-slot="heatmap">${mapPanel(full)}</div>`;
    return `<div class="mm-panels${full ? ' mm-full' : ''}" data-mood-panels>${full ? map + gauge + `<div data-mood-slot="movers">${moversPanel()}</div><div data-mood-slot="sectors">${sectorPanel()}</div>` : left + map}</div>`;
  };
  mk.loadMood = (root, full = false) => {
    let disposed = false, frame;
    const pending = new Set();
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => mk.drawMaps(root)); }); observer.observe(root);
    const sync = () => { const on = root.querySelector('[data-map-sector]')?.value ?? ''; root.querySelectorAll('[data-sector-pick]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sectorPick === on))); };
    const paint = key => {
      const node = root.querySelector(`[data-mood-slot="${key}"]`); if (!node || disposed) return;
      const selected = key === 'heatmap' ? node.querySelector('[data-map-sector]')?.value : null;
      const selectFocused = document.activeElement?.matches('[data-map-sector]');
      const tileFocused = node.contains(document.activeElement) ? document.activeElement.dataset.symbol : null, pickFocused = node.contains(document.activeElement) ? document.activeElement.dataset.sectorPick : null;
      node.innerHTML = { sentiment, heatmap: () => mapPanel(full), movers: () => moversPanel(!full), sectors: sectorPanel }[key]();
      const select = node.querySelector('[data-map-sector]'); if (select && selected) select.value = selected;
      if (key === 'heatmap') mk.drawMaps(root);
      if (selectFocused && select) select.focus({ preventScroll: true });
      if (tileFocused) [...node.querySelectorAll('[data-symbol]')].find(n => n.dataset.symbol === tileFocused)?.focus({ preventScroll: true });
      if (pickFocused) [...node.querySelectorAll('[data-sector-pick]')].find(n => n.dataset.sectorPick === pickFocused)?.focus({ preventScroll: true });
    };
    async function load(keys = ['sentiment', 'heatmap']) {
      if (disposed) return;
      await Promise.all(keys.map(async key => {
        if (pending.has(key)) return;
        pending.add(key);
        try { const v = await H.call('GET', '/api/markets/' + key); if (!disposed) state[key] = v; }
        catch { if (!disposed) state[key] = state[key]?.data ? { ...state[key], status: 'stale' } : { status: 'unavailable', data: null }; }
        finally { pending.delete(key); }
        if (!disposed) { paint(key); if (key === 'heatmap') { paint('movers'); paint('sectors'); sync(); } }
      }));
    }
    const change = e => { if (e.target.matches('[data-map-sector]')) { mk.drawMaps(root); sync(); } }; root.addEventListener('change', change);
    const pick = e => {
      const b = e.target.closest('[data-sector-pick]'), select = root.querySelector('[data-map-sector]'); if (!b || !select) return;
      select.value = select.value === b.dataset.sectorPick ? '' : b.dataset.sectorPick; mk.drawMaps(root); sync();
    }; root.addEventListener('click', pick);
    /* a card for the tile under the pointer or focus; the card stays inside the map */
    const show = e => {
      const t = e.target.closest?.('.mm-tile'), r = t && rowsOf().find(x => x.symbol === t.dataset.symbol); if (!r) return;
      const wrap = t.closest('.mm-map-wrap'), card = wrap.querySelector('[data-map-tip]'), w = wrap.getBoundingClientRect(), a = t.getBoundingClientRect();
      card.innerHTML = `<p><b>${esc(r.symbol)}</b> ${esc(r.name)}</p><p class="num">${pct(r.pct)}</p><p>${esc(r.sector)}, ${esc(r.industry)}</p><p>Market cap <span class="num">${mk.fmt.compact(r.marketCap)}</span></p>`;
      card.hidden = false;
      const x = Math.max(0, Math.min(a.left - w.left + a.width / 2 - card.offsetWidth / 2, w.width - card.offsetWidth)), below = a.bottom - w.top + 6;
      card.style.left = x + 'px'; card.style.top = Math.max(0, below + card.offsetHeight > w.height ? a.top - w.top - card.offsetHeight - 6 : below) + 'px';
    };
    const hide = e => { if (e.target.closest?.('.mm-tile') && !e.relatedTarget?.closest?.('.mm-tile')) root.querySelectorAll('[data-map-tip]').forEach(c => { c.hidden = true; }); };
    const events = [['mouseover', show], ['focusin', show], ['mouseout', hide], ['focusout', hide]]; events.forEach(([n, f]) => root.addEventListener(n, f));
    mk.drawMaps(root); if (H.live) load();
    const polls = H.live ? [['sentiment', 900000], ['heatmap', 300000]].map(([key, ms]) => setInterval(() => { if (!document.hidden && root.isConnected) load([key]); }, ms)) : [];
    return () => { disposed = true; polls.forEach(clearInterval); cancelAnimationFrame(frame); observer.disconnect(); root.removeEventListener('change', change); root.removeEventListener('click', pick); events.forEach(([n, f]) => root.removeEventListener(n, f)); };
  };
  H.addViews('briefing', { heatmap: { live: true, render: () => h.pageHead('S&P 500 heat map', 'The whole index at a glance. Daily moves grouped by sector and industry.') + mk.mood(true), mount: el => mk.loadMood(el, true) } });
})();
