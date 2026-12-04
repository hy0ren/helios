/* The ticker page: price and the big chart, then what Yahoo has on the symbol. Yahoo text is always escaped, and none of it (news, summaries, names, firms, grades) goes into h.ai. */
(function () {
  const H = window.Helios, h = H.h, esc = h.esc, ai = h.ai, mk = H.mk = H.mk || {};
  const DASH = '—', CAPTION = "Analyst opinions collected by Yahoo. Helios doesn't recommend trades.";
  const TYPES = { EQUITY: 'Stock', ETF: 'Fund', MUTUALFUND: 'Fund', FUTURE: 'Future', INDEX: 'Index', CRYPTOCURRENCY: 'Crypto', CURRENCY: 'Currency' };
  const EXCHANGES = { NMS: 'Nasdaq', NGM: 'Nasdaq', NCM: 'Nasdaq', NYQ: 'NYSE', PCX: 'NYSE Arca', ASE: 'NYSE American', BTS: 'Cboe', CMX: 'COMEX', NYM: 'NYMEX', CBT: 'CBOT', SNP: 'S&P', CCC: '' };
  const NO_RATINGS = { ETF: "Funds don't get analyst ratings.", MUTUALFUND: "Funds don't get analyst ratings.", FUTURE: "Futures don't get analyst ratings.", INDEX: "Indexes don't get analyst ratings.", CRYPTOCURRENCY: "Crypto doesn't get analyst ratings.", CURRENCY: "Currencies don't get analyst ratings." };
  /* a ramp of neutrals, because colour here would read as advice */
  const RATINGS = [['strongBuy', 'Strong buy'], ['buy', 'Buy'], ['hold', 'Hold'], ['sell', 'Sell'], ['strongSell', 'Strong sell']];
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
  const fact = (label, value, about, cls = 'q-fact') => `<div class="${cls}"${about ? ` tabindex="0"${ai(about, 'metric')}` : ''}><dt>${label}</dt><dd>${value}</dd></div>`;
  const COMPARED = { EQUITY: 1, ETF: 1, MUTUALFUND: 1 }, compared = s => !!(s.profile && COMPARED[s.profile.type]);
  /* whole calendar days from today to an ISO date, or null when it has passed */
  const away = iso => { const d = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''), now = new Date(); if (!d) return null; const n = Math.round((Date.UTC(+d[1], d[2] - 1, +d[3]) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5); return n < 0 ? null : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };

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
    return cells.length ? h.panel('Key statistics', '', facts(cells.map(([label, key, kind]) => fact(label, f[kind](s[key]), `${p.symbol}, ${label} ${f[kind](s[key])}\nFrom Yahoo.`)), 'c4') + '<div class="q-ranges" data-q-ranges></div>', { status: 'none' }) : '';
  }
  /* the day's and the year's range with the current price on it, drawn like the analyst target track */
  function rangeBar(id, label, lo, hi, now, f, note) {
    if (lo == null || hi == null || now == null || hi < lo) return '';
    const a = Math.min(lo, now), b = Math.max(hi, now), at = v => ((v - a) / (b - a || 1) * 100).toFixed(2);
    return `<div class="q-range" data-r="${id}" role="img" aria-label="${label} ${f.price(lo)} to ${f.price(hi)}, current ${f.price(now)}${note ? ', ' + note : ''}"><div class="q-range-h"><span>${label}</span>${note ? `<small>${note}</small>` : ''}</div>` +
      `<div class="q-track"><i class="q-span" style="left:${at(lo)}%;width:${(at(hi) - at(lo)).toFixed(2)}%"></i><i class="q-mark" style="left:${at(now)}%"></i></div><div class="q-ends num"><span>${f.price(lo)}</span><span>${f.price(hi)}</span></div></div>`;
  }
  function ranges(s) {
    const st = (s.profile && s.profile.stats) || {}, now = s.view ? s.view.price : null, f = figures(s);
    const below = now == null || st.high52 == null ? '' : now >= st.high52 ? 'At the high' : `${number((1 - now / st.high52) * 100, 1)}% below the high`;
    return rangeBar('day', 'Day range', st.dayLow, st.dayHigh, now, f) + rangeBar('52w', '52-week range', st.low52, st.high52, now, f, below);
  }

  /* Derived from one daily year: returns over set periods, the 50 and 200 day averages, a 14-day RSI.
     A series too short for a figure gives a dash, never a guess. Dates are UTC: a daily candle's stamp is its trading day there, wherever the Mac is. */
  const PERIODS_BACK = [['1w', '1 week', d => d.setUTCDate(d.getUTCDate() - 7)], ['1m', '1 month', d => d.setUTCMonth(d.getUTCMonth() - 1)], ['3m', '3 months', d => d.setUTCMonth(d.getUTCMonth() - 3)], ['ytd', 'Year to date', d => d.setUTCMonth(0, 0)], ['1y', '1 year', d => d.setUTCFullYear(d.getUTCFullYear() - 1)]];
  function since(list, shift) {
    if (!list || list.length < 2) return null;
    const last = list.at(-1), to = new Date(last.t); shift(to); to.setUTCHours(23, 59, 59, 999);
    let base = null; for (const c of list) { if (c.t <= +to) base = c; else break; }
    if (!base && list[0].t - to <= 4 * 864e5) base = list[0];   /* the year can open a few days after the date a year back */
    const from = base && (base === list[0] ? base.o : base.c);   /* the series' first day counts from its open, like the figure beside the price */
    return base && base !== last && from ? (last.c / from - 1) * 100 : null;
  }
  function rsi(closes, n = 14) {
    if (closes.length <= n) return null;
    let up = 0, down = 0;
    closes.forEach((c, i) => { if (!i) return; const d = c - closes[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0); if (i <= n) { up += g / n; down += l / n; } else { up = (up * (n - 1) + g) / n; down = (down * (n - 1) + l) / n; } });
    return down ? 100 - 100 / (1 + up / down) : up ? 100 : 50;
  }
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + number(Math.abs(v)) + '%';
  function perfStrip(s) {
    if (!s.year || s.year.length < 2) return '';
    const rows = [['self', esc(s.symbol), s.year]].concat(s.bench && compared(s) ? [['bench', 'S&P 500', s.bench]] : []);
    return `<table class="q-perf"><thead><tr><th scope="col"><span class="sr-only">Return</span></th>${PERIODS_BACK.map(p => `<th scope="col" class="r">${p[1]}</th>`).join('')}</tr></thead><tbody>${rows.map(([key, name, list]) => {
      const got = PERIODS_BACK.map(([id, label, shift]) => [id, label, since(list, shift)]);
      return `<tr data-row="${key}" tabindex="0"${ai(`${key === 'self' ? s.symbol : 'S&P 500'}, performance\n${got.map(([, label, v]) => `${label} ${v == null ? 'not available' : signed(v)}`).join(', ')}. Computed from Yahoo closes.`, 'metric')}><th scope="row">${name}</th>${got.map(([id, , v]) => `<td class="r" data-p="${id}">${v == null ? DASH : h.delta(v)}</td>`).join('')}</tr>`;
    }).join('')}</tbody></table>`;
  }
  function trendPanel(s, f) {
    if (!s.year || !s.year.length) return '';
    const closes = s.year.map(c => c.c), last = closes.at(-1), st = s.profile.stats || {}, r = rsi(closes), vol = st.volume && st.avgVolume ? st.volume / st.avgVolume : null;
    const avg = n => { const a = mk.average(s.year, n).at(-1); if (a == null) return fact(`${n}-day average`, DASH, '', 'q-tf'); const pct = (last / a - 1) * 100, side = `${number(Math.abs(pct))}% ${pct >= 0 ? 'above' : 'below'}`;
      return fact(`${n}-day average`, `${f.price(a)} <small>${side}</small>`, `${s.symbol}, ${n}-day average ${f.price(a)}\nThe last close, ${f.price(last)}, is ${side} it.`, 'q-tf'); };
    const track = r == null ? '' : `<div class="q-rsi" aria-hidden="true"><div class="q-track"><i class="q-tick" style="left:30%"></i><i class="q-tick" style="left:70%"></i><i class="q-mark" style="left:${r.toFixed(2)}%"></i></div><div class="q-ends num"><span>0</span><span style="left:30%">30</span><span style="left:70%">70</span><span>100</span></div></div>`;
    const rows = [avg(50), avg(200), fact('14-day RSI', r == null ? DASH : number(r, 1), r == null ? '' : `${s.symbol}, 14-day RSI ${number(r, 1)}\nOn a scale of 0 to 100, with the usual reference marks at 30 and 70.`, 'q-tf') + track,
      fact('Volume against average', vol == null ? DASH : number(vol) + '×', vol == null ? '' : `${s.symbol}, today's volume is ${number(vol)} times its average volume.`, 'q-tf')];
    return h.panel('Trend', 'From daily closes', `<dl class="q-tfs">${rows.join('')}</dl>`, { status: 'none', cls: 'q-trend' });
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
    const c = p.consensus, n = RATINGS.map(([k, label]) => ({ label, count: (c.counts && c.counts[k]) || 0 })), about = n.map(r => `${r.label} ${r.count}`).join(', '), rating = c.rating ? word(c.rating) : 'No rating';
    const counts = `<ul class="q-counts">${n.map(r => `<li>${r.label} <b>${r.count}</b></li>`).join('')}</ul>`;
    const body = `<div class="q-rating"><b>${esc(rating)}</b>${c.ratingMean == null ? '' : `<span>Average <em>${number(c.ratingMean, 1)}</em>, where 1 is strong buy and 5 is strong sell</span>`}</div>${counts}${targets(c, f)}${c.upsidePct == null ? '' : `<div class="q-up"><span>Upside to the mean target</span>${h.delta(c.upsidePct)}</div>`}`;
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
    const soon = away(cal.earningsDate), dates = dated ? facts([['Earnings date', cal.earningsDate], ['Ex-dividend', cal.exDividend], ['Dividend date', cal.dividendDate]].map(([l, v]) => fact(l, day(v) ? day(v) + (l === 'Earnings date' && soon ? `, <span class="q-away">${soon}</span>` : '') : DASH)), 'q-dates') : '';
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

  const backLink = `<a class="btn btn-ghost sm q-back" href="#/briefing/markets">${H.icon('chevron-left', 's14')}Briefings markets</a>`;
  const title = s => s.profile?.name || s.view?.name || s.symbol;
  function head(s) {
    const p = s.profile, bits = p && [s.symbol, EXCHANGES[p.exchange] ?? p.exchange, TYPES[p.type] || p.type, p.currency && p.currency !== 'USD' ? 'prices in ' + p.currency : ''].filter(Boolean).join(', ');
    return h.pageHead(esc(title(s)), p ? esc(bits) : title(s) !== s.symbol ? esc(s.symbol) : s.failed ? '' : 'Loading details.', backLink);
  }
  function details(s) {
    if (s.failed) return h.panel('Details unavailable', '', h.empty(`Helios couldn't reach Yahoo for the details on ${esc(s.symbol)}. Try again in a few minutes.`, h.button('Try again', { attrs: 'data-q-retry' })), { status: 'warn' });
    if (!s.profile) return h.panel('', '', h.skeletonRows(4), { status: 'none' });
    /* the trend pairs with the analysts; a short "no ratings" note goes last, full width, rather than beside a tall panel */
    const p = s.profile, f = figures(s), pairs = [trendPanel(s, f), p.consensus && consensusPanel(p, f), actionsPanel(p, f), estimatesPanel(p, f), financialsPanel(p, f), aboutPanel(p), newsPanel(p)].filter(Boolean).join('');
    return statsPanel(p, f) + (pairs ? `<div class="q-pairs">${pairs}</div>` : '') + (p.consensus ? '' : noRatings(p));
  }
  function reading(s) {
    const d = s.view; if (!d) return '';
    const period = d.pct == null ? '' : d.range !== 'day' ? mk.over(d.range) : d.kind === 'crypto' ? '24 hours' : '', shown = figures(s).price(d.price);
    return `<div class="mkt-read" tabindex="0"${ai(`${s.symbol}, ${shown}\n${s.symbol}${d.pct == null ? '' : `, ${d.pct}% ${period || 'on the day'}`}. From Yahoo.`, 'metric')}><b class="num">${shown}</b>${d.pct == null ? '' : h.delta(d.pct, null, null, { tile: true })}${period ? `<small>${period}</small>` : ''}<span class="mkt-live-st"><i class="dot ${d.status === 'live' ? '' : 'off'}"></i>${esc(mk.liveWord(d))}</span></div>`;
  }
  const plot = s => s.view ? mk.chart(s.view.candles, s.view.range, { line: style === 'line', marks: s.profile && s.profile.stats ? [['52-week high', s.profile.stats.high52], ['52-week low', s.profile.stats.low52]] : [] }) : s.down ? h.empty("Helios couldn't load this chart just now. It keeps trying while this page is open.") : `<div class="q-wait">${h.skeletonRows(5)}</div>`;

  let range = 'day', style = 'candles';   /* both stay as you move between tickers, like the Live chart */
  const styleSeg = () => `<div class="seg q-style" role="group" aria-label="Chart style">${[['candles', 'Candles'], ['line', 'Line']].map(([id, label]) => `<button type="button" data-chart-style="${id}" aria-pressed="${id === style}">${label}</button>`).join('')}</div>`;
  function whole(s) {
    if (s.missing) return h.pageHead(`Helios couldn't find ${esc(s.symbol) || 'that ticker'}`, 'Check the symbol, or search for the company by name.', backLink);
    return `<div data-q-head>${head(s)}</div>` + h.panel('', '', `<div data-q-read>${reading(s)}</div><div class="q-perf-wrap" data-q-perf>${perfStrip(s)}</div><div class="mkt-controls">${mk.rangeSeg(range)}${styleSeg()}</div><div data-q-plot>${plot(s)}</div>`, { status: 'none', cls: 'q-chart' }) + `<div class="q-details" data-q-details>${details(s)}</div>`;
  }

  /* sample mode: one believable stock, and the other asset types with only what they would really have */
  function sampleProfile(symbol) {
    if (symbol === 'ZZZZZZ') return { missing: true };
    const type = symbol.startsWith('^') ? 'INDEX' : symbol.endsWith('=F') ? 'FUTURE' : symbol.endsWith('-USD') ? 'CRYPTOCURRENCY' : /^(SPY|GLD|SLV|GDX|XL[A-Z]+)$/.test(symbol) ? 'ETF' : 'EQUITY', stock = type === 'EQUITY';
    const k = type === 'INDEX' ? 6812 / 267 : 1, at = n => +(n * k).toFixed(2);   /* sampleLive draws indexes near 6,800 */
    const stats = { open: at(259.9), prevClose: at(257.11), dayHigh: at(262.6), dayLow: at(258.7), volume: 51234567, avgVolume: 42900000, high52: at(288.62), low52: at(169.21), marketCap: stock ? 3960000000000 : null, pe: stock ? 34.56 : null, forwardPe: stock ? 30.1 : null, eps: stock ? 7.88 : null, dividendYield: stock ? .39 : null, beta: stock ? 1.11 : null, totalAssets: type === 'ETF' ? 478800000000 : null };
    return { profile: { symbol, name: symbol === 'AAPL' ? 'Apple Inc.' : symbol, type, currency: 'USD', exchange: stock ? 'NMS' : null, sector: stock ? 'Technology' : null, industry: stock ? 'Consumer Electronics' : null,
      summary: stock ? 'Designs and sells phones, computers, tablets, wearables and accessories, and runs a growing set of paid services on top of them, including the App Store, cloud storage, music and video.' : null, stats,
      consensus: stock ? { rating: 'buy', ratingMean: 1.9, analysts: 41, targetMean: 298.4, targetMedian: 300, targetHigh: 350, targetLow: 210, price: 260.32, upsidePct: 14.63, counts: { strongBuy: 14, buy: 18, hold: 7, sell: 1, strongSell: 1 } } : null,
      actions: stock ? [['2026-10-16', 'Morgan Stanley', 'up', 'Hold', 'Buy', 310], ['2026-10-09', 'Citigroup', 'down', 'Buy', 'Neutral', 270], ['2026-10-02', 'UBS', 'main', 'Buy', 'Buy', 305], ['2026-09-24', 'Jefferies', 'reit', 'Hold', 'Hold', null], ['2026-09-11', 'Wedbush', 'init', null, 'Outperform', 320]].map(([date, firm, action, from, to, target]) => ({ date, firm, action, from, to, target })) : [],
      estimates: stock ? [['0q', 1.72, 1.6, 1.81, 28, .082], ['+1q', 2.4, 2.2, 2.6, 25, .061], ['0y', 8.1, 7.8, 8.4, 40, .1], ['+1y', 8.9, 8.2, 9.5, 38, .099]].map(([period, avg, low, high, analysts, g]) => ({ period, avg, low, high, analysts, growth: g })) : [],
      calendar: { earningsDate: stock ? '2027-01-28' : null, exDividend: stock ? '2026-11-09' : null, dividendDate: stock ? '2026-11-13' : null },
      financials: stock ? [[2025, 416200000000, 112000000000, 7.46], [2024, 391000000000, 93700000000, 6.08], [2023, 383300000000, 97000000000, 6.13], [2022, 394300000000, 99800000000, 6.11]].map(([year, revenue, netIncome, eps]) => ({ year, revenue, netIncome, eps })) : [],
      news: [['Supply checks point to steady demand into the holidays', 'Reuters', '2026-10-19T13:10:00Z'], ['What to watch in the next earnings report', 'Barron’s', '2026-10-18T20:40:00Z'], ['Analysts split on the services growth outlook', 'Bloomberg', '2026-10-17T11:05:00Z']].map(([title, publisher, date]) => ({ title, publisher, date, url: 'https://finance.yahoo.com/' })) } };
  }
  function sampleLive(id, want) {
    const [n, gap] = { day: [78, 3e5], '5d': [130, 9e5], '1mo': [143, 36e5], '90d': [90, 864e5], '1y': [370, 864e5], '5y': [260, 6048e5] }[want], base = id.startsWith('^') ? 6812 : 267, out = []; let v = base * .94, seed = id.charCodeAt(0) + n;
    for (let i = 0; i < n; i++) { seed = seed * 9301 % 233280 + 49297; const o = v, c = o + (seed % 200 - 92) / 100 * base * .004, w = base * .0016 * (seed % 5 + 1); out.push({ t: Date.parse('2026-10-19T19:55:00Z') - (n - 1 - i) * gap, o, h: Math.max(o, c) + w, l: Math.min(o, c) - w, c, v: 3e6 + seed * 200 }); v = c; }
    /* every range ends at the same price, as it would for real */
    const k = base * .975 / v; for (const x of out) for (const f of ['o', 'h', 'l', 'c']) x[f] = +(x[f] * k).toFixed(2);
    return { id, name: id, kind: id.endsWith('-USD') ? 'crypto' : 'market', range: want, status: want === 'day' ? 'live' : 'daily', price: out.at(-1).c, pct: want === 'day' ? 1.25 : +((out.at(-1).c / out[0].o - 1) * 100).toFixed(2), candles: out, updatedAt: '2026-10-19T14:52:00Z' };
  }
  const getLive = (id, want) => H.live ? H.call('GET', `/api/markets/live?id=${encodeURIComponent(id)}&range=${encodeURIComponent(want)}`) : Promise.resolve(sampleLive(id, want));
  /* fetch, not H.call: its error carries only the text, and a missing symbol has to read differently from an outage */
  async function getProfile(symbol) {
    if (!H.live) return sampleProfile(symbol);
    const r = await fetch('/api/markets/profile?symbol=' + encodeURIComponent(symbol), { credentials: 'same-origin', cache: 'no-store', headers: H.auth.headers() });
    return r.status === 400 || r.status === 404 ? { missing: true } : r.ok ? { profile: await r.json() } : { failed: true };
  }

  /* what the page has so far: a re-render paints it at once and doesn't ask again, moving to another page starts over */
  let held = null;
  H.on('navigate', () => { held = null; });
  const stateFor = symbol => held && held.symbol === symbol ? held : (held = { symbol, profile: null, view: null, failed: false, missing: false, down: false, year: null, bench: null });
  /* the daily year behind the derived figures, asked once per visit: a candle list, or false when there is none */
  const yearOf = id => getLive(id, '1y').then(d => d && d.candles && d.candles.length ? d.candles : false, () => false);
  /* repaint a block and put focus back on the same control, counted from the end so a panel added near the top doesn't shift it */
  const FOCUSABLE = '[tabindex], a, button';
  function repaint(el, html) {
    const fresh = document.createElement('template'); fresh.innerHTML = html;
    if (fresh.innerHTML === el.innerHTML) return;   /* nothing changed: keep the nodes, so focus and anything mid-read stay put */
    const all = [...el.querySelectorAll(FOCUSABLE)], from = el.contains(document.activeElement) ? all.length - all.indexOf(document.activeElement) : 0;
    el.innerHTML = html;
    if (from) { const next = [...el.querySelectorAll(FOCUSABLE)]; next[next.length - from]?.focus({ preventScroll: true }); }
  }

  H.addViews('briefing', { quote: {
    live: true,
    render: ctx => mk.searchBox() + `<div data-q-root>${whole(stateFor(ctx.sub))}</div>`,
    mount(el, ctx) {
      mk.wireSearch(el);
      const s = stateFor(ctx.sub), root = el.querySelector('[data-q-root]');
      if (s.missing) return;
      const slot = name => root.querySelector(`[data-q-${name}]`);
      let on = true, poll = 0, selection = 0, asked = 0, drawn = 0, reread = () => {};
      const stop = () => { on = false; clearInterval(poll); };
      const draw = () => { const read = slot('read'), focused = read.contains(document.activeElement); read.innerHTML = reading(s); slot('plot').innerHTML = plot(s); reread(); if (focused) read.firstChild?.focus({ preventScroll: true }); const bars = slot('ranges'); if (bars) bars.innerHTML = ranges(s); };
      const derived = () => { if (!on) return; repaint(slot('perf'), perfStrip(s)); if (s.profile && !s.failed) { repaint(slot('details'), details(s)); draw(); } };
      const derive = () => {
        (s.yearAsked ||= yearOf(s.symbol).then(l => { s.year = l; })).then(derived);
        if (compared(s)) (s.benchAsked ||= yearOf('^GSPC').then(l => { s.bench = l; })).then(derived);
      };
      async function tick() {
        const mine = ++asked, selected = selection, want = range, d = await getLive(s.symbol, want).catch(() => null);
        if (!on || selected !== selection || mine < drawn) return;
        drawn = mine;
        const named = title(s);
        if (d && d.status !== 'unavailable' && d.candles && d.candles.length) { s.view = d; s.down = false; }
        else if (s.view && s.view.range === want) return;   /* the last good figures stay up */
        else { s.view = null; s.down = true; }
        if (title(s) !== named) slot('head').innerHTML = head(s);
        draw();
      }
      async function load() {
        const got = await (s.profileAsked ||= getProfile(s.symbol)).catch(() => ({ failed: true }));
        if (got.failed) s.profileAsked = null;
        if (!on) return;
        s.failed = !!got.failed; s.missing = !!got.missing; if (got.profile) s.profile = got.profile;
        if (s.missing) { stop(); root.innerHTML = whole(s); return; }
        slot('head').innerHTML = head(s); slot('details').innerHTML = details(s); draw(); derive();
      }
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-live-range]');
        if (b) {
          if (range !== b.dataset.liveRange) {
            ++selection; range = b.dataset.liveRange; s.view = null; s.down = false;
            root.querySelectorAll('[data-live-range]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            draw();
          }
          tick();
        }
        const st = e.target.closest('[data-chart-style]');
        if (st && style !== st.dataset.chartStyle) {
          style = st.dataset.chartStyle;
          root.querySelectorAll('[data-chart-style]').forEach(x => x.setAttribute('aria-pressed', String(x === st)));
          draw();
        }
        if (e.target.closest('[data-q-retry]')) { s.failed = false; slot('details').innerHTML = details(s); load(); }
      });
      reread = mk.wireChart(root, () => s.view ? s.view.candles : [], () => s.view ? s.view.range : range);
      tick();
      derive();
      if (!s.profile) load();
      if (H.live) poll = setInterval(() => { if (!document.hidden) tick(); }, 5000);
      return stop;
    },
  } });
})();
