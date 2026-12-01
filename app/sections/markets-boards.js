/* The six section pages, and the overview's pulse and analyst consensus. Prices come from Yahoo through the brain. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai, mk = H.mk = H.mk || {};
  const TITLES = { domestic: 'Domestic markets', international: 'International markets', oil: 'Oil and energy', materials: 'Materials', metals: 'Precious metals', crypto: 'Crypto' };
  const EVERY_MINUTE = 60000;
  const number = (n, d) => mk.fmt.number(n, d);
  const clock = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';
  const change = (v, tile) => v == null ? `<span class="delta flat${tile ? ' tile' : ''}">—</span>` : h.delta(v, null, null, tile ? { tile: true } : null);
  const price = r => r.price == null ? '—' : (r.currency === 'USD' && !r.symbol.startsWith('^') ? '$' : '') + number(r.price, Math.abs(r.price) < 1 ? 4 : 2);
  const breadth = s => `${s.up} up, ${s.down} down`;
  /* the status line under the title: a plain read of the breadth, then the biggest mover; every figure is the one computed here */
  const mood = s => s.up > s.down ? `Mostly up today: ${breadth(s)}.` : s.down > s.up ? `Mostly down today: ${breadth(s)}.` : `Split about evenly today: ${breadth(s)}.`;
  const retry = what => h.button('Try again', { attrs: `data-mb-retry="${what}"` });
  const failed = (heading, name, what) => h.panel(heading, '', h.empty(`Helios couldn’t reach Yahoo for ${esc(name)}. Try again in a few minutes.`, retry(what)), { status: 'warn' });

  /* a refresh redraws the rows: whoever was on one with the keyboard stays there */
  function swap(node, html) {
    const at = node.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
    node.innerHTML = html;
    if (at) [...node.querySelectorAll('a[href]')].find(a => a.getAttribute('href') === at)?.focus({ preventScroll: true });
  }

  /* the daily closes run about three months: the last month is 21 sessions back, the quarter is the first close */
  const since = (pts, n) => Array.isArray(pts) && pts.length > n && pts.at(-1 - n) ? (pts.at(-1) / pts.at(-1 - n) - 1) * 100 : null;
  const month = pts => since(pts, 21), quarter = pts => pts?.length >= 55 ? since(pts, pts.length - 1) : null;
  const SORTS = [['listed', 'Default'], ['change', 'Today’s change'], ['name', 'Name']];
  const sorted = (rows, how) => how === 'change' ? [...rows].sort((a, b) => (b.pct ?? -Infinity) - (a.pct ?? -Infinity) || 0) : how === 'name' ? [...rows].sort((a, b) => a.name.localeCompare(b.name)) : rows;
  const sortSeg = how => `<div class="seg" role="group" aria-label="Sort rows">${SORTS.map(([id, label]) => `<button type="button" data-mb-sort="${id}" aria-pressed="${id === how}">${label}</button>`).join('')}</div>`;
  const colHead = '<div class="mr-h" aria-hidden="true"><span></span><span></span><span>1 mo</span><span>3 mo</span><span>Price</span><span>Today</span></div>';
  const row = (r, source) => `<a class="mr" href="${esc(mk.href(r.symbol))}"${ai(`${r.name}, ${price(r)}\n${r.symbol}${r.pct == null ? '' : `, ${signed(r.pct)} on the day`}. From ${source}.`, 'metric')}><span class="mr-n">${esc(r.name)}<small>${esc(r.symbol)}</small></span>${mk.spark(r.points, (r.pct ?? 0) >= 0)}<span class="mr-x">${change(month(r.points))}</span><span class="mr-x">${change(quarter(r.points))}</span><b class="num">${price(r)}</b>${change(r.pct, true)}</a>`;
  function summary(v) {
    const top = v.groups.flatMap(g => g.rows).filter(r => r.pct != null).reduce((a, r) => !a || Math.abs(r.pct) > Math.abs(a.pct) ? r : a, null);
    return mood(v.breadth) + (top ? ` ${esc(top.name)} moved the most, ${top.pct < 0 ? 'down' : 'up'} ${Math.abs(top.pct).toFixed(2)}%.` : '');
  }
  function page(id, s = {}) {
    const title = TITLES[id], groups = s.view ? s.view.groups.filter(g => g.rows.length) : [];
    if (!groups.length) return h.pageHead(title, s.view || s.failed ? '' : 'Loading the latest prices.') + (s.view || s.failed ? failed('Prices unavailable', title, 'board') : h.panel('', '', h.skeletonRows(6), { status: 'none' }));
    const one = groups.length === 1, panels = groups.map(g => { const rows = sorted(g.rows, s.sort).map(r => row(r, s.view.source || 'Yahoo')).join(''); return h.panel(esc(g.title), '', one ? `<div class="mkt-two">${colHead + colHead}${rows}</div>` : colHead + rows); }).join('');
    const note = s.failed ? `<p class="mkt-note">Couldn’t update just now. Showing prices from ${clock(s.view.asOf)}. ${retry('board')}</p>` : `<p class="mkt-note">${s.view.source ? `Prices from ${esc(s.view.source)}, since Yahoo isn’t answering. Checked at` : 'Prices from Yahoo, checked at'} ${clock(s.view.asOf)}.</p>`;
    return h.pageHead(title, summary(s.view), sortSeg(s.sort || 'listed')) + `<div class="mb-board" style="--n:${Math.min(groups.length, 3)}">${panels}</div>${mk.supplyPanel(s.supply || [])}${note}`;
  }

  /* sample mode: a few rows per page, so every page renders without a brain */
  const SAMPLE = {
    domestic: [['Indexes', [['^GSPC', 'S&P 500', 6812.4, .42], ['^DJI', 'Dow Jones', 44210.5, .18], ['^IXIC', 'Nasdaq', 22915.06, .71], ['^RUT', 'Russell 2000', 2480.3, -.34], ['^VIX', 'Volatility index', 16.42, -3.1]]], ['Sectors', [['XLK', 'Technology', 254.1, 1.12], ['XLF', 'Financials', 52.84, .36], ['XLE', 'Energy', 90.47, -1.2], ['XLV', 'Health care', 146.2, .21], ['XLU', 'Utilities', 84.15, -.42], ['XLRE', 'Real estate', 41.6, null]]]],
    international: [['Europe', [['^FTSE', 'FTSE 100', 10766.2, .3], ['^GDAXI', 'DAX', 26146.7, -.21], ['^FCHI', 'CAC 40', 8120.4, .16]]], ['Asia-Pacific', [['^N225', 'Nikkei 225', 58775.5, 1.34], ['^HSI', 'Hang Seng', 24448.1, -.82], ['000001.SS', 'Shanghai Composite', 3900.5, -.12]]], ['Americas', [['^GSPTSE', 'S&P/TSX Composite', 29980.2, .44], ['^BVSP', 'Bovespa', 150120, .1]]]],
    oil: [['Prices', [['CL=F', 'WTI crude', 74.32, -.79], ['BZ=F', 'Brent crude', 78.1, -.64], ['NG=F', 'Natural gas', 3.14, 2.1]]], ['Companies', [['XOM', 'Exxon Mobil', 118.2, .4], ['CVX', 'Chevron', 162.6, -.3]]], ['Fund', [['XLE', 'Energy sector fund', 90.47, -1.2]]]],
    materials: [['Industrial', [['HG=F', 'Copper', 4.82, 1.04], ['ALI=F', 'Aluminum', 2780, -.41]]], ['Agriculture', [['ZC=F', 'Corn', 4.31, -.92], ['ZW=F', 'Wheat', 5.46, .27]]], ['Companies', [['FCX', 'Freeport-McMoRan', 48.12, 2.01], ['NUE', 'Nucor', 151.3, .8]]], ['Fund', [['XLB', 'Materials sector fund', 90.05, .12]]]],
    metals: [['Metals', [['GC=F', 'Gold', 4212.3, -.35], ['SI=F', 'Silver', 52.18, .84], ['PL=F', 'Platinum', 1610.4, .22]]], ['Funds', [['GLD', 'SPDR Gold Shares', 390.2, -.3], ['SLV', 'iShares Silver Trust', 47.9, .8]]], ['Miners', [['GDX', 'Gold miners fund', 71.4, 1.2], ['NEM', 'Newmont', 60.25, 1.48]]]],
    crypto: [['Largest coins', [['BTC-USD', 'Bitcoin', 98420.15, 1.24], ['ETH-USD', 'Ethereum', 3540.72, -.88], ['SOL-USD', 'Solana', 212.5, 2.3], ['XRP-USD', 'XRP', 2.41, -.6], ['DOGE-USD', 'Dogecoin', .1834, .5], ['LTC-USD', 'Litecoin', 92.4, .35]]]],
  };
  const sampleRow = ([symbol, name, price, pct], seed) => ({ symbol, name, price, change: pct === null ? null : price * pct / 100, pct, currency: symbol.endsWith('.SS') ? 'CNY' : 'USD', points: Array.from({ length: 63 }, (_, i) => +(price * (1 + (pct ?? 0) / 100 * (i / 62 - 1) + (Math.sin(i * .11 + seed) * .016 + Math.sin(i * .41 + seed * 2) * .004) * (1 - i / 62))).toFixed(4)) });
  function sampleBoard(id) {
    const groups = SAMPLE[id].map(([title, rows]) => ({ title, rows: rows.map(sampleRow) })), all = groups.flatMap(g => g.rows);
    return { id, title: TITLES[id], groups, breadth: { up: all.filter(r => r.pct > 0).length, down: all.filter(r => r.pct < 0).length, flat: all.filter(r => !r.pct).length }, asOf: '2026-10-19T14:52:00Z' };
  }
  function samplePulse() {
    return { asOf: '2026-10-19T14:52:00Z', sections: Object.keys(TITLES).map(id => { const v = sampleBoard(id), moved = v.groups.flatMap(g => g.rows).filter(r => r.pct != null).sort((a, b) => b.pct - a.pct); return { id, title: TITLES[id], ...v.breadth, best: moved[0], worst: moved.at(-1) }; }) };
  }
  const SAMPLE_CONSENSUS = { asOf: '2026-10-19T14:52:00Z', rows: [{ symbol: 'AAPL', name: 'Apple', rating: 'buy', analysts: 41, targetMean: 298.4, upsidePct: 11.75 }, { symbol: 'NVDA', name: 'NVIDIA', rating: 'strong_buy', analysts: 57, targetMean: 240.1, upsidePct: 28.3 }, { symbol: 'TSLA', name: 'Tesla', rating: 'hold', analysts: 44, targetMean: 390.2, upsidePct: -8.6 }, { symbol: 'BRK-B', name: 'Berkshire Hathaway', rating: null, analysts: null, targetMean: null, upsidePct: null }] };

  const boards = {};   /* last good figures per page: coming back shows them while the fresh ones load */
  const getBoard = id => H.live ? H.call('GET', '/api/markets/board?section=' + encodeURIComponent(id)) : Promise.resolve(sampleBoard(id));
  H.addViews('briefing', Object.fromEntries(Object.keys(TITLES).map(id => [id, {
    live: true,
    render: () => mk.searchBox() + `<div data-mb-root>${page(id, boards[id])}</div>`,
    mount(el) {
      mk.wireSearch(el);
      const root = el.querySelector('[data-mb-root]'), s = boards[id] = boards[id] || {};
      const load = async () => {
        const [view, supply] = await Promise.all([getBoard(id).catch(() => null), id === 'oil' ? mk.supply().catch(() => s.supply || []) : []]);
        s.failed = !view; if (view) s.view = view; s.supply = supply;
        if (root.isConnected) swap(root, page(id, s));
      };
      root.addEventListener('click', e => {
        if (e.target.closest('[data-mb-retry]')) load();
        const how = e.target.closest('[data-mb-sort]')?.dataset.mbSort; if (!how || !s.view) return;
        s.sort = how; root.innerHTML = page(id, s); root.querySelector(`[data-mb-sort="${how}"]`).focus({ preventScroll: true });
      });
      load();
      const poll = setInterval(() => { if (!document.hidden) load(); }, EVERY_MINUTE);
      return () => clearInterval(poll);
    },
  }])));

  /* Overview: one display of six cells, then the consensus table */
  const over = {};
  const mover = (label, r) => r ? `<span class="mb-move"><span>${label}</span><span>${esc(r.name)}</span>${change(r.pct, true)}</span>` : '';
  /* one dot per instrument, risers first: breadth you can count at a glance */
  const bar = s => `<i class="mb-dots" aria-hidden="true">${'<b></b>'.repeat(s.up)}${'<b class="flat"></b>'.repeat(s.flat)}${'<b class="down"></b>'.repeat(s.down)}</i>`;
  function cell(s) {
    const any = s.best || s.worst || s.up + s.down + s.flat > 0, about = any ? [breadth(s) + '.', s.best && `Best ${s.best.name} ${signed(s.best.pct)}.`, s.worst && `Worst ${s.worst.name} ${signed(s.worst.pct)}.`].filter(Boolean).join(' ') : 'No data right now.';
    return `<a class="mb-pulse" href="#/briefing/${esc(s.id)}"${ai(`${s.title}\n${about}`, 'metric')}><span class="mb-title">${esc(s.title)}</span>${any ? `<span class="mb-breadth num">${breadth(s)}</span>${bar(s)}${mover('Best', s.best)}${mover('Worst', s.worst)}` : '<span class="mb-none">No data right now</span>'}</a>`;
  }
  function pulsePanel() {
    if (over.pulse) return h.panel('Pulse', 'Updated ' + clock(over.pulse.asOf), `<div class="mb-pulses">${over.pulse.sections.map(cell).join('')}</div>`, { cls: 'mb-pulse-panel' });
    return over.pulseFailed ? failed('Pulse', 'the market pulse', 'pulse') : h.panel('Pulse', '', h.skeletonRows(4), { status: 'none' });
  }
  const ratingWord = r => r && r !== 'none' ? (r[0].toUpperCase() + r.slice(1)).replace(/_/g, ' ') : 'No rating';
  const consRow = r => `<tr><td><a class="mb-co" href="${esc(mk.href(r.symbol))}"${ai(`${r.name}\n${mk.safeRating(r.rating)}, ${r.analysts ?? 'no'} analysts. Opinions collected by Yahoo.`, 'metric')}><b>${esc(r.symbol)}</b><span>${esc(r.name)}</span></a></td><td data-l="Rating">${esc(ratingWord(r.rating))}</td><td class="r" data-l="Analysts">${number(r.analysts, 0)}</td><td class="r" data-l="Target">${r.targetMean == null ? '—' : '$' + number(r.targetMean)}</td><td class="r" data-l="Upside">${change(r.upsidePct)}</td></tr>`;
  function consPanel() {
    if (!over.cons) return over.consFailed ? failed('Analyst consensus', 'analyst consensus', 'cons') : h.panel('Analyst consensus', '', h.skeletonRows(4), { status: 'none' });
    const body = over.cons.rows.length ? `<table class="table"><thead><tr><th>Company</th><th>Rating</th><th class="r">Analysts</th><th class="r">Target</th><th class="r">Upside</th></tr></thead><tbody>${over.cons.rows.map(consRow).join('')}</tbody></table>` : h.empty('Yahoo has no analyst opinions for these companies right now.');
    return h.panel('Analyst consensus', 'Large companies by size', body, { cls: 'mb-cons mkt-calm', status: 'none', foot: esc("Analyst opinions collected by Yahoo. Helios doesn't recommend trades.") });
  }
  mk.research = which => {
    if (!H.live) { over.pulse = over.pulse || samplePulse(); over.cons = SAMPLE_CONSENSUS; }
    return `<div class="mkt-full" data-mb-slot="${which}">${which === 'pulse' ? pulsePanel() : consPanel()}</div>`;
  };
  /* Delegated from the root, which the overview repaints; returns the cleanup */
  mk.loadResearch = root => {
    const paint = (slot, html) => { const n = root.querySelector(`[data-mb-slot="${slot}"]`); if (n) swap(n, html); };
    let pulseSeq = 0, consSeq = 0;
    const pulse = () => { const mine = ++pulseSeq; return H.call('GET', '/api/markets/pulse').then(v => { if (mine === pulseSeq) { over.pulse = v; over.pulseFailed = false; } }, () => { if (mine === pulseSeq) over.pulseFailed = true; }).then(() => { if (mine === pulseSeq) paint('pulse', pulsePanel()); }); };
    const cons = () => { const mine = ++consSeq; return H.call('GET', '/api/markets/consensus').then(v => { if (mine === consSeq) { over.cons = v; over.consFailed = false; } }, () => { if (mine === consSeq) over.consFailed = true; }).then(() => { if (mine === consSeq) paint('cons', consPanel()); }); };
    root.addEventListener('click', e => { const b = e.target.closest('[data-mb-retry]'); if (b) (b.dataset.mbRetry === 'pulse' ? pulse : cons)(); });
    pulse(); cons();
    const poll = setInterval(() => { if (!document.hidden) pulse(); }, EVERY_MINUTE);
    return () => clearInterval(poll);
  };
})();
