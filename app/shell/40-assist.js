/* Helios shell part 40: right-click AI assist.
   Lock-on ring + Helios context menu + floating mini chats with tethers.
   Targets: any [data-ai]. Optional data-ai-kind, data-ai-actions="A|B",
   data-ai-label / data-ai-context (override the parsed label / context). */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H) return;

  const KINDS = {
    email:    { name: 'Email',    icon: 'mail',     acts: [['Draft a reply', 'pen'], ['Summarize the thread', 'note'], ['Turn into a task', 'check']] },
    person:   { name: 'Person',   icon: 'user',     acts: [['Plan something', 'calendar'], ['What should I bring up?', 'message'], ['Draft a text', 'pen']] },
    event:    { name: 'Event',    icon: 'calendar', acts: [['Prep me for this', 'book'], ['Reschedule', 'clock']] },
    account:  { name: 'Account',  icon: 'card',     acts: [['Show the current bill', 'card'], ['Explain this balance', 'wallet'], ['Set a reminder', 'clock']] },
    job:      { name: 'Job',      icon: 'activity', acts: [['Check on progress', 'activity'], ['Give instructions', 'message'], ['Pause', 'pause']] },
    agent:    { name: 'Agent',    icon: 'cpu',      acts: [['Check on progress', 'activity'], ['Give instructions', 'message'], ['Pause', 'pause']] },
    note:     { name: 'Note',     icon: 'note',     acts: [['Open note', 'eye'], ['Turn into tasks', 'check']] },
    project:  { name: 'Project',  icon: 'flag',     acts: [["What's next?", 'flag'], ['Hand to an agent', 'agents']] },
    product:  { name: 'Product',  icon: 'archive',  acts: [['Reorder', 'refresh'], ['Find alternatives', 'search']] },
    metric:   { name: 'Metric',   icon: 'chart',    acts: [['Why did this change?', 'chart']] },
    building: { name: 'Building', icon: 'building', acts: [['Add an agent', 'plus'], ['Pause all agents', 'pause']] }
  };
  const COMMON = [['Summarize', 'lines'], ['Explain', 'help']];
  const FALLBACK_PROJECTS = [['p-clothing', 'VYCE / Solace'], ['p-tutor', 'Ivy West'], ['p-roblox', 'Roblox Games'], ['p-drone', 'Drone'], ['p-brand', 'Personal Brand'], ['p-faceless', 'Faceless Reels + Instagram'], ['p-books', 'Amazon AI Books'], ['p-photo', 'Photography Business'], ['p-posting', 'Posting'], ['p-helios', 'Project HELIOS']];
  const esc = H.h.esc;
  const ic = (n, c) => (H.icon ? H.icon(n, c) : '');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const toast = (msg, opts) => (H.toast ? H.toast(msg, opts) : null);

  /* ---------- reading a target ---------- */
  function textLabel(el) {
    const t = el.getAttribute('aria-label') || (el.innerText || el.textContent || '').trim().split('\n')[0];
    return (t || 'This item').slice(0, 60);
  }
  function info(el) {
    const raw = (el.getAttribute('data-ai') || '').trim();
    let kind = (el.getAttribute('data-ai-kind') || '').trim().toLowerCase();
    const bareKind = KINDS[raw.toLowerCase()] ? raw.toLowerCase() : '';
    if (!kind) kind = bareKind;
    const desc = bareKind ? '' : raw;
    const lines = desc.split(/\n+/).map(s => s.trim()).filter(Boolean);
    let label = el.getAttribute('data-ai-label') || lines[0] || textLabel(el);
    let rest = lines.slice(1).join(' ');
    if (!el.getAttribute('data-ai-label') && lines.length === 1 && label.length > 44) {
      const m = label.match(/^(.{3,60}?)(?:\s*[:;—]\s*|\.\s+|,\s+)(.+)$/);
      if (m) { label = m[1].trim(); rest = m[2].trim(); }
    }
    const ctx = el.getAttribute('data-ai-context') || rest;
    const custom = (el.getAttribute('data-ai-actions') || '').split('|').map(s => s.trim()).filter(Boolean);
    return { el, label, ctx, kind, custom, section: el.getAttribute('data-ai-section') || [H.current.section, H.current.page].join('/'), full: [desc || label, el.getAttribute('data-ai-context')].filter(Boolean).join('. ').replace(/\.\.\s/g, '. ') };
  }
  function firstName(label) {
    const w = label.split(/\s+/);
    return w.length === 2 && !/\./.test(label) ? w[0] : label;
  }
  function suggestions(it) {
    const n = it.label, f = firstName(n);
    const S = {
      person: [`What's new with ${f}?`, `When did I last see ${f}?`, `Draft a text to ${f}`],
      email: ['What does this need from me?', 'Draft a short reply', 'Is there a deadline in here?'],
      event: ['What should I prepare?', "What's right before and after this?", 'Find a better time for this'],
      account: ['Why is the balance where it is?', 'When is the next payment due?', 'How does this compare to last month?'],
      job: ['How far along is this?', "What's it waiting on?", 'How much longer will it take?'],
      agent: ['What has it done today?', 'Is anything blocked?', 'What does it need from me?'],
      note: ['Summarize this note', 'What is this related to?', 'Turn this into tasks'],
      project: [`What's next on ${n}?`, "What's blocking it?", 'Plan my week for this'],
      product: ['Is this a good price?', 'What are the alternatives?', 'When should I reorder?'],
      metric: ['Why did this change?', 'Is this good or bad?', 'Show me the last 30 days'],
      building: ['What are these agents doing?', 'Who here needs me?', 'Add an agent to this building']
    };
    return S[it.kind] || ['What should I know about this?', 'Summarize it for me', 'What should I do next?'];
  }
  function projects() {
    const out = [];
    const sec = (H.sections || []).find(s => s && s.id === 'projects');
    (function walk(node, skip) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { node.forEach(n => walk(n, skip)); return; }
      const kids = node.items || node.kids || node.children || node.tree;
      const isPast = /^past$/i.test(node.label || '');
      if (!skip && !isPast && node.kind === 'project' && !node.add && !node.group && typeof node.id === 'string' && node.label) out.push([node.id, node.label]);
      if (kids) walk(kids, skip || isPast);
    })(sec ? (sec.tree || sec.items || sec.children || sec) : null, false);
    return out.length ? out : FALLBACK_PROJECTS;
  }

  /* ---------- layer, rings, tethers ---------- */
  let layer = null, svg = null;
  function getLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.getElementById('layer') || document.body;
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tethers');
    svg.setAttribute('aria-hidden', 'true');
    layer.appendChild(svg);
    return layer;
  }
  function onScreen(r) {
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }
  function makeRing(el) {
    const ring = document.createElement('div');
    ring.className = 'lock-ring';
    ring.setAttribute('aria-hidden', 'true');
    ring.innerHTML = '<i></i><i></i><i></i><i></i>';
    getLayer().appendChild(ring);
    placeRing(ring, el);
    return ring;
  }
  function placeRing(ring, el) {
    const r = el && el.isConnected ? el.getBoundingClientRect() : null;
    if (!r || !onScreen(r)) { ring.style.visibility = 'hidden'; return null; }
    const g = 4;
    let L = r.left - g, T = r.top - g, R = r.right + g, B = r.bottom + g;
    const box = el.parentElement && el.parentElement.closest('.mfd');
    if (box) { /* keep the reticle inside its display, clear of the header row */
      const b = box.getBoundingClientRect(), head = box.querySelector(':scope > .mfd-head');
      const top = head && !head.contains(el) ? head.getBoundingClientRect().bottom + 2 : b.top - 6;
      L = Math.max(L, b.left - 6); R = Math.min(R, b.right + 6); T = Math.max(T, top); B = Math.min(B, b.bottom + 6);   /* a display has no edge of its own: 6px into the space around it */
    }
    Object.assign(ring.style, { visibility: '', left: L + 'px', top: T + 'px', width: Math.max(8, R - L) + 'px', height: Math.max(8, B - T) + 'px' });
    return r;
  }
  function dropRing(ring) {
    if (!ring) return;
    if (H.motion) H.motion.exit(ring, () => ring.remove());
    else ring.remove();
  }
  /* Quadratic curve from the edge of rect a to the nearest edge midpoint of rect b (null when they overlap). */
  function tetherPath(a, b) {
    const pts = [[b.left, b.top + b.height / 2], [b.right, b.top + b.height / 2], [b.left + b.width / 2, b.top], [b.left + b.width / 2, b.bottom]];
    const cx = a.left + a.width / 2, cy = a.top + a.height / 2;
    let best = null, bd = Infinity;
    for (const p of pts) {
      if (p[0] >= a.left && p[0] <= a.right && p[1] >= a.top && p[1] <= a.bottom) continue;
      const d = Math.hypot(p[0] - cx, p[1] - cy);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return null;
    const ax = clamp(best[0], a.left, a.right), ay = clamp(best[1], a.top, a.bottom);
    if (Math.hypot(best[0] - ax, best[1] - ay) < 10) return null;
    const horiz = best === pts[0] || best === pts[1];
    const qx = horiz ? (ax + best[0]) / 2 : ax, qy = horiz ? ay : (ay + best[1]) / 2;
    return `M${ax.toFixed(1)} ${ay.toFixed(1)} Q${qx.toFixed(1)} ${qy.toFixed(1)} ${best[0].toFixed(1)} ${best[1].toFixed(1)}`;
  }
  function setTether(path, a, b) {
    const d = a && b ? tetherPath(a, b) : null;
    if (d) { path.setAttribute('d', d); path.style.display = ''; } else path.style.display = 'none';
  }
  function newPath() {
    getLayer();
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.style.display = 'none';
    svg.appendChild(p);
    return p;
  }

  /* ---------- context menu ---------- */
  let menu = null;
  const rectOf = el => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top), right: parseFloat(el.style.left) + el.offsetWidth, bottom: parseFloat(el.style.top) + el.offsetHeight, width: el.offsetWidth, height: el.offsetHeight });

  function entriesFor(it) {
    const taken = new Set(COMMON.map(c => c[0]).concat(['Add to a project', 'Copy']));
    const k = KINDS[it.kind];
    const own = (k ? k.acts : [['Open', 'eye']]).filter(a => !taken.has(a[0])).map(([label, icon]) => ({ label, icon }));
    const custom = it.custom.filter(l => !taken.has(l) && !own.some(o => o.label === l)).map(label => ({ label, icon: 'bolt' }));
    const specific = custom.concat(own);
    const common = COMMON.map(([label, icon]) => ({ label, icon }));
    if (!specific.concat(common).some(e => /^(Draft|Write)\b/.test(e.label))) common.push({ label: 'Draft a note about this', icon: 'pen' });
    common.push({ label: 'Add to a project', icon: 'folder-plus', sub: true });
    common.push({ label: 'Copy', icon: 'copy', hint: '⌘C' });
    return [specific, common];
  }
  function menuHtml(it, groups) {
    const k = KINDS[it.kind];
    const ctx = it.ctx || (k ? k.name : '');
    let n = 0;
    const items = groups.map(g => g.map(e => {
      const i = n++;
      return `<button type="button" class="menu-item" role="menuitem" tabindex="-1" data-act="${i}"` +
        (e.sub ? ' aria-haspopup="menu" aria-expanded="false" data-sub="1"' : '') + `>${ic(e.icon)}<span>${esc(e.label)}</span>` +
        (e.sub ? `<span class="hint">${ic('chevron-right')}</span>` : e.hint ? `<span class="hint">${esc(e.hint)}</span>` : '') + '</button>';
    }).join(''));
    return `<label class="cm-ask">${ic('reticle')}<input type="text" autocomplete="off" spellcheck="false" placeholder="Ask about this…" aria-label="Ask Helios about ${esc(it.label)}"><span class="kbd" aria-hidden="true">⏎</span></label>` +
      `<div class="cm-sub"${ctx ? ` title="${esc(ctx)}"` : ''}>${esc(it.label)}</div>` +
      items[0] + '<div class="menu-sep" role="separator"></div>' + items[1];
  }
  function placeMenu(m, pt, r) {
    const w = m.offsetWidth, h = m.offsetHeight, g = 8;
    let x, y, left, top;
    if (pt) {
      x = pt.x; y = pt.y; left = x + 2; top = y + 2;
      if (left + w > innerWidth - g) left = x - w - 2;
      if (top + h > innerHeight - g) top = y - h - 2;
    } else {
      x = r.left + 12; y = r.bottom + 6; left = x; top = y;
      if (top + h > innerHeight - g) { y = r.top - 6; top = y - h; }
    }
    left = clamp(left, g, Math.max(g, innerWidth - w - g));
    top = clamp(top, g, Math.max(g, innerHeight - h - g));
    m.style.left = left + 'px'; m.style.top = top + 'px';
    m.style.setProperty('--ox', clamp(x - left, 0, w) + 'px');
    m.style.setProperty('--oy', clamp(y - top, 0, h) + 'px');
  }

  function openMenu(el, pt, instant) {
    closeMenu(true);
    const it = info(el);
    const groups = entriesFor(it);
    const flat = [].concat(...groups);
    const m = document.createElement('div');
    m.className = 'menu float';
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', `Helios actions for ${it.label}`);
    m.innerHTML = menuHtml(it, groups);
    const ring = makeRing(el);
    getLayer().appendChild(m);
    const box = el.closest('.mfd');   /* from a display: stop near its right edge so the neighbours stay readable */
    const x0 = pt ? pt.x : el.getBoundingClientRect().left + 12;
    if (box) { const cap = box.getBoundingClientRect().right + 12 - x0; if (cap < 260 && cap >= 208) m.style.width = cap + 'px'; }
    placeMenu(m, pt, el.getBoundingClientRect());
    const path = newPath();
    setTether(path, ring.style.visibility ? null : rectOf(ring), rectOf(m));
    const raw = el.getAttribute('data-ai'), twins = twinsOf(raw);
    menu = { el: m, it, ring, path, flat, sub: null, back: document.activeElement, page: here(), raw, nth: twins.indexOf(el), count: twins.length, at: el.getBoundingClientRect() };
    m.addEventListener('keydown', menuKey);
    m.addEventListener('click', menuClick);
    m.addEventListener('mouseover', menuHover);
    m.addEventListener('contextmenu', e => e.preventDefault());
    m.querySelector('.cm-ask input').focus({ preventScroll: true });
  }
  function closeMenu(instant, keepRing, restore) {
    if (!menu) return null;
    const m = menu; menu = null;
    m.path.remove();
    m.el.inert = true;
    if (instant || !H.motion) m.el.remove();
    else H.motion.exit(m.el, () => m.el.remove());
    if (restore) {
      const back = m.back && m.back.isConnected && m.back !== document.body ? m.back : m.it.el;
      if (back && back.focus) back.focus({ preventScroll: true });
    }
    if (keepRing) return m.ring;
    if (instant) m.ring.remove(); else dropRing(m.ring);
    return null;
  }
  const twinsOf = raw => raw == null ? [] : [...document.querySelectorAll(`#main-scroll [data-ai="${CSS.escape(raw)}"], #helios-panel [data-ai="${CSS.escape(raw)}"]`)];
  /* fresh data re-renders the page: keep the menu, and a question half typed in it, on the same item */
  function reattachMenu() {
    if (!menu) return;
    let el = menu.it.el;
    if (!el.isConnected) { const twins = twinsOf(menu.raw); el = twins.length === menu.count ? twins[menu.nth] : null; }
    if (!el || menu.page !== here()) { closeMenu(true); return; }
    menu.it.el = el; menu.at = el.getBoundingClientRect();
    setTether(menu.path, placeRing(menu.ring, el), rectOf(menu.el));
  }
  const mainItems = () => [...menu.el.querySelectorAll(':scope > .menu-item')];

  function openSub(trigger, focusFirst) {
    if (!menu) return;
    if (!menu.sub) {
      const sub = document.createElement('div');
      sub.className = 'submenu';
      sub.setAttribute('role', 'menu');
      sub.setAttribute('aria-label', 'Projects');
      sub.innerHTML = projects().map(([id, l]) =>
        `<button type="button" class="menu-item" role="menuitem" tabindex="-1" data-proj="${esc(id)}" data-name="${esc(l)}">${ic('flag')}<span>${esc(l)}</span></button>`).join('');
      menu.el.appendChild(sub);
      const mr = rectOf(menu.el), sw = sub.offsetWidth, sh = sub.offsetHeight;
      const toRight = mr.right + sw - 6 <= innerWidth - 8;
      sub.style.left = (toRight ? mr.width - 10 : 4 - sw) + 'px';
      let top = trigger.offsetTop - 7;
      if (mr.top + top + sh > innerHeight - 8) top = innerHeight - 8 - sh - mr.top;
      sub.style.top = Math.max(top, 8 - mr.top) + 'px';
      menu.sub = sub;
      trigger.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
    }
    if (focusFirst) menu.sub.querySelector('.menu-item').focus();
  }
  function closeSub(focusTrigger) {
    if (!menu || !menu.sub) return;
    menu.sub.remove(); menu.sub = null;
    const t = menu.el.querySelector('[data-sub]');
    t.classList.remove('open');
    t.setAttribute('aria-expanded', 'false');
    if (focusTrigger) t.focus();
  }

  function menuHover(e) {
    const item = e.target.closest('.menu-item');
    if (!item || !menu) return;
    if (item.dataset.sub) openSub(item, false);
    else if (item.parentNode === menu.el) closeSub(false);
  }
  function menuClick(e) {
    const item = e.target.closest('.menu-item');
    if (!item || !menu) return;
    if (item.dataset.sub) { menu.sub ? closeSub(true) : openSub(item, true); return; }
    if (item.dataset.proj) { addToProject(item.dataset.proj, item.dataset.name); return; }
    act(menu.flat[+item.dataset.act].label);
  }
  function moveFocus(list, cur, d) {
    const i = list.indexOf(cur);
    list[(i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length)].focus();
  }
  function menuKey(e) {
    if (!menu) return;
    const input = menu.el.querySelector('.cm-ask input');
    const a = document.activeElement;
    const inSub = menu.sub && menu.sub.contains(a);
    const items = inSub ? [...menu.sub.querySelectorAll('.menu-item')] : mainItems();
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); inSub ? closeSub(true) : closeMenu(false, false, true); return; }
    if (k === 'Tab') { e.preventDefault(); closeMenu(false, false, true); return; }
    if (k === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); act('Ask Helios about this', input.value.trim()); return; }
    if (a === input) {
      if (k === 'Enter') { e.preventDefault(); act('Ask Helios about this', input.value.trim()); }
      else if (k === 'ArrowDown') { e.preventDefault(); items[0].focus(); }
      else if (k === 'ArrowUp') { e.preventDefault(); items[items.length - 1].focus(); }
      return;
    }
    if (k === 'ArrowDown') { e.preventDefault(); if (!inSub && a === items[items.length - 1]) input.focus(); else moveFocus(items, a, 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); if (!inSub && a === items[0]) input.focus(); else moveFocus(items, a, -1); }
    else if (k === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (k === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (k === 'ArrowRight' && a && a.dataset && a.dataset.sub) { e.preventDefault(); openSub(a, true); }
    else if (k === 'ArrowLeft' && inSub) { e.preventDefault(); closeSub(true); }
    else if (k.length === 1 && k !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) input.focus();
  }

  /* ---------- actions ---------- */
  const asQuestion = l => (/\s|\?$/.test(l) ? l : l + ' this');
  function act(label, typed) {
    if (!menu) return;
    const it = menu.it;
    /* a section can give an item a real action (H.menuActions[label]), like Add a friend on a sidebar circle */
    const own = H.menuActions && H.menuActions[label];
    if (own) { closeMenu(false, false, true); own(it.el); return; }
    if (label === 'Copy') { closeMenu(false, false, true); copy(it.label); return; }
    if (/^Pause/.test(label)) {
      closeMenu(false, false, true);
      const what = label === 'Pause all agents' ? `every agent in ${it.label}` : it.label;
      toast(`Paused ${what}`, { action: { label: 'Undo', run: () => toast(`Resumed ${what}`) } });
      return;
    }
    const ring = closeMenu(false, true);
    const q = label === 'Ask Helios about this' ? (typed || null) : asQuestion(label);
    openChat({ it, question: q, ring });
  }
  function addToProject(id, name) {
    closeMenu(false, false, true);
    toast(`Added to ${name}`, { action: { label: 'Open', run: () => H.navigate && H.navigate('projects', id) } });
  }
  function copy(text) {
    navigator.clipboard.writeText(text).catch(() => {});
    toast(`Copied “${text}”`); /* writeText can stay pending without a user gesture; confirm right away */
  }

  /* ---------- mini chats ---------- */
  const chats = [];
  const MAX_CHATS = 3, CW = 340, CH = 440;
  let chatSeq = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const sentence = s => (/[.!?]$/.test(s) ? s : s + '.');
  function spawnPos(r, w, h) {
    const g = 8, gap = 16, maxX = Math.max(g, innerWidth - w - g), maxY = Math.max(g, innerHeight - h - g);
    const side = [[r.right + gap, r.top - 40], [r.left - gap - w, r.top - 40]];
    const vert = [[r.left, r.bottom + 12], [r.left, r.top - 12 - h]];
    const covers = (x, y) => x < r.right && x + w > r.left && y < r.bottom && y + h > r.top;
    let pick = null;
    for (const [x, y] of (r.width > 420 ? vert.concat(side) : side.concat(vert))) {
      const cx = clamp(x, g, maxX), cy = clamp(y, g, maxY);
      if (!covers(cx, cy)) { pick = [cx, cy]; break; }
    }
    if (!pick) pick = [clamp(r.right + gap, g, maxX), clamp(r.top, g, maxY)];
    for (let n = 0; n < 6 && chats.some(c => Math.abs(parseFloat(c.el.style.left) - pick[0]) < 12 && Math.abs(parseFloat(c.el.style.top) - pick[1]) < 12); n++) {
      pick = [clamp(pick[0] + 24, g, maxX), clamp(pick[1] + 24, g, maxY)];
    }
    return pick;
  }
  /* Hint at the source direction without stretching text from the entire card. */
  function grow(w, from, closing) {
    if (!w.animate || H.motion.reduced()) return null;
    const to = rectOf(w);
    const x = from ? clamp((from.left + from.width / 2 - to.left - to.width / 2) * .05, -12, 12) : 0;
    const y = from ? clamp((from.top + from.height / 2 - to.top - to.height / 2) * .05, -12, 12) : 8;
    const style = getComputedStyle(w);
    const collapsed = { transform: `translate(${x}px,${y}px) scale(.975)`, opacity: 0 };
    const expanded = { transform: 'translate(0,0) scale(1)', opacity: 1 };
    const frames = closing ? [{ transform: style.transform, opacity: style.opacity }, collapsed] : [collapsed, expanded];
    const options = closing ? { duration: 160, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }
      : { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' };
    return H.motion ? H.motion.animate(w, frames, options) : w.animate(frames, options);
  }
  function chatHtml(it, id) {
    const k = KINDS[it.kind];
    const about = it.ctx || (k ? k.name : 'Attached from this page');
    return `<div class="mc-head"><span class="dot" aria-hidden="true"></span><div class="mc-title" id="${id}">${esc(it.label)}</div>` +
      `<button type="button" class="btn btn-icon" data-mc="pin" aria-pressed="false" aria-label="Pin this chat" data-tip="Keep open across pages">${ic('pin')}</button>` +
      `<button type="button" class="btn btn-icon" data-mc="panel" aria-label="Open in Helios panel" data-tip="Open in Helios panel">${ic('panel-right')}</button>` +
      `<button type="button" class="btn btn-icon" data-mc="close" aria-label="Close" data-tip="Close">${ic('x')}</button></div>` +
      `<div class="mc-ctx"><span>Context</span><b title="${esc(about)}">${esc(about)}</b></div>` +
      '<div class="mc-body" aria-live="polite"></div>' +
      `<form class="composer compact"><textarea rows="1" placeholder="Ask a follow-up" aria-label="Message Helios about ${esc(it.label)}"></textarea>` +
      H.effortChip('data-mc="model"', H.prefs.model(), H.prefs.effort()) +
      `<button type="button" class="round-btn mic" aria-pressed="false" aria-label="Dictate" data-tip="Dictate">${ic('mic')}</button>` +
      `<button type="submit" class="round-btn send" aria-label="Send">${ic('arrow-up')}</button></form>`;
  }

  function openChat(o) {
    const it = o.it;
    while (chats.length >= MAX_CHATS) closeChat(chats.find(c => !c.pinned) || chats[0], true);
    const src = it.el && it.el.isConnected ? it.el : null;
    const ring = o.ring || (src ? makeRing(src) : null);
    if (ring) ring.classList.add('dim');
    const w = document.createElement('div');
    const id = 'mc-title-' + (++chatSeq);
    w.className = 'minichat';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-labelledby', id);
    w.innerHTML = chatHtml(it, id);
    const h = Math.min(CH, innerHeight - 16);
    w.style.height = h + 'px';
    getLayer().appendChild(w);
    const from = src ? src.getBoundingClientRect() : o.anchorRect;
    const ar = from || { left: innerWidth / 2 - 1, right: innerWidth / 2 + 1, top: innerHeight / 3, bottom: innerHeight / 3, width: 2, height: 0 };
    const [x, y] = spawnPos(ar, CW, h);
    w.style.left = x + 'px'; w.style.top = y + 'px';
    const c = { el: w, it, src, raw: src ? src.getAttribute('data-ai') : null, page: here(), ring, path: newPath(), pinned: false, busy: false, ready: false, asked: [], body: w.querySelector('.mc-body') };
    chats.push(c);
    wireChat(c);
    const anim = o.instant ? null : grow(w, from && onScreen(from) ? from : null, false);
    const ready = () => { c.ready = true; layoutChats(); };
    if (anim) anim.onfinish = ready; else ready();
    focusChat(c);
    w.querySelector('textarea').focus({ preventScroll: true });
    if (o.question) ask(c, o.question);
    else {
      addH(c, it.ctx ? `${sentence(it.ctx)} What would you like to know?` : `I have ${it.label} in view. What would you like to know?`, false);
      addSuggest(c);
    }
    return c;
  }
  function closeChat(c, instant) {
    const i = chats.indexOf(c);
    if (i < 0) return;
    chats.splice(i, 1);
    c.closed = true;
    c.path.remove();
    dropRing(c.ring);
    if (c.listening && H.orb && H.orb.listen) H.orb.listen(false);
    const hadFocus = c.el.contains(document.activeElement);
    c.el.style.pointerEvents = 'none';
    const from = !instant && c.src && c.src.isConnected ? c.src.getBoundingClientRect() : null;
    const anim = instant ? null : grow(c.el, from && onScreen(from) ? from : null, true);
    if (anim) anim.finished.then(() => c.el.remove(), () => c.el.remove());
    else c.el.remove();
    if (hadFocus) {
      const next = chats[chats.length - 1];
      if (next) { focusChat(next); next.el.querySelector('textarea').focus({ preventScroll: true }); }
      else if (c.src && c.src.isConnected && c.src.focus) c.src.focus({ preventScroll: true });
    }
  }
  function focusChat(c) {
    const i = chats.indexOf(c);
    if (i < 0) return;
    chats.splice(i, 1); chats.push(c);
    chats.forEach((x, n) => { x.el.classList.toggle('focused', x === c); x.el.style.zIndex = 50 + n; });
  }

  function scrollDown(c) { c.body.scrollTop = c.body.scrollHeight; }
  function addMe(c, text) {
    const d = document.createElement('div');
    d.className = 'entry me';
    d.innerHTML = '<div class="who"><b>Daniel</b><span>9:52 AM</span></div><p></p>';
    d.querySelector('p').textContent = text;
    c.body.appendChild(d);
    if (H.motion) H.motion.enter(d);
    scrollDown(c);
  }
  async function addH(c, text, stream) {
    const d = document.createElement('div');
    d.className = 'entry ai';
    d.innerHTML = '<div class="who"><b>Helios</b><span>9:52 AM</span></div>';
    c.body.appendChild(d);
    if (H.motion) H.motion.enter(d);
    const paras = String(text).split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
    if (!stream || H.motion.reduced()) {
      d.insertAdjacentHTML('beforeend', paras.map(p => `<p>${esc(p)}</p>`).join(''));
      scrollDown(c);
      return;
    }
    const words = paras.reduce((n, p) => n + p.split(/\s+/).length, 0);
    if (H.orb && H.orb.talk) H.orb.talk(Math.min(8, 0.6 + words * 0.035));
    for (const para of paras) {
      const p = document.createElement('p');
      p.className = 'caret';
      d.appendChild(p);
      const parts = para.split(/(\s+)/);
      for (let i = 0; i < parts.length; i += 2) {
        if (c.closed) return;
        p.textContent += parts[i] + (parts[i + 1] || '');
        scrollDown(c);
        await wait(22 + Math.random() * 26);
      }
      p.className = '';
    }
  }
  function addSuggest(c) {
    const left = suggestions(c.it).filter(s => c.asked.indexOf(s) < 0).slice(0, 3);
    if (!left.length) return;
    const box = document.createElement('div');
    box.className = 'mc-suggest';
    box.innerHTML = left.map(s => `<button type="button" class="btn sm" data-q>${esc(s)}</button>`).join('');
    c.body.appendChild(box);
    scrollDown(c);
  }
  async function ask(c, q) {
    q = (q || '').trim();
    if (!q || c.busy) return;
    if (!H.live) c.busy = true;
    c.asked.push(q);
    c.body.querySelectorAll('.mc-suggest').forEach(n => n.remove());
    addMe(c, q);
    const comp = c.el.querySelector('.composer');
    comp.classList.add('thinking');
    if (H.live) {
      await H.chat.reply(c, Object.assign(H.chat.context(c.it.full || c.it.ctx || c.it.label, c.it.section), { text: q, choice: H.prefs.model(), effort: H.prefs.effort() }), c.body, () => scrollDown(c));
      comp.classList.remove('thinking'); return;
    }
    await wait(H.motion.reduced() ? 0 : 480);
    let reply = null;
    try { reply = H.compose ? await Promise.resolve(H.compose(q, { title: c.it.label, context: c.it.ctx })) : null; } catch (err) { reply = null; }
    if (!reply) reply = c.it.ctx ? `Here's what I have on ${c.it.label}: ${sentence(c.it.ctx)} I'll keep it in context while we work on this.` : `I'll keep ${c.it.label} in context. Tell me what you want done and I'll take it from there.`;
    comp.classList.remove('thinking');
    if (c.closed) return;
    await addH(c, reply, true);
    c.busy = false;
    if (!c.closed) addSuggest(c);
  }

  function wireChat(c) {
    const w = c.el, head = w.querySelector('.mc-head'), form = w.querySelector('form'), ta = w.querySelector('textarea');
    w.addEventListener('pointerdown', () => focusChat(c));
    w.addEventListener('focusin', () => focusChat(c));
    w.addEventListener('contextmenu', e => { if (!e.target.closest('textarea')) e.preventDefault(); });
    head.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, ox = parseFloat(w.style.left), oy = parseFloat(w.style.top);
      head.setPointerCapture(e.pointerId);
      const move = ev => {
        w.style.left = clamp(ox + ev.clientX - sx, 8, innerWidth - w.offsetWidth - 8) + 'px';
        w.style.top = clamp(oy + ev.clientY - sy, 8, innerHeight - w.offsetHeight - 8) + 'px';
        schedule();
      };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
    w.addEventListener('click', e => {   /* the head's buttons and the model chip in the message box */
      const b = e.target.closest('[data-mc]');
      if (!b) return;
      if (b.dataset.mc === 'close') closeChat(c);
      else if (b.dataset.mc === 'model') {
        const paint = () => H.paintModelChip(b, H.prefs.model(), H.prefs.effort());
        H.modelMenu(b, H.prefs.model(), v => { H.prefs.set('model', v); paint(); }, H.prefs.effort(), v => { H.prefs.set('effort', v); paint(); });
      }
      else if (b.dataset.mc === 'pin') {
        c.pinned = !c.pinned;
        b.setAttribute('aria-pressed', String(c.pinned));
        b.setAttribute('aria-label', c.pinned ? 'Unpin this chat' : 'Pin this chat');
      } else if (b.dataset.mc === 'panel') {
        const q = c.asked[c.asked.length - 1] || `Tell me about ${c.it.label}`;
        if (H.panel && H.panel.ask) { H.panel.ask(q, { title: c.it.label, context: c.it.full, section: c.it.section }); closeChat(c); }
        else toast('The Helios panel is still loading. Try again in a moment.');
      }
    });
    c.body.addEventListener('click', e => { const chip = e.target.closest('[data-q]'); if (chip) ask(c, chip.textContent); });
    const size = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 88) + 'px'; };
    ta.addEventListener('input', size);
    ta.addEventListener('keydown', e => H.chatKeys.handle(e, () => form.requestSubmit()));
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (c.busy || !ta.value.trim()) return;
      const q = ta.value; ta.value = ''; size();
      if (c.listening) w.querySelector('.mic').click();
      ask(c, q);
    });
    w.querySelector('.mic').addEventListener('click', e => {
      c.listening = !c.listening;
      e.currentTarget.setAttribute('aria-pressed', String(c.listening));
      form.classList.toggle('listening', c.listening);
      if (H.orb && H.orb.listen) H.orb.listen(c.listening);
      ta.focus();
    });
  }

  let raf = 0;
  function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; layoutChats(); }); }
  function layoutChats() {
    for (const c of chats) {
      const r = c.ring ? placeRing(c.ring, c.src) : null;
      setTether(c.path, c.ready ? r : null, rectOf(c.el));
    }
  }

  /* ---------- global wiring ---------- */
  let kbOpenAt = 0;
  const editable = t => t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

  document.addEventListener('contextmenu', e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || (menu && menu.el.contains(t)) || t.closest('.minichat')) return;
    const target = t.closest('[data-ai]');
    if (!target || editable(t)) { if (menu) closeMenu(false); return; }
    e.preventDefault();
    if (Date.now() - kbOpenAt < 400) return; /* keyboard already opened it */
    openMenu(target, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : null);
  });
  document.addEventListener('pointerdown', e => {
    if (menu && !(e.target instanceof Node && menu.el.contains(e.target))) closeMenu(false);
  }, true);
  document.addEventListener('keydown', e => {
    const a = document.activeElement;
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const target = a && a.closest && !editable(a) ? a.closest('[data-ai]') : null;
      if (target && !(menu && menu.el.contains(a))) { e.preventDefault(); kbOpenAt = Date.now(); openMenu(target, null); }
      return;
    }
    if (e.key === 'Escape' && !menu && !e.defaultPrevented) {
      const c = chats.find(x => x.el.contains(a));
      if (c) { e.preventDefault(); closeChat(c); }
    }
  });
  addEventListener('scroll', e => {
    /* close only when the scroll moved the item the menu points at (the panel thread scrolling on its own must not) */
    const t = e.target;
    if (menu && (t === document || (t instanceof Node && !menu.el.contains(t) && t.contains(menu.it.el)))) {
      const r = menu.it.el.getBoundingClientRect();
      if (Math.abs(r.top - menu.at.top) > 1 || Math.abs(r.left - menu.at.left) > 1) closeMenu(false);
    }
    schedule();
  }, true);
  addEventListener('resize', () => {
    if (menu) { /* keep it open (headless capture resizes too); just keep it on screen */
      const m = menu.el;
      m.style.left = clamp(parseFloat(m.style.left), 8, Math.max(8, innerWidth - m.offsetWidth - 8)) + 'px';
      m.style.top = clamp(parseFloat(m.style.top), 8, Math.max(8, innerHeight - m.offsetHeight - 8)) + 'px';
      placeRing(menu.ring, menu.it.el);
      setTether(menu.path, menu.ring.style.visibility ? null : rectOf(menu.ring), rectOf(m));
    }
    for (const c of chats) {
      const s = c.el.style;
      s.height = Math.min(CH, innerHeight - 16) + 'px';
      s.left = clamp(parseFloat(s.left), 8, Math.max(8, innerWidth - c.el.offsetWidth - 8)) + 'px';
      s.top = clamp(parseFloat(s.top), 8, Math.max(8, innerHeight - c.el.offsetHeight - 8)) + 'px';
    }
    schedule();
  });
  /* headless capture blurs the window; the ?assist QA flag keeps the menu up for the screenshot */
  addEventListener('blur', () => { if (menu && !(H.query && H.query.assist)) closeMenu(false); });

  const here = () => H.current ? H.current.section + '/' + H.current.page : '';
  function reattach() {
    for (const c of chats.slice()) {
      if (c.src && c.src.isConnected) continue;
      let found = null;
      if (c.raw != null) {
        try { found = document.querySelector(`#main-scroll [data-ai="${CSS.escape(c.raw)}"], #helios-panel [data-ai="${CSS.escape(c.raw)}"]`); } catch (err) { found = null; }
      }
      if (found) { c.src = found; c.it.el = found; if (!c.ring) { c.ring = makeRing(found); c.ring.classList.add('dim'); } }
      /* a re-render of the same page (data landing, a skeleton in between) keeps the chat; leaving the page closes it */
      else if (!c.pinned && c.page !== here()) closeChat(c);
      else c.src = null;
    }
    schedule();
  }
  const flag = v => v != null && v !== '' && v !== '0' && v !== 'false' && v !== false;
  if (H.on) {
    H.on('render', d => {
      reattachMenu();
      reattach();
      const q = (d && d.query) || H.query || {};
      if (!flag(q.assist) && !flag(q.minichat)) return;
      const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
      fonts.then(() => setTimeout(() => {
        const root = (d && d.el) || document.getElementById('main-scroll');
        /* ?assist=1 targets the first [data-ai]; ?assist=email (any kind) targets the first item of that kind */
        const want = String(q.minichat || q.assist).toLowerCase();
        const byKind = /^[a-z]+$/.test(want) && !/^(true|yes|on)$/.test(want) ? root && root.querySelector(`[data-ai][data-ai-kind="${want}"]`) : null;
        const t = byKind || (root && root.querySelector('[data-ai]'));
        if (!t) return;
        if (flag(q.minichat)) { const it = info(t); openChat({ it, question: suggestions(it)[0], instant: true }); }
        else {
          const r = t.getBoundingClientRect();
          openMenu(t, { x: Math.round(r.left + Math.min(r.width / 2, 140)), y: Math.round(r.top + Math.min(r.height / 2, 18)) }, true);
        }
      }, 150));
    });
  }

  /* openMiniChat({title, context, anchor, kind, question}); anchor = element, DOMRect or {x, y}. */
  H.openMiniChat = function (o) {
    o = o || {};
    const a = o.anchor;
    const el = a instanceof Element ? a : null;
    const it = el && el.hasAttribute('data-ai') ? info(el) : { el, label: 'Helios', ctx: '', kind: '', custom: [] };
    it.section = o.section || it.section || [H.current.section, H.current.page].join('/');
    if (o.title) it.label = o.title;
    if (o.context) it.ctx = o.context;
    if (o.kind) it.kind = o.kind;
    it.full = [it.label, it.ctx].filter(Boolean).join('. ');
    let rect = null;
    if (!el && a) rect = 'left' in a ? a : { left: a.x, top: a.y, right: a.x, bottom: a.y, width: 0, height: 0 };
    const c = openChat({ it, question: o.question || null, anchorRect: rect });
    return { el: c.el, close: () => closeChat(c), ask: q => ask(c, q) };
  };
})();
