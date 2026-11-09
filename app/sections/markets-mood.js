/* US stock sentiment and a market-cap-weighted S&P 500 treemap. Provider snapshots are shared by both views. */
(function () {
  const H = window.Helios, h = H.h, mk = H.mk, esc = h.esc;
  const state = { sentiment: null, heatmap: null }, fmt = n => mk.fmt.number(n, 0);
  const stamp = iso => iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const pct = n => n == null ? 'No change data' : `${n > 0 ? '+' : ''}${mk.fmt.number(n, 2)}%`;
  const tone = n => n == null ? 'missing' : n <= -3 ? 'down3' : n <= -1 ? 'down2' : n < -.05 ? 'down1' : n <= .05 ? 'flat' : n < 1 ? 'up1' : n < 3 ? 'up2' : 'up3';
  const note = v => v.status === 'stale' ? `Couldn’t refresh. Showing the last good snapshot, fetched ${stamp(v.fetchedAt)}.` : `Fetched ${stamp(v.fetchedAt)}. Checks every 5 minutes while visible.`;
  function empty(kind, source) {
    return h.empty(`${source} ${kind} is unavailable right now. Helios will check again while this page is open.`);
  }
  function sentiment() {
    const v = state.sentiment, d = v?.data;
    let body = !v ? h.skeletonRows(3) : !d ? empty('Fear & Greed', 'CNN') : `<div class="mm-score"${h.ai(`US Fear & Greed index\n${fmt(d.score)} out of 100.`, 'metric')} tabindex="0"><b class="num" data-mood-score>${fmt(d.score)}</b><span>${esc(d.rating)}<small>out of 100</small></span></div>` +
      `<div class="mm-scale" role="meter" aria-label="CNN US Fear and Greed" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${d.score}" aria-valuetext="${esc(d.rating)}"><i style="left:${Math.max(0, Math.min(100, d.score))}%"></i></div><div class="mm-scale-labels"><span>Extreme fear</span><span>Neutral</span><span>Extreme greed</span></div>` +
      `<div class="mm-history">${[['Previous close', d.previousClose], ['1 week ago', d.week], ['1 month ago', d.month], ['1 year ago', d.year]].map(([label, n]) => `<span>${label}<b class="num">${n == null ? '—' : fmt(n)}</b></span>`).join('')}</div><p class="mm-meta">CNN reading as of ${esc(stamp(d.asOf))}.</p><p class="mm-meta">${esc(note(v))}</p>`;
    return h.panel('Fear & Greed', 'US stocks', body, { status: v?.status === 'stale' ? 'warn' : 'none', cls: 'mm-sentiment', foot: '<a href="https://www.cnn.com/markets/fear-and-greed" target="_blank" rel="noopener noreferrer">CNN Fear & Greed Index</a>. Seven stock-market indicators, not the crypto index.' });
  }
  function mapPanel(full) {
    const v = state.heatmap, rows = v?.data?.rows;
    const body = !v ? h.skeletonRows(6) : !rows ? empty('S&P 500 map', 'Finviz') :
      `<div class="mm-map-controls"><span>Daily change, previous close</span><label>Sector <select class="input" data-map-sector aria-label="Heat map sector"><option value="">All sectors</option>${[...new Set(rows.map(r => r.sector))].sort().map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label></div>` +
      `<div class="mm-map${full ? ' mm-map-full' : ''}" data-map-canvas role="group" aria-label="S&P 500 companies, sized by market capitalization"></div>` +
      `<div class="mm-legend" aria-label="Daily percentage change color legend">${[[-3, '−3%'], [-1, '−1%'], [0, '0%'], [1, '+1%'], [3, '+3%'], [null, 'No data']].map(([n, label]) => `<span><i data-tone="${tone(n)}"></i>${label}</span>`).join('')}</div>` +
      `<p class="mm-meta" data-map-count>${rows.length} constituents. Tile area is market capitalization; color is daily change. Select a tile to open its quote.</p><p class="mm-meta">${esc(note(v))}</p>`;
    return h.panel('S&P 500 heat map', 'Daily performance', body, { status: v?.status === 'stale' ? 'warn' : 'none', cls: 'mm-heatmap', head: full ? '' : '<a class="btn sm" href="#/markets/heatmap">Expand map</a>', foot: '<a href="https://finviz.com/map.ashx?t=sec" target="_blank" rel="noopener noreferrer">Finviz</a>. Quotes may be delayed. Sector and industry groups; sizes use company market cap, not index weights.' });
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
  const bounds = b => `left:${b.x}px;top:${b.y}px;width:${Math.max(0, b.w)}px;height:${Math.max(0, b.h)}px;`;
  function draw(canvas) {
    const all = state.heatmap?.data?.rows; if (!all || !canvas.isConnected || !canvas.clientWidth) return;
    const sector = canvas.closest('.mm-heatmap').querySelector('[data-map-sector]').value, rows = sector ? all.filter(r => r.sector === sector) : all;
    const width = canvas.clientWidth, height = canvas.clientHeight, html = [];
    for (const s of layout(groups(rows, 'sector'), { x: 0, y: 0, w: width, h: height })) {
      const head = s.w > 85 && s.h > 45 ? 20 : 0;
      if (head) html.push(`<span class="mm-sector" style="${bounds({ ...s, h: head })}">${esc(s.name)}</span>`);
      for (const g of layout(groups(s.rows, 'industry'), { x: s.x, y: s.y + head, w: s.w, h: Math.max(0, s.h - head) })) {
        const gh = g.w > 100 && g.h > 65 ? 15 : 0;
        if (gh) html.push(`<span class="mm-industry" style="${bounds({ ...g, h: gh })}">${esc(g.name)}</span>`);
        for (const b of layout(g.rows.map(r => ({ row: r, value: r.marketCap })), { x: g.x, y: g.y + gh, w: g.w, h: Math.max(0, g.h - gh) })) {
          const r = b.row, label = `${r.symbol}, ${r.name}, ${pct(r.pct)}, ${r.sector}, ${r.industry}`, readable = b.w >= 28 && b.h >= 18, detail = b.w >= 48 && b.h >= 38;
          html.push(`<a class="mm-tile" data-symbol="${esc(r.symbol)}" data-tone="${tone(r.pct)}" href="${esc(mk.href(r.symbol))}" style="${bounds(b)}--mm-font:${Math.max(9, Math.min(26, Math.min(b.w / 4.5, b.h / 3.2)))}px" title="${esc(label)}" aria-label="${esc(label)}"${h.ai(`${r.symbol}\nDaily change ${pct(r.pct)}. Market cap ${mk.fmt.compact(r.marketCap)}.`, 'metric')}>${readable ? `<span>${esc(r.symbol)}</span>${detail ? `<b class="num">${pct(r.pct)}</b>` : ''}` : ''}</a>`);
        }
      }
    }
    // Keep keyboard focus on a company across refreshes and responsive relayout.
    const focused = canvas.contains(document.activeElement) ? document.activeElement.dataset.symbol : null;
    canvas.innerHTML = html.join('');
    if (focused) [...canvas.querySelectorAll('[data-symbol]')].find(n => n.dataset.symbol === focused)?.focus({ preventScroll: true });
    canvas.closest('.mm-heatmap').querySelector('[data-map-count]').textContent = `${rows.length} constituents. Tile area is market capitalization; color is daily change. Select a tile to open its quote.`;
  }
  mk.drawMaps = root => root.querySelectorAll('[data-map-canvas]').forEach(draw);
  function sample() {
    state.sentiment = { source: 'CNN', status: 'ok', fetchedAt: '2026-11-09T15:00:00Z', data: { score: 38, rating: 'Fear', asOf: '2026-11-09T14:55:00Z', previousClose: 42, week: 48, month: 61, year: 50 } };
    const sectors = ['Technology', 'Financial', 'Communication services', 'Consumer cyclical', 'Healthcare', 'Industrials', 'Consumer defensive', 'Energy', 'Utilities', 'Real estate', 'Basic materials'];
    const leaders = ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'BRK-B', 'AVGO', 'TSLA', 'JPM', 'LLY'];
    state.heatmap = { source: 'Finviz', status: 'ok', fetchedAt: '2026-11-09T15:00:00Z', data: { rows: Array.from({ length: 503 }, (_, i) => ({ symbol: leaders[i] || `S${i}`, name: leaders[i] || `Sample company ${i}`, sector: sectors[i < 3 ? 0 : i % 11], industry: i % 2 ? 'Services' : 'Products', marketCap: i < 11 ? 5e12 / (1 + i * .4) : 2e11 / (1 + i / 25), pct: +(Math.sin(i * 2.1) * 3.5).toFixed(2) })) } };
  }
  mk.mood = (full = false) => {
    if (!H.live && !state.heatmap) sample();
    return `<div class="mm-panels${full ? ' mm-full' : ''}" data-mood-panels><div data-mood-slot="sentiment">${sentiment()}</div><div data-mood-slot="heatmap">${mapPanel(full)}</div></div>`;
  };
  mk.loadMood = (root, full = false) => {
    let disposed = false, running = false, frame;
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => mk.drawMaps(root)); }); observer.observe(root);
    const paint = key => {
      const node = root.querySelector(`[data-mood-slot="${key}"]`); if (!node || disposed) return;
      const selected = key === 'heatmap' ? node.querySelector('[data-map-sector]')?.value : null;
      const selectFocused = document.activeElement?.matches('[data-map-sector]');
      const tileFocused = node.contains(document.activeElement) ? document.activeElement.dataset.symbol : null;
      node.innerHTML = key === 'sentiment' ? sentiment() : mapPanel(full);
      const select = node.querySelector('[data-map-sector]'); if (select && selected) select.value = selected;
      mk.drawMaps(root);
      if (selectFocused && select) select.focus({ preventScroll: true });
      if (tileFocused) [...node.querySelectorAll('[data-symbol]')].find(n => n.dataset.symbol === tileFocused)?.focus({ preventScroll: true });
    };
    async function load() {
      if (running || disposed) return; running = true;
      await Promise.all(['sentiment', 'heatmap'].map(async key => {
        try { const v = await H.call('GET', '/api/markets/' + key); if (!disposed) state[key] = v; }
        catch { if (!disposed) state[key] = state[key]?.data ? { ...state[key], status: 'stale' } : { status: 'unavailable', data: null }; }
        if (!disposed) paint(key);
      })); running = false;
    }
    const change = e => { if (e.target.matches('[data-map-sector]')) mk.drawMaps(root); }; root.addEventListener('change', change);
    mk.drawMaps(root); if (H.live) load();
    const poll = H.live ? setInterval(() => { if (!document.hidden && root.isConnected) load(); }, 300000) : null;
    return () => { disposed = true; clearInterval(poll); cancelAnimationFrame(frame); observer.disconnect(); root.removeEventListener('change', change); };
  };
  H.addViews('markets', { heatmap: { live: true, render: () => h.pageHead('S&P 500 heat map', 'The whole index at a glance. Daily moves grouped by sector and industry.') + mk.mood(true), mount: el => mk.loadMood(el, true) } });
})();
