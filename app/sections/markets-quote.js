/* The ticker page: price and the big chart, then what Yahoo has on the symbol. Yahoo text is always escaped, and none of it (news, summaries, names, firms, grades) goes into h.ai. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai, mk = H.mk = H.mk || {};
  const DASH = '—', CAPTION = "Analyst opinions collected by Yahoo. Helios doesn't recommend trades.";
  const TYPES = { EQUITY: 'Stock', ETF: 'Fund', MUTUALFUND: 'Fund', FUTURE: 'Future', INDEX: 'Index', CRYPTOCURRENCY: 'Crypto', CURRENCY: 'Currency' };
  const EXCHANGES = { NMS: 'Nasdaq', NGM: 'Nasdaq', NCM: 'Nasdaq', NYQ: 'NYSE', PCX: 'NYSE Arca', ASE: 'NYSE American', BTS: 'Cboe', CMX: 'COMEX', NYM: 'NYMEX', CBT: 'CBOT', SNP: 'S&P', CCC: '' };
  const NO_RATINGS = { ETF: "Funds don't get analyst ratings.", MUTUALFUND: "Funds don't get analyst ratings.", FUTURE: "Futures don't get analyst ratings.", INDEX: "Indexes don't get analyst ratings.", CRYPTOCURRENCY: "Crypto doesn't get analyst ratings.", CURRENCY: "Currencies don't get analyst ratings." };
  /* a ramp of neutrals, because colour here would read as advice */
  const RATINGS = [['strongBuy', 'Strong buy', 'var(--ink)'], ['buy', 'Buy', 'var(--ink-2)'], ['hold', 'Hold', 'var(--tick-hi)'], ['sell', 'Sell', 'var(--tick)'], ['strongSell', 'Strong sell', 'var(--line-2)']];
  const PERIODS = { '0q': 'This quarter', '+1q': 'Next quarter', '0y': 'This year', '+1y': 'Next year' };
  const MOVES = { up: 'Raised to', down: 'Lowered to', main: 'Kept at', reit: 'Kept at', init: 'Started at' };

  const number = (n, d) => mk.fmt.number(n, d);
  const large = n => n == null ? DASH : Number(n).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: Math.abs(n) >= 1e12 ? 2 : 1 });
  const has = (o, keys) => keys.some(k => o[k] != null);
  const word = t => t ? t[0].toUpperCase() + t.slice(1).toLowerCase().replace(/_/g, ' ') : '';
  const day = s => { if (!s) return ''; const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00Z' : s); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const growth = g => g == null ? DASH : (g > 0 ? '+' : g < 0 ? '−' : '') + Math.abs(g * 100).toFixed(1) + '%';
  const https = u => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
  const facts = (list, cls = '') => `<dl class="q-facts ${cls}">${list.join('')}</dl>`;
  const fact = (label, value, about) => `<div class="q-fact"${about ? ` tabindex="0"${ai(about, 'metric')}` : ''}><dt>${label}</dt><dd>${value}</dd></div>`;

  /* no dollar sign on index levels or other currencies, or when the profile that names the currency failed */
  function figures(s) {
    const dollars = !s.symbol.startsWith('^') && (s.profile ? s.profile.currency === 'USD' : !s.failed), mark = n => (n < 0 ? '−' : '') + (dollars ? '$' : '');
    const money = (n, d = 2) => n == null ? DASH : mark(n) + number(Math.abs(n), d);
    return { money, price: n => money(n, Math.abs(n) < 1 ? 4 : 2), big: n => n == null ? DASH : mark(n) + large(Math.abs(n)), count: large, plain: n => number(n), pct: n => n == null ? DASH : number(n) + '%' };
  }

  const STATS = [
    [['Open', 'open', 'price'], ['Previous close', 'prevClose', 'price'], ['Day high', 'dayHigh', 'price'], ['Day low', 'dayLow', 'price']],
    [['Volume', 'volume', 'count'], ['Average volume', 'avgVolume', 'count'], ['52-week high', 'high52', 'price'], ['52-week low', 'low52', 'price']],
    [['Market cap', 'marketCap', 'big'], ['P/E', 'pe', 'plain'], ['Forward P/E', 'forwardPe', 'plain'], ['Earnings per share', 'eps', 'money']],
    [['Dividend yield', 'dividendYield', 'pct'], ['Beta', 'beta', 'plain']],
  ];
  function statsPanel(p, f) {
    const s = p.stats || {}, assets = s.marketCap == null && s.totalAssets != null ? ['Total assets', 'totalAssets', 'big'] : null;
    const cells = STATS.map(row => row.map(c => assets && c[1] === 'marketCap' ? assets : c)).filter(row => has(s, row.map(c => c[1]))).flat();
    return cells.length ? h.panel('Key statistics', '', facts(cells.map(([label, key, kind]) => fact(label, f[kind](s[key]), `${p.symbol}, ${label} ${f[kind](s[key])}\nFrom Yahoo.`)), 'c4'), { status: 'none' }) : '';
  }

  function targets(c, f) {
    const { targetLow: lo, targetHigh: hi, targetMedian: med, targetMean: mean, price } = c;
    const list = facts([['Low', lo], ['Median', med], ['Mean', mean], ['High', hi]].map(([l, v]) => fact(l, f.price(v))), 'c2');
    if (lo == null || hi == null) return has(c, ['targetLow', 'targetMedian', 'targetMean', 'targetHigh']) ? list : '';
    const a = Math.min(lo, price ?? lo), b = Math.max(hi, price ?? hi), at = v => ((v - a) / (b - a || 1) * 100).toFixed(2);
    const tick = (l, v) => v == null ? '' : `<i class="q-tick" style="left:${at(v)}%" data-tip="${l} ${f.price(v)}"></i>`;
    const side = price == null ? '' : at(price) > 70 ? 'translateX(-100%)' : at(price) < 30 ? 'none' : 'translateX(-50%)';
    return `<div class="q-target" role="img" aria-label="Analyst price targets from ${f.price(lo)} to ${f.price(hi)}, mean ${f.price(mean)}, median ${f.price(med)}, current price ${f.price(price)}">` +
      (price == null ? '' : `<span class="q-now" style="left:${at(price)}%;transform:${side}">Current <b>${f.price(price)}</b></span>`) +
      `<div class="q-track"><i class="q-span" style="left:${at(lo)}%;width:${(at(hi) - at(lo)).toFixed(2)}%"></i>${tick('Median', med)}${tick('Mean', mean)}${price == null ? '' : `<i class="q-mark" style="left:${at(price)}%"></i>`}</div></div>${list}`;
  }
  function consensusPanel(p, f) {
    const c = p.consensus, n = RATINGS.map(([k, label, tone]) => ({ label, tone, count: (c.counts && c.counts[k]) || 0 })), about = n.map(r => `${r.label} ${r.count}`).join(', '), rating = c.rating ? word(c.rating) : 'No rating';
    const bar = n.some(r => r.count) ? `<div class="q-bar" role="img" aria-label="${about}">${n.filter(r => r.count).map(r => `<i style="flex-grow:${r.count};background:${r.tone}"></i>`).join('')}</div><ul class="q-counts">${n.map(r => `<li><i style="background:${r.tone}"></i>${r.label} <b>${r.count}</b></li>`).join('')}</ul>` : '';
    const body = `<div class="q-rating"><b>${esc(rating)}</b>${c.ratingMean == null ? '' : `<span>Average <em>${number(c.ratingMean, 1)}</em>, where 1 is strong buy and 5 is strong sell</span>`}</div>${bar}${targets(c, f)}${c.upsidePct == null ? '' : `<div class="q-up"><span>Upside to the mean target</span>${h.delta(c.upsidePct)}</div>`}`;
    return h.panel('Analyst consensus', c.analysts == null ? '' : `${number(c.analysts, 0)} analysts`, body, { status: 'none', cls: 'mkt-calm', foot: esc(CAPTION), kind: 'metric', ai: `${p.symbol}, analyst consensus\n${mk.safeRating(c.rating)}, ${about}. Mean target ${f.price(c.targetMean)}. Opinions collected by Yahoo.` });
  }
  const noRatings = p => h.panel('Analyst consensus', '', `<p class="q-note">${esc(NO_RATINGS[p.type] || 'No analysts cover this stock right now.')}</p>`, { status: 'none' });

  const moved = a => { const to = word(a.to), verb = MOVES[a.action]; if (!verb) return to; if (!to) return verb.replace(/ (to|at)$/, ''); return `${verb} ${to}${a.from && (a.action === 'up' || a.action === 'down') ? ` from ${word(a.from)}` : ''}`; };
  function actionsPanel(p, f) {
    if (!p.actions || !p.actions.length) return '';
    return h.panel('Analyst actions', '', `<table class="table q-actions"><thead><tr><th>Date</th><th>Firm</th><th>Change</th><th class="r">Target</th></tr></thead><tbody>${p.actions.map(a => `<tr tabindex="0"${ai(`${p.symbol}, analyst action\n${day(a.date)}, target ${f.price(a.target)}. From Yahoo.`, 'metric')}><td class="nw">${day(a.date) || DASH}</td><td>${esc(a.firm || DASH)}</td><td>${esc(moved(a) || DASH)}</td><td class="r">${f.price(a.target)}</td></tr>`).join('')}</tbody></table>`, { status: 'none' });
  }
  function estimatesPanel(p, f) {
    const list = (p.estimates || []).filter(e => has(e, ['avg', 'low', 'high', 'analysts', 'growth'])), cal = p.calendar || {}, dated = has(cal, ['earningsDate', 'exDividend', 'dividendDate']);
    if (!list.length && !dated) return '';
    const table = list.length ? `<table class="table q-est"><thead><tr><th>Earnings</th><th class="r">Average</th><th class="r">Low</th><th class="r">High</th><th class="r">Analysts</th><th class="r">Growth</th></tr></thead><tbody>${list.map(e => `<tr><td>${esc(PERIODS[e.period] || e.period)}</td><td class="r" data-l="Average">${f.money(e.avg)}</td><td class="r" data-l="Low">${f.money(e.low)}</td><td class="r" data-l="High">${f.money(e.high)}</td><td class="r" data-l="Analysts">${number(e.analysts, 0)}</td><td class="r" data-l="Growth">${growth(e.growth)}</td></tr>`).join('')}</tbody></table>` : '';
    const dates = dated ? facts([['Earnings date', cal.earningsDate], ['Ex-dividend', cal.exDividend], ['Dividend date', cal.dividendDate]].map(([l, v]) => fact(l, day(v) || DASH)), 'q-dates') : '';
    return h.panel(list.length && dated ? 'Estimates and calendar' : list.length ? 'Earnings estimates' : 'Calendar', '', table + dates, { status: 'none' });
  }
  function financialsPanel(p, f) {
    const list = (p.financials || []).filter(y => has(y, ['revenue', 'netIncome', 'eps']));
    return list.length ? h.panel('Financials', 'By year', `<table class="table"><thead><tr><th>Year</th><th class="r">Revenue</th><th class="r">Net income</th><th class="r">Earnings per share</th></tr></thead><tbody>${list.map(y => `<tr tabindex="0"${ai(`${p.symbol}, ${y.year}\nRevenue ${f.big(y.revenue)}, net income ${f.big(y.netIncome)}.`, 'metric')}><td><span class="num">${esc(y.year)}</span></td><td class="r">${f.big(y.revenue)}</td><td class="r">${f.big(y.netIncome)}</td><td class="r">${f.money(y.eps)}</td></tr>`).join('')}</tbody></table>`, { status: 'none' }) : '';
  }
  function aboutPanel(p) {
    const area = [p.sector, p.industry].filter(Boolean).join(', ');
    return area || p.summary ? h.panel('About', '', `${area ? `<p class="q-area">${esc(area)}</p>` : ''}${p.summary ? `<p class="t-body">${esc(p.summary)}</p>` : ''}`, { status: 'none' }) : '';
  }
  function newsPanel(p) {
    const list = (p.news || []).filter(n => n.title);
    if (!list.length) return '';
    return h.panel('News', 'From Yahoo', list.map(n => { const meta = [n.publisher, day(n.date)].filter(Boolean).join(', '); return `<div class="q-item">${https(n.url) ? `<a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}${meta ? `<small>${esc(meta)}</small>` : ''}</div>`; }).join(''), { status: 'none' });
  }

  const backLink = `<a class="btn" href="#/markets/overview">${H.icon('chevron-left', 's14')}Markets overview</a>`;
  function head(s) {
    const p = s.profile, bits = p && [s.symbol, EXCHANGES[p.exchange] ?? p.exchange, TYPES[p.type] || p.type, p.currency && p.currency !== 'USD' ? 'prices in ' + p.currency : ''].filter(Boolean).join(', ');
    return h.pageHead(esc(p && p.name || s.symbol), p ? esc(bits) : s.failed ? '' : 'Loading details.', backLink);
  }
  function details(s) {
    if (s.failed) return h.panel('Details unavailable', '', h.empty(`Helios couldn't load the details for ${esc(s.symbol)}. The chart keeps updating.`, h.button('Try again', { attrs: 'data-q-retry' })), { status: 'warn' });
    if (!s.profile) return h.panel('', '', h.skeletonRows(4), { status: 'none' });
    const p = s.profile, f = figures(s), pairs = [p.consensus && consensusPanel(p, f), actionsPanel(p, f), estimatesPanel(p, f), financialsPanel(p, f), aboutPanel(p), newsPanel(p)].filter(Boolean).join('');
    return statsPanel(p, f) + (p.consensus ? '' : noRatings(p)) + (pairs ? `<div class="q-pairs">${pairs}</div>` : '');
  }
  function reading(s) {
    const d = s.view; if (!d) return '';
    const period = d.pct == null ? '' : d.range !== 'day' ? mk.over(d.range) : d.kind === 'crypto' ? '24 hours' : '', shown = figures(s).price(d.price);
    return `<div class="mkt-read" tabindex="0"${ai(`${s.symbol}, ${shown}\n${s.symbol}${d.pct == null ? '' : `, ${d.pct}% ${period || 'on the day'}`}. From Yahoo.`, 'metric')}><b class="num">${shown}</b>${d.pct == null ? '' : h.delta(d.pct)}${period ? `<small>${period}</small>` : ''}<span class="mkt-live-st"><i class="dot ${d.status === 'live' ? '' : 'off'}"></i>${esc(mk.liveWord(d))}</span></div>`;
  }
  const plot = s => s.view ? mk.chart(s.view.candles, s.view.range) : s.down ? h.empty("Helios couldn't load this chart just now. It keeps trying while this page is open.") : `<div class="q-wait">${h.skeletonRows(5)}</div>`;

  let range = 'day';   /* stays as you move between tickers, like the Live chart */
  function whole(s) {
    if (s.missing) return h.pageHead(`Helios couldn't find ${esc(s.symbol) || 'that ticker'}`, 'Check the symbol, or search for the company by name.', backLink);
    return `<div data-q-head>${head(s)}</div>` + h.panel('', '', `<div data-q-read>${reading(s)}</div><div class="mkt-controls">${mk.rangeSeg(range)}</div><div data-q-plot>${plot(s)}</div>`, { status: 'none', cls: 'q-chart' }) + `<div class="q-details" data-q-details>${details(s)}</div>`;
  }

  /* sample mode: one believable stock, and the other asset types with only what they would really have */
  function sampleProfile(symbol) {
    if (symbol === 'ZZZZZZ') return { missing: true };
    const type = symbol.startsWith('^') ? 'INDEX' : symbol.endsWith('=F') ? 'FUTURE' : symbol.endsWith('-USD') ? 'CRYPTOCURRENCY' : /^(SPY|GLD|SLV|GDX|XL[A-Z]+)$/.test(symbol) ? 'ETF' : 'EQUITY', stock = type === 'EQUITY';
    const stats = { open: 266.1, prevClose: 265.17, dayHigh: 269.5, dayLow: 264.8, volume: 51234567, avgVolume: 42900000, high52: 288.62, low52: 169.21, marketCap: stock ? 3960000000000 : null, pe: stock ? 34.56 : null, forwardPe: stock ? 30.1 : null, eps: stock ? 7.88 : null, dividendYield: stock ? .39 : null, beta: stock ? 1.11 : null, totalAssets: type === 'ETF' ? 478800000000 : null };
    return { profile: { symbol, name: symbol === 'AAPL' ? 'Apple Inc.' : symbol, type, currency: 'USD', exchange: stock ? 'NMS' : null, sector: stock ? 'Technology' : null, industry: stock ? 'Consumer Electronics' : null,
      summary: stock ? 'Designs and sells phones, computers, tablets, wearables and accessories, and runs a growing set of paid services on top of them, including the App Store, cloud storage, music and video.' : null, stats,
      consensus: stock ? { rating: 'buy', ratingMean: 1.9, analysts: 41, targetMean: 298.4, targetMedian: 300, targetHigh: 350, targetLow: 210, price: 267.02, upsidePct: 11.75, counts: { strongBuy: 14, buy: 18, hold: 7, sell: 1, strongSell: 1 } } : null,
      actions: stock ? [['2026-10-16', 'Morgan Stanley', 'up', 'Hold', 'Buy', 310], ['2026-10-09', 'Citigroup', 'down', 'Buy', 'Neutral', 270], ['2026-10-02', 'UBS', 'main', 'Buy', 'Buy', 305], ['2026-09-24', 'Jefferies', 'reit', 'Hold', 'Hold', null], ['2026-09-11', 'Wedbush', 'init', null, 'Outperform', 320]].map(([date, firm, action, from, to, target]) => ({ date, firm, action, from, to, target })) : [],
      estimates: stock ? [['0q', 1.72, 1.6, 1.81, 28, .082], ['+1q', 2.4, 2.2, 2.6, 25, .061], ['0y', 8.1, 7.8, 8.4, 40, .1], ['+1y', 8.9, 8.2, 9.5, 38, .099]].map(([period, avg, low, high, analysts, g]) => ({ period, avg, low, high, analysts, growth: g })) : [],
      calendar: { earningsDate: stock ? '2026-10-29' : null, exDividend: stock ? '2026-11-09' : null, dividendDate: stock ? '2026-11-13' : null },
      financials: stock ? [[2025, 416200000000, 112000000000, 7.46], [2024, 391000000000, 93700000000, 6.08], [2023, 383300000000, 97000000000, 6.13], [2022, 394300000000, 99800000000, 6.11]].map(([year, revenue, netIncome, eps]) => ({ year, revenue, netIncome, eps })) : [],
      news: [['Supply checks point to steady demand into the holidays', 'Reuters', '2026-10-19T13:10:00Z'], ['What to watch in the next earnings report', 'Barron’s', '2026-10-18T20:40:00Z'], ['Analysts split on the services growth outlook', 'Bloomberg', '2026-10-17T11:05:00Z']].map(([title, publisher, date]) => ({ title, publisher, date, url: 'https://finance.yahoo.com/' })) } };
  }
  function sampleLive(id, want) {
    const [n, gap] = { day: [78, 3e5], '5d': [130, 9e5], '1mo': [143, 36e5], '90d': [90, 864e5], '1y': [252, 864e5], '5y': [260, 6048e5] }[want], base = id.startsWith('^') ? 6812 : 267, out = []; let v = base * .94, seed = id.charCodeAt(0) + n;
    for (let i = 0; i < n; i++) { seed = seed * 9301 % 233280 + 49297; const o = v, c = o + (seed % 200 - 92) / 100 * base * .004, w = base * .0016 * (seed % 5 + 1); out.push({ t: Date.parse('2026-10-19T19:55:00Z') - (n - 1 - i) * gap, o: +o.toFixed(2), h: +(Math.max(o, c) + w).toFixed(2), l: +(Math.min(o, c) - w).toFixed(2), c: +c.toFixed(2), v: 3e6 + seed * 200 }); v = c; }
    return { id, name: id, kind: id.endsWith('-USD') ? 'crypto' : 'market', range: want, status: want === 'day' ? 'live' : 'daily', price: out.at(-1).c, pct: want === 'day' ? 1.25 : +((out.at(-1).c / out[0].o - 1) * 100).toFixed(2), candles: out, updatedAt: '2026-10-19T14:52:00Z' };
  }
  const getLive = (id, want) => H.live ? H.call('GET', `/api/markets/live?id=${encodeURIComponent(id)}&range=${want}`) : Promise.resolve(sampleLive(id, want));
  /* fetch, not H.call: its error carries only the text, and a missing symbol has to read differently from an outage */
  async function getProfile(symbol) {
    if (!H.live) return sampleProfile(symbol);
    const r = await fetch('/api/markets/profile?symbol=' + encodeURIComponent(symbol), { credentials: 'same-origin', cache: 'no-store', headers: H.auth.headers() });
    return r.status === 400 || r.status === 404 ? { missing: true } : r.ok ? { profile: await r.json() } : { failed: true };
  }

  /* what the page has so far: a re-render paints it at once and doesn't ask again, moving to another page starts over */
  let held = null;
  H.on('navigate', () => { held = null; });
  const stateFor = symbol => held && held.symbol === symbol ? held : (held = { symbol, profile: null, view: null, failed: false, missing: false, down: false });

  H.addViews('markets', { quote: {
    live: true,
    render: ctx => mk.searchBox() + `<div data-q-root>${whole(stateFor(ctx.sub))}</div>`,
    mount(el, ctx) {
      mk.wireSearch(el);
      const s = stateFor(ctx.sub), root = el.querySelector('[data-q-root]');
      if (s.missing) return;
      const slot = name => root.querySelector(`[data-q-${name}]`);
      let on = true, poll = 0, asked = 0, drawn = 0, reread = () => {};
      const stop = () => { on = false; clearInterval(poll); };
      const draw = () => { const read = slot('read'), focused = read.contains(document.activeElement); read.innerHTML = reading(s); slot('plot').innerHTML = plot(s); reread(); if (focused) read.firstChild?.focus({ preventScroll: true }); };
      async function tick() {
        const mine = ++asked, want = range, d = await getLive(s.symbol, want).catch(() => null);
        if (!on || want !== range || mine < drawn) return;
        drawn = mine;
        if (d && d.status !== 'unavailable' && d.candles && d.candles.length) { s.view = d; s.down = false; }
        else if (s.view && s.view.range === want) return;   /* the last good figures stay up */
        else { s.view = null; s.down = true; }
        draw();
      }
      async function load() {
        const got = await getProfile(s.symbol).catch(() => ({ failed: true }));
        if (!on) return;
        s.failed = !!got.failed; s.missing = !!got.missing; if (got.profile) s.profile = got.profile;
        if (s.missing) { stop(); root.innerHTML = whole(s); return; }
        slot('head').innerHTML = head(s); slot('details').innerHTML = details(s); draw();
      }
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-live-range]');
        if (b) { range = b.dataset.liveRange; root.querySelectorAll('[data-live-range]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); tick(); }
        if (e.target.closest('[data-q-retry]')) { s.failed = false; slot('details').innerHTML = details(s); load(); }
      });
      reread = mk.wireChart(root, () => s.view ? s.view.candles : [], () => s.view ? s.view.range : range);
      tick();
      if (!s.profile) load();
      if (H.live) poll = setInterval(() => { if (!document.hidden) tick(); }, 5000);
      return stop;
    },
  } });
})();
