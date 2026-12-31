/* Map's drawing: which notes to show, a force layout that stops when it settles, and the canvas. Titles are private and
   untrusted: they only ever reach fillText. d3-force is at the front of this bundle (assemble.py). */
(function () {
  'use strict';
  const H = window.Helios, STRENGTH = { added: 0, linked: 1, cited: 2, mentions: 3 };

  function neighbours(view) {
    const near = new Map(view.nodes.map((_, n) => [n, new Set()]));
    for (const [a, b] of view.links) { near.get(a).add(b); near.get(b).add(a); }
    return near;
  }

  function pick(view, { projects, people, chats, unconnected, limit, focus = null, selected = null }) {
    const shown = { project: projects, person: people, chat: chats, note: true }, keep = n => n === focus || n === selected || shown[view.nodes[n].kind];
    const near = neighbours(view), degree = n => near.get(n).size;
    for (const [n, set] of near) for (const m of set) if (!keep(n) || !keep(m)) set.delete(m);
    let nodes = view.nodes.map((_, n) => n).filter(keep), step = null;
    if (focus !== null) {
      step = new Map([[focus, 0]]);
      for (const [n, at] of step) if (at < 2) for (const m of near.get(n)) if (!step.has(m)) step.set(m, at + 1);   /* a Map walks what is added to it */
      nodes = [...step.keys()];
    }
    const connected = nodes.filter(degree).length;
    if (!unconnected) nodes = nodes.filter(n => degree(n) || n === focus || n === selected);
    const path = n => view.nodes[n].path;
    nodes.sort((a, b) => (step ? step.get(a) - step.get(b) : 0) || degree(b) - degree(a) || (path(a) < path(b) ? -1 : 1));
    if (limit) nodes = nodes.slice(0, limit);
    if (selected !== null && !nodes.includes(selected)) nodes.push(selected);
    const inside = new Set(nodes), lines = new Map();
    for (const [a, b, why] of view.links) {
      if (!inside.has(a) || !inside.has(b)) continue;
      const key = Math.min(a, b) + ' ' + Math.max(a, b), had = lines.get(key);   /* one line for two notes: the strongest reason */
      if (!had || STRENGTH[why] < STRENGTH[had[2]]) lines.set(key, [a, b, why]);
    }
    return { nodes, links: [...lines.values()], connected };
  }

  /* `positions` also carries `key` (the picture it holds, once settled), `alpha` (how far an interrupted layout got) and `view`. */
  function mount(canvas, { positions, onSelect }) {
    const g = canvas.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches, off = new AbortController(), on = { signal: off.signal };
    const view = positions.view ||= { x: 0, y: 0, k: 1, moved: false };
    let W = 0, Hh = 0, nodes = [], links = [], byNumber = new Map(), sim = null, key = '', frame = 0, running = false, selected = null, hover = null, follow = null, near = new Set(), ink = {};
    const stat = { settled: false, draws: 0, slowest: 0, first: null };

    function colours() {
      const css = name => window.HeliosTheme.css(name);
      ink = { project: css('--ink'), person: css('--ink'), note: css('--ink-2'), chat: css('--ink-3'), line: css('--tick-hi'), faint: css('--tick-hi'), arc: css('--arc-hi'), text: css('--ink'), page: css('--void') };
      g.font = '500 12px ' + (getComputedStyle(canvas).fontFamily || 'sans-serif');
    }
    function measure() {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      if (w === W && h === Hh && canvas.width === Math.round(w * dpr)) return false;
      W = w; Hh = h; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0); colours();   /* a new size resets the font too */
      return true;
    }
    const X = d => W / 2 + (d.x - view.x) * view.k, Y = d => Hh / 2 + (d.y - view.y) * view.k;
    const size = d => ({ project: 7, person: 5, note: 4, chat: 3 })[d.kind] * Math.max(.7, Math.min(1.6, Math.sqrt(view.k)));

    function fitView() {
      if (!nodes.length || !W || !Hh) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const d of nodes) { x0 = Math.min(x0, d.x); x1 = Math.max(x1, d.x); y0 = Math.min(y0, d.y); y1 = Math.max(y1, d.y); }
      view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2;
      view.k = Math.max(.05, Math.min(1.6, (W - 72) / Math.max(1, x1 - x0), (Hh - 56) / Math.max(1, y1 - y0)));
    }

    function draw() {
      if (!W || !Hh) return;
      stat.draws++;
      if (nodes.length) stat.first ??= performance.now();
      g.clearRect(0, 0, W, Hh);
      const line = (list, colour, width, dash, alpha) => {
        g.beginPath(); g.strokeStyle = colour; g.lineWidth = width; g.setLineDash(dash); g.globalAlpha = alpha;
        for (const l of list) { g.moveTo(X(l.source), Y(l.source)); g.lineTo(X(l.target), Y(l.target)); }
        g.stroke();
      };
      const mine = [], solid = [], dashed = [], dashedMine = [];
      for (const l of links) {
        const chosen = l.source.n === selected || l.target.n === selected, dash = l.why === 'mentions';
        (chosen ? dash ? dashedMine : mine : dash ? dashed : solid).push(l);
      }
      line(dashed, ink.faint, 1, [2, 4], .35); line(solid, ink.line, 1, [], .6);
      line(dashedMine, ink.arc, 1.5, [3, 4], 1); line(mine, ink.arc, 1.5, [], 1);
      g.setLineDash([]); g.globalAlpha = 1;
      for (const d of nodes) {
        const x = X(d), y = Y(d), r = size(d), colour = d.n === selected ? ink.arc : ink[d.kind];
        if (x < -20 || y < -20 || x > W + 20 || y > Hh + 20) continue;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = d.kind === 'person' ? ink.page : colour; g.fill();
        if (d.kind === 'person') { g.strokeStyle = colour; g.lineWidth = 2; g.stroke(); }
        if (d.n === selected) { g.beginPath(); g.arc(x, y, r + 5, 0, Math.PI * 2); g.strokeStyle = ink.arc; g.lineWidth = 1.5; g.stroke(); }
      }
      labels();
    }
    /* the selected and pointed-at dots always get a name; then its neighbours and the best connected, where they fit */
    function labels() {
      const must = [selected, hover].filter((n, i, all) => n !== null && all.indexOf(n) === i).map(n => byNumber.get(n)).filter(Boolean);
      const rest = nodes.filter(d => near.has(d.n) && !must.includes(d)).concat(nodes.slice(0, 160).filter(d => !near.has(d.n) && !must.includes(d)));
      const taken = [];
      g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = ink.page; g.fillStyle = ink.text;
      must.concat(rest).forEach((d, i) => {
        const y = Y(d), dot = X(d), gap = size(d) + (d.n === selected ? 11 : 6), w = d.width ??= g.measureText(d.label).width;
        if (dot < 0 || dot > W || y < 8 || y > Hh - 8) return;
        const x = dot + gap + w > W - 4 && dot - gap - w >= 4 ? dot - gap - w : Math.max(4, Math.min(dot + gap, W - 4 - w));
        const box = [x - 3, y - 9, x + w + 3, y + 9];
        if (i >= must.length && taken.some(t => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
        taken.push(box); g.strokeText(d.label, x, y); g.fillText(d.label, x, y);
      });
    }

    function slice() {
      frame = 0;
      const start = performance.now();
      if (running) {
        do sim.tick(); while (sim.alpha() >= sim.alphaMin() && performance.now() - start < 8);
        if (sim.alpha() < sim.alphaMin()) {
          running = false; stat.settled = true; positions.key = key; positions.alpha = 0;
          remember();
        }
        if (follow !== null && byNumber.has(follow)) { view.x = byNumber.get(follow).x; view.y = byNumber.get(follow).y; }
        else if (!view.moved) fitView();
      }
      if (!running || !still) draw();
      stat.slowest = Math.max(stat.slowest, performance.now() - start);
      if (running) ask();
    }
    const ask = () => { frame ||= requestAnimationFrame(slice); };
    const redraw = () => { if (!running) ask(); };   /* a running layout draws anyway, or with reduced motion waits for the end */
    const remember = () => { for (const d of nodes) positions.set(d.path, [d.x, d.y]); };

    function show(data, picked, chosen) {
      selected = chosen;
      const next = JSON.stringify([picked.nodes.map(n => data.nodes[n].path).sort(), picked.links.map(([a, b]) => [data.nodes[a].path, data.nodes[b].path].sort().join('\n')).sort()]);
      const same = next === key;
      const before = nodes.length;
      if (before) remember();
      const placed = new Set();
      const fresh = picked.nodes.map(n => {
        const { path, title, kind } = data.nodes[n], at = positions.get(path), chars = [...title];
        if (at) placed.add(n);
        return { n, path, kind, label: chars.length > 32 ? chars.slice(0, 31).join('') + '…' : title, ...(at ? { x: at[0], y: at[1] } : {}) };
      });
      nodes = fresh; byNumber = new Map(nodes.map(d => [d.n, d]));
      links = picked.links.map(([a, b, why]) => ({ source: byNumber.get(a), target: byNumber.get(b), why }));
      near = new Set(links.flatMap(l => l.source.n === selected ? [l.target.n] : l.target.n === selected ? [l.source.n] : []));
      if (!byNumber.has(hover)) hover = null;
      if (same) {   /* new numbers or titles for the same picture: keep the layout going, or leave it alone */
        if (running) simulate(sim.alpha());
        return redraw();
      }
      key = next;
      if (positions.key === key && placed.size === nodes.length) { stat.settled = true; running = false; if (!view.moved) fitView(); return ask(); }
      /* a new note starts beside one it connects to */
      if (placed.size) for (const l of links) for (const [a, b] of [[l.source, l.target], [l.target, l.source]]) {
        if (a.x === undefined && b.x !== undefined) { a.x = b.x + 12 * Math.cos(a.n); a.y = b.y + 12 * Math.sin(a.n); }
      }
      const added = nodes.length - placed.size, dropped = before - placed.size;
      const few = !positions.alpha && added <= 5 && added <= nodes.length / 4 && dropped <= before / 4;
      if (few) for (const d of nodes) if (placed.has(d.n)) { d.fx = d.x; d.fy = d.y; }   /* a small change finds its place among notes that hold still */
      simulate(positions.alpha || (few ? .3 : added > nodes.length / 4 ? 1 : .3));
    }
    function simulate(alpha) {
      const d3 = window.d3;
      sim = d3.forceSimulation(nodes).stop().alpha(alpha)
        .force('link', d3.forceLink(links).distance(46))
        .force('charge', d3.forceManyBody().strength(-90).distanceMax(420))
        .force('x', d3.forceX().strength(.06)).force('y', d3.forceY().strength(.06));
      positions.key = null; positions.alpha = 0; stat.settled = false; running = true; ask();
    }

    /* ---- pointer: click selects, drag pans, two fingers or the wheel zoom ---- */
    const pointers = new Map(); let moved = false, spread = 0;
    const spot = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    function hit([x, y], reach) {
      let best = null, least = Infinity;
      for (const d of nodes) { const far = Math.hypot(X(d) - x, Y(d) - y); if (far <= Math.max(reach, size(d) + 4) && far < least) { best = d; least = far; } }
      return best;
    }
    function zoomAt(factor, x = W / 2, y = Hh / 2) {
      const k = Math.max(.05, Math.min(8, view.k * factor)), wx = view.x + (x - W / 2) / view.k, wy = view.y + (y - Hh / 2) / view.k;
      view.x = wx - (x - W / 2) / k; view.y = wy - (y - Hh / 2) / k; view.k = k; view.moved = true; follow = null; redraw();
    }
    const middle = () => { const [a, b] = [...pointers.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1])]; };
    const pan = (dx, dy) => { view.x -= dx / view.k; view.y -= dy / view.k; view.moved = true; follow = null; redraw(); };
    canvas.addEventListener('pointerdown', e => {
      if (e.button) return;
      if (!pointers.size) moved = false;
      pointers.set(e.pointerId, spot(e)); pointers.get(e.pointerId).start = spot(e);
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 2) { moved = true; spread = middle()[2]; }
    }, on);
    canvas.addEventListener('pointermove', e => {
      const at = spot(e), was = pointers.get(e.pointerId);
      if (!was) {
        const over = e.pointerType === 'touch' ? null : hit(at, 0)?.n ?? null;
        canvas.style.cursor = over === null ? '' : 'pointer';
        if (over !== hover) { hover = over; redraw(); }
        return;
      }
      if (pointers.size === 2) {
        const [x0, y0] = middle(); at.start = was.start; pointers.set(e.pointerId, at);
        const [x, y, wide] = middle(); pan(x - x0, y - y0);
        if (spread && wide) zoomAt(wide / spread, x, y);
        spread = wide; return;
      }
      if (!moved && Math.hypot(at[0] - was.start[0], at[1] - was.start[1]) < (e.pointerType === 'touch' ? 10 : 4)) return;
      moved = true; at.start = was.start; pointers.set(e.pointerId, at); pan(at[0] - was[0], at[1] - was[1]);
    }, on);
    const lift = e => {
      const held = pointers.delete(e.pointerId);
      if (!held || e.type !== 'pointerup' || moved || pointers.size) return;
      const d = hit(spot(e), e.pointerType === 'touch' ? 22 : 0);
      if (d) onSelect(d.n);
    };
    canvas.addEventListener('pointerup', lift, on); canvas.addEventListener('pointercancel', lift, on);
    canvas.addEventListener('pointerleave', () => { if (hover !== null) { hover = null; redraw(); } }, on);
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? .05 : e.ctrlKey ? .01 : .002)), ...spot(e)); }, { passive: false, ...on });
    /* one finger may still scroll the page (touch-action: pan-y); two never do */
    canvas.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false, ...on });

    window.addEventListener('helios-theme', () => { colours(); redraw(); }, on);
    const watch = new ResizeObserver(() => { if (!measure()) return; if (!view.moved) fitView(); running ? still || ask() : draw(); });
    colours(); measure(); watch.observe(canvas);
    document.fonts?.ready.then(() => { if (off.signal.aborted) return; for (const d of nodes) delete d.width; if (nodes.length) redraw(); });

    return {
      show, zoom: factor => zoomAt(factor),
      center(n) { const d = byNumber.get(n); if (!d) return; view.x = d.x ?? 0; view.y = d.y ?? 0; view.k = Math.max(view.k, .9); view.moved = true; follow = running ? n : null; redraw(); },
      fit() { view.moved = false; follow = null; fitView(); redraw(); },
      stats: () => ({ ...stat }),
      destroy() {
        off.abort(); watch.disconnect(); cancelAnimationFrame(frame);
        remember(); if (running) positions.alpha = sim.alpha();
        running = false;
      },
    };
  }
  H.mapGraph = { neighbours, pick, mount };
})();
