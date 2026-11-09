/* Shared by every Markets page: number formats, ticker links, the candlestick chart and its hover readout.
   Sorted after markets.js at build time, so everything hangs off H.mk and is read when a page renders. */
(function () {
  const H = window.Helios, h = H.h, mk = H.mk = H.mk || {};
  const number = (n, d = 2) => n == null ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const compact = n => n == null ? '—' : Number(n).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
  mk.fmt = { number, compact };
  const places = n => Math.abs(n) < 1 ? 4 : 2;
  /* the only rating words that reach Helios as context: h.ai never gets Yahoo's free text */
  mk.safeRating = r => /^(strong_buy|buy|hold|underperform|sell|strong_sell)$/.test(r) ? (r[0].toUpperCase() + r.slice(1)).replace('_', ' ') : 'No rating';
  mk.go = symbol => H.navigate('markets', 'quote:' + symbol);
  mk.href = symbol => '#/markets/' + encodeURIComponent('quote:' + symbol);

  mk.ranges = [['day', 'Today'], ['5d', '5 days'], ['1mo', '1 month'], ['90d', '90 days'], ['1y', '1 year'], ['5y', '5 years']];
  mk.rangeSeg = on => `<div class="seg mk-ranges" role="group" aria-label="Time range">${mk.ranges.map(([id, label]) => `<button type="button" data-live-range="${id}" aria-pressed="${id === on}">${label}</button>`).join('')}</div>`;
  /* the words beside a change figure: every range but Today is performance over the period */
  mk.over = range => range === 'day' ? '' : 'over ' + mk.ranges.find(r => r[0] === range)[1];

  const CLOCK = { hour: 'numeric', minute: '2-digit' }, DATE = { month: 'short', day: 'numeric' }, LONG = range => range === '1y' || range === '5y';
  const when = (t, o) => new Date(t).toLocaleString('en-US', o);
  mk.stamp = (t, range) => when(t, range === 'day' ? CLOCK : range === '5d' || range === '1mo' ? { ...DATE, ...CLOCK } : LONG(range) ? { ...DATE, year: 'numeric' } : DATE);
  const axis = (t, range) => when(t, range === 'day' ? CLOCK : LONG(range) ? { month: 'short', year: 'numeric' } : DATE);

  function average(list, period) {
    let sum = 0;
    return list.map((c, i) => { sum += c.c; if (i >= period) sum -= list[i - period].c; return i >= period - 1 ? sum / period : null; });
  }
  const readout = (c, range, d) => `<span>${mk.stamp(c.t, range)}</span><span>Open <b>${number(c.o, d)}</b></span><span>High <b>${number(c.h, d)}</b></span><span>Low <b>${number(c.l, d)}</b></span><span>Close <b>${number(c.c, d)}</b></span>${c.v == null ? '' : `<span>Volume <b>${compact(c.v)}</b></span>`}`;

  /* opts.averages: false leaves the 50 and 200 period lines off a long range */
  mk.chart = (list, range, opts = {}) => {
    if (!list.length) return h.empty('No candles for this range yet. Try another range.');
    const W = 900, TALL = 260, TOP = 8, maxV = Math.max(0, ...list.map(c => c.v || 0)), floor = maxV ? TALL - 56 : TALL - TOP, VOL = 44;
    const lo = Math.min(...list.map(c => c.l)), hi = Math.max(...list.map(c => c.h)), y = v => floor - (v - lo) / (hi - lo || 1) * (floor - TOP), step = W / list.length, body = Math.max(1, step * .64), last = list.at(-1), mid = list[Math.floor(list.length / 2)], d = places(last.c);
    const x = i => step * (i + .5), rule = (at, style) => `<line x1="0" x2="${W}" y1="${at.toFixed(1)}" y2="${at.toFixed(1)}" style="${style}" vector-effect="non-scaling-stroke"/>`;
    const grid = [0, 1, 2, 3].map(i => rule(TOP + i * (floor - TOP) / 3, 'stroke:var(--line);stroke-width:1')).join('');
    const bars = list.map((c, i) => { const tone = c.c >= c.o ? 'var(--go)' : 'var(--stop)', a = y(Math.max(c.o, c.c)), b = y(Math.min(c.o, c.c)); return `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(c.h).toFixed(1)}" y2="${y(c.l).toFixed(1)}" style="stroke:${tone};stroke-width:1" vector-effect="non-scaling-stroke"/><rect x="${(x(i) - body / 2).toFixed(1)}" y="${a.toFixed(1)}" width="${body.toFixed(1)}" height="${Math.max(1, b - a).toFixed(1)}" style="fill:${tone}"/>`; }).join('');
    const volume = maxV ? `<path data-volume d="${list.map((c, i) => `M${(x(i) - body / 2).toFixed(1)} ${(TALL - (c.v || 0) / maxV * VOL).toFixed(1)}h${body.toFixed(1)}V${TALL}h-${body.toFixed(1)}z`).join('')}" style="fill:var(--tick)"/>` : '';
    const periods = opts.averages !== false && LONG(range) ? [50, 200].filter(n => list.length >= n) : [];
    const lines = periods.map(n => `<polyline data-ma="${n}" class="mk-ma${n}" points="${average(list, n).map((v, i) => v === null ? '' : x(i).toFixed(1) + ',' + y(v).toFixed(1)).filter(Boolean).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('');
    const tag = (cls, value, at) => `<span class="num ${cls}" style="top:${(at / TALL * 100).toFixed(2)}%">${number(value, d)}</span>`, clear = at => Math.abs(at - y(last.c)) > 22;
    const legend = periods.length ? `<div class="mk-legend">${periods.map(n => `<span><i class="mk-ma${n}"></i>${n} period average</span>`).join('')}</div>` : '';
    return `<div class="mk-chart" data-candles><div class="mk-plot"><svg viewBox="0 0 ${W} ${TALL}" preserveAspectRatio="none" role="img" aria-label="Candlestick chart, ${list.length} candles, latest close ${number(last.c, d)}">${grid}${rule(y(last.c), 'stroke:var(--tick-hi);stroke-width:1;stroke-dasharray:3 3')}${volume}${bars}${lines}</svg><i class="mk-cursor" data-cursor hidden></i></div>` +
      (clear(y(hi)) ? tag('', hi, y(hi)) : '') + tag('last', last.c, y(last.c)) + (clear(y(lo)) ? tag('', lo, y(lo)) : '') + `</div>` +
      `<div class="mk-time num"><span>${axis(list[0].t, range)}</span><span>${axis(mid.t, range)}</span><span>${axis(last.t, range)}</span></div>${legend}<div class="mk-ohlc" data-ohlc>${readout(last, range, d)}</div>`;
  };

  /* Delegated, so call it once per root however often the chart inside is redrawn. range can be a getter.
     Returns a function to call after a redraw: it puts the readout back where the pointer is. */
  mk.wireChart = (root, getCandles, range) => {
    let at = null;
    const read = () => {
      const out = root.querySelector('[data-ohlc]'), cursor = root.querySelector('[data-candles] [data-cursor]'), list = getCandles();
      if (!out || !cursor || !list.length) return;
      const i = at === null ? list.length - 1 : Math.min(list.length - 1, Math.floor(at * list.length));
      out.innerHTML = readout(list[i], typeof range === 'function' ? range() : range, places(list.at(-1).c));
      cursor.hidden = at === null; cursor.style.left = (i + .5) / list.length * 100 + '%';
    };
    const point = e => {
      const chart = e.target.closest('[data-candles]');
      if (!chart) { if (at !== null) { at = null; read(); } return; }
      const r = chart.querySelector('.mk-plot').getBoundingClientRect();
      at = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); read();
    };
    root.addEventListener('pointermove', point);
    root.addEventListener('pointerdown', point);
    root.addEventListener('pointerleave', () => { at = null; read(); });
    return read;
  };
})();
