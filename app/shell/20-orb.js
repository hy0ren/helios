/* Helios shell: orb. The locked renderer (makeOrb / drawOrb / loop) is copied
   from content/app-v1.html and wrapped in the Helios.orb API. Only its colours moved: they are
   the --orb-* tokens (shell/06-themes.css), whose Helios values are the original literals.
   Helios.makeOrb(canvas, barsCanvas|null, {count}) -> orb handle
   Helios.orb.talk(seconds), Helios.orb.listen(on), Helios.orb.state; emits 'orb'. */
(function () {
  var H = window.Helios = window.Helios || {};

  /* ---------- Orb renderer (locked-in design) ---------- */
  const Orbs = [];
  let C;   /* palette, read from tokens; triples are "r,g,b" strings, q-lists are numbers */
  function palette() {
    const v = (n) => window.HeliosTheme.css('--orb-' + n), q = (n) => v(n).split(/[\s,]+/).map(Number);
    C = {blend: v('blend'), ring: v('ring'), pa: q('p-arc'), pe: q('p-ember'), arcB: v('arc-blue'), arcE: v('arc-ember'),
      core: [v('core-0'), v('core-1'), v('core-2')], cl: q('core-line'), cl2: q('core-line-2'), barB: v('bar-arc'), be: q('bar-ember'), be2: q('bar-ember-2')};
  }
  palette();
  const mix = (a, b, s) => a.map((x, i) => x + Math.round(s * (b[i] - x))).join(',');
  function makeOrb(canvas, barsCanvas, count) {
    const ctx = canvas.getContext('2d'), btx = barsCanvas && barsCanvas.getContext('2d');
    const P = [], rnd = Math.random;
    for (let i = 0; i < count; i++) {
      const belt = rnd() < 0.38;
      P.push({lat: belt ? (rnd() - .5) * .45 : Math.asin(rnd() * 2 - 1), lon: rnd() * 6.283,
        r: .8 + rnd() * .22 + (rnd() < .07 ? rnd() * .28 : 0), len: .012 + Math.pow(rnd(), 3) * .11,
        along: rnd() < .65, b: rnd(), blue: rnd() < .45, ph: rnd() * 6.283});
    }
    const ARCS = Array.from({length: 5}, (_, i) => ({ax: rnd() * 3.14, az: rnd() * 3.14, r: .42 + rnd() * .3, start: rnd() * 6.28, sweep: 1.2 + rnd() * 2.4, speed: (rnd() - .5) * .6, blue: i % 3 === 1}));
    const CORE = Array.from({length: 7}, () => ({k1: 1 + rnd() * 3, k2: 1 + rnd() * 3, k3: 1 + rnd() * 2, ph: rnd() * 6.28, s: .3 + rnd() * .8}));
    const o = {canvas, P, ARCS, CORE, ctx, btx, barsCanvas, rot: 0, amp: 0, W: 0, H: 0};
    Orbs.push(o); return o;
  }
  const ct = Math.cos(.32), st = Math.sin(.32);
  function proj(x, y, z, R, cx, cy) { const y2 = y * ct - z * st, z2 = y * st + z * ct, s = R * 3.2 / (3.2 - z2); return [cx + x * s, cy - y2 * s, z2]; }
  function sph(lat, lon, r) { const c = Math.cos(lat); return [r * c * Math.cos(lon), r * Math.sin(lat), r * c * Math.sin(lon)]; }
  let talking = 0, listening = false, voiceAnalyser = null;
  function drawOrb(o, t, target) {
    const c = o.canvas, dpr = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (o.W !== w || o.H !== h) { o.W = w; o.H = h; c.width = w * dpr; c.height = h * dpr; }
    const ctx = o.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    o.amp += (target - o.amp) * (target > o.amp ? .35 : .12);
    const amp = o.amp; o.rot += .0035 + amp * .01;
    const cx = w / 2, cy = h / 2 - (o.barsCanvas && h > 48 ? 8 : 0), R = Math.min(w, h) * .34;
    ctx.globalCompositeOperation = C.blend;
    ctx.strokeStyle = C.ring; ctx.lineWidth = 1; const rr = R * 1.22, ro = t * .05;
    ctx.beginPath(); ctx.arc(cx, cy, rr, ro + 2.4, ro + 4.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, rr * 1.04, -ro * 1.6 + .2, -ro * 1.6 + 1.1); ctx.stroke();
    for (const p of o.P) {
      const r = p.r * (1 + amp * .13 * Math.sin(t * 7 + p.ph) + amp * .05), lon = p.lon + o.rot * (.8 + p.b * .4);
      const a = sph(p.lat, lon, r), b = p.along ? sph(p.lat, lon + p.len, r) : sph(p.lat + p.len, lon, r);
      const A = proj(...a, R, cx, cy), B = proj(...b, R, cx, cy);
      const depth = Math.pow((A[2] / 1.1 + 1) / 2, 1.6), limb = Math.max(0, 1 - Math.abs(A[2]) / 1.05);
      const al = Math.min(1, (.06 + .55 * depth + .75 * limb * limb) * (.55 + p.b * .45) * (1 + amp * .6));
      const pq = p.blue ? C.pa : C.pe;
      ctx.strokeStyle = `hsla(${pq[0] + p.b * pq[1]},${pq[2]}%,${pq[3] + p.b * pq[4] + amp * 10}%,${al})`;
      ctx.lineWidth = (.7 + p.b * 1.6 * Math.max(depth, limb)) * (R < 80 ? .7 : 1);
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
    }
    for (const arc of o.ARCS) {
      const ca = Math.cos(arc.ax), sa = Math.sin(arc.ax), cz = Math.cos(arc.az + t * arc.speed), sz = Math.sin(arc.az + t * arc.speed);
      ctx.strokeStyle = arc.blue ? `rgba(${C.arcB},${.35 + amp * .4})` : `rgba(${C.arcE},${.4 + amp * .4})`; ctx.lineWidth = 1.2; ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const th = arc.start + o.rot * 1.5 + arc.sweep * i / 48, r = arc.r * (1 + amp * .1);
        let x = Math.cos(th) * r, y = Math.sin(th) * r, z = 0; [y, z] = [y * ca, y * sa]; [x, y] = [x * cz - y * sz, x * sz + y * cz];
        const Q = proj(x, y, z, R, cx, cy); i ? ctx.lineTo(Q[0], Q[1]) : ctx.moveTo(Q[0], Q[1]);
      }
      ctx.stroke();
    }
    const cr = R * (.11 + amp * .07), g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr * 1.8);
    g.addColorStop(0, C.core[0]); g.addColorStop(.25, C.core[1]); g.addColorStop(1, C.core[2]);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, cr * 1.8, 0, 6.283); ctx.fill();
    ctx.lineWidth = 1.1;
    for (const k of o.CORE) {
      ctx.strokeStyle = `rgba(${mix(C.cl, C.cl2, k.s)},${.7 + amp * .3})`; ctx.beginPath();
      for (let i = 0; i <= 80; i++) { const a = i / 80 * 6.283, tt = t * k.s, z = Math.cos(a * k.k3 + tt) * .3;
        const px = cx + Math.sin(a * k.k1 + tt + k.ph) * cr * (1 + z), py = cy + Math.sin(a * k.k2 + tt * 1.3) * cr * .8 * (1 + z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.stroke();
    }
    if (o.btx) {
      const bc = o.barsCanvas, bw0 = bc.clientWidth, bh0 = bc.clientHeight;
      if (bc.width !== bw0 * dpr) { bc.width = bw0 * dpr; bc.height = bh0 * dpr; }
      const b = o.btx; b.setTransform(dpr, 0, 0, dpr, 0, 0); b.clearRect(0, 0, bw0, bh0);
      const n = 40, gap = 3, bw = Math.min(5, (bw0 * .7 - gap * (n - 1)) / n), x0 = (bw0 - n * (bw + gap)) / 2;
      for (let i = 0; i < n; i++) {
        const fc = Math.abs(i - (n - 1) / 2) / (n / 2), env = Math.pow(1 - fc, 1.4), wob = .5 + .5 * Math.sin(t * (6 + i % 7) + i * 1.7);
        const bh = Math.max(2, Math.min(bh0, bh0 * (.06 + amp * env * 1.5 * (.35 + .65 * wob))));
        b.fillStyle = fc > .55 ? `rgba(${C.barB},${.35 + env * .6})` : `rgba(${mix(C.be, C.be2, env)},${.35 + env * .6})`;
        b.fillRect(x0 + i * (bw + gap), (bh0 - bh) / 2, bw, bh);
      }
    }
  }
  function voiceAmplitude(fallback) {
    if (!voiceAnalyser) return fallback;
    const samples = new Float32Array(voiceAnalyser.fftSize);
    voiceAnalyser.getFloatTimeDomainData(samples);
    return Math.min(1, Math.sqrt(samples.reduce((sum, n) => sum + n * n, 0) / samples.length) * 8);
  }
  function loop(ms) {
    const t = ms / 1000;
    let target = .04 + .03 * Math.sin(t * 1.3);
    if (talking > t || listening) target = Math.max(0, .55 + .35 * Math.sin(t * 9.1) * Math.sin(t * 3.3) + .25 * Math.sin(t * 17.7) - (Math.sin(t * .9) > .85 ? .6 : 0));
    target = voiceAmplitude(target);
    for (let i = Orbs.length - 1; i >= 0; i--) { if (!Orbs[i].canvas.isConnected) { Orbs.splice(i, 1); continue; } drawOrb(Orbs[i], t, target); }
    requestAnimationFrame(loop);
  }
  /* ---------- end of locked renderer ---------- */

  /* Reduced motion: one frame at t=12.4, redrawn only when the canvas changes size. */
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* orbs outlive page rerenders (the chat panel's never remounts), so they re-read the palette themselves */
  window.addEventListener('helios-theme', function () {
    palette();
    if (reduced) Orbs.forEach(function (o) { drawOrb(o, 12.4, .04); });
  });
  var ro = reduced && 'ResizeObserver' in window ? new ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      Orbs.forEach(function (o) { if (o.canvas === e.target) drawOrb(o, 12.4, .04); });
    });
  }) : null;

  H.makeOrb = function (canvas, barsCanvas, opts) {
    if (!canvas || !canvas.getContext) return null;
    var count = typeof opts === 'number' ? opts : (opts && opts.count) || 1100;
    var o = makeOrb(canvas, barsCanvas || null, count);
    if (reduced) {
      requestAnimationFrame(function () { drawOrb(o, 12.4, .04); });
      if (ro) ro.observe(canvas);
    }
    return o;
  };

  var stopTimer = 0;
  function now() { return performance.now() / 1000; }
  function setState(s) {
    if (orb.state === s) return;
    orb.state = s;
    document.querySelectorAll('.glyph').forEach(function (g) { g.classList.toggle('speaking', s === 'talking'); });
    if (H.emit) H.emit('orb', s);
  }
  var orb = H.orb = {
    state: 'idle',
    envelope: function (analyser) { voiceAnalyser = analyser; },
    /* Make every orb talk for `seconds` (extends a talk already in progress). */
    talk: function (seconds) {
      var end = now() + Math.max(.3, +seconds || 2);
      talking = Math.max(talking, end);
      clearTimeout(stopTimer);
      stopTimer = setTimeout(function () { setState(listening ? 'listening' : 'idle'); }, (talking - now()) * 1000);
      setState('talking');
      document.querySelectorAll('.glyph').forEach(function (g) { g.classList.add('speaking'); });
    },
    stop: function () { talking = 0; clearTimeout(stopTimer); setState(listening ? 'listening' : 'idle'); },
    listen: function (on) {
      listening = !!on;
      if (orb.state !== 'talking' || talking <= now()) setState(listening ? 'listening' : 'idle');
    }
  };

  if (!reduced) requestAnimationFrame(loop);
  else setInterval(function () {   /* reduced motion: 8fps only while listening or speaking (FLIGHTDECK.md, Motion) */
    // The normal render loop prunes detached canvases. Still mode needs cleanup even while idle.
    for (var i = Orbs.length - 1; i >= 0; i--) {
      if (Orbs[i].canvas.isConnected) continue;
      if (ro) ro.unobserve(Orbs[i].canvas);
      Orbs.splice(i, 1);
    }
    var live = orb.state === 'talking' || orb.state === 'listening';
    if (!live) {   /* back to one still frame once it stops */
      if (Orbs.some(function (o) { return o.amp > .05; })) Orbs.forEach(function (o) { o.amp = .04; drawOrb(o, 12.4, .04); });
      return;
    }
    var t = now(), target = voiceAmplitude(Math.max(0, .55 + .35 * Math.sin(t * 9.1) * Math.sin(t * 3.3) + .25 * Math.sin(t * 17.7)));
    Orbs.forEach(function (o) { drawOrb(o, t, target); });
  }, 125);
})();
