/* Monthly regional housing benchmarks and an editable cash-flow scenario. */
(function () {
  const H = window.Helios, h = H.h, mk = H.mk, esc = h.esc;
  const s = { view: null, failed: false, id: 'irvine', mode: 'apartments', years: 5, sort: null, manual: new Set(), form: { price: '', rent: '', down: '20', rate: '6.5', years: '30', tax: '1.2', hoa: '500', insurance: '150', maintenance: '0.5', pmi: '0.5', renterInsurance: '25' } };
  const money = (n, decimals = 0) => n == null ? '—' : '$' + mk.fmt.number(n, decimals);
  const month = date => date ? new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'No data';
  const change = n => n == null ? '—' : `${n > 0 ? '+' : ''}${mk.fmt.number(n, 1)}%`;
  const delta = n => n == null ? '<span class="delta flat">—</span>' : h.delta(n, 1);
  const key = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const region = () => s.view?.regions.find(r => r.id === s.id) || s.view?.regions[0];
  const price = r => s.mode === 'housing' ? r.home : r.condo;
  const rent = r => s.mode === 'apartments' && r.apartmentRent ? r.apartmentRent : r.rent;
  const stale = m => m?.status === 'stale' || m?.outdated;
  const status = m => m?.value == null ? 'Unavailable' : `${month(m.date)}${m.status === 'stale' ? ', last good' : m.outdated ? ', older publication' : ''}`;
  /* two regional benchmarks side by side, not a matched unit */
  const ratio = r => { const p = price(r)?.value, q = rent(r)?.value; return p && q ? { pr: p / (q * 12), yield: q * 12 / p * 100 } : null; };
  const SORTS = { name: r => r.name, value: r => price(r)?.value, valueYoy: r => price(r)?.yoy, rent: r => rent(r)?.value, rentYoy: r => rent(r)?.yoy, pr: r => ratio(r)?.pr, yield: r => ratio(r)?.yield };
  function seed(force = false) {
    const r = region(); if (!r) return;
    for (const [key, value] of [['price', price(r)?.value], ['rent', rent(r)?.value]]) if (force || !s.manual.has(key)) { s.form[key] = value == null ? '' : String(Math.round(value)); s.manual.delete(key); }
  }
  const seg = (name, choices, selected, attr) => `<div class="seg" role="group" aria-label="${name}">${choices.map(([id, text]) => `<button type="button" ${attr}="${id}" aria-pressed="${String(selected) === String(id)}">${text}</button>`).join('')}</div>`;
  function points(metric) {
    const all = metric?.points || [], last = all.at(-1); if (!last) return [];
    return all.filter(p => key(p.date) > key(last.date) - s.years * 12);
  }
  function sorted() {
    const list = [...s.view.regions]; if (!s.sort) return list;
    const get = SORTS[s.sort.key], dir = s.sort.dir === 'ascending' ? 1 : -1;
    return list.sort((a, b) => { const x = get(a), y = get(b); return x == null ? 1 : y == null ? -1 : (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir; });
  }
  const sortBtn = (k, text) => `<button type="button" class="re-sort${s.sort?.key === k ? ' on' : ''}" data-re-sort="${k}">${text}</button>`;
  const th = (cls, keys, inner) => `<th scope="col" class="${cls}" aria-sort="${s.sort && keys.includes(s.sort.key) ? s.sort.dir : 'none'}">${inner}</th>`;
  function compare() {
    const head = `<thead><tr>${th('', ['name'], sortBtn('name', 'Region'))}<th scope="col" class="re-w2"><span class="re-th">Trend</span></th>${th('r', ['value', 'valueYoy'], sortBtn('value', 'Value') + sortBtn('valueYoy', '1 yr'))}${th('r', ['rent', 'rentYoy'], sortBtn('rent', 'Rent') + sortBtn('rentYoy', '1 yr'))}${th('r re-w2', ['pr'], sortBtn('pr', 'Price to rent'))}${th('r re-w1', ['yield'], sortBtn('yield', 'Yield'))}</tr></thead>`;
    const rows = sorted().map(r => {
      const p = price(r), q = rent(r), x = ratio(r), line = points(p).map(v => v.value);
      const sub = m => m?.value == null ? '<small>Unavailable</small>' : stale(m) ? `<small>${esc(status(m))}</small>` : delta(m.yoy);
      return `<tr class="re-row"><td><button type="button" class="re-pick" data-re-region="${esc(r.id)}" aria-pressed="${r.id === s.id}"${h.ai(`${r.name}, regional housing\n${p.kind}: ${money(p.value)}. Asking rent: ${money(q.value)} per month.`, 'metric')}><span>${esc(r.name)}</span><small>${r.geography === 'metro' ? 'Metro' : r.geography === 'county' ? 'County' : 'City'}</small></button></td><td class="re-w2">${mk.spark(line, line.at(-1) >= line[0], 64, 22)}</td><td class="num"><b>${money(p.value)}</b>${sub(p)}</td><td class="num"><b>${money(q.value)}</b>${sub(q)}</td><td class="num re-w2">${x ? mk.fmt.number(x.pr, 1) + '×' : '—'}</td><td class="num re-w1">${x ? mk.fmt.number(x.yield, 1) + '%' : '—'}</td></tr>`;
    }).join('');
    return h.panel('Regions', s.mode === 'apartments' ? 'Condo values, apartment rents' : 'Home values, all rents', `<table class="table re-table" data-re-table>${head}<tbody>${rows}</tbody></table>`, { status: 'none', cls: 're-regions', foot: 'Typical values and asking rents, not median sale prices. Metro areas and local regions overlap. Price to rent and yield compare two regional benchmarks, not matched units.' });
  }
  /* chart: dates across, a few round values up the right side */
  const W = 600, TALL = 150, TOP = 8, BOTTOM = 142;
  function geometry(list) {
    const min = Math.min(...list.map(p => p.value)), max = Math.max(...list.map(p => p.value));
    const raw = (max - min) / 3 || max * .01 || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v >= raw);
    const lo = Math.floor(min / step) * step, hi = Math.max(lo + step, Math.ceil(max / step) * step), start = Date.parse(list[0].date), end = Date.parse(list.at(-1).date);
    const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    return { ticks, x: p => (Date.parse(p.date) - start) / (end - start || 1) * W, y: v => BOTTOM - (v - lo) / (hi - lo) * (BOTTOM - TOP) };
  }
  const axisMoney = v => v >= 100000 ? '$' + Number(v).toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 3 }) : money(v);
  const xLabel = p => { const m = Number(p.date.slice(5, 7)); return s.years > 1 ? (m === 1 ? p.date.slice(0, 4) : '') : m === 1 ? 'Jan ' + p.date.slice(0, 4) : m % 3 === 1 ? new Date(p.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }) : ''; };
  const pct = (n, of) => (n / of * 100).toFixed(2) + '%';
  function chart(metric, type) {
    const name = type === 'price' ? metric?.kind || 'Value' : 'Monthly asking rent', list = points(metric);
    if (!list.length) return h.panel(name, '', h.empty('No published history for this series.'), { status: 'off' });
    const g = geometry(list), last = list.at(-1), path = list.map((p, i) => `${!i || key(p.date) - key(list[i - 1].date) > 1 ? 'M' : 'L'}${g.x(p).toFixed(1)},${g.y(p.value).toFixed(1)}`).join(' ');
    const grid = g.ticks.map(v => `<line x1="0" x2="${W}" y1="${g.y(v).toFixed(1)}" y2="${g.y(v).toFixed(1)}"/>`).join('');
    const yl = g.ticks.map(v => `<span class="num" style="top:${pct(g.y(v), TALL)}">${axisMoney(v)}</span>`).join('');
    const xl = list.map(p => [p, xLabel(p)]).filter(([p, t]) => t && g.x(p) > W * .04 && g.x(p) < W * .94).map(([p, t]) => `<span style="left:${pct(g.x(p), W)}">${t}</span>`).join('');
    const span = (list[0].value && list.length > 1) ? (last.value / list[0].value - 1) * 100 : null, label = type === 'price' ? 'value' : 'rent';
    const trend = (span ?? metric.yoy ?? 0) >= 0 ? 'up' : 'down', area = `M${g.x(list[0]).toFixed(1)},${BOTTOM} ${list.map(p => `L${g.x(p).toFixed(1)},${g.y(p.value).toFixed(1)}`).join(' ')} L${g.x(last).toFixed(1)},${BOTTOM} Z`;
    return h.panel(name, esc(status(metric)), `<div class="re-head"><div class="re-read" data-re-read="${type}"><b class="num">${money(last.value)}</b><span>Latest</span></div>${metric.yoy == null ? '' : `<span class="re-yoy">${delta(metric.yoy)}<small>1 year</small></span>`}</div>` +
      `<div class="re-plot ${trend}" data-re-chart="${type}" tabindex="0" role="slider" aria-label="Inspect ${label} history, arrow keys move by month" aria-valuemin="0" aria-valuemax="${list.length - 1}" aria-valuenow="${list.length - 1}" aria-valuetext="${month(last.date)}, ${money(last.value)}">` +
      `<svg viewBox="0 0 ${W} ${TALL}" preserveAspectRatio="none" aria-hidden="true"><g class="re-grid">${grid}</g><path class="re-area" d="${area}"/><path class="re-line" d="${path}"/></svg>${yl}<i class="re-cross" data-re-cross hidden></i><i class="re-dot" data-re-dot style="left:${pct(g.x(last), W)};top:${pct(g.y(last.value), TALL)}"></i></div>` +
      `<div class="re-x" aria-hidden="true">${xl}</div><div class="re-changes"><span class="badge">1 month <b class="num">${change(metric.mom)}</b></span><span class="badge">1 year <b class="num">${change(metric.yoy)}</b></span>${s.years > 1 ? `<span class="badge">${s.years} years <b class="num" data-re-window="${type}">${change(span)}</b></span>` : ''}</div>`,
      { status: stale(metric) ? 'warn' : 'none', cls: 're-trend', foot: esc(type === 'price' ? 'ZHVI, smoothed and seasonally adjusted.' : 'ZORI, smoothed asking rents.') });
  }
  const fields = {
    price: ['Purchase price ($)', 1, 1e9, 1000], rent: ['Monthly rent ($)', 0, 1e6, 50], down: ['Down payment (%)', 0, 100, 1], rate: ['Mortgage rate (%)', 0, 30, .1], years: ['Loan term (years)', 1, 50, 1], tax: ['Property tax (% / year)', 0, 10, .1], hoa: ['HOA ($ / month)', 0, 1e5, 25], insurance: ['Insurance ($ / month)', 0, 1e5, 25], maintenance: ['Maintenance (% / year)', 0, 10, .1], pmi: ['PMI (% / year)', 0, 10, .1], renterInsurance: ['Renter insurance ($ / month)', 0, 1e5, 5],
  };
  const groups = [['The home', ['price', 'down']], ['The loan', ['rate', 'years', 'pmi']], ['Running costs', ['tax', 'hoa', 'insurance', 'maintenance']], ['Renting', ['rent', 'renterInsurance']]];
  function costs() {
    const v = Object.fromEntries(Object.keys(fields).map(key => [key, s.form[key] === '' ? NaN : Number(s.form[key])]));
    if (Object.entries(fields).some(([key, [, min, max]]) => !Number.isFinite(v[key]) || v[key] < min || v[key] > max)) return null;
    const loan = v.price * (1 - v.down / 100), rate = v.rate / 1200, n = v.years * 12;
    const payment = loan === 0 ? 0 : rate === 0 ? loan / n : loan * rate / (1 - Math.pow(1 + rate, -n));
    const tax = v.price * v.tax / 1200, upkeep = v.price * v.maintenance / 1200, pmi = v.down < 20 ? loan * v.pmi / 1200 : 0, interest = loan * rate;
    const principal = Math.max(0, payment - interest), owning = payment + tax + upkeep + pmi + v.hoa + v.insurance, renting = v.rent + v.renterInsurance;
    return { owning, renting, principal, interest, totalInterest: Math.max(0, payment * n - loan), term: v.years, difference: owning - renting, payment, tax, upkeep, pmi, hoa: v.hoa, insurance: v.insurance, deposit: v.price * v.down / 100 };
  }
  function receipt() {
    const c = costs(); if (!c) return '<p class="re-invalid" role="alert">Enter valid values in every assumption to calculate monthly costs.</p>';
    const parts = [['Mortgage principal and interest', c.payment], ['Property tax', c.tax], ['HOA', c.hoa], ['Insurance', c.insurance], ['Maintenance reserve', c.upkeep], ['PMI', c.pmi]];
    const gap = Math.abs(c.difference), verdict = gap < .005 ? 'Owning and renting cost the same each month in this scenario.' : `Owning costs ${money(gap, 2)} a month ${c.difference > 0 ? 'more' : 'less'} than renting in this scenario${c.principal > 0 ? `, and ${money(c.principal, 2)} of the first payment is principal that builds equity` : ''}.`;
    const bar = c.owning > 0 ? `<div class="re-bar" role="img" aria-label="Owning cost breakdown">${parts.map(([, v], i) => v > 0 ? `<i class="re-c${i}" style="flex:${v.toFixed(2)} 1 0"></i>` : '').join('')}</div>` : '';
    const fact = (label, value) => `<div class="stat-card"><dt>${label}</dt><dd class="num">${value}</dd></div>`;
    return `<div class="re-totals"><div${c.difference < -.005 ? ' class="re-less"' : ''}><span>Owning, per month</span><b class="num" data-re-own>${money(c.owning, 2)}</b></div><div${c.difference > .005 ? ' class="re-less"' : ''}><span>Renting, per month, with renter insurance</span><b class="num" data-re-rent>${money(c.renting, 2)}</b></div></div><p class="re-verdict" data-re-verdict>${verdict}</p>${bar}<div data-re-costs><table class="table re-legend"><thead><tr><th scope="col">Owning cost</th><th scope="col" class="r">Per month</th><th scope="col" class="r">Share</th></tr></thead><tbody>${parts.map(([label, v], i) => `<tr><td><i class="re-key re-c${i}" aria-hidden="true"></i>${label}</td><td class="num">${money(v, 2)}</td><td class="num">${c.owning > 0 ? mk.fmt.number(v / c.owning * 100, 0) + '%' : '—'}</td></tr>`).join('')}</tbody></table>` +
      `<dl class="re-loan">${fact('First payment, interest', money(c.interest, 2))}${fact('First payment, principal', money(c.principal, 2))}${fact(`Total interest over ${c.term} ${c.term === 1 ? 'year' : 'years'}`, money(c.totalInterest))}${fact('Down payment, before closing costs', money(c.deposit))}</dl></div>`;
  }
  function calculator() {
    const input = key => { const [label, min, max, step] = fields[key]; return `<label class="field"><span>${label}</span><input class="input num" type="number" inputmode="decimal" name="${key}" min="${min}" max="${max}" step="${step}" value="${esc(s.form[key])}" required></label>`; };
    return h.panel('Rent versus buy', 'Editable scenario', `<p class="re-note">Regional benchmarks are not matched units. Enter a specific unit’s purchase price and rent for a direct comparison. Rates and ownership costs below are assumptions, not live quotes.</p><form class="re-assumptions" data-re-form>${groups.map(([title, keys]) => `<fieldset><legend>${title}</legend>${keys.map(input).join('')}</fieldset>`).join('')}</form><div class="re-reset">${h.button('Use regional benchmarks', { attrs: 'data-re-reset' })}</div><div data-re-receipt>${receipt()}</div><p class="re-note">Cash flow only. Excludes closing and selling costs, opportunity cost, tax effects and future appreciation; this is not an investment break-even calculation. If co-op/HOA fees include taxes or insurance, set those separate costs to 0.</p>`, { status: 'none', cls: 're-calculator' });
  }
  function detail() {
    const r = region(), p = price(r), q = rent(r), x = ratio(r);
    const history = new Map(); for (const [type, metric] of [['price', p], ['rent', q]]) for (const point of metric.points) { const row = history.get(point.date) || { date: point.date }; row[type] = point.value; history.set(point.date, row); }
    const rows = [...history.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
    const facts = x ? `<dl class="re-facts" data-re-facts><div class="stat-card"><dt>Price to rent</dt><dd class="num">${mk.fmt.number(x.pr, 1)}×</dd></div><div class="stat-card"><dt>Gross rental yield</dt><dd class="num">${mk.fmt.number(x.yield, 1)}%</dd></div><p>Typical value against a year of asking rent. These compare two regional benchmarks, not matched units.</p></dl>` : '';
    return `<div data-re-detail><div class="re-detail-head"><div><h2>${esc(r.name)}</h2><p>${esc(r.scope)}</p><p>${esc(q.kind)}${s.mode === 'apartments' && !r.apartmentRent ? '. Local apartment-only rents are unavailable; this broader rental benchmark includes other rental types.' : '.'}</p></div>${seg('History range', [[1, '1 year'], [3, '3 years'], [5, '5 years']], s.years, 'data-re-range')}</div>${facts}<div class="re-trends">${chart(p, 'price')}${chart(q, 'rent')}</div>${calculator()}<details class="re-history"><summary>Recent published figures and sources</summary><table class="table re-history-rows"><thead><tr><th scope="col">Month</th><th scope="col" class="r">Value</th><th scope="col" class="r">Monthly rent</th></tr></thead><tbody>${rows.map(row => `<tr><td>${month(row.date)}</td><td class="num">${money(row.price)}</td><td class="num">${money(row.rent)}</td></tr>`).join('')}</tbody></table><p class="re-note">Data: <a href="https://www.zillow.com/research/data/" target="_blank" rel="noopener noreferrer">Zillow Research (ZHVI, ZORI)</a>. ZHVI is a modeled typical value, not a sale quote; ZORI measures asking rents, not existing tenants’ rent. Condo/co-op values and multifamily rents represent different populations and may have different unit sizes.</p>${[p, q].map(m => `<p class="re-note">${esc(m.kind)}: ${esc(status(m))}. ${m.fetchedAt ? `Fetched ${esc(new Date(m.fetchedAt).toLocaleString())}.` : ''} ${/^https:\/\/files\.zillowstatic\.com\/research\/public_csvs\/[\w/.]+\.csv$/.test(m.url) ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Download source CSV</a>` : ''}</p>`).join('')}</details></div>`;
  }
  function page() {
    const head = h.pageHead('Real estate', 'Monthly housing values and asking rents across your regions.');
    if (!s.view) return head + (s.failed ? h.panel('Housing data unavailable', '', h.empty('Helios couldn’t load housing data. Try again when the connection returns.', h.button('Try again', { attrs: 'data-re-retry' })), { status: 'warn' }) : h.panel('Loading housing data', 'Zillow Research', h.skeletonRows(6), { status: 'run' }));
    return head + `<div class="re-controls">${seg('Property market', [['apartments', 'Apartments / condos'], ['housing', 'Housing']], s.mode, 'data-re-mode')}<span>Monthly data, checked daily. Publication dates appear with each series.</span></div>${s.failed ? '<p class="re-note">Couldn’t refresh. Showing the last good regional figures.</p>' : ''}<div class="re-layout">${compare()}${detail()}</div>`;
  }
  function inspect(root, type, i, pointer) {
    const metric = type === 'price' ? price(region()) : rent(region()), list = points(metric), point = list[i], plot = root.querySelector(`[data-re-chart="${type}"]`); if (!point || !plot) return;
    const g = geometry(list), latest = i === list.length - 1, cross = plot.querySelector('[data-re-cross]'), dot = plot.querySelector('[data-re-dot]');
    root.querySelector(`[data-re-read="${type}"]`).innerHTML = `<b class="num">${money(point.value)}</b><span>${latest ? 'Latest' : month(point.date)}</span>`;
    plot.setAttribute('aria-valuenow', i); plot.setAttribute('aria-valuetext', `${month(point.date)}, ${money(point.value)}`);
    cross.hidden = latest && !pointer; cross.style.left = dot.style.left = pct(g.x(point), W); dot.style.top = pct(g.y(point.value), TALL);
  }
  function sample() {
    const names = [['irvine', 'Irvine', 'city', 'Irvine city, California'], ['orange-county', 'Orange County', 'county', 'Orange County, California; includes Irvine'], ['new-york', 'New York', 'metro', 'New York–Newark–Jersey City metro'], ['los-angeles', 'Los Angeles', 'metro', 'Los Angeles metro; includes Orange County'], ['san-francisco', 'San Francisco', 'metro', 'San Francisco–Oakland–Berkeley metro'], ['silicon-valley', 'Silicon Valley', 'metro', 'San Jose metro proxy; excludes the Peninsula'], ['austin', 'Greater Austin', 'metro', 'Austin metro, Texas'], ['seattle', 'Greater Seattle', 'metro', 'Seattle–Tacoma–Bellevue metro']];
    const metric = (value, kind, k) => { const points = Array.from({ length: 72 }, (_, i) => ({ date: new Date(Date.UTC(2020, 10 + i, 0)).toISOString().slice(0, 10), value: Math.round(value * (.72 + i / 71 * .28 * (1 - k % 5 * .12) + Math.sin(i / 6 + k * 3) * .006)) })), at = n => points.at(-1 - n).value;
      return { value: at(0), kind, date: points.at(-1).date, mom: (at(0) / at(1) - 1) * 100, yoy: (at(0) / at(12) - 1) * 100, status: 'ok', fetchedAt: '2026-11-10T12:00:00Z', url: '', points }; };
    return { regions: names.map(([id, name, geography, scope], i) => ({ id, name, geography, scope, home: metric(1100000 - i * 60000, 'Typical home value', i), condo: metric(800000 - i * 40000, 'Typical condo/co-op value', i), rent: metric(3400 - i * 100, 'All rental types', 7 - i), apartmentRent: geography === 'metro' ? metric(3100 - i * 100, 'Multifamily apartment asking rent', 7 - i) : null })) };
  }
  H.addViews('briefing', { 'real-estate': {
    live: true,
    render() { if (!H.live && !s.view) s.view = sample(); seed(); return `<div data-re-root>${page()}</div>`; },
    mount(el) {
      const root = el.querySelector('[data-re-root]'); let disposed = false, pending = false;
      const paint = () => { if (!disposed && root.isConnected) root.innerHTML = page(); };
      const load = async () => {
        if (pending || disposed || !H.live) return; pending = true;
        let changed = true;
        try {
          const view = await H.call('GET', '/api/markets/real-estate'); if (!Array.isArray(view?.regions) || !view.regions.length) throw 0;
          changed = s.failed || JSON.stringify(view) !== JSON.stringify(s.view);   /* the same figures again: don't repaint under Daniel's focus */
          if (!disposed && changed) { s.view = view; s.failed = false; seed(); }
        }
        catch { if (!disposed) s.failed = true; }
        finally { pending = false; if (!disposed && changed) paint(); }
      };
      const listOf = type => points(type === 'price' ? price(region()) : rent(region()));
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-re-region],[data-re-mode],[data-re-range],[data-re-reset],[data-re-retry],[data-re-sort]'); if (!b) return;
        if (b.hasAttribute('data-re-retry')) { load(); return; }
        if (b.dataset.reRegion) { s.id = b.dataset.reRegion; seed(true); }
        if (b.dataset.reMode) { s.mode = b.dataset.reMode; s.form.hoa = s.mode === 'apartments' ? '500' : '0'; seed(true); }
        if (b.dataset.reRange) s.years = Number(b.dataset.reRange);
        if (b.hasAttribute('data-re-reset')) seed(true);
        if (b.dataset.reSort) { const k = b.dataset.reSort, first = k === 'name' ? 'ascending' : 'descending'; s.sort = { key: k, dir: s.sort?.key === k ? (s.sort.dir === 'ascending' ? 'descending' : 'ascending') : first }; }
        const focus = b.hasAttribute('data-re-region') ? `[data-re-region="${s.id}"]` : b.hasAttribute('data-re-mode') ? `[data-re-mode="${s.mode}"]` : b.hasAttribute('data-re-range') ? `[data-re-range="${s.years}"]` : b.hasAttribute('data-re-sort') ? `[data-re-sort="${s.sort.key}"]` : '[data-re-reset]';
        paint(); root.querySelector(focus)?.focus({ preventScroll: true });
      });
      root.addEventListener('input', e => {
        if (!e.target.closest('[data-re-form]')) return;
        s.form[e.target.name] = e.target.value; s.manual.add(e.target.name); root.querySelector('[data-re-receipt]').innerHTML = receipt();
      });
      root.addEventListener('submit', e => e.preventDefault());
      root.addEventListener('keydown', e => {
        const plot = e.target.closest?.('[data-re-chart]'), steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 };
        if (!plot || !(e.key in steps || e.key === 'Home' || e.key === 'End')) return;
        const n = listOf(plot.dataset.reChart).length, now = Number(plot.getAttribute('aria-valuenow'));
        e.preventDefault(); inspect(root, plot.dataset.reChart, e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : Math.max(0, Math.min(n - 1, now + steps[e.key])));
      });
      root.addEventListener('pointermove', e => {
        const plot = e.target.closest('[data-re-chart]'); if (!plot || !region()) return;
        const type = plot.dataset.reChart, list = listOf(type), box = plot.getBoundingClientRect(); if (!list.length) return;
        const t = Date.parse(list[0].date) + Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (Date.parse(list.at(-1).date) - Date.parse(list[0].date));
        let best = 0; list.forEach((p, i) => { if (Math.abs(Date.parse(p.date) - t) < Math.abs(Date.parse(list[best].date) - t)) best = i; }); inspect(root, type, best, true);
      });
      root.addEventListener('pointerout', e => { const plot = e.target.closest('[data-re-chart]'); if (plot && !plot.contains(e.relatedTarget)) inspect(root, plot.dataset.reChart, listOf(plot.dataset.reChart).length - 1); });
      load(); const timer = H.live ? setInterval(() => { if (!document.hidden) load(); }, 86400000) : null;
      const visible = () => { if (!document.hidden) load(); }; document.addEventListener('visibilitychange', visible);
      return () => { disposed = true; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
    },
  } });
})();
