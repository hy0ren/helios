/* Feedback for every feature, without each section wiring its own (92-feedback.css draws it).
   Typing: a field's frame answers each keystroke. Buttons: a press that reaches the brain shows busy, then done or failed.
   Re-renders: new rows slide in, changed numbers glow, a new selection settles, and a page fades in over its placeholder. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.on) return;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  /* ---------- typing: the frame around a field (its own border, or a composer's) glows with each keystroke ---------- */
  const FIELD = 'input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=hidden]),textarea,[contenteditable=""],[contenteditable=true]';
  const frames = new WeakMap();
  const frameOf = (field) => {
    if (frames.has(field)) return frames.get(field);
    let box = field;
    for (let n = field, i = 0; n && i < 4; n = n.parentElement, i++) if (parseFloat(getComputedStyle(n).borderTopWidth) > 0) { box = n; break; }
    frames.set(field, box);
    return box;
  };
  document.addEventListener('input', (e) => {
    const field = e.target.closest && e.target.closest(FIELD);
    if (!field || calm()) return;
    const box = frameOf(field), run = box.getAnimations().find(a => a.id === 'fx-key');
    if (run) { run.currentTime = 0; return; }
    const arc = token('--arc');
    const a = box.animate([{ borderColor: arc, boxShadow: `0 0 0 3px color-mix(in srgb, ${arc} 18%, transparent)` }, {}],
      { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)' });
    a.id = 'fx-key';
  }, true);

  /* ---------- chat boxes: each typed letter lands with a glow that settles into the text ----------
     The textarea stays native (editing, selection, IME); a copy of the letter is drawn over it and fades.
     A hidden mirror with the textarea's text metrics finds where the letter sits, scrolled lines included. */
  const COPY = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontFeatureSettings', 'letterSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize', 'wordSpacing'];
  let mirror = null;
  function caretAt(ta, i) {
    if (!mirror) { mirror = document.createElement('div'); mirror.setAttribute('aria-hidden', 'true'); document.body.append(mirror); }
    const cs = getComputedStyle(ta), m = mirror.style;
    COPY.forEach(k => { m[k] = cs[k]; });
    Object.assign(m, { position: 'absolute', top: '0', left: '-9999px', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', borderStyle: 'solid', overflow: 'hidden' });
    mirror.textContent = ta.value.slice(0, i);
    const mark = document.createElement('span');
    mark.textContent = ta.value.slice(i, i + 1) || '.';
    mirror.append(mark);
    return { x: mark.offsetLeft - ta.scrollLeft, y: mark.offsetTop - ta.scrollTop, h: mark.offsetHeight };
  }
  document.addEventListener('input', (e) => {
    const ta = e.target;
    if (calm() || !ta.matches || !ta.matches('.comp-input textarea') || e.isComposing) return;
    if (e.inputType !== 'insertText' || !e.data || e.data.length > 2 || /\s/.test(e.data)) return;
    const end = ta.selectionStart, at = end - e.data.length;
    if (at < 0) return;
    const box = ta.closest('.comp-input'), p = caretAt(ta, at);
    if (p.y < -2 || p.y > ta.clientHeight) return;
    const ink = document.createElement('span');
    ink.className = 'fx-ink'; ink.textContent = e.data; ink.setAttribute('aria-hidden', 'true');
    const cs = getComputedStyle(ta);
    Object.assign(ink.style, { left: ta.offsetLeft + ta.clientLeft + p.x + 'px', top: ta.offsetTop + ta.clientTop + p.y + 'px', height: p.h + 'px', font: cs.font, letterSpacing: cs.letterSpacing });
    box.append(ink);
    ink.addEventListener('animationend', () => ink.remove(), { once: true });
  });

  /* ---------- buttons: a press whose action reaches the brain shows busy (after 120ms), then a check or a shake ---------- */
  const CONTROL = 'button,[role=button],a.btn';
  let armed = null, armedAt = 0;
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest(CONTROL);
    if (b) { armed = b.matches('[role=tab]') ? null : b; armedAt = performance.now(); }
  }, true);
  /* a re-render may replace the pressed button: find its twin by the same attributes and label */
  const keyOf = (b) => b.tagName + [...b.attributes].filter(a => a.name === 'id' || a.name === 'aria-label' || a.name.startsWith('data-'))
    .filter(a => a.name !== 'data-fx').map(a => a.name + '=' + a.value).join('|') + '|' + b.textContent.trim();
  const find = (b, key) => b.isConnected ? b : [...document.querySelectorAll(b.tagName)].find(n => keyOf(n) === key) || null;
  const flash = (b, state, ms) => { b.dataset.fx = state; setTimeout(() => { if (b.dataset.fx === state) delete b.dataset.fx; }, ms); };
  const pending = new WeakSet();
  function watch(b, p) {
    if (pending.has(b)) return;
    pending.add(b);
    const key = keyOf(b);
    const t = setTimeout(() => { const n = find(b, key); if (n) { n.dataset.fx = 'busy'; n.setAttribute('aria-busy', 'true'); } }, 120);
    const end = (ok) => {
      clearTimeout(t); pending.delete(b);
      const n = find(b, key);
      if (!n) return;
      n.removeAttribute('aria-busy');
      flash(n, ok ? 'done' : 'fail', ok ? 1100 : 650);
    };
    p.then(() => end(true), () => end(false));
  }
  const call = H.call;
  /* only actions: a GET from a press is a menu or panel loading what it shows, which has its own placeholder */
  if (call) H.call = function (method) {
    const p = call.apply(this, arguments);
    if (String(method).toUpperCase() !== 'GET' && armed && armed.isConnected && performance.now() - armedAt < 400 && !armed.disabled) watch(armed, p);
    return p;
  };

  /* ---------- re-renders of the same page: what's new arrives, what changed glows ---------- */
  const UNIT = '.lrow,.row,.item,.ev,.mk,.br-sp,.wx-row,.wx-day,.stat-card';
  const TITLE = '.lrow-title,.row-title,.t,.n,b,strong,h3,h4';
  const NUM = '.stat-value,.num,.badge,.v';
  const SEL = '[aria-pressed=true],[aria-selected=true],[aria-current=page]';
  const name = (el) => (el.querySelector(TITLE) || el).textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
  const text = (el) => el.textContent.trim();
  let last = null;
  H.on('render', (r) => {
    if (!r || !r.el) return;
    const el = r.el, id = r.section + '/' + r.page;
    const units = [...el.querySelectorAll(UNIT)].slice(0, 400), nums = [...el.querySelectorAll(NUM)].slice(0, 400), sels = [...el.querySelectorAll(SEL)];
    const prev = last;
    last = { id, skeleton: !!el.querySelector('.sk-page'), units: new Set(units.map(name)), nums: nums.map(text), sels: new Set(sels.map(text)) };
    if (!prev || prev.id !== id || calm()) return;
    if (prev.skeleton) { if (!last.skeleton) el.classList.add('fx-reveal'); return; }
    let i = 0;
    units.forEach(u => {
      if (prev.units.has(name(u)) || i >= 12 || (u.parentElement && u.parentElement.closest('.fx-in'))) return;
      u.classList.add('fx-in'); u.style.setProperty('--fx-i', i++);
    });
    /* numbers are compared by position, so only when the page kept its shape */
    if (prev.nums.length === nums.length) nums.forEach((n, k) => { if (prev.nums[k] !== text(n)) n.classList.add('fx-bump'); });
    sels.forEach(s => { if (!prev.sels.has(text(s))) s.classList.add('fx-select'); });
  });
})();
