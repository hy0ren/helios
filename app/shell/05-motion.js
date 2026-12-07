/* Shared, interruptible motion. Content and event handlers update immediately. */
(function () {
  'use strict';
  const H = window.Helios = window.Helios || {};
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map();
  const easing = 'cubic-bezier(.22,1,.36,1)';
  const reduced = () => preference.matches;

  function animate(el, frames, options) {
    if (!el) return null;
    const previous = running.get(el);
    if (previous) previous.cancel();
    if (reduced() || !el.animate) return null;
    const animation = el.animate(frames, Object.assign({ duration: 220, easing }, options));
    running.set(el, animation);
    const done = () => { if (running.get(el) === animation) running.delete(el); };
    animation.finished.then(done, done);
    return animation;
  }
  function enter(el, options) {
    return animate(el, [
      { opacity: 0, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ], options);
  }
  function switchView(el, from = '0 4px') {
    return animate(el, [
      { opacity: .76, translate: from },
      { opacity: 1, translate: '0 0' }
    ], { duration: 180 });
  }
  /* A page change: the page left (as hollow boxes in a .page-ghost) blurs away against the direction of travel while every block
     of the new page slides in, top to bottom. dir is 1 moving down the rail or tree, -1 moving up. */
  const swing = 'cubic-bezier(.32,.72,0,1)';
  const TILE = '.page-head,.mfd,.lgroup,.plate,.stat-card';
  /* The page cut into blocks: each display is one, and layout wrappers holding displays are opened up so whatever sits beside
     a display (the overview's orb console, a toolbar, a note) is a block too and nothing is left standing still. */
  function tiles(page) {
    const out = [];
    const walk = el => {
      for (const c of el.children) {
        const r = c.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (c.matches(TILE) || !c.querySelector(TILE)) out.push([c, r]); else walk(c);
      }
    };
    walk(page);
    return out.sort((a, b) => Math.round(a[1].top / 8) - Math.round(b[1].top / 8) || a[1].left - b[1].left).map(([c]) => c);
  }
  /* Hollow boxes where the old page's displays were, with their fill, corners and rim but none of their content, so
     nothing in the ghost can be found, focused or read while it fades. */
  function ghostOf(page, sheet) {
    if (reduced()) return null;
    const ghost = document.createElement('div'), frame = sheet.getBoundingClientRect();
    ghost.className = 'page-ghost'; ghost.setAttribute('aria-hidden', 'true');
    tiles(page).forEach(t => {
      const r = t.getBoundingClientRect(), s = getComputedStyle(t), box = document.createElement('i');
      if (r.bottom < frame.top || r.top > frame.bottom) return;
      box.style.cssText = `position:absolute;left:${r.left - frame.left}px;top:${r.top - frame.top}px;width:${r.width}px;height:${r.height}px;` +
        `background:${s.backgroundColor};border:${s.border};border-radius:${s.borderRadius};box-shadow:${s.boxShadow};box-sizing:border-box`;
      ghost.append(box);
    });
    sheet.append(ghost);
    return ghost;
  }
  function pageSwap(ghost, page, dir = 1) {
    if (ghost) {
      const gone = () => ghost.remove();
      const a = animate(ghost, [
        { opacity: 1 },
        { opacity: 0, translate: `0 ${dir * -22}px`, scale: '.985', filter: 'blur(5px)' }
      ], { duration: 200, easing: swing, fill: 'forwards' });
      if (a) a.finished.then(gone, gone); else gone();
    }
    entrance = { start: performance.now(), dir };
    arrive(page, dir, 0);
    late(page, dir);
  }
  let entrance = null, watch = null;
  const ENTRANCE = 50 + 8 * 45 + 500;
  const arrived = new WeakSet();
  function arrive(page, dir, elapsed) {
    tiles(page).forEach((t, i) => {
      const delay = 50 + Math.min(i, 8) * 45 - elapsed;
      if (delay + 500 <= 0) return;
      land(t, dir, delay, !elapsed);   /* a block carried mid-entrance already shows its lines and numbers */
    });
  }
  function land(t, dir, delay, fresh) {
    arrived.add(t);
    animate(t, [
      { opacity: 0, translate: `0 ${dir * 28}px`, filter: 'blur(6px)' },
      { opacity: 1, translate: '0 0', filter: 'blur(0)' }
    ], { duration: 500, delay, easing: swing, fill: 'backwards' });
    if (!fresh) return;
    draw(t, delay + 120);
    t.querySelectorAll(FIGURE).forEach(v => count(v, null, delay + 120));
  }
  /* Views that fill in after they mount (a fetch, a frame later) add blocks the entrance never saw. While it runs, those land
     too, from now, in reading order, instead of popping in still. */
  function late(page, dir) {
    if (watch) watch.disconnect();
    if (reduced() || !window.MutationObserver) return;
    let queued = false;
    const seen = el => { for (let a = el; a && a !== page; a = a.parentElement) if (arrived.has(a)) return true; return false; };
    const w = watch = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!page.isConnected || !entrance || performance.now() - entrance.start >= ENTRANCE) { w.disconnect(); return; }
        tiles(page).filter(t => !seen(t)).forEach((t, i) => land(t, dir, Math.min(i, 8) * 45, true));
      });
    });
    w.observe(page, { childList: true, subtree: true });
    setTimeout(() => w.disconnect(), ENTRANCE);
  }
  /* A display's chart lines draw themselves in as it lands: open strokes (no fill, no dashes) in drawings wider than an icon. */
  function draw(tile, delay) {
    let n = 0;
    for (const svg of tile.querySelectorAll('svg')) {
      if (n >= 16 || svg.getBoundingClientRect().width < 40) continue;
      for (const line of svg.querySelectorAll('path,polyline')) {
        const s = getComputedStyle(line);
        if (n >= 16 || s.fill !== 'none' || s.stroke === 'none' || s.strokeDasharray !== 'none' || !line.getTotalLength) continue;
        const length = line.getTotalLength();
        if (length < 8) continue;
        n++;
        animate(line, [{ strokeDasharray: `${length} ${length}`, strokeDashoffset: length }, { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 }],
          { duration: 700, delay, easing, fill: 'backwards' });
      }
    }
    /* bars grow from their baseline: columns up from the bottom, meters and progress from the left */
    [...tile.querySelectorAll(BAR)].slice(0, 40).forEach((bar, i) => {
      const r = bar.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const up = r.height > r.width, origin = up ? '50% 100%' : '0 50%';
      animate(bar, [{ scale: up ? '1 0' : '0 1', transformOrigin: origin }, { scale: '1 1', transformOrigin: origin }],
        { duration: 600, delay: delay + Math.min(i, 10) * 25, easing, fill: 'backwards' });
    });
  }
  const BAR = '.meter>i,.prog>i,.br-bar>i,.segbar';
  /* A readout's number runs up to its value as the display lands, or from its old value when fresh data changes it.
     Only the first plain number in the text moves (1,284 or 4.2, not a time like 3:41), keeping its prefix, suffix and format.
     From nothing it starts at the same count of digits (47 from 10), so the text keeps its width while it runs. */
  const FIGURE = '.stat-value,.gauge .v';
  const counting = new WeakMap();
  function count(el, from, delay = 0) {
    if (reduced()) return;
    const node = [...el.childNodes].find(c => c.nodeType === 3 && /\d/.test(c.nodeValue));
    const m = node && /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(node.nodeValue);
    if (!m || /^[:\d]/.test(m[3])) return;
    const to = Number(m[2].replace(/,/g, '')), places = (m[2].split('.')[1] || '').length, commas = m[2].includes(',');
    const whole = Math.floor(to).toString().length;
    if (from == null) from = whole > 1 ? 10 ** (whole - 1) : 0;
    if (!isFinite(to) || from === to) return;
    const fmt = v => commas ? v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places }) : v.toFixed(places);
    const final = node.nodeValue, start = performance.now() + delay, token = {};
    counting.set(el, token);
    node.nodeValue = m[1] + fmt(from) + m[3];
    const step = now => {
      if (counting.get(el) !== token || !node.isConnected) return;
      const t = Math.min(1, Math.max(0, (now - start) / 600)), e = 1 - (1 - t) ** 3;
      node.nodeValue = t < 1 ? m[1] + fmt(from + (to - from) * e) + m[3] : final;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /* Before a page re-renders with fresh data: its readouts by label, so changed ones can run from the old value. */
  function figures(page) {
    const out = new Map();
    page.querySelectorAll(FIGURE).forEach((v, i) => {
      const label = v.parentElement.querySelector('.stat-label,.l');
      const m = /(\d[\d,]*(?:\.\d+)?)/.exec(v.textContent);
      if (m) out.set((label ? label.textContent : '') + '#' + i, Number(m[1].replace(/,/g, '')));
    });
    return out;
  }
  function settle(page, before) {
    if (!before || !before.size || (entrance && performance.now() - entrance.start < ENTRANCE)) return;
    page.querySelectorAll(FIGURE).forEach((v, i) => {
      const label = v.parentElement.querySelector('.stat-label,.l');
      const old = before.get((label ? label.textContent : '') + '#' + i);
      if (old != null) count(v, old);
    });
  }
  /* Data that lands mid-entrance re-renders the page: the fresh blocks pick the entrance up where it was instead of snapping. */
  function carry(page) {
    if (!entrance) return;
    const elapsed = performance.now() - entrance.start;
    if (elapsed >= ENTRANCE) { entrance = null; return; }
    arrive(page, entrance.dir, elapsed);
  }
  function exit(el, done, options) {
    const style = getComputedStyle(el);
    const animation = animate(el, [
      { opacity: style.opacity, transform: style.transform },
      { opacity: 0, transform: 'translateY(4px)' }
    ], Object.assign({ duration: 140, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }, options));
    if (animation) animation.finished.then(done, () => {});
    else done();
    return animation;
  }

  const folds = new WeakMap();
  function disclosure(body, open) {
    const height = body.getBoundingClientRect().height;
    const previous = folds.get(body);
    if (previous) previous.animation.cancel();
    const overflow = previous ? previous.overflow : body.style.overflow;
    body.inert = !open;
    if (reduced() || !body.animate) {
      body.hidden = !open; body.style.overflow = overflow; folds.delete(body); return;
    }
    body.hidden = false;
    body.style.overflow = 'hidden';
    const animation = body.animate([
      { height: height + 'px', opacity: open ? (height ? 1 : 0) : 1 },
      { height: (open ? body.scrollHeight : 0) + 'px', opacity: open ? 1 : 0 }
    ], { duration: 220, easing });
    folds.set(body, { animation, overflow });
    const finish = () => {
      if (!folds.get(body) || folds.get(body).animation !== animation) return;
      body.hidden = !open;
      body.style.overflow = overflow;
      folds.delete(body);
    };
    animation.finished.then(finish, () => {});
  }

  /* Section-owned dialogs share the same close/focus lifecycle as shell dialogs. */
  const dialogs = new WeakSet();
  function dialog(d) {
    if (dialogs.has(d)) return;
    dialogs.add(d);
    const close = d.close.bind(d);
    let closing = false;
    d.close = function (value) {
      if (!d.open || closing) return;
      closing = true;
      d.inert = true;
      exit(d, () => { closing = false; d.inert = false; close(value); }, { duration: 160 });
    };
    d.addEventListener('cancel', e => { e.preventDefault(); d.close(); });
  }
  new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (node.nodeType !== 1) return;
      if (node.matches('dialog')) dialog(node);
      node.querySelectorAll('dialog').forEach(dialog);
    }));
  }).observe(document.body, { childList: true, subtree: true });

  preference.addEventListener('change', () => {
    if (reduced()) {
      running.forEach(animation => animation.finish());
      document.getAnimations().forEach(animation => {
        if (animation.effect && animation.effect.getTiming().iterations !== Infinity) animation.finish();
      });
    }
  });
  H.motion = { animate, enter, switchView, ghostOf, pageSwap, carry, figures, settle, exit, disclosure, dialog, reduced, easing };
})();
