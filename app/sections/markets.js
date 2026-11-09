/* Markets: daily closes from FRED and weekly oil supply from EIA (brain/src/connectors/markets.ts).
   The Markets overview and the Command center's four highlights both read /api/markets. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai, mk = H.mk = H.mk || {};
  /* Section scripts run before Helios.start() builds the tree, so the section only has to be in place by then. */
  const brief = H.sections.find(s => s.id === 'briefing');
  brief.tree = brief.tree.filter(n => n.id !== 'markets');
  H.sections.splice(H.sections.indexOf(brief) + 1, 0, { id: 'markets', label: 'Markets', icon: 'chart', def: 'overview', tree: [
    { id: 'overview', label: 'Overview', icon: 'grid' },
    { id: 'heatmap', label: 'Heat map', icon: 'grid' },
    { id: 'domestic', label: 'Domestic', icon: 'flag' },
    { id: 'international', label: 'International', icon: 'globe' },
    { id: 'oil', label: 'Oil and energy', icon: 'bolt' },
    { id: 'materials', label: 'Materials', icon: 'tools' },
    { id: 'metals', label: 'Precious metals', icon: 'database' },
    { id: 'crypto', label: 'Crypto', icon: 'cpu' },
  ] });
  const number = (n, d) => mk.fmt.number(n, d);
  const day = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const value = r => r.unit === 'usd' ? '$' + number(r.value) : r.unit === 'rate' || r.unit === 'percent' ? number(r.value) + '%'
    : r.unit === 'fx' ? number(r.value, r.value >= 10 ? 2 : 4) : r.unit === 'barrels' ? number(r.value / 1000, 1) + 'M bbl' : r.unit === 'flow' ? number(r.value / 1000) + 'M b/d' : number(r.value);
  const delta = r => r.unit === 'rate' || r.unit === 'percent' ? h.delta(r.change, 2, ' pt') : r.unit === 'barrels' ? h.delta(r.change / 1000, 1, 'M') : r.unit === 'flow' ? h.delta(r.change / 1000, 2, 'M') : h.delta(r.pct);

  /* h.spark draws a sample shape from a seed; this one draws the real points, against where the window began */
  function spark(points, up, w = 56, hi = 22) {
    if (!points || points.length < 2) return '<svg class="spark" width="' + w + '" height="' + hi + '" aria-hidden="true"></svg>';
    const lo = Math.min(...points), top = Math.max(...points), y = v => (hi - 2 - (v - lo) / (top - lo || 1) * (hi - 4)).toFixed(1), x = i => (i * w / (points.length - 1)).toFixed(1), end = points.at(-1);
    return `<svg class="spark" width="${w}" height="${hi}" viewBox="0 0 ${w} ${hi}" aria-hidden="true"><line x1="0" x2="${w}" y1="${y(points[0])}" y2="${y(points[0])}" style="stroke:var(--tick);stroke-width:1;stroke-dasharray:2 2"/>` +
      `<polyline points="${points.map((v, i) => x(i) + ',' + y(v)).join(' ')}" style="fill:none;stroke:var(--ink-2);stroke-width:1.2;stroke-linejoin:round"/><circle cx="${w}" cy="${y(end)}" r="2" style="fill:${up ? 'var(--go)' : 'var(--stop)'}"/></svg>`;
  }
  mk.spark = spark;
  const rise = r => (r.pct === null ? r.change : r.pct) >= 0;
  /* FRED series that have a Yahoo quote page */
  const QUOTE = { SP500: '^GSPC', NASDAQCOM: '^IXIC', DJIA: '^DJI', NIKKEI225: '^N225', CBBTCUSD: 'BTC-USD', CBETHUSD: 'ETH-USD', CBLTCUSD: 'LTC-USD', CBBCHUSD: 'BCH-USD', NASDAQQGLDI: 'GC=F', NASDAQQSLVO: 'SI=F', DCOILWTICO: 'CL=F', DCOILBRENTEU: 'BZ=F', DHHNGSP: 'NG=F', PCOPPUSDM: 'HG=F', PWHEAMTUSDM: 'ZW=F', DEXUSEU: 'EURUSD=X', DEXUSUK: 'GBPUSD=X', DEXJPUS: 'JPY=X', DEXCHUS: 'CNY=X', DGS10: '^TNX', DGS30: '^TYX' };
  const line = r => { const quote = QUOTE[r.id], tag = quote ? 'a' : 'div'; return `<${tag} class="mr" ${quote ? `href="${esc(mk.href(quote))}"` : 'tabindex="0"'}${ai(`${r.name}, ${value(r)}\nAs of ${day(r.date)}, from ${r.source}.`, 'metric')}><span class="mr-n">${esc(r.name)}</span>${spark(r.points, rise(r))}<b class="num">${value(r)}</b>${delta(r)}</${tag}>`; };
  const asOf = list => list.length ? day(list.reduce((a, r) => r.date > a ? r.date : a, list[0].date)) : '';
  const group = (title, list, cls, foot, close = true) => list.length ? h.panel(title, asOf(list) + (close ? ' close' : ''), list.map(line).join(''), { cls, foot }) : '';

  /* The page's one large instrument: candlesticks for one market, updating while it's on screen. */
  const SYMBOLS = [['^GSPC', 'S&P 500'], ['^IXIC', 'Nasdaq'], ['GC=F', 'Gold'], ['SI=F', 'Silver'], ['PL=F', 'Platinum'], ['PA=F', 'Palladium'], ['^N225', 'Nikkei 225'], ['^FTSE', 'FTSE 100'], ['^GDAXI', 'DAX'], ['^HSI', 'Hang Seng'], ['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ethereum'], ['LTC-USD', 'Litecoin'], ['BCH-USD', 'Bitcoin Cash']];
  const live = { id: null, range: 'day', candles: [] };
  const shown = d => (d.id.startsWith('^') ? '' : '$') + number(d.price);
  const EVERY = { '5d': '15 minute', '1mo': 'Hourly', '5y': 'Weekly' };
  const liveWord = mk.liveWord = d => {
    const at = d.updatedAt ? new Date(d.updatedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: d.kind === 'crypto' ? '2-digit' : undefined }) : '';
    if (d.status === 'closed') return `Market closed, last trade ${mk.stamp(d.candles.at(-1).t, '90d')}`;
    if (d.status === 'daily') return `${EVERY[d.range] || 'Daily'} candles through ${mk.stamp(d.candles.at(-1).t, '90d')}`;
    return d.kind === 'crypto' ? `Live, updated ${at}` : `Market open, refreshes about every minute, last at ${at}`;
  };
  function liveBody(d) {
    if (!d || d.status === 'unavailable' || !d.candles.length) return h.empty(`Helios couldn’t load ${esc(d ? d.name : 'this market')} just now. It keeps trying while this page is open.`);
    live.candles = d.candles;
    const period = d.pct === null ? '' : d.range !== 'day' ? mk.over(d.range) : d.kind === 'crypto' ? '24 hours' : '';
    return `<div class="mkt-read"><span>${esc(d.name)}${/=F$/.test(d.id) ? ' <small>per ounce</small>' : ''}</span><b class="num">${shown(d)}</b>${d.pct === null ? '' : h.delta(d.pct)}${period ? `<small>${period}</small>` : ''}<span class="mkt-live-st"><i class="dot ${d.status === 'live' ? '' : 'off'}"></i>${esc(liveWord(d))}</span></div>` + mk.chart(d.candles, d.range);
  }
  const nameOf = id => SYMBOLS.find(s => s[0] === id)[1];
  const openAttrs = id => `data-live-open href="${esc(mk.href(id))}" aria-label="Open ${esc(nameOf(id))}" data-tip="Open ${esc(nameOf(id))}"`;
  function liveShell() {
    if (live.id === null) live.id = SYMBOLS[0][0];
    return h.panel('Live', '', `<div class="mkt-controls"><div class="chips" role="group" aria-label="Market">${SYMBOLS.map(([id, name]) => `<button type="button" class="chip" data-live-id="${esc(id)}" aria-pressed="${id === live.id}">${esc(name)}</button>`).join('')}</div>${mk.rangeSeg(live.range)}</div><div data-live-body>${h.skeletonRows(5)}</div>`,
      { cls: 'mkt-full', status: 'run', head: `<a class="btn sm" ${openAttrs(live.id)}>Open</a>` });
  }
  function sampleLive(id, range) {
    const [, name] = SYMBOLS.find(s => s[0] === id), crypto = id.includes('-'), base = { '^GSPC': 6812, '^IXIC': 22915, 'GC=F': 4212, 'SI=F': 52, 'PL=F': 1610, 'PA=F': 1450, '^N225': 58775, '^FTSE': 10766, '^GDAXI': 26146, '^HSI': 24448, 'BTC-USD': 98420, 'ETH-USD': 3540, 'LTC-USD': 92, 'BCH-USD': 468 }[id];
    const [n, gap] = { day: [78, 3e5], '5d': [130, 9e5], '1mo': [143, 36e5], '90d': [90, 864e5], '1y': [252, 864e5], '5y': [260, 6048e5] }[range], out = []; let v = base * .97, seed = id.charCodeAt(0) + n;
    for (let i = 0; i < n; i++) { seed = seed * 9301 % 233280 + 49297; const o = v, c = o + (seed % 200 - 92) / 100 * base * .002, w = base * .0011 * (seed % 5 + 1); out.push({ t: Date.parse('2026-10-19T19:55:00Z') - (n - 1 - i) * gap, o: +o.toFixed(2), h: +(Math.max(o, c) + w).toFixed(2), l: +(Math.min(o, c) - w).toFixed(2), c: +c.toFixed(2), v: 1e6 + seed * 40 }); v = c; }
    return { id, name, kind: crypto ? 'crypto' : 'market', range, status: range === 'day' ? 'live' : 'daily', price: out.at(-1).c, pct: range === 'day' ? .42 : +((out.at(-1).c / out[0].o - 1) * 100).toFixed(2), candles: out, updatedAt: '2026-10-19T14:52:00Z' };
  }
  const getLive = (id, range) => H.live ? H.call('GET', `/api/markets/live?id=${encodeURIComponent(id)}&range=${range}`) : Promise.resolve(sampleLive(id, range));
  let reread = () => {};   /* set when the page mounts: the hover readout survives a poll's redraw */
  async function tick(root) {
    const box = root.querySelector('[data-live-body]'); if (!box || !live.id) return;
    const { id, range } = live, d = await getLive(id, range).catch(() => null);
    if (box.isConnected && id === live.id && range === live.range) { box.innerHTML = liveBody(d); reread(); }
  }

  function summary(rows) {
    const sp = rows.find(r => r.id === 'SP500'), crude = rows.find(r => r.id === 'WCESTUS1'), bits = [];
    if (sp) bits.push(`S&P 500 ${sp.pct >= 0 ? 'rose' : 'fell'} ${Math.abs(sp.pct).toFixed(2)}% at the ${day(sp.date)} close.`);
    if (crude) bits.push(`Crude stocks ${crude.change >= 0 ? 'rose' : 'fell'} ${number(Math.abs(crude.change) / 1000, 1)} million barrels in the week ending ${day(crude.date)}.`);
    return bits.join(' ') || 'Stocks, metals, crypto, energy, currencies and rates in one place.';
  }
  function setup(need) {
    const field = (name, label, href, help) => `<label class="field"><span>${label}</span><input class="input" type="password" name="${name}" autocomplete="off" spellcheck="false" required><span class="hint"><a href="${href}" target="_blank" rel="noopener noreferrer">${help}</a></span></label>`;
    return h.panel('Connect market data', need.length === 1 ? '1 key to add' : '2 keys to add', `<p class="mkt-why">Both keys are free. Helios keeps them in your Keychain and uses them only to fetch prices and oil supply figures.</p><form class="mkt-keys" data-mkt-keys>` +
      (need.includes('FRED') ? field('fred', 'FRED key', 'https://fred.stlouisfed.org/docs/api/api_key.html', 'Get a FRED key') : '') + (need.includes('EIA') ? field('eia', 'EIA key', 'https://www.eia.gov/opendata/register.php', 'Get an EIA key') : '') +
      `<div class="mkt-keys-go">${h.button('Save keys', { variant: 'primary', attrs: 'type="submit"' })}<span class="mkt-err" role="alert"></span></div></form>`, { status: 'you', cls: 'mkt-full' });
  }
  mk.supplyPanel = list => list.length ? h.panel('US oil supply', 'Week ending ' + asOf(list), `<div class="mkt-two">${list.map(line).join('')}</div>`, { cls: 'mkt-full mkt-calm', foot: 'Weekly, from the US Energy Information Administration.' }) : '';
  function page(v) {
    const of = g => v.rows.filter(r => r.group === g), action = H.live && v.rows.length ? h.button('Check again', { icon: 'refresh', attrs: 'data-mkt="refresh"' }) : '';
    const missing = v.failed.length ? `<p class="mkt-note">Couldn’t update ${esc(v.failed.join(', '))}. Showing the last figures Helios has.</p>` : '';
    if (!v.rows.length) {
      const blank = h.pageHead('Markets', 'Stocks, metals, crypto, energy, currencies and rates in one place.');
      if (v.loading) return blank + h.panel('Fetching market data', '', `<p class="mkt-why">Getting the latest figures from FRED and EIA. This takes about 15 seconds.</p>${h.skeletonRows(4)}`, { status: 'run' });
      if (v.need.length) return blank + `<div class="mkt-grid">${setup(v.need)}${mk.mood()}${mk.research()}</div>`;
      return blank + `<div class="mkt-grid">${h.panel('Market data unavailable', '', h.empty('Helios couldn’t reach FRED or EIA. Check your connection, then try again.', h.button('Check again', { attrs: 'data-mkt="refresh"' })), { status: 'warn', cls: 'mkt-full' })}${mk.mood()}${mk.research()}</div>`;
    }
    return h.pageHead('Markets', esc(summary(v.rows)), action) + `<div class="mkt-grid">` + (v.need.length && !v.loading ? setup(v.need) : '') +
      liveShell(v) + mk.mood() + mk.research() + group('US stocks', of('us'), '') + group('Rates', of('rates'), 'mkt-calm') +
      group('Metals', of('metals'), '', 'Indexes that track each metal. For price per ounce, and platinum and palladium, use Live above.') +
      group('Crypto', of('crypto'), '', null, false) +
      group('Foreign markets', of('foreign'), '', 'For the FTSE 100, DAX and Hang Seng, use Live above.') +
      group('Oil and energy', of('energy'), '') + group('Commodities', of('commodities'), '', null, false) + group('Currencies', of('currencies'), '') +
      mk.supplyPanel(of('supply')) +
      `</div>${missing}<p class="mkt-note">Daily closes, not live prices. This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>`;
  }

  /* sample mode: a few representative rows so the page can be designed and checked without keys */
  function sample() {
    const walk = (end, seed) => { const out = [end]; let v = end; for (let i = 1; i < 90; i++) { v -= end * .006 * Math.sin(i * seed + seed) + end * .0009; out.unshift(+v.toFixed(2)); } return out; };
    const mk = (id, name, g, unit, value, pct, seed, date = '2026-10-19') => { const prev = pct === null ? value - seed / 20 : value / (1 + pct / 100); return { id, name, group: g, unit, value, prev, change: +(value - prev).toFixed(unit === 'barrels' || unit === 'flow' ? 0 : 4), pct, date, points: walk(value, seed), source: g === 'supply' ? 'EIA' : 'FRED' }; };
    return { fetchedAt: null, need: [], failed: [], loading: false, rows: [
      mk('SP500', 'S&P 500', 'us', 'index', 6812.4, .42, .31), mk('NASDAQCOM', 'Nasdaq', 'us', 'index', 22915.06, .71, .27), mk('DJIA', 'Dow Jones', 'us', 'index', 44210.5, .18, .19),
      mk('NIKKEI225', 'Nikkei 225', 'foreign', 'index', 48120.3, -.62, .41),
      mk('NASDAQQGLDI', 'Gold index', 'metals', 'index', 3120.5, -.35, .23), mk('NASDAQQSLVO', 'Silver index', 'metals', 'index', 820.1, .84, .37),
      mk('CBBTCUSD', 'Bitcoin', 'crypto', 'usd', 98420.15, 1.24, .53), mk('CBETHUSD', 'Ethereum', 'crypto', 'usd', 3540.72, -.88, .47), mk('CBLTCUSD', 'Litecoin', 'crypto', 'usd', 92.4, .35, .39), mk('CBBCHUSD', 'Bitcoin Cash', 'crypto', 'usd', 468.2, -1.1, .29),
      mk('DCOILWTICO', 'WTI crude', 'energy', 'usd', 74.32, -.79, .33), mk('DCOILBRENTEU', 'Brent crude', 'energy', 'usd', 78.1, -.64, .35), mk('DHHNGSP', 'Natural gas', 'energy', 'usd', 3.14, 2.1, .61),
      mk('PCOPPUSDM', 'Copper, monthly', 'commodities', 'usd', 9810, 1.4, .17, '2026-09-01'), mk('PWHEAMTUSDM', 'Wheat, monthly', 'commodities', 'usd', 246.3, -.7, .21, '2026-09-01'),
      mk('DEXUSEU', 'Dollars per euro', 'currencies', 'fx', 1.1206, .13, .43), mk('DEXUSUK', 'Dollars per pound', 'currencies', 'fx', 1.3412, -.08, .25), mk('DEXJPUS', 'Yen per dollar', 'currencies', 'fx', 149.82, .21, .49), mk('DEXCHUS', 'Yuan per dollar', 'currencies', 'fx', 7.1204, .02, .15),
      mk('DFF', 'Fed funds', 'rates', 'rate', 4.08, null, .2), mk('DGS2', '2-year Treasury', 'rates', 'rate', 3.92, null, -.6), mk('DGS10', '10-year Treasury', 'rates', 'rate', 4.31, null, 1.2), mk('DGS30', '30-year Treasury', 'rates', 'rate', 4.84, null, .8), mk('T10Y2Y', '10-year minus 2-year', 'rates', 'rate', .39, null, .4),
      mk('WCESTUS1', 'Crude stocks, excluding reserve', 'supply', 'barrels', 419200, -.29, .3, '2026-10-16'), mk('WGTSTUS1', 'Gasoline stocks', 'supply', 'barrels', 216800, .41, .4, '2026-10-16'), mk('WDISTUS1', 'Distillate stocks', 'supply', 'barrels', 113900, -.62, .5, '2026-10-16'),
      mk('WCRFPUS2', 'Crude production', 'supply', 'flow', 13500, .15, .2, '2026-10-16'), mk('WCRIMUS2', 'Crude imports', 'supply', 'flow', 5920, -2.1, .6, '2026-10-16'), mk('WPULEUS3', 'Refinery utilization', 'supply', 'percent', 91.2, 1.2, .3, '2026-10-16'),
    ] };
  }
  mk.supply = () => (H.live ? H.call('GET', '/api/markets') : Promise.resolve(sample())).then(v => v.rows.filter(r => r.group === 'supply'));
  const empty = { rows: [], need: [], failed: [], loading: false };
  let last = null;   /* a re-render keeps the figures on screen while the fresh ones load */

  H.addViews('markets', { overview: {
    live: true,
    /* the search box stays outside the root: paint() replaces the root, which must not interrupt typing */
    render: () => mk.searchBox() + (!H.live ? `<div data-mkt-root>${page(sample())}</div>` : `<div data-mkt-root>${last ? page(last) : h.pageHead('Markets', 'Loading the latest closes.') + h.panel('', '', h.skeletonRows(6), { status: 'none' })}</div>`),
    mount(el) {
      mk.wireSearch(el);
      const root = el.querySelector('[data-mkt-root]'), paint = v => { last = v; if (root.isConnected) { root.innerHTML = page(v); tick(root); mk.drawMaps(root); } };
      root.addEventListener('click', e => {
        const pick = e.target.closest('[data-live-id],[data-live-range]'); if (!pick) return;
        if (pick.dataset.liveId) live.id = pick.dataset.liveId; else live.range = pick.dataset.liveRange;
        root.querySelectorAll('[data-live-id]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.liveId === live.id)));
        root.querySelectorAll('[data-live-range]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.liveRange === live.range)));
        const open = root.querySelector('[data-live-open]');
        open.href = mk.href(live.id); open.setAttribute('aria-label', 'Open ' + nameOf(live.id)); open.dataset.tip = 'Open ' + nameOf(live.id);
        tick(root);
      });
      reread = mk.wireChart(root, () => live.candles, () => live.range);
      tick(root);
      const stopMood = mk.loadMood(root);
      if (!H.live) return stopMood;
      const stopResearch = mk.loadResearch(root);
      const poll = setInterval(() => { if (!document.hidden) tick(root); }, 5000);
      const fail = e => { if (root.isConnected) root.innerHTML = h.pageHead('Markets', '') + `<div class="mkt-grid">${h.panel('', '', h.empty(`Helios couldn’t load market data: ${esc(e.message)}`), { status: 'warn', cls: 'mkt-full' })}${mk.mood()}${mk.research()}</div>`; };
      let timer;
      const load = () => H.call('GET', '/api/markets').then(v => { paint(v); if (v.loading && root.isConnected) timer = setTimeout(load, 2000); }, fail);
      load();
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-mkt="refresh"]'); if (!b) return;
        b.disabled = true; H.call('POST', '/api/markets/refresh', {}).then(v => { paint(v); H.toast('Market data checked'); }, e2 => { b.disabled = false; H.toast(e2.message); });
      });
      root.addEventListener('submit', e => {
        const form = e.target.closest('[data-mkt-keys]'); if (!form) return;
        e.preventDefault();
        const err = form.querySelector('.mkt-err'), go = form.querySelector('button[type="submit"]'), read = n => form.elements[n] ? form.elements[n].value : undefined;
        go.disabled = true; err.textContent = 'Saving and fetching. This can take a moment.';
        H.call('POST', '/api/markets/keys', { fred: read('fred'), eia: read('eia') }).then(v => { paint(v); H.toast('Keys saved'); }, e2 => { go.disabled = false; err.textContent = e2.message; });
      });
      return () => { clearTimeout(timer); clearInterval(poll); stopResearch(); stopMood(); };
    },
  } });

  /* Overview: S&P 500, Nasdaq, gold and the brokerage account */
  const tile = (name, val, deltaHtml, sparkHtml, ctx, quote) => { const tag = quote ? 'a' : 'div'; return `<${tag} class="mk" ${quote ? `href="${esc(mk.href(quote))}"` : 'tabindex="0"'}${ai(`${name}, ${val}\n${ctx}`, 'metric')}><div class="n">${esc(name)}<b>${val}</b></div>${deltaHtml}${sparkHtml}</${tag}>`; };
  function brokerage() {
    const accounts = H.data.list('accounts').filter(a => /brokerage/i.test(`${a.name} ${a.sub || ''}`));
    return accounts.length ? accounts.reduce((sum, a) => sum + (Number(a.current) || 0), 0) : null;
  }
  H.markets = {
    tile,
    shell: () => h.panel('Markets', '', h.skeletonRows(4), { id: 'ov-markets', cls: 'ov-fill' }),
    async fillOverview(el) {
      const node = el.querySelector('#ov-markets'); if (!node) return;
      const v = await H.call('GET', '/api/markets').catch(() => empty); if (!node.isConnected) return;
      if (v.loading && !v.rows.length) { setTimeout(() => H.markets.fillOverview(el), 2000); return; }
      const pick = id => v.rows.find(r => r.id === id), shown = ['SP500', 'NASDAQCOM', 'NASDAQQGLDI'].map(pick).filter(Boolean), held = brokerage();
      const tiles = shown.map(r => tile(r.name, value(r), delta(r), spark(r.points, rise(r), 56, 22), `${r.source}, ${day(r.date)} close.`, QUOTE[r.id])).join('') +
        (held === null ? '' : tile('Brokerage', '$' + number(held), '<span></span>', '<span></span>', 'Your brokerage account balance, from Plaid.'));
      node.outerHTML = h.panel('Markets', shown.length ? day(shown[0].date) + ' close' : '', shown.length ? tiles : h.empty(v.need.length ? 'Add your market keys to see real prices here.' : 'Market data isn’t available right now.'), { id: 'ov-markets', cls: 'ov-fill', foot: `<a href="#/markets/overview">${shown.length || !v.need.length ? 'Open Markets' : 'Add your market keys'}</a>` });
    },
  };
})();
