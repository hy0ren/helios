/* Chats workspace (live only): the Chats page as tiled windows. A binary split tree of leaves { kind, id, role? };
   each window hosts a pane from the factory registered for its kind. Panes keep their DOM and streams here,
   so re-renders and navigation re-attach them instead of rebuilding. #/chats/<id> names the focused window. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const STORE = 'helios.workspace', MIN_W = 240, MIN_H = 180, GAP = 6;
  const TAB_DRAG_TYPE = 'application/x-helios-chat-tab';
  const SVG = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const SPLIT = { right: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>'), down: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 12h17"/>') };
  const factories = new Map(), owners = [], wins = new Map(), fresh = new Set();
  const closedTabs = [];
  let tree = null, focusKey = '', root = null, tabsRoot = null, tabs = [], pendingTabFocus = '', loaded = false, seen = new Set(), saveTimer = 0, selfNav = false;
  let draggedTab = '', dropMarker = null;
  const key = l => l.kind + ':' + l.id + (l.role ? ':' + l.role : '');
  const newDraftLeaf = () => ({kind:'chat',id:'',role:'new-'+Math.random().toString(36).slice(2,8)});
  const pageOf = l => l.id || 'start';
  const leaves = (n, out = []) => { if (n) { if (n.dir) { leaves(n.a, out); leaves(n.b, out); } else out.push(n); } return out; };
  const chatIds = () => new Set(H.data.list('chats').map(c => c.id));
  const kindOf = id => (owners.find(o => o.owns(id)) || { kind: 'chat' }).kind;   /* a page id belongs to chats unless a registered kind claims it */
  const S = H.state.command || (H.state.command = {});   /* shared with the mock chat pages: the panel tuck-away */
  const conversationId = /^chat-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const turnId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const conversationHash = (id,turn) => '#/chats/'+id+(turn ? '?turn='+turn : '');
  let linkedTurn = '';

  async function copyConversationLink(id,turn) {
    if (!conversationId.test(id) || turn && !turnId.test(turn)) return;
    const url = new URL(location.href);
    url.search = '';
    url.hash = conversationHash(id,turn);
    try {
      await navigator.clipboard.writeText(url.href);
      H.toast(turn ? 'Copied turn link' : 'Copied conversation link');
    } catch {
      const label = turn ? 'Turn link' : 'Conversation link';
      H.openDialog({title:label,submit:'Close',
        fields:`<label class="field">${label}<input class="input" readonly value="${H.h.esc(url.href)}"></label>`,
        init(dialog) { dialog.querySelector('[data-cancel]').hidden = true; dialog.querySelector('input').select(); },
        onSubmit:()=>true});
    }
  }

  function openConversationLink() {
    H.openDialog({title:'Open conversation link',submit:'Open',fields:H.dialogField('Link','link','Paste a Helios link'),
      onSubmit(form,dialog) {
        const text = form.elements.link.value.trim();
        const url = URL.parse(text,location.href);
        if (!url || url.username || url.password || url.pathname!=='/' || url.search ||
          (!['http:','https:'].includes(url.protocol) && !(url.protocol==='helios:' && url.host==='app'))) return 'Paste a Helios conversation or turn link.';
        const [hash,query] = url.hash.split('?');
        const id = hash.startsWith('#/chats/') && hash.slice('#/chats/'.length);
        const turn = query?.startsWith('turn=') ? query.slice(5) : undefined;
        if (!id || !conversationId.test(id) || query!==undefined && (!turn || !turnId.test(turn)) || url.hash!==conversationHash(id,turn)) {
          return 'Paste a Helios conversation or turn link.';
        }
        const chat = H.data.list('chats').find(item=>item.id===id);
        if (!chat) return 'This conversation is unavailable in Helios.';
        if (turn && chat.type!=='harness') return 'Turn links open project sessions.';
        dialog.addEventListener('close',()=>{
          if (location.hash!==url.hash) { location.hash = url.hash; return; }
          open({kind:chat.type==='harness'?'project':'chat',id},'tab');
          if (turn) wins.get(focusKey)?.pane.jumpToTurn?.(turn);
        },{once:true});
        return true;
      }});
  }

  /* ---------- tree ---------- */
  function swap(n, k, next) {   /* replace the leaf with key k by next (null removes it, its sibling takes the branch) */
    if (!n) return n;
    if (!n.dir) return key(n) === k ? next : n;
    const a = swap(n.a, k, next), b = swap(n.b, k, next);
    return a && b ? Object.assign(n, { a, b }) : a || b;
  }
  function minSize(n, w) {   /* the smallest a subtree can be along width (w) or height */
    if (!n.dir) return w ? MIN_W : MIN_H;
    const a = minSize(n.a, w), b = minSize(n.b, w);
    return (n.dir === 'row') === w ? a + b + GAP : Math.max(a, b);
  }
  /* how many windows side by side (w) or stacked, at the most */
  const count = (n, w) => !n.dir ? 1 : (n.dir === 'row') === w ? count(n.a, w) + count(n.b, w) : Math.max(count(n.a, w), count(n.b, w));
  const above = (n, k, up = []) => !n.dir ? (key(n) === k ? up : null) : above(n.a, k, [...up, n]) || above(n.b, k, [...up, n]);
  /* a run: the same-direction branches around a window, one row (or column) of items. Splitting in a run makes it one item longer,
     every item an equal share, so four splits right make four equal columns instead of one window halved and halved again. */
  const runTop = (k, dir) => { const up = above(tree, k) || []; let top = null; for (let i = up.length - 1; i >= 0 && up[i].dir === dir; i--) top = up[i]; return top; };
  const items = (n, dir) => n.dir === dir ? [...items(n.a, dir), ...items(n.b, dir)] : [n];
  const balance = (n, dir) => { if (n.dir !== dir) return 1; const a = balance(n.a, dir), b = balance(n.b, dir); n.ratio = a / (a + b); return a + b; };
  const boxes = new WeakMap();   /* branch -> its element, as last painted */

  /* ---------- windows ---------- */
  function make(leaf) {
    const w = { leaf, el: document.createElement('section'), extra: null };
    const win = { get leaf() { return w.leaf; }, refresh: () => head(w), focus: () => focus(key(w.leaf)), close: () => close(key(w.leaf)), rekey: l => rekey(key(w.leaf), l),
      save(now) { if (wins.get(key(w.leaf)) === w) (now === true ? flush : save)(); } };
    w.el.className = 'ws-win';
    w.el.innerHTML = `<header class="ws-head"><span class="ws-dot" aria-hidden="true"></span><span class="ws-title"></span><span class="ws-extra"></span>` +
      `<button class="btn btn-icon" type="button" data-ws="right" aria-label="Split right" data-tip="Split right">${SPLIT.right}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="down" aria-label="Split down" data-tip="Split down">${SPLIT.down}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="menu" aria-label="More" aria-haspopup="menu" data-tip="More">${H.icon('more')}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="close" aria-label="Close window" data-tip="Close window">${H.icon('x')}</button></header>`;
    w.pane = factories.get(leaf.kind)(leaf, win);
    w.el.appendChild(w.pane.node);
    const log = w.pane.node.querySelector('.ws-log');
    if (log) {
      w.logSize = new ResizeObserver(() => {
        log.parentElement.style.setProperty('--ws-scrollbar', (log.offsetWidth - log.clientWidth) / 2 + 'px');
      });
      w.logSize.observe(log);
    }
    w.el.querySelector('[data-ws="menu"]').hidden = !w.pane.menu;
    const take = e => { if (!restoring && !e.target.closest('[data-ws="close"]')) focus(key(w.leaf)); };   /* closing a window doesn't focus it first */
    w.el.addEventListener('pointerdown', take, true); w.el.addEventListener('focusin', take);
    w.el.querySelector('.ws-head').addEventListener('click', e => {
      const b = e.target.closest('[data-ws]'), k = key(w.leaf);
      if (!b) { if (w.pane.onHead && e.target.closest('.ws-extra')) w.pane.onHead(e); return; }
      const act = b.dataset.ws;
      if (act === 'close') closeTab(k);
      else if (act === 'menu') { const items = w.pane.menu(); H.popMenu(b, items, it => it.run()); }
      else { focus(k); split(act); }
    });
    /* every Helios reply gets a quiet Send to…; a span, so the panes' own button lookups on a reply never find it */
    const tag = () => w.el.querySelectorAll('[data-ws-reply]:not(:has(>.ws-send))').forEach(r => r.insertAdjacentHTML('beforeend', '<span class="ws-send" role="button" tabindex="0" aria-haspopup="menu">Send to…</span>'));
    w.mo = new MutationObserver(tag); w.mo.observe(w.el, { childList: true, subtree: true }); tag();
    w.el.addEventListener('click', e => { const b = e.target.closest('.ws-send'); if (b) sendTo(w, b); });
    w.el.addEventListener('keydown', e => { const b = e.target.closest('.ws-send'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sendTo(w, b); } });
    wins.set(key(leaf), w);
    const closed = closedTabs.findIndex(entry => key(entry.leaf) === key(leaf));
    if (closed >= 0) {
      const [{ draft }] = closedTabs.splice(closed,1);
      if (draft) w.pane.restore?.(draft);
    }
    return w;
  }
  /* hand a reply to another window's draft; nothing is sent. Local-only content only lands on a local model. */
  function sendTo(w, anchor) {
    const reply = anchor.closest('[data-ws-reply]'), src = w.pane;
    const text = (reply._md ?? [...reply.querySelectorAll(':scope > p')].map(p => p.textContent).join('\n')).trimEnd();   /* the Markdown as written */
    const others = leaves(tree).map(l => wins.get(key(l))).filter(x => x !== w && x.pane.appendDraft);
    H.popMenu(anchor, others.length ? others.map(x => ({ label: x.pane.title(), x })) : [{ label: 'No other windows open', disabled: true }], ({ x }) => {
      if (!x || !wins.has(key(x.leaf))) return;
      const p = x.pane;
      if (src.level() !== 'cloud' || reply.hasAttribute('data-ws-local')) {
        if (p.forceLocal) p.forceLocal();
        if (!p.takesLocal()) { H.toast('This came from local-only data. Send it to a window on a local model.'); return; }
        p.markDraftLocal?.();
      }
      p.appendDraft(`From ${src.title()}:\n` + text.split('\n').map(l => '> ' + l).join('\n') + '\n\n');
      focus(key(x.leaf));
    });
  }
  let treeTimer;
  function head(w) {
    const p = w.pane, title = p.title(), extra = p.headHtml ? p.headHtml() : '';
    const state = p.state() || '';
    w.el.dataset.s = state;
    /* the list shows which conversations are working or waiting on Daniel */
    if (state !== w.s) { w.s = state; clearTimeout(treeTimer); treeTimer = setTimeout(() => H.chatsTree && H.chatsTree(), 50); }
    w.el.querySelector('.ws-title').textContent = title;
    w.el.setAttribute('aria-label', title);
    if (extra !== w.extra) { w.extra = extra; w.el.querySelector('.ws-extra').innerHTML = extra; }
    w.el.classList.toggle('focus', key(w.leaf) === focusKey);
    const tab = tabsRoot && [...tabsRoot.querySelectorAll('.ws-tab-item')].find(n => n.dataset.key === key(w.leaf));
    if (tab) { tab.querySelector('.ws-tab-title').textContent = title; tab.dataset.s = state; tab.querySelector('.ws-tab-close').setAttribute('aria-label', 'Close ' + title); }
  }
  function drop(k) { const w = wins.get(k); if (!w) return; wins.delete(k); w.mo.disconnect(); w.logSize?.disconnect(); try { w.pane.destroy(); } catch (e) { console.error(e); } w.el.remove(); }

  /* ---------- painting ---------- */
  function build(n) {
    if (!n.dir) return wins.get(key(n)).el;
    const box = document.createElement('div'), div = document.createElement('div'), a = build(n.a), b = build(n.b);
    box.className = 'ws-split ws-' + n.dir; div.className = 'ws-div';
    div.setAttribute('role', 'separator'); div.setAttribute('aria-orientation', n.dir === 'row' ? 'vertical' : 'horizontal');
    /* each side starts from its own dividers, so the ratio shares only window space: equal ratios make equal windows at any depth */
    const ba = (items(n.a, n.dir).length - 1) * GAP, bb = (items(n.b, n.dir).length - 1) * GAP;
    const size = () => {
      a.style.setProperty('--ws-tile-flex', `${n.ratio} 1 ${ba}px`);
      b.style.setProperty('--ws-tile-flex', `${1 - n.ratio} 1 ${bb}px`);
    };
    size();
    div.addEventListener('pointerdown', e => {
      e.preventDefault(); div.setPointerCapture(e.pointerId);
      const row = n.dir === 'row', r = box.getBoundingClientRect(), free = (row ? r.width : r.height) - GAP - ba - bb;
      const lo = (minSize(n.a, row) - ba) / free, hi = 1 - (minSize(n.b, row) - bb) / free;
      const move = ev => { if (lo > hi) return; n.ratio = Math.min(hi, Math.max(lo, ((row ? ev.clientX - r.left : ev.clientY - r.top) - GAP / 2 - ba) / free)); size(); };
      const up = ev => { if (ev.type === 'pointerup') move(ev); div.removeEventListener('pointermove', move); div.removeEventListener('pointerup', up); div.removeEventListener('pointercancel', up); save(); };
      div.addEventListener('pointermove', move); div.addEventListener('pointerup', up); div.addEventListener('pointercancel', up);
    });
    box.append(a, div, b); boxes.set(n, box);
    return box;
  }
  const logs = () => [...wins.values()].flatMap(w => [...w.el.querySelectorAll('.ws-log')]);
  function focusTab(k) {
    const target = wins.get(k), sameRoute = target && H.current.section === 'chats' && H.current.page === pageOf(target.leaf) && location.hash.split('?')[0] === '#/chats/' + encodeURIComponent(pageOf(target.leaf));
    pendingTabFocus = sameRoute ? '' : k; focus(k);
    const button = [...(tabsRoot?.querySelectorAll('.ws-tab-item') || [])].find(n => n.dataset.key === k)?.querySelector('.ws-tab');
    if (button) button.focus({ preventScroll: true });
  }
  function newTab() {
    open(newDraftLeaf(),'tab');
    wins.get(focusKey)?.el.querySelector('.ws-dock textarea')?.focus();
  }
  function canMoveTab(k, to) {
    const from = tabs.indexOf(k);
    return from >= 0 && to >= 0 && to < tabs.length && from !== to;
  }
  function moveTab(k, to) {
    if (!canMoveTab(k,to)) return false;
    const focused = tabsRoot?.querySelector('.ws-tab:focus')?.parentElement.dataset.key;
    tabs.splice(tabs.indexOf(k),1);
    tabs.splice(to,0,k);
    paintTabs();
    if (focused) [...tabsRoot.querySelectorAll('.ws-tab-item')].find(item=>item.dataset.key===focused)
      ?.querySelector('.ws-tab').focus({preventScroll:true});
    save();
    return true;
  }
  function markDrop(item, side) {
    if (dropMarker === item && item?.dataset.drop === side) return;
    if (dropMarker) delete dropMarker.dataset.drop;
    dropMarker = item;
    if (item) item.dataset.drop = side;
  }
  function finishDrag() {
    draggedTab = '';
    markDrop(null);
  }
  function paintTabs() {
    if (!tabsRoot) return;
    const scroll = tabsRoot.querySelector('.ws-tablist')?.scrollLeft || 0;
    const list = document.createElement('div'); list.className = 'ws-tablist'; list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', 'Open conversations');
    tabs.forEach(k => {
      const w = wins.get(k); if (!w) return;
      const item = document.createElement('div'), tab = document.createElement('button'), title = document.createElement('span'), closeButton = document.createElement('button');
      item.className = 'ws-tab-item' + (k === focusKey ? ' active' : ''); item.dataset.key = k; item.dataset.s = w.pane.state() || '';
      tab.className = 'ws-tab'; tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', String(k === focusKey)); tab.tabIndex = k === focusKey ? 0 : -1;
      if (tabs.length > 1) {
        tab.draggable = true;
        tab.setAttribute('aria-keyshortcuts','Alt+Shift+ArrowLeft Alt+Shift+ArrowRight');
      }
      title.className = 'ws-tab-title'; title.textContent = w.pane.title(); tab.append(title);
      tab.addEventListener('click', () => focusTab(k));
      tab.addEventListener('dragstart', e => {
        if (tabs.length < 2 || !e.dataTransfer) return;
        draggedTab = k;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(TAB_DRAG_TYPE, '1');
      });
      tab.addEventListener('dragend', finishDrag);
      const targetSide = e => {
        const bounds = item.getBoundingClientRect();
        return e.clientX >= bounds.left + bounds.width / 2 ? 'after' : 'before';
      };
      item.addEventListener('dragover', e => {
        if (!draggedTab || draggedTab === k || !e.dataTransfer?.types.includes(TAB_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        markDrop(item,targetSide(e));
      });
      item.addEventListener('dragleave', e => {
        if (dropMarker === item && !item.contains(e.relatedTarget)) markDrop(null);
      });
      item.addEventListener('drop', e => {
        const from = tabs.indexOf(draggedTab), target = tabs.indexOf(k);
        if (from < 0 || target < 0 || from === target || !e.dataTransfer?.types.includes(TAB_DRAG_TYPE)) return;
        e.preventDefault();
        const key = draggedTab;
        const edge = target + (targetSide(e)==='after' ? 1 : 0);
        finishDrag();
        moveTab(key,edge-(from<edge ? 1 : 0));
      });
      item.addEventListener('contextmenu', e => {
        if (tabs.length < 2 && !closedTabs.length) return;
        e.preventDefault();
        const at = tabs.indexOf(k);
        H.popMenu(tab,[
          ...(tabs.length > 1 ? [
            {label:'Move tab left',run:()=>moveTab(k,tabs.indexOf(k)-1),disabled:!canMoveTab(k,at-1)},
            {label:'Move tab right',run:()=>moveTab(k,tabs.indexOf(k)+1),disabled:!canMoveTab(k,at+1)},
          ] : []),
          ...(closedTabs.length ? [{label:'Reopen closed chat tab',run:reopenTab}] : []),
        ],({run})=>run());
      });
      tab.addEventListener('keydown', e => {
        const i = tabs.indexOf(k); let next = -1;
        if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && ['ArrowLeft','ArrowRight'].includes(e.key)) {
          e.preventDefault();
          moveTab(k,i+(e.key==='ArrowLeft' ? -1 : 1));
          return;
        }
        if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') next = (i + tabs.length - 1) % tabs.length;
        else if (e.key === 'Home') next = 0; else if (e.key === 'End') next = tabs.length - 1;
        else if (e.key === 'Delete') { e.preventDefault(); closeTab(k); tabsRoot?.querySelector('.ws-tab[aria-selected="true"]')?.focus(); return; }
        if (next >= 0) { e.preventDefault(); const target = tabs[next]; focusTab(target); }
      });
      closeButton.className = 'ws-tab-close'; closeButton.type = 'button'; closeButton.setAttribute('aria-label', 'Close ' + w.pane.title()); closeButton.innerHTML = H.icon('x'); closeButton.addEventListener('click', () => closeTab(k));
      item.append(tab, closeButton); list.append(item);
    });
    const add = document.createElement('button'); add.className = 'ws-tab-new'; add.type = 'button'; add.setAttribute('aria-label', 'New conversation'); add.textContent = '+'; add.addEventListener('click', newTab);
    tabsRoot.replaceChildren(list, add); list.scrollLeft = scroll;
    H.commands?.updateHints(tabsRoot);
    const selected = list.querySelector('.ws-tab-item.active');
    if (selected) { const r = selected.getBoundingClientRect(), bounds = list.getBoundingClientRect(); if (r.left < bounds.left) list.scrollLeft -= bounds.left - r.left; else if (r.right > bounds.right) list.scrollLeft += r.right - bounds.right; }
  }
  function paint() {
    wins.forEach(head);
    paintTabs();
    if (!root) return;
    logs().forEach(l => { if (l.isConnected) l._top = l.scrollTop; });
    root.replaceChildren(build(tree));
    /* the orb floats over the bottom-right corner: that window keeps its controls clear of it */
    root.querySelectorAll('.ws-corner').forEach(n => n.classList.remove('ws-corner'));
    let corner = root.lastElementChild; while (corner && corner.classList.contains('ws-split')) corner = corner.lastElementChild;
    if (corner) corner.classList.add('ws-corner');
    logs().forEach(l => { if (l._top != null) l.scrollTop = l._top; });
  }

  /* ---------- operations ---------- */
  /* the address follows focus, but only once a click has landed: navigating re-renders and would swallow it */
  let pressed = false, navLater = false;
  addEventListener('pointerdown', () => { pressed = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => setTimeout(() => { pressed = false; if (navLater) { navLater = false; navigateTo(focusKey); } }), true);
  function navigateTo(k) {
    if (pressed) { navLater = true; return; }
    const w = wins.get(k);
    if (!w || H.current.section !== 'chats' || location.hash.split('?')[0] === '#/chats/' + encodeURIComponent(pageOf(w.leaf))) return;
    selfNav = true; H.navigate('chats', pageOf(w.leaf));
  }
  function focus(k) {
    if (!wins.has(k)) return;
    if (focusKey !== k) {
      const hidden = !leaves(tree).some(l => key(l) === k);
      if (hidden) tree = swap(tree, focusKey, wins.get(k).leaf);
      focusKey = k;
      if (hidden) paint(); else { wins.forEach(w => w.el.classList.toggle('focus', key(w.leaf) === k)); paintTabs(); }
      save();
    }
    navigateTo(k);
  }
  function split(where) { return open({ kind: 'chat', id: '' }, where); }
  function open(leaf, where, tabIndex = tabs.length) {
    /* a split always makes a new empty window: each gets its own tag (the role slot) so several can be open */
    if (leaf.kind === 'chat' && !leaf.id && (where === 'right' || where === 'down')) leaf = newDraftLeaf();
    const k = key(leaf);
    const existing = wins.get(k);
    if (existing && (!(where === 'right' || where === 'down') || leaves(tree).some(l => key(l) === k))) { focus(k); return true; }
    if (!factories.has(leaf.kind)) return false;
    leaf = existing ? existing.leaf : Object.assign({ kind: leaf.kind, id: leaf.id }, leaf.role ? { role: leaf.role } : {});
    if (!tree || !wins.has(focusKey)) tree = leaf;
    else if (where === 'right' || where === 'down') {
      const dir = where === 'right' ? 'row' : 'col', w = dir === 'row', top = runTop(focusKey, dir), was = top ? boxes.get(top) : wins.get(focusKey).el;
      const r = was && was.isConnected ? was.getBoundingClientRect() : null, branch = { dir, ratio: 0.5, a: wins.get(focusKey).leaf, b: leaf };
      tree = swap(tree, focusKey, branch);
      const run = items(top || branch, dir), share = r && ((w ? r.width : r.height) - GAP * (run.length - 1)) / run.length;
      const refused = count(tree, w) > 4 ? (w ? 'Four columns is the most that fit' : 'Four rows is the most that fit')
        : r && share < Math.max(...run.map(n => minSize(n, w))) ? 'No room to split here' : '';
      if (refused) { tree = swap(tree, k, null); H.toast(refused); return false; }
      balance(top || branch, dir);
    } else {
      const old = focusKey; tree = swap(tree, old, leaf);
      if (where === 'focus') { tabs = tabs.filter(t => t !== old); drop(old); }
    }
    if (!existing) { make(leaf); tabs.splice(Math.min(tabIndex,tabs.length),0,k); }
    focusKey = k;
    paint(); save(); navigateTo(k);
    return true;
  }
  function closeTab(k) {
    const w = wins.get(k);
    if (!w) return;
    if (w.leaf.kind === 'chat' || w.leaf.kind === 'project') {
      const draft = w.pane.save?.('closed');
      if (w.leaf.id || draft?.draft || draft?.excerpts?.length || draft?.attachment) {
        const leaf = w.leaf.id || w.leaf.role ? w.leaf : newDraftLeaf();
        closedTabs.push({leaf,draft,at:tabs.indexOf(k)});
        if (closedTabs.length > 10) closedTabs.shift();
      }
    }
    close(k);
  }
  function reopenTab() {
    const entry = closedTabs.at(-1);
    if (!entry || !open(entry.leaf,'tab',entry.at)) return false;
    focusTab(key(entry.leaf));
    return true;
  }
  function close(k) {
    if (!wins.has(k)) return;
    const order = leaves(tree).map(key), at = order.indexOf(k), wasFocus = focusKey === k, tabAt = tabs.indexOf(k);
    tabs = tabs.filter(t => t !== k);
    if (at < 0) { drop(k); paintTabs(); save(); return; }
    /* the rest of its row (or column) shares the space equally again */
    const parent = (above(tree, k) || []).at(-1), top = parent && runTop(k, parent.dir), rest = top === parent ? (parent && (key(parent.a) === k ? parent.b : parent.a)) : top;
    tree = swap(tree, k, null); drop(k);
    if (rest) balance(rest, parent.dir);
    if (!tree && tabs.length) { focusKey = tabs[Math.min(Math.max(tabAt - 1, 0), tabs.length - 1)]; tree = wins.get(focusKey).leaf; paint(); save(); navigateTo(focusKey); return; }
    if (!tree) { open({ kind: 'chat', id: '' }); return; }
    if (wasFocus) { const left = leaves(tree).map(key); focusKey = left[Math.min(Math.max(at - 1, 0), left.length - 1)]; }
    paint(); save();
    if (wasFocus) navigateTo(focusKey);
  }
  function rekey(oldKey, leaf) {
    const w = wins.get(oldKey), k = key(leaf);
    if (!w || wins.has(k)) return;
    tree = swap(tree, oldKey, leaf); tabs = tabs.map(t => t === oldKey ? k : t); wins.delete(oldKey); w.leaf = leaf; wins.set(k, w);
    if (focusKey === oldKey) focusKey = k;
    if (leaf.id) { fresh.add(leaf.id); H.addViews('chats', { [leaf.id]: view }); }
    head(w); paintTabs(); save();
    if (focusKey === k) navigateTo(k);
  }

  /* ---------- saved layout ---------- */
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 150);
  }
  function flush() {
    clearTimeout(saveTimer);
    if (!tree) return;
    const prefs = {};
    wins.forEach((w, k) => { if (w.pane.save) prefs[k] = w.pane.save(); });
    try { localStorage.setItem(STORE, JSON.stringify({ tree, tabs: tabs.map(k => wins.get(k).leaf), focus: focusKey, prefs })); } catch (e) { /* private window: the layout just isn't kept */ }
  }
  addEventListener('pagehide', flush);
  function load() {
    loaded = true;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE)); } catch (e) { saved = null; }
    const ids = chatIds(), keys = new Set();
    const keep = l => typeof l.kind === 'string' && typeof l.id === 'string' && factories.has(l.kind) && (l.kind !== 'chat' || !l.id || ids.has(l.id)) && !keys.has(key(l)) && keys.add(key(l));
    const prune = n => {
      if (!n || typeof n !== 'object') return null;
      if (!n.dir) return keep(n) ? Object.assign({ kind: n.kind, id: n.id }, typeof n.role === 'string' ? { role: n.role } : {}) : null;
      if (n.dir !== 'row' && n.dir !== 'col') return null;
      const a = prune(n.a), b = prune(n.b);
      return a && b ? { dir: n.dir, ratio: Math.min(0.9, Math.max(0.1, Number(n.ratio) || 0.5)), a, b } : a || b;
    };
    tree = saved && prune(saved.tree);
    if (!tree) { tree = { kind: 'chat', id: '' }; }
    const prefs = saved && saved.prefs && typeof saved.prefs === 'object' ? saved.prefs : {};
    const all = leaves(tree);
    if (saved && Array.isArray(saved.tabs)) saved.tabs.forEach(l => { if (l && typeof l === 'object' && keep(l)) all.push(Object.assign({ kind: l.kind, id: l.id }, typeof l.role === 'string' ? { role: l.role } : {})); });
    const byKey = new Map(all.map(l => [key(l), l]));
    const ordered = saved && Array.isArray(saved.tabs) ? saved.tabs.map(l => l && byKey.get(key(l))).filter(Boolean) : [];
    tabs = [...new Set([...ordered.map(key), ...all.map(key)])];
    all.forEach(l => { const w = make(l); if (w.pane.restore && prefs[key(l)]) w.pane.restore(prefs[key(l)]); });
    focusKey = saved && wins.has(saved.focus) ? saved.focus : key(leaves(tree)[0]);
  }

  /* ---------- the Chats view ---------- */
  const view = {
    live: true,
    render: () => '<div class="ws-tabs"></div><div class="ws-root"></div>',
    mount(el, ctx) {
      root = el.querySelector('.ws-root'); tabsRoot = el.querySelector('.ws-tabs');
      if (!loaded) load();
      const page = ctx.page, focused = wins.get(focusKey);
      const turn = H.query.turn;
      const target = turnId.test(turn || '') ? conversationHash(page,turn) : '';
      const followTurn = target && target!==linkedTurn;
      if (page !== 'start' && !(focused && focused.leaf.id === page && !(followTurn && focused.leaf.kind==='sub'))) {
        const here = [...wins.values()].find(w => w.leaf.id === page && w.leaf.kind !== 'sub');
        const kind = kindOf(page);
        if (here) { const k = key(here.leaf); if (!leaves(tree).some(l => key(l) === k)) tree = swap(tree, focusKey, here.leaf); focusKey = k; save(); }
        else if (kind !== 'chat' || chatIds().has(page) || fresh.has(page)) open({ kind, id: page });
      }
      paint();
      if (selfNav) { selfNav = false; queueMicrotask(() => el.getAnimations().forEach(a => a.cancel())); }   /* focus moves are not page loads */
      navigateTo(focusKey);
      /* putting the caret back after a re-render is not Daniel choosing a window: it must not navigate again */
      restoring = true;
      try { if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); } finally { restoring = false; }
      lastFocus = null;
      if (pendingTabFocus) { const k = pendingTabFocus; pendingTabFocus = ''; queueMicrotask(() => [...(tabsRoot?.querySelectorAll('.ws-tab-item') || [])].find(n => n.dataset.key === k)?.querySelector('.ws-tab')?.focus({ preventScroll: true })); }
      const linked = wins.get(focusKey);
      if (followTurn && linked?.leaf.kind==='project' && linked.leaf.id===page) {
        linkedTurn = target;
        linked.pane.jumpToTurn(turn);
      } else if (!target) linkedTurn = '';
      /* the windows are the conversation surface: tuck the Helios panel away, bring it back when Daniel leaves Chats */
      if (!S.inChat) { S.inChat = true; if (H.panel.isOpen()) { S.chatHidPanel = true; H.panel.close({ instant: true }); } }
      return () => {
        const active = document.activeElement;
        logs().forEach(l => { if (l.isConnected) l._top = l.scrollTop; });
        if ([...wins.values()].some(w => w.el.contains(active))) lastFocus = active;
        root = null; tabsRoot = null;
        setTimeout(() => {
          if (H.current.section === 'chats') return;
          lastFocus = null; S.inChat = false;
          if (S.chatHidPanel && !H.panel.isOpen() && innerWidth >= 1100) H.panel.open();
          S.chatHidPanel = false;
        }, 0);
      };
    }
  };
  let lastFocus = null, restoring = false;

  H.workspace = {
    register(kind, factory, owns) { factories.set(kind, factory); if (owns) owners.push({ kind, owns }); },
    open, close, newTab, copyConversationLink, openConversationLink,
    closeActiveTab: () => closeTab(focusKey),
    canReopenTab: () => closedTabs.length > 0,
    reopenTab,
    canMoveActiveTab: direction => canMoveTab(focusKey,tabs.indexOf(focusKey)+direction),
    moveActiveTab: direction => moveTab(focusKey,tabs.indexOf(focusKey)+direction),
    stepTab(direction) {
      if (tabs.length > 1) focusTab(tabs[(tabs.indexOf(focusKey) + direction + tabs.length) % tabs.length]);
    },
    windows: () => leaves(tree).map(l => { const k = key(l), w = wins.get(k); return { key: k, leaf: w.leaf, pane: w.pane, focused: k === focusKey }; }),
    rekey,
    view
  };
  if (!H.live) return;
  H.on('navigate',()=>{ linkedTurn = ''; });
  H.addViews('chats', { start: view });
  H.on('data', ({ type }) => {
    if (type !== 'chats' || H.data.status('chats').status !== 'ready') return;
    const ids = chatIds();
    H.addViews('chats', Object.fromEntries([...ids].map(id => [id, view])));
    ids.forEach(id => fresh.delete(id));
    const gone = [...wins.keys()].filter(k => { const l = wins.get(k).leaf; return l.kind === 'chat' && seen.has(l.id) && !ids.has(l.id); });
    for (let i=closedTabs.length-1;i>=0;i--) {
      const {id} = closedTabs[i].leaf;
      if (seen.has(id) && !ids.has(id)) closedTabs.splice(i,1);
    }
    seen = ids;
    gone.forEach(close);
    wins.forEach(head);
  });
  /* the Chats list: ⌘-click opens beside, ⌥⌘-click below, right-click offers the same */
  H.on('start', () => {
    const tree = document.querySelector('#tree'), row = e => H.current.section === 'chats' && e.target.closest('.t-row[data-page]');
    tree.addEventListener('click', e => {
      if (e.target.closest('[data-add="ws-chat"]')) { e.preventDefault(); e.stopPropagation(); open({ kind: 'chat', id: '' }, e.metaKey || e.ctrlKey ? (e.altKey ? 'down' : 'right') : 'tab'); return; }
      const r = row(e);
      if (!r || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      open({ kind: kindOf(r.dataset.page), id: r.dataset.page }, e.altKey ? 'down' : 'right');
    }, true);
    tree.addEventListener('contextmenu', e => {
      const r = row(e);
      if (!r) return;
      e.preventDefault(); e.stopPropagation();
      const id = r.dataset.page, leaf = { kind: kindOf(id), id };
      H.popMenu(r, [{ label: 'Open to the right', run: () => open(leaf, 'right') }, { label: 'Open below', run: () => open(leaf, 'down') },
        { label: 'Open in this window', run: () => open(leaf, 'focus') }, { sep: true }, { label: 'Move to Trash', icon: 'trash', run: () => H.trashChat(id) }], it => it.run());
    }, true);
  });
})();
