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
  mk.go = symbol => H.navigate('briefing', 'quote:' + symbol);
  mk.href = symbol => '#/briefing/' + encodeURIComponent('quote:' + symbol);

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
  mk.average = average;
  /* the hovered candle's change is from the close before it, so the first candle has none */
  const readout = (list, i, range, d) => { const c = list[i], prev = list[i - 1]; return `<span>${mk.stamp(c.t, range)}</span><span>Open <b>${number(c.o, d)}</b></span><span>High <b>${number(c.h, d)}</b></span><span>Low <b>${number(c.l, d)}</b></span><span>Close <b>${number(c.c, d)}</b></span>${prev && prev.c ? `<span>Change ${h.delta((c.c / prev.c - 1) * 100)}</span>` : ''}${c.v == null ? '' : `<span>Volume <b>${compact(c.v)}</b></span>`}`; };
  const unit = range => range === '5y' ? 'week' : 'day';

  /* opts.averages: false leaves the 50 and 200 period lines off a long range. opts.line draws closes instead of candles.
     opts.marks: [[label, value]] for quiet dashed levels on a long range, such as the 52-week high and low, left off where they'd sit on the chart's own top or bottom */
  mk.chart = (list, range, opts = {}) => {
    if (!list.length) return h.empty('No candles for this range yet. Try another range.');
    const line = !!opts.line, W = 900, TALL = 260, TOP = 8, maxV = Math.max(0, ...list.map(c => c.v || 0)), floor = maxV ? TALL - 56 : TALL - TOP, VOL = 44;
    const lo = Math.min(...list.map(c => line ? c.c : c.l)), hi = Math.max(...list.map(c => line ? c.c : c.h)), y = v => floor - (v - lo) / (hi - lo || 1) * (floor - TOP), step = W / list.length, body = Math.max(1, step * .64), last = list.at(-1), mid = list[Math.floor(list.length / 2)], d = places(last.c);
    const x = i => step * (i + .5), rule = (at, style, attr = '') => `<line${attr} x1="0" x2="${W}" y1="${at.toFixed(1)}" y2="${at.toFixed(1)}" style="${style}" vector-effect="non-scaling-stroke"/>`;
    const grid = [0, 1, 2, 3].map(i => rule(TOP + i * (floor - TOP) / 3, 'stroke:var(--line);stroke-width:1')).join('');
    const bars = line ? `<polyline data-line points="${list.map((c, i) => x(i).toFixed(1) + ',' + y(c.c).toFixed(1)).join(' ')}" style="fill:none;stroke:${last.c >= list[0].c ? 'var(--go)' : 'var(--stop)'};stroke-width:1.6;stroke-linejoin:round" vector-effect="non-scaling-stroke"/>`
      : list.map((c, i) => { const tone = c.c >= c.o ? 'var(--go)' : 'var(--stop)', a = y(Math.max(c.o, c.c)), b = y(Math.min(c.o, c.c)); return `<line x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="${y(c.h).toFixed(1)}" y2="${y(c.l).toFixed(1)}" style="stroke:${tone};stroke-width:1" vector-effect="non-scaling-stroke"/><rect x="${(x(i) - body / 2).toFixed(1)}" y="${a.toFixed(1)}" width="${body.toFixed(1)}" height="${Math.max(1, b - a).toFixed(1)}" style="fill:${tone}"/>`; }).join('');
    const volume = maxV ? `<path data-volume d="${list.map((c, i) => `M${(x(i) - body / 2).toFixed(1)} ${(TALL - (c.v || 0) / maxV * VOL).toFixed(1)}h${body.toFixed(1)}V${TALL}h-${body.toFixed(1)}z`).join('')}" style="fill:var(--tick)"/>` : '';
    const periods = opts.averages !== false && LONG(range) ? [50, 200].filter(n => list.length >= n) : [];
    const lines = periods.map(n => `<polyline data-ma="${n}" class="mk-ma${n}" points="${average(list, n).map((v, i) => v === null ? '' : x(i).toFixed(1) + ',' + y(v).toFixed(1)).filter(Boolean).join(' ')}" vector-effect="non-scaling-stroke"/>`).join('');
    const marks = LONG(range) ? (opts.marks || []).filter(([, v]) => v != null && v >= lo && v <= hi && Math.abs(y(v) - y(hi)) > 6 && Math.abs(y(v) - y(lo)) > 6) : [];
    const levels = marks.map(([label, v]) => rule(y(v), 'stroke:var(--ink-3);stroke-width:1;stroke-dasharray:1 4', ` data-mark="${label}"`)).join('');
    const tag = (cls, value, at) => `<span class="num ${cls}" style="top:${(at / TALL * 100).toFixed(2)}%">${number(value, d)}</span>`, clear = at => Math.abs(at - y(last.c)) > 22;
    const legend = periods.length || marks.length ? `<div class="mk-legend">${periods.map(n => `<span><i class="mk-ma${n}"></i>${n}-${unit(range)} average</span>`).join('')}${marks.length ? `<span><i class="mk-level"></i>${marks.map(m => m[0]).join(' and ')}</span>` : ''}</div>` : '';
    const what = line ? `Line chart of closes, ${list.length} points` : `Candlestick chart, ${list.length} candles`;
    return `<div class="mk-chart${line ? ' line' : ''}" data-candles><div class="mk-plot" tabindex="0" aria-describedby="mk-keys"><svg viewBox="0 0 ${W} ${TALL}" preserveAspectRatio="none" role="img" aria-label="${what}, latest close ${number(last.c, d)}">${grid}${levels}${rule(y(last.c), 'stroke:var(--tick-hi);stroke-width:1;stroke-dasharray:3 3')}${volume}${bars}${lines}</svg><i class="mk-cursor" data-cursor hidden></i></div><div class="mk-float liquid" data-float aria-hidden="true" hidden></div>` +
      (clear(y(hi)) ? tag('', hi, y(hi)) : '') + tag('last', last.c, y(last.c)) + (clear(y(lo)) ? tag('', lo, y(lo)) : '') + `</div>` +
      `<div class="mk-time num"><span>${axis(list[0].t, range)}</span><span>${axis(mid.t, range)}</span><span>${axis(last.t, range)}</span></div>${legend}<div class="mk-ohlc" data-ohlc aria-live="polite">${readout(list, list.length - 1, range, d)}</div><span class="sr-only" id="mk-keys">Left and right arrow keys move along the chart, Home and End jump to either end, Escape returns to the latest.</span>`;
  };

  /* Delegated, so call it once per root however often the chart inside is redrawn. range can be a getter.
     Returns a function to call after a redraw: it puts the readout back where the pointer or keys left it, and focus on the plot. */
  mk.wireChart = (root, getCandles, range) => {
    let at = null, keep = false;
    const read = () => {
      const out = root.querySelector('[data-ohlc]'), cursor = root.querySelector('[data-candles] [data-cursor]'), list = getCandles();
      if (!out || !cursor || !list.length) return;
      const i = at === null ? list.length - 1 : Math.min(list.length - 1, Math.floor(at * list.length));
      const span = typeof range === 'function' ? range() : range, d = places(list.at(-1).c);
      out.innerHTML = readout(list, i, span, d);
      cursor.hidden = at === null; cursor.style.left = (i + .5) / list.length * 100 + '%';
      /* while the pointer is on the chart, the close rides above the cursor on glass; the line bends under it */
      const float = root.querySelector('[data-candles] [data-float]');
      if (float) {
        float.hidden = at === null;
        if (at !== null) {
          const c = list[i], prev = list[i - 1], plot = cursor.parentElement.clientWidth;
          float.innerHTML = `<span>${mk.stamp(c.t, span)}</span><b class="num">${number(c.c, d)}</b>${prev && prev.c ? h.delta((c.c / prev.c - 1) * 100) : ''}`;
          float.style.left = Math.max(0, Math.min(plot - float.offsetWidth, (i + .5) / list.length * plot - float.offsetWidth / 2)) + 'px';
        }
      }
      const plot = root.querySelector('.mk-plot');
      if (keep && plot && (!document.activeElement || document.activeElement === document.body)) plot.focus({ preventScroll: true });
    };
    const point = e => {
      const chart = e.target.closest('[data-candles]');
      if (!chart) { if (at !== null) { at = null; read(); } return; }
      const r = chart.querySelector('.mk-plot').getBoundingClientRect();
      at = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); read();
    };
    root.addEventListener('pointermove', point);
    root.addEventListener('pointerdown', point);
    /* a finger lifting fires pointerleave; the readout stays on the tapped candle until a tap elsewhere */
    root.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { at = null; read(); } });
    root.addEventListener('keydown', e => {
      if (!e.target.matches('.mk-plot')) return;
      const n = getCandles().length, i = at === null ? n - 1 : Math.min(n - 1, Math.floor(at * n));
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n - 1, PageUp: i - 10, PageDown: i + 10 }[e.key];
      if (e.key === 'Escape') { at = null; read(); return; }
      if (to === undefined || !n) return;
      e.preventDefault(); at = (Math.max(0, Math.min(n - 1, to)) + .5) / n; read();
    });
    root.addEventListener('focusin', e => { if (e.target.matches('.mk-plot')) keep = true; });
    /* a redraw removes the focused plot; only a real move elsewhere, with the plot still on the page, lets go */
    root.addEventListener('focusout', e => { if (!e.target.matches('.mk-plot')) return; const t = e.target; setTimeout(() => { if (t.isConnected) keep = false; }); });
    return read;
  };
})();
