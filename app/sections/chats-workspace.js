/* Chats workspace (live only): the Chats page as tiled windows. A binary split tree of leaves { kind, id, role? };
   each window hosts a pane from the factory registered for its kind. Panes keep their DOM and streams here,
   so re-renders and navigation re-attach them instead of rebuilding. #/chats/<id> names the focused window. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.addViews) return;
  const applyDiffPalette = enabled => document.documentElement.toggleAttribute('data-diff-colorblind',enabled);
  applyDiffPalette(H.prefs.flag('gitColorblindDiff'));
  H.on('prefs',({key,value})=>{
    if (key==='gitColorblindDiff') applyDiffPalette(value==='1');
  });
  const STORE = 'helios.workspace', MIN_W = 240, MIN_H = 180, GAP = 6;
  const TAB_DRAG_TYPE = 'application/x-helios-chat-tab';
  const SVG = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const SPLIT = { right: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>'), down: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 12h17"/>') };
  const HEAD_IC = {
    dotsV: '<svg class="ic ws-head-ic" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.5" r="1.7"/></svg>',
    review: '<svg class="ic ws-head-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
    panel: '<svg class="ic ws-head-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M15 4.5v15"/></svg>',
    expand: '<svg class="ic ws-head-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/></svg>',
    filesList: '<svg class="ic ws-head-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  };
  const MENU_IC = {
    pencil: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></span>',
    pin: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1Z"/></svg></span>',
    archive: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M12 12v5m0 0-2.5-2.5M12 17l2.5-2.5"/></svg></span>',
    split: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="6.5" height="16" rx="1.5"/><rect x="13" y="4" width="6.5" height="16" rx="1.5"/><path d="M18 14v4M16 16h4"/></svg></span>',
    copy: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="12" height="14" x="8" y="6" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h9"/></svg></span>',
    plugins: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.315 8.685a.98.98 0 0 1 .837-.276c.47.07.802.48.968.925a2.501 2.501 0 1 0 3.214-3.214c-.446-.166-.855-.497-.925-.968a.979.979 0 0 1 .276-.837l1.61-1.61a2.404 2.404 0 0 1 1.705-.707c.618 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/></svg></span>',
    reviewDiff: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="4" width="12" height="14" rx="2"/><path d="M4 8v10a2 2 0 0 0 2 2h10"/><path d="M13 8v4M11 10h4M11 15h4"/></svg></span>',
    file: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg></span>',
    terminal: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/></svg></span>',
    back: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></span>',
    git: '<span class="ws-menu-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="5.5" r="2.2"/><circle cx="6" cy="18.5" r="2.2"/><circle cx="18" cy="8.5" r="2.2"/><path d="M6 7.7v8.6M18 10.7c0 3.6-3.2 5.3-12 5.3"/></svg></span>',
  };
  const IDE_KEY = 'helios.preferredIde';
  const IDE_LIST = [
    { id: 'antigravity', label: 'Antigravity', scheme: 'antigravity://file' },
    { id: 'cursor', label: 'Cursor', scheme: 'cursor://file' },
    { id: 'vscode', label: 'VS Code', scheme: 'vscode://file' },
  ];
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
  const promptLimit = 8000;
  const promptHash = (page,text) => '#/chats/'+page+'?'+new URLSearchParams({prompt:text});
  const hashParts = hash => {
    const at = hash.indexOf('?');
    return at<0 ? [hash,undefined] : [hash.slice(0,at),hash.slice(at+1)];
  };
  const isPromptPage = page => page==='start' || conversationId.test(page);
  const cleanPrompt = text => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu,'');
  const readPrompt = (page,params) => {
    if (!isPromptPage(page) || params.size!==1 || !params.has('prompt')) return null;
    const text = params.get('prompt');
    if (text.length>promptLimit) return null;
    const clean = cleanPrompt(text);
    return clean.trim() ? {text:clean, cleaned:clean!==text} : null;
  };
  let linkedTurn = '';

  function copyPromptLink(w = wins.get(focusKey)) {
    const p = w?.pane, saved = p?.save?.();
    if (!saved?.draft?.trim() || !p.appendDraft) return H.toast('Write a draft first');
    if (p.level() !== 'cloud' || saved.localOnly || /^Local /.test(saved.model || '')) return H.toast('Local-only drafts stay in Helios');
    if (saved.draft.length>promptLimit) return H.toast('Prompt links can hold up to 8,000 characters');
    const url = new URL(location.href);
    url.search = '';
    const id = w.leaf.kind==='sub' ? '' : w.leaf.id;
    url.hash = promptHash(conversationId.test(id) ? id : 'start',saved.draft);
    copyText(url.href,'Copied prompt link');
  }

  function openPrompt(page,prompt) {
    if (!prompt) return H.toast('Invalid prompt link');
    if (page==='start') {
      newTab();
      wins.get(focusKey)?.pane.appendDraft(prompt.text);
      if (prompt.cleaned) H.toast('Invisible characters were removed from the prompt');
      return;
    }
    const chat = H.data.list('chats').find(item=>item.id===page);
    if (!chat || !open({kind:chat.type==='harness'?'project':'chat',id:page},'tab')) return H.toast('This conversation is unavailable in Helios.');
    const pane = wins.get(focusKey)?.pane;
    if (!pane?.appendDraft) return H.toast('This conversation cannot accept a draft.');
    const add = () => {
      const existing = pane.save?.()?.draft || '';
      pane.appendDraft((existing ? '\n\n' : '')+prompt.text);
      if (prompt.cleaned) H.toast('Invisible characters were removed from the prompt');
    };
    const saved = pane.save?.();
    if (!saved?.draft && !saved?.excerpts?.length && !saved?.imageKey && !saved?.note) { add(); return; }
    H.openDialog({title:'Add linked prompt to draft?',submit:'Add to draft',
      fields:'<label class="field">Linked prompt<textarea class="input" readonly>'+H.h.esc(prompt.text)+'</textarea></label>',
      onSubmit(form,dialog) { dialog.addEventListener('close',add,{once:true}); return true; }});
  }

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
        const [hash,query] = hashParts(url.hash);
        const id = hash.startsWith('#/chats/') && hash.slice('#/chats/'.length);
        const params = new URLSearchParams(query);
        if (params.has('prompt')) {
          if (!readPrompt(id,params)) return 'Paste a valid Helios prompt link.';
          dialog.addEventListener('close',()=>{ location.hash = url.hash; },{once:true});
          return true;
        }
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

  /* ---------- window actions: ⋮ menu, Open IDE, Review, Right side panel ---------- */
  async function copyText(text, okMsg) {
    if (!text) { H.toast('Nothing to copy yet'); return; }
    try { await navigator.clipboard.writeText(text); H.toast(okMsg); }
    catch { H.toast('Could not copy to clipboard'); }
  }
  function launchIde(w, ide) {
    const folder = w.pane.getFolder?.() || '';
    if (!folder) {
      if (w.pane.pickFolder) { w.pane.pickFolder(); H.toast('Choose a folder first, then click Open IDE'); }
      else H.toast('Choose a folder first to open in an IDE');
      return;
    }
    try { localStorage.setItem(IDE_KEY, ide.id); } catch {}
    if (w.leaf.kind === 'project' && window.heliosDesktop?.openProject && w.pane.openIde) {
      w.pane.openIde(ide.id);
      return;
    }
    if (ide.scheme) {
      const a = document.createElement('a');
      a.href = ide.scheme + encodeURI(folder);
      a.click();
      H.toast(`Opening ${folder.split('/').filter(Boolean).pop() || folder} in ${ide.label}…`);
      return;
    }
    copyText(folder, `Copied folder path (${ide.label})`);
  }
  function openIdeMenu(anchor, w) {
    const folder = w.pane.getFolder?.() || '';
    let pref = 'antigravity';
    try { pref = localStorage.getItem(IDE_KEY) || 'antigravity'; } catch {}
    const ordered = [...IDE_LIST].sort((a, b) => (a.id === pref ? -1 : b.id === pref ? 1 : 0));
    const items = [
      { head: folder ? (folder.split('/').filter(Boolean).pop() || folder) : 'Open in IDE' },
      ...ordered.map(ide => ({
        label: `Open in ${ide.label}`,
        checked: ide.id === pref,
        run: () => launchIde(w, ide),
      })),
      { sep: true },
      { label: 'Open in Terminal', icon: 'terminal', run: () => launchIde(w, { id: 'terminal', label: 'Terminal' }) },
      { label: 'Open in Finder', icon: 'folder', run: () => launchIde(w, { id: 'finder', label: 'Finder' }) },
      ...(!folder && w.pane.pickFolder ? [{ sep: true }, { label: 'Choose folder…', icon: 'folder', run: () => w.pane.pickFolder() }] : []),
    ];
    H.popMenu(anchor, items, it => it.run?.(), { cls: 'ws-win-menu', label: 'Open IDE' });
  }
  function openSidePanelTab(w, tab, source) {
    w.sideTab = tab;
    w.fileSource = source;
    if (w.sidePanel.hidden) toggleSidePanel(w, true);
    else renderSidePanel(w);
  }
  function parseUnifiedDiff(patch) {
    if (!patch || typeof patch !== 'string') return { rows: [], add: 0, del: 0 };
    const rows = [];
    let oldLine = 0, newLine = 0, prevEnd = 0, add = 0, del = 0, inHunk = false;
    for (const line of patch.split('\n')) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (m) {
        const nextNew = Number(m[2]);
        if (inHunk) rows.push(nextNew > prevEnd + 1 ? {gap:nextNew - prevEnd - 1} : {boundary:true});
        oldLine = Number(m[1]);
        newLine = nextNew;
        prevEnd = nextNew - 1;
        inHunk = true;
        continue;
      }
      if (!inHunk || line.startsWith('\\')) continue;
      if (line.startsWith('+')) {
        add++;
        rows.push({ kind: 'add', ln: newLine, text: line.slice(1) });
        prevEnd = newLine;
        newLine++;
      } else if (line.startsWith('-')) {
        del++;
        rows.push({ kind: 'del', ln: oldLine, text: line.slice(1) });
        oldLine++;
      } else if (line.startsWith(' ')) {
        rows.push({ kind: 'ctx', ln: newLine, oldLn:oldLine, text: line.slice(1) });
        prevEnd = newLine;
        oldLine++;
        newLine++;
      }
    }
    return { rows, add, del };
  }
  function fileBadge(path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    if (ext === 'js' || ext === 'mjs' || ext === 'cjs') return { cls: 'ws-ft-js', txt: 'JS' };
    if (ext === 'ts' || ext === 'tsx' || ext === 'mts') return { cls: 'ws-ft-ts', txt: 'TS' };
    if (ext === 'css') return { cls: 'ws-ft-css', txt: '{}' };
    if (ext === 'html' || ext === 'svg') return { cls: 'ws-ft-html', txt: '</>' };
    if (ext === 'json' || ext === 'webmanifest') return { cls: 'ws-ft-json', txt: '{}' };
    if (ext === 'md') return { cls: 'ws-ft-md', txt: 'MD' };
    return { cls: 'ws-ft-doc', txt: '·' };
  }
  function splitPath(p) {
    const i = p.lastIndexOf('/');
    return i < 0 ? { name: p, dir: '' } : { name: p.slice(i + 1), dir: p.slice(0, i) };
  }
  function openOverviewMenu(w, anchor) {
    const p = w.pane, esc = H.h.esc;
    const subs = p.getSubs?.() || [];
    const jobs = H.data.list('jobs') || [];
    const opener = (fn, label) => setTimeout(() => H.popMenu(anchor, fn(), it => it.run?.(), { cls: 'ws-win-menu', label }), 0);
    const pluginItems = () => {
      const tools = (H.data.list('tools') || []).slice(0, 8);
      return [
        { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openOverviewMenu(w, anchor), 0) },
        { sep: true },
        ...tools.map(t => ({
          label: t.name,
          sub: t.kind || 'Plugin',
          run: () => H.navigate('plugins', t.kind === 'MCP' ? 'mcp' : t.kind === 'Skill' ? 'skills' : 'overview'),
        })),
        ...(!tools.length ? [{ label: 'No plugins loaded yet', disabled: true }] : [{ sep: true }]),
        { label: 'Open Plugins hub…', run: () => H.navigate('plugins', 'overview') },
        { label: 'Manage MCP servers…', run: () => H.navigate('plugins', 'mcp') },
        { label: 'Manage Skills…', run: () => H.navigate('plugins', 'skills') },
      ];
    };
    const subItems = () => [
      { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openOverviewMenu(w, anchor), 0) },
      { sep: true },
      ...subs.map(role => ({ label: role, run: () => p.openSub?.(role) })),
      ...(!subs.length ? [{ label: 'No active subagents in this session', disabled: true }] : [{ sep: true }]),
      { label: 'Open Agents overview…', run: () => H.navigate('agents', 'city') },
    ];
    const taskItems = () => [
      { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openOverviewMenu(w, anchor), 0) },
      { sep: true },
      ...jobs.slice(0, 10).map(j => ({
        label: j.agent || j.title || j.id || 'Task',
        sub: j.state || j.outcome || '',
        run: () => H.navigate('command', 'jobs'),
      })),
      ...(!jobs.length ? [{ label: 'No background tasks recorded', disabled: true }] : [{ sep: true }]),
      { label: 'Open Background Tasks…', run: () => H.navigate('command', 'jobs') },
    ];
    const items = [
      { head: 'Overview' },
      { label: 'Review', logo: MENU_IC.reviewDiff, note: w.diffStats ? `+${w.diffStats.add} -${w.diffStats.del}` : '', run: () => openSidePanelTab(w, 'review') },
      { label: 'Git graph', logo: MENU_IC.git, run: () => openSidePanelTab(w, 'graph') },
      { label: 'Files', logo: MENU_IC.file, run: () => openSidePanelTab(w, 'files') },
      { label: 'Terminal', logo: MENU_IC.terminal, run: () => { if (p.toggleTerminal) p.toggleTerminal(); else launchIde(w, { id: 'terminal', label: 'Terminal' }); } },
      { label: 'Plugins', logo: MENU_IC.plugins, more: true, run: () => opener(pluginItems, 'Plugins') },
      { sep: true },
      { label: 'Subagents', badge: String(subs.length), run: () => opener(subItems, 'Subagents') },
      { sep: true },
      { label: 'Background Tasks', badge: String(jobs.length), run: () => opener(taskItems, 'Background Tasks') },
    ];
    H.popMenu(anchor, items, it => it.run?.(), { cls: 'ws-win-menu ws-overview-menu', label: 'Overview' });
    const menuEl = document.querySelector('.menu.ws-overview-menu');
    if (!menuEl) return;
    const headEl = menuEl.querySelector('.cm-sub');
    if (headEl) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ws-ov-more';
      moreBtn.setAttribute('aria-label', 'More actions');
      moreBtn.innerHTML = HEAD_IC.dotsV;
      moreBtn.onclick = e => { e.stopPropagation(); H.popMenu && anchor && openActionsMenu(w, anchor); };
      headEl.appendChild(moreBtn);
    }
    const reviewItem = menuEl.querySelector('[data-i="1"]');
    const paintReviewNote = stats => {
      if (!reviewItem || !stats) return;
      let reviewNote = reviewItem.querySelector('.mi-note');
      if (!reviewNote) {
        reviewNote = document.createElement('span');
        reviewNote.className = 'mi-note';
        (reviewItem.querySelector('.mi-text') || reviewItem).appendChild(reviewNote);
      }
      reviewNote.innerHTML = `<span class="ws-diff-add">+${stats.add}</span> <span class="ws-diff-del">-${stats.del}</span>`;
    };
    if (w.diffStats) paintReviewNote(w.diffStats);
    else if (w.leaf.kind === 'project' && p.getGitStatus) {
      p.getGitStatus().then(async st => {
        if (!st?.files?.length) return;
        let add = 0, del = 0;
        await Promise.all(st.files.slice(0, 10).map(async f => {
          const kind = f.staged === '?' ? 'untracked' : f.working !== ' ' ? 'working' : 'staged';
          const res = await p.getGitPatch?.(f.path, kind, H.prefs.flag('gitIgnoreWhitespace'));
          const parsed = parseUnifiedDiff(res?.patch);
          add += parsed.add; del += parsed.del;
        }));
        w.diffStats = { add, del };
        if (menuEl.isConnected) paintReviewNote(w.diffStats);
      });
    }
  }
  function openActionsMenu(w, anchor) {
    const k = key(w.leaf), p = w.pane, esc = H.h.esc;
    const opener = (fn, label) => setTimeout(() => H.popMenu(anchor, fn(), it => it.run?.(), { cls: 'ws-win-menu', label }), 0);
    const splitItems = () => [
      { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openActionsMenu(w, anchor), 0) },
      { sep: true },
      { label: 'Split right', sub: 'Open side-by-side pane', run: () => { focus(k); split('right'); } },
      { label: 'Split down', sub: 'Stack pane below', run: () => { focus(k); split('down'); } },
      { label: 'New chat to the right', run: () => open(newDraftLeaf(), 'right') },
      ...(p.continueInWorktree ? [{ sep: true }, { label: 'Continue in new worktree…', disabled: p.canContinueInWorktree && !p.canContinueInWorktree(), run: () => p.continueInWorktree() }] : []),
      ...(p.startSideChat ? [{ label: 'Start a side chat…', run: () => p.startSideChat() }] : []),
      ...(p.branchChat ? [{ sep: true }, { label: 'Branch to new chat', run: () => p.branchChat() }] : []),
    ];
    const copyItems = () => {
      const folder = p.getFolder?.(), branch = p.getBranch?.();
      return [
        { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openActionsMenu(w, anchor), 0) },
        { sep: true },
        { label: 'Copy prompt link', disabled: !p.appendDraft, run: () => copyPromptLink(w) },
        { label: 'Copy conversation (Markdown)', disabled: !p.copyTranscript, run: () => p.copyTranscript?.() },
        { label: 'Copy link', disabled: !p.copyConversationLink, run: () => p.copyConversationLink?.() },
        ...(w.leaf.id ? [{ label: 'Copy session ID', sub: w.leaf.id.slice(0, 18) + '…', run: () => copyText(w.leaf.id, 'Copied session ID') }] : []),
        ...(folder ? [{ label: 'Copy folder path', sub: folder.split('/').filter(Boolean).pop() || folder, run: () => copyText(folder, 'Copied folder path') }] : []),
        ...(branch ? [{ label: 'Copy branch name', sub: branch, run: () => copyText(branch, 'Copied branch name') }] : []),
      ];
    };
    const pluginItems = () => {
      const tools = (H.data.list('tools') || []).slice(0, 8);
      return [
        { label: 'Back', logo: MENU_IC.back, run: () => setTimeout(() => openActionsMenu(w, anchor), 0) },
        { sep: true },
        ...tools.map(t => ({
          label: t.name,
          sub: t.kind || 'Plugin',
          run: () => H.navigate('plugins', t.kind === 'MCP' ? 'mcp' : t.kind === 'Skill' ? 'skills' : 'overview'),
        })),
        ...(!tools.length ? [{ label: 'No plugins loaded yet', disabled: true }] : [{ sep: true }]),
        { label: 'Open Plugins hub…', run: () => H.navigate('plugins', 'overview') },
        { label: 'Manage MCP servers…', run: () => H.navigate('plugins', 'mcp') },
        { label: 'Manage Skills…', run: () => H.navigate('plugins', 'skills') },
      ];
    };
    const canRename = p.canRename ? p.canRename() : !!p.rename;
    const canPin = p.canPin ? p.canPin() : !!p.togglePin;
    const canArchive = p.canArchive ? p.canArchive() : !!p.toggleArchive;
    const pinned = !!p.isPinned?.(), archived = !!p.isArchived?.();
    const extra = p.extraMenu ? p.extraMenu() : [];
    const items = [
      { label: 'Rename', logo: MENU_IC.pencil, disabled: !canRename, run: () => p.rename?.() },
      { label: pinned ? 'Unpin' : 'Pin', logo: MENU_IC.pin, disabled: !canPin, run: () => p.togglePin?.() },
      { label: archived ? 'Restore' : 'Archive', logo: MENU_IC.archive, disabled: !canArchive, run: () => p.toggleArchive?.() },
      { sep: true },
      { label: 'Split', logo: MENU_IC.split, more: true, run: () => opener(splitItems, 'Split') },
      { sep: true },
      { label: 'Copy', logo: MENU_IC.copy, more: true, run: () => opener(copyItems, 'Copy') },
      { sep: true },
      { label: 'Plugins', logo: MENU_IC.plugins, more: true, run: () => opener(pluginItems, 'Plugins') },
      ...(extra.length ? [{ sep: true }, ...extra] : []),
    ];
    H.popMenu(anchor, items, it => it.run?.(), { cls: 'ws-win-menu', label: 'Session actions' });
  }
  async function renderSidePanel(w) {
    const panel = w.sidePanel;
    if (!panel || panel.hidden) return;
    w.clearReviewFind?.();
    w.clearReviewFind = undefined;
    const esc = H.h.esc, p = w.pane, isProj = w.leaf.kind === 'project';
    const tab = w.sideTab || 'review';
    w.sideTab = tab;
    const tabs = isProj
      ? [['review', 'Review'], ['graph', 'Graph'], ['files', 'Files'], ['details', 'Details']]
      : [['review', 'Review'], ['graph', 'Graph'], ['files', 'Files'], ['plugins', 'Plugins']];
    panel.innerHTML = `<div class="ws-sp-resizer" aria-hidden="true" title="Drag to resize"></div>` +
      `<div class="ws-sp-head">` +
      `<div class="ws-sp-tabs" role="group" aria-label="Side panel view">${tabs.map(([id, label]) => `<button type="button" class="ws-sp-tab${tab === id ? ' active' : ''}" data-sp-tab="${id}" aria-pressed="${tab === id}">${id === 'review' ? MENU_IC.reviewDiff : id === 'graph' ? MENU_IC.git : ''}<span>${label}</span></button>`).join('')}` +
      `<button type="button" class="btn btn-icon ws-sp-plus" aria-label="Quick open or add context" title="Open project files">${H.icon('plus')}</button></div>` +
      `<div class="ws-sp-head-actions"><button type="button" class="btn btn-icon ws-sp-expand" aria-label="Full width" aria-pressed="${panel.classList.contains('ws-sp-expanded')}" title="Full width">${HEAD_IC.expand}</button>` +
      `<button type="button" class="btn btn-icon ws-sp-close" aria-label="Close side panel" title="Close panel">${HEAD_IC.panel}</button></div></div>` +
      `<div class="ws-sp-body"><p class="faint">Loading…</p></div>`;
    panel.querySelector('.ws-sp-close').onclick = () => toggleSidePanel(w, false);
    const expandBtn = panel.querySelector('.ws-sp-expand');
    expandBtn.onclick = () => {
      const ex = panel.classList.toggle('ws-sp-expanded');
      expandBtn.setAttribute('aria-pressed', String(ex));
    };
    panel.querySelector('.ws-sp-plus').onclick = () => {
      if (p.openFiles) p.openFiles();
      else if (p.pickFolder) p.pickFolder();
    };
    const resizer = panel.querySelector('.ws-sp-resizer');
    resizer.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      resizer.setPointerCapture(ev.pointerId);
      const startX = ev.clientX, startW = panel.getBoundingClientRect().width;
      const move = e => {
        const nextW = Math.max(300, Math.min(w.el.getBoundingClientRect().width - 180, startW + (startX - e.clientX)));
        panel.style.width = nextW + 'px';
      };
      const up = () => { resizer.removeEventListener('pointermove', move); resizer.removeEventListener('pointerup', up); resizer.removeEventListener('pointercancel', up); };
      resizer.addEventListener('pointermove', move);
      resizer.addEventListener('pointerup', up);
      resizer.addEventListener('pointercancel', up);
    });
    panel.querySelectorAll('[data-sp-tab]').forEach(btn => {
      btn.onclick = () => {
        const next = btn.dataset.spTab;
        if (next===w.sideTab) return;
        openSidePanelTab(w,next);
        panel.querySelector(`[data-sp-tab="${next}"]`)?.focus();
      };
    });
    const body = panel.querySelector('.ws-sp-body');

    if (tab === 'review') {
      if (!isProj || !p.getGitStatus) {
        const info = p.getSummaryData?.() || { title: p.title(), count: 0 };
        body.innerHTML = `<div class="ws-rv-empty">` +
          `<div class="ws-summary-card">` +
          `<div class="ws-summary-row"><strong>Title</strong><span>${esc(info.title || p.title())}</span></div>` +
          `<div class="ws-summary-row"><strong>Messages</strong><span>${info.count || 0}</span></div>` +
          (info.model ? `<div class="ws-summary-row"><strong>Model</strong><span>${esc(info.model)}</span></div>` : '') +
          (info.permMode ? `<div class="ws-summary-row"><strong>Permissions</strong><span>${esc(info.permMode)}</span></div>` : '') +
          (info.folderPath ? `<div class="ws-summary-row"><strong>Folder</strong><span>${esc(info.folderPath)}</span></div>` : '') +
          (info.branchName ? `<div class="ws-summary-row"><strong>Branch</strong><span>${esc(info.branchName)}</span></div>` : '') +
          `</div>` +
          `<p class="faint">${info.folderPath ? 'Open a project session in this folder to review interactive Git diffs.' : 'Choose a folder in the chat composer or switch to a project session to review Git diffs.'}</p>` +
          `<div class="ws-sp-actions">` +
          (p.copyTranscript ? `<button class="btn sm" type="button" data-rv-act="copy">Copy Markdown</button>` : '') +
          (p.saveNote ? `<button class="btn sm" type="button" data-rv-act="note">Save as note</button>` : '') +
          (p.pickFolder && !info.folderPath ? `<button class="btn sm" type="button" data-rv-act="folder">Select folder…</button>` : '') +
          `</div></div>`;
        body.querySelector('[data-rv-act="copy"]')?.addEventListener('click', () => p.copyTranscript?.());
        body.querySelector('[data-rv-act="note"]')?.addEventListener('click', () => p.saveNote?.());
        body.querySelector('[data-rv-act="folder"]')?.addEventListener('click', () => p.pickFolder?.());
        return;
      }

      const repositories = p.getReviewRepositories?.() || [];
      const names = repositories.map(path=>splitPath(path).name);
      const repository = repositories.includes(w.reviewRepository) ? w.reviewRepository : undefined;
      if (!repository && w.reviewRepository) {
        w.reviewRepository = undefined;
        w.reviewScope = 'uncommitted';
        w.reviewCommit = undefined;
        w.reviewTurn = undefined;
      }
      const scope = w.reviewScope || 'uncommitted';
      const branchComparison = scope.startsWith('refs/');
      const commitReview = scope==='commits';
      const turnReview = scope==='turns';
      const revisionReview = branchComparison || commitReview;
      const canStage = !revisionReview && !turnReview && !repository && !!p.stageGitFile;
      const branchLabel = ref => ref.replace(/^refs\/(heads|remotes)\//,'');
      const scopeLabel = branchComparison ? 'Branch changes' : commitReview ? 'Commits' : turnReview ? 'Turn changes' : scope==='staged' ? 'Staged' : scope==='working' ? 'Working' : 'Uncommitted';
      let showFiles = w.reviewFilesOpen !== false;
      let view = w.reviewView;
      if (view?.scope!==scope || view.repository!==repository) {
        view = w.reviewView = {scope,repository,expansionOverrides:new Map(),filter:'',filterOpen:false};
      }
      const {expansionOverrides} = view;
      let collapseByDefault = H._wsp.diffFileDefault()==='collapsed';
      body.classList.add('ws-rv-root');
      body.innerHTML = `<div class="ws-rv-bar">` +
        `<ui-button><button type="button" class="ws-rv-scope" aria-haspopup="menu" aria-label="Diff source" aria-description="${scopeLabel}"><span>${scopeLabel}</span><span aria-hidden="true">▾</span></button></ui-button>` +
        `<span class="ws-rv-totals"></span>` +
        `<span class="ws-rv-spacer"></span>` +
        (canStage ? `<div class="ws-rv-commit-group"><button type="button" class="ws-rv-commit">Commit</button><button type="button" class="ws-rv-commit-caret" aria-label="Commit options" aria-haspopup="menu" title="Commit staged changes">▾</button></div>` : '') +
        `<button type="button" class="btn btn-icon ws-rv-more" aria-label="Review actions" aria-haspopup="menu">${HEAD_IC.dotsV}</button>` +
        `<ui-button><button type="button" class="btn btn-icon ws-rv-search-btn" aria-label="Find in diff" title="Find in diff">${H.icon('search')}</button></ui-button>` +
        `<button type="button" class="btn btn-icon ws-rv-tree-btn" aria-label="Toggle changed files list" aria-pressed="${showFiles}">${HEAD_IC.filesList}</button>` +
        `</div>` +
        (repositories.length ? `<div class="ws-rv-repository"><ui-select class="ws-file-checkout" default-value="${esc(repository || 'primary')}">
          <ui-select-trigger><button class="input" type="button" aria-label="Review repository"><ui-select-value></ui-select-value></button></ui-select-trigger>
          <ui-select-content><ui-select-item value="primary">Main repository</ui-select-item>
          ${repositories.map((path,i)=>`<ui-select-item value="${esc(path)}" title="${esc(path)}">${esc(names.indexOf(names[i])===names.lastIndexOf(names[i]) ? names[i] : path)}</ui-select-item>`).join('')}
          </ui-select-content></ui-select></div>` : '') +
        (branchComparison ? `<p class="ws-rv-comparison" role="status">Changes against ${esc(branchLabel(scope))}</p>` : '') +
        (commitReview || turnReview ? '<div class="ws-rv-repository" data-review-history hidden></div>' : '') +
        `<div class="ws-rv-filter" hidden><input type="search" class="input ws-sp-search" placeholder="Filter changed files…" aria-label="Filter changed files"></div>` +
        `<div class="ws-rv-main"><div class="ws-rv-diffs"><p class="faint" style="padding:12px">Loading changes…</p></div>` +
        `<aside class="ws-rv-files"${showFiles ? '' : ' hidden'}></aside></div>`;

      const scopeBtn = body.querySelector('.ws-rv-scope');
      body.querySelector('.ws-rv-repository ui-select')?.addEventListener('valuechange',event=>{
        const next = event.detail.value==='primary' ? undefined : event.detail.value;
        if (next===repository || next!==undefined && !repositories.includes(next)) return;
        w.reviewRepository = next;
        if (!turnReview) w.reviewScope = 'uncommitted';
        w.reviewCommit = undefined;
        queueMicrotask(()=>{
          if (!body.isConnected || panel.hidden) return;
          renderSidePanel(w);
          panel.querySelector('.ws-rv-repository button')?.focus();
        });
      });
      const totalsEl = body.querySelector('.ws-rv-totals');
      const filterWrap = body.querySelector('.ws-rv-filter');
      const filterInput = filterWrap.querySelector('input');
      filterWrap.hidden = !view.filterOpen;
      filterInput.value = view.filter;
      const diffsEl = body.querySelector('.ws-rv-diffs');
      const filesEl = body.querySelector('.ws-rv-files');
      const patchCache = new Map();
      const isOpen = () => body.isConnected && !panel.hidden;
      const find = H._wsp.diffFind(body,diffsEl,undefined,{
        trigger:body.querySelector('.ws-rv-search-btn'),
        anchor:body.querySelector('.ws-rv-main'),
        isOpen,
        locate:turnReview ? undefined : (patch,hit)=>{
          let offset = 0;
          for (const line of patch.querySelectorAll('.ws-dl-txt')) {
            const end = offset + line.textContent.length;
            if (hit.start >= offset && hit.end <= end) {
              const range = document.createRange();
              range.setStart(line.firstChild,hit.start-offset);
              range.setEnd(line.firstChild,hit.end-offset);
              return range;
            }
            offset = end + 1;
          }
        }
      });
      let ignoreWhitespace = H.prefs.flag('gitIgnoreWhitespace');
      let splitDiff = H.prefs.flag('gitSplitDiff');
      const offDiffPrefs = H.on('prefs',({key,value}) => {
        if (!isOpen() || !['gitIgnoreWhitespace','gitSplitDiff','gitFileExpansion'].includes(key)) return;
        if (key==='gitIgnoreWhitespace') ignoreWhitespace = value==='1';
        else if (key==='gitSplitDiff') splitDiff = value==='1';
        else { collapseByDefault = value==='collapsed'; expansionOverrides.clear(); }
        patchCache.clear();
        loadCardsAndSidebar();
      });
      const offTurnChanges = turnReview ? p.onReviewTurnChanges?.(scheduleTurnRefresh) : undefined;
      w.clearReviewFind = () => { offTurnChanges?.(); offDiffPrefs(); find.dispose(); };
      const historyPicker = body.querySelector('[data-review-history]');
      let allFiles = [], bases = [], revision, activeFile = '';

      const kindFor = f => {
        if (revisionReview || turnReview) return 'revision';
        if (scope === 'staged') return f.staged !== ' ' && f.staged !== '?' ? 'staged' : '';
        if (scope === 'working') return f.staged === '?' ? 'untracked' : f.working !== ' ' ? 'working' : '';
        return f.staged === '?' ? 'untracked' : f.staged !== ' ' && f.working === ' ' ? 'staged' : f.working !== ' ' ? 'working' : 'staged';
      };
      const statusChar = f => revisionReview || turnReview ? f.status : f.staged === '?' ? '?' : (f.working !== ' ' ? f.working : f.staged) || 'M';
      const canOpen = f => !revisionReview && p.openWorkingFile && (turnReview ? !!f.filePath && f.status!=='D' : f.working !== 'D' && f.staged !== 'D');
      const openRevisionFile = (path,line,selection) => H._wsp.openHistoricalFile(path,line,
        ()=>p.getGitRevision({...selection,path,snapshot:'1'},repository));
      const stageInfo = f => f.staged === '?' ? { label: 'Untracked', act: 'stage', nextLabel: 'Stage' }
        : f.staged !== ' ' && f.working === ' ' ? { label: 'Staged', act: 'unstage', nextLabel: 'Unstage' }
        : f.staged !== ' ' ? { label: 'Partial', act: 'stage', nextLabel: 'Stage all' }
        : { label: 'Working', act: 'stage', nextLabel: 'Stage' };

      const updateTotals = () => {
        let add = 0, del = 0;
        for (const v of patchCache.values()) { add += v.add || 0; del += v.del || 0; }
        if (!revisionReview && !turnReview && !repository) w.diffStats = { add, del };
        totalsEl.innerHTML = `<span class="ws-diff-add">+${add}</span> <span class="ws-diff-del">-${del}</span>`;
      };

      const renderPatchBody = (cardBody, res, parsed, f, kind, filtered, selection) => {
        if (!res) { cardBody.innerHTML = '<p class="faint ws-rv-msg">Diff unavailable.</p>'; return; }
        if (res.error) {
          const message = document.createElement('p');
          message.className = 'faint ws-rv-msg';
          message.textContent = res.error;
          cardBody.replaceChildren(message);
          return;
        }
        if (res.omitted) { cardBody.innerHTML = '<p class="faint ws-rv-msg">Binary or oversized file omitted. Open full Git review to inspect.</p>'; return; }
        patchCache.set(f.path + ':' + kind, { add: parsed.add, del: parsed.del });
        const statsEl = cardBody.parentElement.querySelector('.ws-rv-card-stats');
        if (statsEl) statsEl.innerHTML = `<span class="ws-diff-add">+${parsed.add}</span> <span class="ws-diff-del">-${parsed.del}</span>`;
        updateTotals();
        if (!parsed.rows.length) {
          const message = document.createElement('p');
          message.className = 'faint ws-rv-msg';
          message.textContent = filtered && res.patch==='' ? 'No changes after ignoring whitespace' : 'No textual diff lines.';
          cardBody.replaceChildren(message);
          return;
        }
        const wrap = document.createElement('div');
        wrap.className = 'ws-rv-lines' + (splitDiff ? ' ws-split-diff' : '');
        const positions = splitDiff && H._wsp.splitDiffRows(parsed.rows.map(row=>row.kind || (row.gap ? 'meta' : 'boundary')));
        for (const [i,row] of parsed.rows.entries()) {
          if (row.boundary) continue;
          if (row.gap) {
            const gap = document.createElement('div');
            gap.className = 'ws-dl-gap';
            gap.innerHTML = `<span>+${row.gap} more lines</span>`;
            if (positions) { gap.classList.add('ws-split-wide'); gap.style.gridRow = positions[i]; }
            wrap.append(gap);
            continue;
          }
          const lineEl = document.createElement('div');
          lineEl.className = 'ws-dl' + (row.kind === 'add' ? ' ws-dl-add' : row.kind === 'del' ? ' ws-dl-del' : '');
          lineEl.innerHTML = `<span class="ws-dl-num">${row.ln}</span><span class="ws-dl-txt">${esc(row.text)}</span>`;
          if (positions) {
            lineEl.classList.add(row.kind==='del' ? 'ws-split-before' : 'ws-split-after');
            lineEl.style.gridRow = positions[i];
            if (row.kind==='ctx') {
              const duplicate = document.createElement('div');
              duplicate.className = 'ws-dl ws-split-before ws-split-context';
              duplicate.setAttribute('aria-hidden','true');
              duplicate.dataset.diffText = row.text;
              duplicate.style.gridRow = positions[i];
              duplicate.innerHTML = `<span class="ws-dl-num">${row.oldLn}</span>`;
              wrap.append(duplicate);
            }
          }
          const opensSnapshot = selection && row.kind===(f.status==='D' ? 'del' : 'add');
          if (opensSnapshot || canOpen(f) && row.kind==='add' && (kind!=='staged' || f.working===' ')) {
            const control = document.createElement('ui-button');
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = row.ln;
            button.setAttribute('aria-label',`Open ${opensSnapshot ? 'revision of ' : ''}${f.path} at line ${row.ln}`);
            if (opensSnapshot) button.setAttribute('aria-haspopup','dialog');
            button.title = opensSnapshot ? 'Open file at revision' : `Open working copy at line ${row.ln}`;
            button.onclick = () => opensSnapshot ? openRevisionFile(f.path,row.ln,selection) : p.openWorkingFile({file:f.path,line:row.ln,repository});
            control.append(button);
            lineEl.firstElementChild.replaceChildren(control);
          }
          wrap.append(lineEl);
        }
        cardBody.replaceChildren(wrap);
      };

      const loadCardsAndSidebar = async () => {
        const q = filterInput.value.trim().toLowerCase();
        const filtered = allFiles.filter(f => {
          if (!kindFor(f)) return false;
          return !q || f.path.toLowerCase().includes(q);
        });
        find.reset();
        diffsEl.replaceChildren();
        filesEl.replaceChildren();
        if (!filtered.length) {
          const empty = turnReview ? 'No recorded changes for this turn in this repository.'
            : branchComparison ? 'No branch changes.' : commitReview ? revision ? 'No files changed in this commit.' : 'No recent commits.' : 'No uncommitted changes.';
          diffsEl.innerHTML = `<p class="faint" style="padding:14px">${allFiles.length ? 'No matching files in this scope.' : empty}</p>`;
          filesEl.innerHTML = '<p class="faint" style="padding:10px">No files</p>';
          updateTotals();
          find.finish(false,allFiles.some(kindFor));
          return;
        }
        filtered.forEach((f, idx) => {
          const kind = kindFor(f), badge = fileBadge(f.path), { name, dir } = splitPath(f.path), st = statusChar(f), si = stageInfo(f);
          const fileKey = f.key || f.path;
          const isCollapsed = expansionOverrides.get(fileKey) ?? collapseByDefault;
          /* Card */
          const card = document.createElement('section');
          card.className = 'ws-rv-card' + (isCollapsed ? ' collapsed' : '');
          const head = document.createElement('header');
          head.className = 'ws-rv-card-head';
          head.innerHTML = `<span class="ws-ft ${badge.cls}">${esc(badge.txt)}</span>` +
            `<span class="ws-rv-fname">${esc(name)}</span>` +
            (dir ? `<span class="ws-rv-fdir">${esc(dir)}</span>` : '') +
            (turnReview ? `<span class="ws-rv-st ws-st-${esc(st)}">${esc(f.statusLabel)}</span>` : '') +
            (revisionReview || canOpen(f) ? `<ui-button><button class="ws-rv-stage ws-rv-open" type="button" aria-label="Open ${revisionReview ? 'revision' : 'working copy'} of ${esc(f.path)}"${revisionReview ? ' aria-haspopup="dialog"' : ''}>Open</button></ui-button>` : '') +
            (canStage ? `<button type="button" class="ws-rv-stage" data-review-stage aria-label="${esc(si.label)}, ${esc(si.nextLabel.toLowerCase())} ${esc(name)}" title="${esc(si.nextLabel)}">${esc(si.label)}</button>` : '') +
            `<span class="ws-rv-card-stats"></span>` +
            `<button type="button" class="ws-rv-chev" aria-expanded="${!isCollapsed}" aria-label="Show diff for ${esc(name)}">▾</button>`;
          const cardBody = document.createElement('div');
          cardBody.className = 'ws-rv-code';
          cardBody.hidden = isCollapsed;
          cardBody.innerHTML = '<p class="faint ws-rv-msg">Loading diff…</p>';
          card.append(head, cardBody);
          diffsEl.append(card);

          const filtered = ignoreWhitespace, selection = revision;
          const patches = turnReview ? f.patches.map(({patch,source,observed})=>({
            patch, source, observed, whitespace:patch && filtered ? H._wsp.patchWhitespaceView(patch) : undefined
          })) : [];
          let request, rendered = false;
          const readPatch = () => request ??= (selection
            ? p.getGitRevision({...selection,path:f.path,...(filtered ? {ignoreWhitespace:'1'} : {})},repository)
            : p.getGitPatch(f.path,kind,filtered,repository)).catch(error=>({error:error.message})).then(res=>({
            res, parsed:parseUnifiedDiff(res?.patch)
          }));
          const ensureLoaded = async () => {
            if (turnReview) {
              if (rendered) return;
              rendered = true;
              cardBody.replaceChildren(...patches.map(({patch,source,observed,whitespace},index)=>{
                if (!patch) {
                  const status = document.createElement('p');
                  status.className = 'faint ws-rv-msg';
                  status.textContent = 'No patch recorded';
                  return status;
                }
                const card = H._wsp.patchCard(patch,f.path,String(index+1),{
                  source,showSource:observed,checkout:repository,addDraft:p.addReviewDraft,
                  split:splitDiff,hiddenRows:whitespace?.hidden,recordedLines:true,
                  openFile:canOpen(f) ? (line,expectedLine)=>p.openWorkingFile({file:f.filePath,repository,line,expectedLine}) : undefined
                });
                card.dataset.turnPatch = index;
                const parsed = parseUnifiedDiff(patch);
                patchCache.set(fileKey+':'+index,{add:parsed.add,del:parsed.del});
                return card;
              }));
              updateTotals();
              return;
            }
            const {res,parsed} = await readPatch();
            if (rendered || !isOpen() || !card.isConnected) return;
            rendered = true;
            renderPatchBody(cardBody,res,parsed,f,kind,filtered,selection);
          };
          const stage = head.querySelector('[data-review-stage]');
          if (stage) stage.onclick = async e => {
            e.stopPropagation();
            if (!p.stageGitFile) return;
            try {
              await p.stageGitFile(f.path, si.act);
              H.toast(si.act === 'stage' ? `Staged ${name}` : `Unstaged ${name}`);
              await refreshGit();
            } catch (err) { H.toast(err.message); }
          };
          const setCollapsed = c => {
            cardBody.hidden = c;
            card.classList.toggle('collapsed', c);
            expansionOverrides.set(fileKey,c);
            if (!c) ensureLoaded();
            head.querySelector('.ws-rv-chev').setAttribute('aria-expanded', String(!c));
          };
          find.add({
            loaded:()=>rendered,
            async read() {
              if (turnReview) return patches.map(({patch,whitespace},index)=>({
                patch:whitespace?.search || patch || undefined,
                open() {
                  if (!isOpen() || !card.isConnected) return;
                  setCollapsed(false);
                  return cardBody.querySelector(`[data-turn-patch="${index}"] pre`);
                }
              }));
              const {res,parsed} = await readPatch();
              if (!res || res.omitted || res.error) return [{}];
              return [{
                patch:parsed.rows.filter(row=>row.kind).map(row=>row.text).join('\n'),
                async open() {
                  if (!isOpen() || !card.isConnected) return;
                  setCollapsed(false);
                  await ensureLoaded();
                  return cardBody;
                }
              }];
            }
          });
          const openFile = head.querySelector('.ws-rv-open');
          if (openFile) openFile.onclick = event => {
            event.stopPropagation();
            if (selection) openRevisionFile(f.path,undefined,selection);
            else p.openWorkingFile({file:f.filePath || f.path,repository});
          };
          head.onclick = () => setCollapsed(!cardBody.hidden);
          if (!isCollapsed && idx < 15) ensureLoaded();

          /* Sidebar row */
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'ws-rv-frow' + (activeFile === fileKey ? ' active' : '');
          row.title = f.path;
          row.innerHTML = `<span class="ws-ft ${badge.cls}">${esc(badge.txt)}</span>` +
            `<span class="ws-rv-fn">${esc(name)}</span>` +
            (dir ? `<span class="ws-rv-fd">${esc(dir.length > 14 ? '…' + dir.slice(-11) : dir)}</span>` : '') +
            `<span class="ws-rv-st ws-st-${esc(st)}">${esc(st)}</span>`;
          row.onclick = () => {
            activeFile = fileKey;
            filesEl.querySelectorAll('.ws-rv-frow').forEach(n => n.classList.toggle('active', n === row));
            setCollapsed(false);
            card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          };
          filesEl.append(row);
        });
        find.finish();
      };

      let refreshVersion = 0;
      let historyChoices = [], optionMarkup = '';
      const selectionKey = turnReview ? 'reviewTurn' : 'reviewCommit';
      function paintHistoryPicker() {
        const options = historyChoices.map(({id,subject,date})=>{
          const label = turnReview ? subject : id.slice(0,8)+' · '+(subject || '(No subject)');
          return `<ui-select-item value="${esc(id)}" title="${esc(date || label)}">${esc(label)}</ui-select-item>`;
        }).join('');
        historyPicker.hidden = !options;
        if (options===optionMarkup) return;
        optionMarkup = options;
        historyPicker.innerHTML = options ? `<ui-select class="ws-file-checkout" default-value="${esc(w[selectionKey])}">
          <ui-select-trigger><button class="input" type="button" aria-label="Review ${turnReview ? 'turn' : 'commit'}"><ui-select-value></ui-select-value></button></ui-select-trigger>
          <ui-select-content>${options}</ui-select-content></ui-select>` : '';
      }
      historyPicker?.addEventListener('valuechange',event=>{
        const id = event.detail.value;
        if (id===w[selectionKey] || !historyChoices.some(item=>item.id===id)) return;
        w[selectionKey] = id;
        void refreshGit(true);
      },true);
      let turnRefreshQueued = false;
      function scheduleTurnRefresh() {
        if (turnRefreshQueued) return;
        turnRefreshQueued = true;
        queueMicrotask(()=>{
          turnRefreshQueued = false;
          if (isOpen()) void refreshGit(true);
        });
      }
      const refreshGit = async (keepCommitChoices = false) => {
        const current = ++refreshVersion;
        find.reset();
        patchCache.clear();
        if (turnReview) {
          historyChoices = p.getReviewTurns();
          if (!historyChoices.some(item=>item.id===w.reviewTurn)) w.reviewTurn = historyChoices[0]?.id;
          paintHistoryPicker();
          allFiles = p.getReviewTurnFiles(w.reviewTurn,repository);
          await loadCardsAndSidebar();
          return;
        }
        if (commitReview) {
          allFiles = [];
          diffsEl.innerHTML = '<p class="faint ws-rv-msg" role="status">Loading commit changes…</p>';
          filesEl.replaceChildren();
          updateTotals();
        }
        try {
          const st = keepCommitChoices ? undefined : await p.getGitStatus(repository);
          if (!isOpen() || current!==refreshVersion) return;
          if (!keepCommitChoices) {
            bases = st?.bases || [];
            if (repository && !st) throw Error('No Git repository in this folder.');
          }
          if (commitReview && !keepCommitChoices) {
            const history = st && await p.getGitRevision({commits:'1'},repository);
            if (!isOpen() || current!==refreshVersion) return;
            historyChoices = (history?.commits || []).slice(0,100);
            if (!historyChoices.some(item=>item.id===w.reviewCommit)) w.reviewCommit = historyChoices[0]?.id;
            paintHistoryPicker();
          }
          revision = commitReview && w.reviewCommit ? {commit:w.reviewCommit} : undefined;
          const value = branchComparison ? await p.getGitRevision({base:scope},repository)
            : revision ? await p.getGitRevision(revision,repository) : commitReview ? null : st;
          if (!isOpen() || current!==refreshVersion) return;
          if (branchComparison) revision = value?.revision ? {base:scope,revision:value.revision} : undefined;
          allFiles = Array.isArray(value?.files) ? value.files : [];
          await loadCardsAndSidebar();
        } catch (error) {
          if (!isOpen() || current!==refreshVersion) return;
          allFiles = [];
          await loadCardsAndSidebar();
          diffsEl.querySelector('p').textContent = error.message;
        }
      };

      function chooseScope(value) {
        w.reviewScope = value;
        renderSidePanel(w);
        panel.querySelector('.ws-rv-scope')?.focus();
      }
      scopeBtn.onclick = () => {
        H.popMenu(scopeBtn, [
          { label: 'Uncommitted', checked: scope === 'uncommitted', run: () => chooseScope('uncommitted') },
          { label: 'Staged only', checked: scope === 'staged', run: () => chooseScope('staged') },
          { label: 'Working tree', checked: scope === 'working', run: () => chooseScope('working') },
          ...(p.getGitRevision ? [{sep:true},{label:'Recent commits',checked:commitReview,run:()=>chooseScope('commits')}] : []),
          ...(p.getReviewTurns ? [{label:'Turn changes',checked:turnReview,run:()=>chooseScope('turns')}] : []),
          ...(bases.length && p.getGitRevision ? [{label:'Compare with branch',more:true,run:()=>H.popMenu(scopeBtn,
            bases.map(ref=>({label:branchLabel(ref),checked:scope===ref,run:()=>chooseScope(ref)})),
            item=>item.run(),{cls:'ws-win-menu',label:'Compare with branch'})}] : []),
        ], it => it.run(), { cls: 'ws-win-menu', label: 'Diff scope' });
      };
      const commitButton = body.querySelector('.ws-rv-commit');
      if (commitButton) commitButton.onclick = () => p.openGitChanges?.();
      const caret = body.querySelector('.ws-rv-commit-caret');
      if (caret) caret.onclick = () => H.popMenu(caret, [
        { label: 'Commit staged changes…', run: () => p.openGitChanges?.() },
        { label: 'Refresh diffs', run: () => refreshGit() },
      ], it => it.run(), { cls: 'ws-win-menu', label: 'Commit actions' });
      const rvMore = body.querySelector('.ws-rv-more');
      const expansionChoices = [['auto','Automatic'],['expanded','Expanded'],['collapsed','Collapsed']];
      function showExpansionMenu() {
        queueMicrotask(() => H.popMenu(rvMore,expansionChoices.map(([value,label])=>({
          label, checked:value===H._wsp.diffFileDefault(), run:()=>H._wsp.setDiffFileDefault(value)
        })),item=>item.run(),{cls:'ws-win-menu',label:'Open changed files'}));
      }
      function setFileFilter(show) {
        view.filterOpen = show;
        filterWrap.hidden = !show;
        if (show) filterInput.focus();
        else if (filterInput.value) { view.filter = filterInput.value = ''; loadCardsAndSidebar(); }
      }
      rvMore.onclick = () => H.popMenu(rvMore, [
        { label: 'Refresh diffs', run: () => refreshGit() },
        { label: 'Ignore whitespace', toggle:true, checked:ignoreWhitespace,
          run: item => H.prefs.set('gitIgnoreWhitespace',item.checked ? '1' : '') },
        { label: 'Side-by-side diff', toggle:true, checked:splitDiff,
          run: item => H.prefs.set('gitSplitDiff',item.checked ? '1' : '') },
        { label: 'Filter changed files', checked:!filterWrap.hidden, run: () => setFileFilter(filterWrap.hidden) },
        { label: 'Open changed files', more:true, run:showExpansionMenu },
        { label: 'Expand all files', run: () => { allFiles.forEach(f => expansionOverrides.set(f.key || f.path,false)); loadCardsAndSidebar(); } },
        { label: 'Collapse all files', run: () => { allFiles.forEach(f => expansionOverrides.set(f.key || f.path,true)); loadCardsAndSidebar(); } },
        { sep: true },
        { label: 'Open full Git review…', run: () => p.openGitChanges?.(repository) },
      ], it => it.run(it), { cls: 'ws-win-menu', label: 'Review actions' });
      filterInput.onkeydown = event => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        setFileFilter(false);
        rvMore.focus();
      };
      filterInput.oninput = () => { view.filter = filterInput.value; loadCardsAndSidebar(); };
      const tBtn = body.querySelector('.ws-rv-tree-btn');
      tBtn.onclick = () => {
        showFiles = !showFiles;
        w.reviewFilesOpen = showFiles;
        filesEl.hidden = !showFiles;
        tBtn.setAttribute('aria-pressed', String(showFiles));
      };

      await refreshGit();
      return;
    }

    if (tab === 'graph') {
      if (!H.workspace.renderGitGraph) {
        body.innerHTML = `<p class="faint">Git graph is unavailable.</p>`;
        return;
      }
      await H.workspace.renderGitGraph(body, {
        folder: p.getFolder?.() || '',
        getGraph: p.getGitGraph,
        getCommitFiles: p.getGitCommitFiles,
        openWorktree: p.openWorktreeSession,
        switchBranch: p.chooseGitBranch,
        addWorktree: p.openAddWorktreeDialog || p.startWorktreeFrom,
        pickFolder: p.pickFolder,
        isAlive: () => panel.isConnected && w.sideTab === 'graph',
      });
      return;
    }

    if (tab === 'files') {
      if (!isProj) {
        const folder = p.getFolder?.() || '';
        body.innerHTML = `<div class="ws-sp-meta"><strong>Folder</strong><span>${esc(folder || 'None selected')}</span></div>` +
          `<div class="ws-sp-actions">` +
          (p.pickFolder ? `<button class="btn sm" type="button" data-sp-pick-folder>${folder ? 'Change folder…' : 'Choose folder…'}</button>` : '') +
          (folder ? `<button class="btn sm" type="button" data-sp-ide>Open in IDE…</button>` : '') +
          `</div>`;
        body.querySelector('[data-sp-pick-folder]')?.addEventListener('click', () => p.pickFolder?.());
        const ideB = body.querySelector('[data-sp-ide]');
        ideB?.addEventListener('click', () => openIdeMenu(ideB, w));
        return;
      }
      body.classList.add('ws-sp-files');
      p.mountProjectFiles?.(body,w.fileSource);
      w.fileSource = undefined;
      return;
    }
    if (!isProj && tab === 'plugins') {
      const tools = (H.data.list('tools') || []).slice(0, 20);
      body.innerHTML = `<div class="ws-sp-list">${tools.length ? '' : '<p class="faint">No plugins loaded yet.</p>'}</div>` +
        `<div class="ws-sp-foot"><button class="btn sm" type="button" data-sp-plugins>Open Plugins hub…</button></div>`;
      const list = body.querySelector('.ws-sp-list');
      for (const t of tools) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ws-sp-row';
        item.innerHTML = `<span>${esc(t.name)}</span><span class="ws-sp-badge">${esc(t.kind || 'Plugin')}</span>`;
        item.onclick = () => H.navigate('plugins', t.kind === 'MCP' ? 'mcp' : t.kind === 'Skill' ? 'skills' : 'overview');
        list.append(item);
      }
      body.querySelector('[data-sp-plugins]').onclick = () => H.navigate('plugins', 'overview');
      return;
    }
    /* Details tab */
    const folder = p.getFolder?.() || '', branch = p.getBranch?.() || '';
    const modelLabel = p.getModelLabel?.() || '', permLabel = p.getPermLabel?.() || '';
    body.innerHTML = `<div class="ws-sp-meta"><strong>Title</strong><span>${esc(p.title())}</span></div>` +
      (modelLabel ? `<div class="ws-sp-meta"><strong>Model</strong><span>${esc(modelLabel)}</span></div>` : '') +
      (permLabel ? `<div class="ws-sp-meta"><strong>Permissions</strong><span>${esc(permLabel)}</span></div>` : '') +
      `<div class="ws-sp-meta"><strong>Folder</strong><span>${esc(folder || 'None (Chat only)')}</span></div>` +
      (branch ? `<div class="ws-sp-meta"><strong>Branch</strong><span>${esc(branch)}</span></div>` : '') +
      `<div class="ws-sp-actions">` +
      (p.findInChat ? `<button class="btn sm" type="button" data-sp-act="find">Find in chat</button>` : '') +
      (p.copyTranscript ? `<button class="btn sm" type="button" data-sp-act="copy">Copy Markdown</button>` : '') +
      (p.saveNote ? `<button class="btn sm" type="button" data-sp-act="note">Save as note</button>` : '') +
      (p.branchChat ? `<button class="btn sm" type="button" data-sp-act="branch">Branch chat</button>` : '') +
      `</div>`;
    body.querySelector('[data-sp-act="find"]')?.addEventListener('click', () => p.findInChat?.());
    body.querySelector('[data-sp-act="copy"]')?.addEventListener('click', () => p.copyTranscript?.());
    body.querySelector('[data-sp-act="note"]')?.addEventListener('click', () => p.saveNote?.());
    body.querySelector('[data-sp-act="branch"]')?.addEventListener('click', () => p.branchChat?.());
  }
  function toggleSidePanel(w, force) {
    const next = typeof force === 'boolean' ? force : w.sidePanel.hidden;
    const returnFocus = !next && w.sidePanel.contains(document.activeElement);
    w.sidePanel.hidden = !next;
    const btn = w.el.querySelector('[data-ws="panel"]');
    if (btn) btn.setAttribute('aria-pressed', String(next));
    if (next) renderSidePanel(w);
    else {
      w.clearReviewFind?.();
      if (returnFocus) btn?.focus();
    }
  }

  /* ---------- windows ---------- */
  function make(leaf) {
    const w = { leaf, el: document.createElement('section'), extra: null };
    const win = { get leaf() { return w.leaf; }, refresh: () => head(w), focus: () => focus(key(w.leaf)), close: () => close(key(w.leaf)), rekey: l => rekey(key(w.leaf), l),
      openSideTab: (tab,source) => openSidePanelTab(w,tab,source),
      revealTurnReview(turn,repository) {
        if (w.sidePanel.contains(document.activeElement)) return;
        w.reviewScope = 'turns';
        w.reviewTurn = turn;
        w.reviewRepository = repository;
        w.reviewCommit = undefined;
        openSidePanelTab(w,'review');
      },
      save(now) { if (wins.get(key(w.leaf)) === w) (now === true ? flush : save)(); } };
    w.el.className = 'ws-win';
    w.el.innerHTML = `<header class="ws-head"><span class="ws-dot" aria-hidden="true"></span><span class="ws-title"></span><span class="ws-extra"></span>` +
      `<button class="btn btn-icon ws-more-btn" type="button" data-ws="actions" aria-label="Session actions" aria-haspopup="menu" data-tip="Actions">${HEAD_IC.dotsV}</button>` +
      `<button class="btn sm ws-ide-btn" type="button" data-ws="ide" aria-haspopup="menu" data-tip="Open folder in IDE">Open IDE</button>` +
      `<button class="btn btn-icon" type="button" data-ws="review" aria-label="Review changes or summary" data-tip="Review &amp; summary">${HEAD_IC.review}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="panel" aria-label="Toggle side panel" aria-pressed="false" data-tip="Side panel">${HEAD_IC.panel}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="right" aria-label="Split right" data-tip="Split right">${SPLIT.right}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="down" aria-label="Split down" data-tip="Split down">${SPLIT.down}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="menu" aria-label="More" aria-haspopup="menu" data-tip="More">${H.icon('more')}</button>` +
      `<button class="btn btn-icon" type="button" data-ws="close" aria-label="Close window" data-tip="Close window">${H.icon('x')}</button></header>`;
    w.pane = factories.get(leaf.kind)(leaf, win);
    const body = document.createElement('div');
    body.className = 'ws-body';
    w.sidePanel = document.createElement('aside');
    w.sidePanel.className = 'ws-side-panel';
    w.sidePanel.hidden = true;
    w.sidePanel.setAttribute('aria-label', 'Workspace inspector');
    body.append(w.pane.node, w.sidePanel);
    w.el.appendChild(body);
    const log = w.pane.node.querySelector('.ws-log');
    if (log) {
      w.logSize = new ResizeObserver(() => {
        log.parentElement.style.setProperty('--ws-scrollbar', (log.offsetWidth - log.clientWidth) / 2 + 'px');
      });
      w.logSize.observe(log);
      /* scrolled up while a reply runs: a quiet sign Helios is still working, which jumps back to the latest */
      const dots = document.createElement('button');
      dots.type = 'button'; dots.className = 'ws-thinking liquid thick'; dots.inert = true; dots.setAttribute('aria-hidden', 'true');
      dots.setAttribute('aria-label', 'Helios is working, jump to latest'); dots.dataset.tip = 'Jump to latest';
      dots.innerHTML = '<i></i><i></i><i></i>';
      (w.pane.node.querySelector('.ws-dock') || w.pane.node).append(dots);
      w.thinking = () => {
        const show = w.el.dataset.s === 'run' && log.scrollHeight - log.scrollTop - log.clientHeight > 80;
        dots.toggleAttribute('data-show', show); dots.inert = !show; dots.setAttribute('aria-hidden', String(!show));
      };
      log.addEventListener('scroll', w.thinking, { passive: true });
      dots.onclick = () => log.scrollTo({ top: log.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    w.el.querySelector('[data-ws="menu"]').hidden = !w.pane.menu;
    const hideExtras = !w.pane.menu && !w.pane.rename;
    w.el.querySelector('[data-ws="actions"]').hidden = hideExtras;
    w.el.querySelector('[data-ws="ide"]').hidden = hideExtras;
    w.el.querySelector('[data-ws="review"]').hidden = hideExtras;
    w.el.querySelector('[data-ws="panel"]').hidden = hideExtras;
    const take = e => { if (!restoring && !e.target.closest('[data-ws="close"]')) focus(key(w.leaf)); };   /* closing a window doesn't focus it first */
    w.el.addEventListener('pointerdown', take, true); w.el.addEventListener('focusin', take);
    w.el.querySelector('.ws-head').addEventListener('click', e => {
      const b = e.target.closest('[data-ws]'), k = key(w.leaf);
      if (!b) { if (w.pane.onHead && e.target.closest('.ws-extra')) w.pane.onHead(e); return; }
      const act = b.dataset.ws;
      if (act === 'close') closeTab(k);
      else if (act === 'menu') { const items = w.pane.menu(); H.popMenu(b, items, it => it.run()); }
      else if (act === 'actions') openActionsMenu(w, b);
      else if (act === 'ide') openIdeMenu(b, w);
      else if (act === 'review') openOverviewMenu(w, b);
      else if (act === 'panel') toggleSidePanel(w);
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
    w.thinking?.();
    /* the list shows which conversations are working or waiting on Daniel */
    if (state !== w.s) { w.s = state; clearTimeout(treeTimer); treeTimer = setTimeout(() => H.chatsTree && H.chatsTree(), 50); }
    w.el.querySelector('.ws-title').textContent = title;
    w.el.setAttribute('aria-label', title);
    if (extra !== w.extra) {
      const slot = w.el.querySelector('.ws-extra'), held = slot.contains(document.activeElement) && document.activeElement.dataset.wp;
      w.extra = extra; slot.innerHTML = extra;
      if (held) slot.querySelector(`[data-wp="${held}"]`)?.focus({ preventScroll: true });   /* the chip in use keeps focus */
    }
    w.el.classList.toggle('focus', key(w.leaf) === focusKey);
    const tab = tabsRoot && [...tabsRoot.querySelectorAll('.ws-tab-item')].find(n => n.dataset.key === key(w.leaf));
    if (tab) { tab.querySelector('.ws-tab-title').textContent = title; tab.dataset.s = state; tab.querySelector('.ws-tab-close').dataset.tip = 'Close ' + title; }
  }
  function drop(k) { const w = wins.get(k); if (!w) return; wins.delete(k); w.clearReviewFind?.(); w.mo.disconnect(); w.logSize?.disconnect(); try { w.pane.destroy(); } catch (e) { console.error(e); } w.el.remove(); }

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
    wins.get(focusKey)?.el.querySelector('.ws-dock .comp-input textarea')?.focus();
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
  function revealActiveTab(list) {
    const selected = list?.querySelector('.ws-tab-item.active');
    if (!selected) return;
    const tab = selected.getBoundingClientRect(), bounds = list.getBoundingClientRect();
    if (tab.left < bounds.left) list.scrollLeft -= bounds.left - tab.left;
    else if (tab.right > bounds.right) list.scrollLeft += tab.right - bounds.right;
  }
  function paintTabs() {
    if (!tabsRoot) return;
    const scroll = tabsRoot.querySelector('.ws-tablist')?.scrollLeft || 0;
    const list = document.createElement('div'); list.className = 'ws-tablist'; list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', 'Open conversations');
    tabs.forEach(k => {
      const w = wins.get(k); if (!w) return;
      const item = document.createElement('div'), tab = document.createElement('button'), title = document.createElement('span'), closeButton = document.createElement('span');
      item.className = 'ws-tab-item' + (k === focusKey ? ' active' : ''); item.dataset.key = k; item.dataset.s = w.pane.state() || '';
      tab.className = 'ws-tab'; tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-keyshortcuts', 'Delete'); tab.setAttribute('aria-selected', String(k === focusKey)); tab.tabIndex = k === focusKey ? 0 : -1;
      if (tabs.length > 1) {
        tab.draggable = true;
        tab.setAttribute('aria-keyshortcuts','Delete Alt+Shift+ArrowLeft Alt+Shift+ArrowRight');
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
      closeButton.className = 'ws-tab-close'; closeButton.setAttribute('aria-hidden', 'true'); closeButton.dataset.tip = 'Close ' + w.pane.title(); closeButton.innerHTML = H.icon('x'); closeButton.addEventListener('click', () => closeTab(k));
      item.append(tab, closeButton); list.append(item);
    });
    const add = document.createElement('button'); add.className = 'ws-tab-new'; add.type = 'button'; add.setAttribute('aria-label', 'New conversation'); add.textContent = '+'; add.addEventListener('click', newTab);
    tabsRoot.replaceChildren(list, add); list.scrollLeft = scroll;
    H.commands?.updateHints(tabsRoot);
    revealActiveTab(list);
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
  function releaseNavigation() {
    pressed = false;
    if (navLater) { navLater = false; navigateTo(focusKey); }
  }
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => setTimeout(releaseNavigation), true);
  addEventListener('blur', releaseNavigation);
  function navigateTo(k) {
    if (pressed) { navLater = true; return; }
    const w = wins.get(k);
    const [path,query] = hashParts(location.hash);
    if (!w || H.current.section !== 'chats' || path === '#/chats/' + encodeURIComponent(pageOf(w.leaf))) return;
    // Restoring pane focus after a menu closes must not undo navigation or consume a prompt link.
    if (!path.startsWith('#/chats/') || query && new URLSearchParams(query).has('prompt')) return;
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
    render: () => '<h1 class="sr-only">Chats</h1><div class="ws-tabs"></div><div class="ws-root"></div>',
    mount(el, ctx) {
      root = el.querySelector('.ws-root'); tabsRoot = el.querySelector('.ws-tabs');
      const tabStrip = tabsRoot;
      const tabSize = new ResizeObserver(() => revealActiveTab(tabStrip.querySelector('.ws-tablist')));
      tabSize.observe(tabStrip);
      if (!loaded) load();
      const page = ctx.page, focused = wins.get(focusKey);
      const url = new URL(location.href);
      const [path,query] = hashParts(url.hash);
      const params = new URLSearchParams(query);
      const hasPrompt = params.has('prompt');
      if (hasPrompt) {
        const prompt = readPrompt(page,params);
        params.delete('prompt');
        delete H.query.prompt;
        url.hash = path + (params.size ? '?'+params : '');
        history.replaceState(history.state,'',url.href);
        queueMicrotask(()=>{ if (root && H.current.section==='chats' && H.current.page===page) openPrompt(page,prompt); });
      }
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
      if (!hasPrompt) navigateTo(focusKey);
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
        tabSize.disconnect();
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
    open, close, newTab, copyConversationLink, openConversationLink, copyPromptLink,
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
  /* Shared context linking (files, folders, browser URLs, Google Drive) + drag-and-drop for chat & project composers. */
  H.workspace.attachTools = function attachTools({ pane, dock, textarea, onImages, onTextFile, onBinaryFile, canUploadBinary, onOpenProjectFiles, onOpenProjectUploads, getPreviewUrl, onChange, canProjectChat, onProjectChat }) {
    const esc = H.h.esc;
    const links = [];
    let readingFiles = 0;
    const tray = document.createElement('div');
    tray.className = 'ws-link-tray';
    tray.hidden = true;
    dock.querySelector('.comp-input')?.before(tray);

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.hidden = true;
    dock.append(fileInput);

    const kindLabel = k => ({ file: 'File excerpt', 'file-path': 'File path', folder: 'Folder path', browser: 'Browser', drive: 'Drive' })[k] || 'Link';
    function render() {
      tray.replaceChildren();
      tray.hidden = !links.length;
      for (const item of links) {
        const chip = document.createElement('span');
        chip.className = 'ws-link-chip';
        chip.title = item.value || item.name;
        const k = document.createElement('span');
        k.className = 'lc-kind';
        k.textContent = kindLabel(item.kind);
        const name = document.createElement('span');
        name.className = 'lc-name';
        name.textContent = item.name;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.setAttribute('aria-label', 'Remove ' + item.name);
        rm.onclick = () => {
          const idx = links.indexOf(item);
          if (idx >= 0) links.splice(idx, 1);
          render();
          onChange?.();
          textarea?.focus();
        };
        chip.append(k, name, rm);
        tray.append(chip);
      }
    }
    function addLink(item) {
      if (!item || !item.name) return;
      if (links.some(x => x.kind === item.kind && x.value === item.value && x.name === item.name)) return;
      links.push(item);
      render();
      onChange?.();
    }
    const isTextLike = f => !f.type || f.type.startsWith('text/') || /json|xml|yaml|javascript|typescript|svg|markdown|csv|sh/.test(f.type) ||
      /\.(txt|md|json|js|mjs|cjs|ts|tsx|jsx|py|sh|css|html|yml|yaml|toml|sql|env|csv|rs|go|java|rb|c|h|cpp|swift)$/i.test(f.name);
    const isImage = file => onImages && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    async function handleFile(file) {
      if (!file) return;
      const byteLimit = onTextFile ? 600_000 : 120_000;
      if (isTextLike(file) && file.size <= byteLimit) {
        readingFiles++;
        const content = await file.arrayBuffer().then(bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes))
          .catch(() => null).finally(()=>{ readingFiles--; });
        if (!dock.isConnected) return;
        if (content !== null && !/[\x00-\x08\x0b\x0e-\x1f]/.test(content)) {
          const name = file.name.replace(/[\r\n]/g,' ');
          const text = content.replace(/\r\n?/g,'\n');
          if (onTextFile) {
            if (!onTextFile({name,text})) H.toast('This file would make the draft too long.');
          } else addLink({ kind: 'file', name, value: name, content:text });
          return;
        }
      }
      if (onBinaryFile && (!canUploadBinary || canUploadBinary())) {
        readingFiles++;
        try {
          await onBinaryFile(file);
        } catch (error) {
          if (dock.isConnected) H.toast(error?.message || 'Could not upload ' + file.name + '.');
        } finally {
          readingFiles--;
        }
        return;
      }
      const path = window.heliosDesktop?.selectedFilePath?.(file);
      if (path?.startsWith('/') && !/[\x00-\x1f\x7f]/.test(path)) {
        addLink({ kind: 'file-path', name: file.name, value: path });
        return;
      }
      H.toast('Could not attach '+file.name+'. Choose '+(onImages ? 'a supported image or ' : '')+'a text file up to '+byteLimit/1000+' KB.');
    }
    async function attachFiles(files) {
      const images = files.filter(isImage);
      if (images.length) await onImages(images);
      for (const file of files) if (!isImage(file)) await handleFile(file);
    }
    fileInput.onchange = () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      void attachFiles(files);
    };
    const addFolder = path => addLink({ kind: 'folder', name: path.split('/').filter(Boolean).pop() || path, value: path });
    const openFolderDialog = () => H.workspace.pickFolder(path => { if (dock.isConnected) addFolder(path); });
    function openBrowserDialog() {
      const initial = getPreviewUrl?.() || '';
      H.openDialog({
        title: 'Link browser page',
        submit: 'Link page',
        fields: H.dialogField('Page URL', 'url', 'https://example.com', 'Attach a webpage URL to this message.', initial),
        onSubmit(form, dialog) {
          const raw = form.elements.url.value.trim();
          const parsed = URL.parse(raw);
          if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return 'Enter a valid http:// or https:// URL.';
          const label = parsed.hostname + (parsed.pathname !== '/' ? parsed.pathname.slice(0, 32) : '');
          addLink({ kind: 'browser', name: label, value: parsed.href });
          dialog.close();
        },
      });
    }
    function openDriveDialog() {
      H.openDialog({
        title: 'Link Google Drive',
        submit: 'Link URL',
        fields: H.dialogField('Google Drive or Docs URL (optional)', 'url', 'https://docs.google.com/document/d/…', 'Paste a Drive link, or pick a synced Drive doc below.') +
          '<div class="ws-drive-list" data-drive-list><p class="faint" role="status">Loading synced Google Drive docs…</p></div>',
        init(dialog) {
          const list = dialog.querySelector('[data-drive-list]');
          if (!H.live) { list.innerHTML = '<p class="faint">Connect to Helios to browse synced Google Drive docs.</p>'; return; }
          H.call('GET', '/api/notes?folder=' + encodeURIComponent('Google Drive')).then(notes => {
            if (!dialog.open) return;
            const items = Array.isArray(notes) ? notes : (Array.isArray(notes?.notes) ? notes.notes : []);
            if (!items.length) { list.innerHTML = '<p class="faint">No synced Google Drive docs yet. Paste a Drive link above or sync Google Drive in Plugins.</p>'; return; }
            list.replaceChildren();
            for (const n of items.slice(0, 40)) {
              const title = n.title || n.name || String(n.path || '').split('/').pop()?.replace(/\.md$/, '') || 'Drive doc';
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'ws-drive-item';
              btn.innerHTML = '<span>' + esc(title) + '</span><small>Drive</small>';
              btn.onclick = () => {
                addLink({ kind: 'drive', name: title, value: n.path || title, localOnly: true });
                dialog.close();
              };
              list.append(btn);
            }
          }, () => {
            if (dialog.open) list.innerHTML = '<p class="faint">Could not load synced Drive docs. Paste a Google Drive URL above.</p>';
          });
        },
        onSubmit(form, dialog) {
          const raw = form.elements.url.value.trim();
          const parsed = URL.parse(raw);
          if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) return 'Enter a valid Google Drive URL or pick a synced doc.';
          addLink({ kind: 'drive', name: parsed.hostname + parsed.pathname.slice(0, 28), value: parsed.href });
          dialog.close();
        },
      });
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'round-btn ws-link-btn';
    btn.setAttribute('aria-label', 'Link files, folders, browser, or Drive');
    btn.setAttribute('aria-haspopup', 'menu');
    btn.dataset.tip = 'Link file, folder, browser, or Drive';
    btn.innerHTML = H.icon('plus');
    btn.onclick = () => {
      const fileOptions = (onImages ? 'Images, text excerpts' : 'Text excerpts') + (onBinaryFile && (!canUploadBinary || canUploadBinary()) ? ', project uploads' : '') + (window.heliosDesktop?.selectedFilePath ? ', file paths' : '');
      const items = [
        { head: 'Add context' },
        ...(onOpenProjectFiles ? [{ label: 'Project files…', sub: 'Browse or quote files in this repo', icon: 'folder', run: () => onOpenProjectFiles() }] : []),
        ...(onOpenProjectUploads ? [{ label: 'Project uploads…', sub: 'Manage files stored with this project chat', icon: 'file', run: () => onOpenProjectUploads() }] : []),
        { label: 'Link file…', sub: fileOptions, icon: 'file', run: () => fileInput.click() },
        { label: 'Link folder…', sub: 'Attach a folder path', icon: 'folder', run: openFolderDialog },
        { label: 'Link browser page…', sub: 'Attach a webpage URL', icon: 'globe', run: openBrowserDialog },
        { label: 'Link Google Drive…', sub: 'Synced Drive docs or Drive URL', icon: 'cloud', run: openDriveDialog },
      ];
      H.popMenu(btn, items, it => it.run?.(), { label: 'Add context' });
    };
    const tools = dock.querySelector('.ws-compose-tools');
    if (tools) tools.prepend(btn);

    /* Drag and drop onto the chat pane */
    let depth = 0;
    const isProjectChat = e => !!H.draggedProjectChat && !!onProjectChat && !!canProjectChat?.(H.draggedProjectChat) && Array.from(e.dataTransfer?.types || []).includes('application/x-helios-project-chat');
    const isFileOrLink = e => isProjectChat(e) || Array.from(e.dataTransfer?.types || []).some(t => t === 'Files' || t === 'text/uri-list');
    const onEnter = e => { if (!isFileOrLink(e)) return; e.preventDefault(); depth++; pane.classList.add('ws-drop-active'); pane.classList.toggle('ws-drop-chat', isProjectChat(e)); };
    const onOver = e => { if (!isFileOrLink(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; };
    const onLeave = e => { if (!isFileOrLink(e)) return; depth = Math.max(0, depth - 1); if (!depth) pane.classList.remove('ws-drop-active', 'ws-drop-chat'); };
    const onDrop = async e => {
      if (!isFileOrLink(e)) return;
      e.preventDefault();
      depth = 0;
      pane.classList.remove('ws-drop-active', 'ws-drop-chat');
      if (isProjectChat(e)) {
        const id = e.dataTransfer.getData('application/x-helios-project-chat');
        const dragged = H.draggedProjectChat;
        H.draggedProjectChat = '';
        if (id === dragged) onProjectChat(id);
        return;
      }
      const items = Array.from(e.dataTransfer?.items || []).filter(item=>item.kind==='file');
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) {
        const entries = items.map(item => item.webkitGetAsEntry?.());
        const folders = files.filter((_,i) => entries[i]?.isDirectory);
        const resolveFolder = window.heliosDesktop?.resolveDroppedProjectFolder;
        // Pass the dropped File to the desktop bridge while handling the drop.
        const folderPaths = resolveFolder && folders.map(async file => {
          try {
            const result = await resolveFolder(file);
            if (!result?.ok) throw Error(result?.error || 'Could not open the dropped folder.');
            if (dock.isConnected && result.path) addFolder(result.path);
          } catch (error) { if (dock.isConnected) H.toast(error.message); }
        });
        await attachFiles(files.filter((_,i) => !entries[i]?.isDirectory));
        if (folders.length && !resolveFolder) H.toast('Use Link folder to choose a folder on the Mac running this Brain.');
        if (folderPaths) await Promise.all(folderPaths);
        return;
      }
      const uri = (e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '').split(/\r?\n/).find(l => l && !l.startsWith('#'))?.trim();
      if (uri) {
        const parsed = URL.parse(uri);
        if (parsed && ['http:', 'https:'].includes(parsed.protocol)) {
          const isDrive = /(^|\.)(docs|drive)\.google\.com$/i.test(parsed.hostname);
          addLink({ kind: isDrive ? 'drive' : 'browser', name: parsed.hostname + (parsed.pathname !== '/' ? parsed.pathname.slice(0, 32) : ''), value: parsed.href });
        }
      }
    };
    pane.addEventListener('dragenter', onEnter);
    pane.addEventListener('dragover', onOver);
    pane.addEventListener('dragleave', onLeave);
    pane.addEventListener('drop', onDrop);

    return {
      button: btn,
      attachFiles,
      reading: () => readingFiles>0,
      hasLocal: () => links.some(l => l.localOnly),
      clear() { links.length = 0; render(); },
      take() { const selected = links.splice(0); render(); return selected; },
      restore(selected) { for (const item of selected || []) addLink(item); },
      format() {
        if (!links.length) return '';
        return links.map(l => {
          if (l.kind === 'file') {
            const name = l.name.replace(/[\r\n]/g,' ');
            return `File excerpt: ${name}\n${l.content.slice(0, 40_000).split(/\r\n?|\n/).map(line=>'> '+line).join('\n')}${l.content.length > 40_000 ? '\n[Excerpt truncated]' : ''}`;
          }
          if (l.kind === 'file-path') return `Linked file path on the Mac: ${l.value}`;
          if (l.kind === 'folder') return `Linked folder: ${l.value}`;
          if (l.kind === 'browser') return `Linked browser page: ${l.value}`;
          return `Linked Google Drive: ${l.name} (${l.value})`;
        }).join('\n\n');
      },
      dispose() {
        pane.removeEventListener('dragenter', onEnter);
        pane.removeEventListener('dragover', onOver);
        pane.removeEventListener('dragleave', onLeave);
        pane.removeEventListener('drop', onDrop);
      },
    };
  };

  H.workspace.knownFolders = function knownFolders() {
    const org = H.workspace.projectOrganization?.() || [];
    const archived = new Set(org.filter(p => p.archived).map(p => p.folder));
    const pinned = org.filter(p => p.pinned && !p.archived).map(p => p.folder);
    const sessions = (H.workspace.projects?.() || [])
      .filter(s => !archived.has(s.projectRoot || s.cwd))
      .flatMap(s => s.projectRoot ? [s.projectRoot, s.cwd] : [s.cwd]);
    return [...new Set([...pinned, ...sessions])].filter(Boolean);
  };

  H.workspace.checkoutField = '<label class="field"><span>Git checkouts on this Brain</span>' +
    '<select class="input" data-local-checkout disabled><option value="">Loading checkouts…</option></select></label>';

  H.workspace.bindCheckoutField = function bindCheckoutField(dialog, path, onPicked) {
    const checkout = dialog.querySelector('[data-local-checkout]');
    if (!checkout) return;
    const sync = () => { checkout.value = path.value; if (checkout.selectedIndex < 0) checkout.selectedIndex = 0; };
    checkout.onchange = () => { if (checkout.value) onPicked(checkout.value); };
    path.addEventListener('input', sync);
    H.call('GET', '/api/harness/projects/local-checkouts').then(rows => {
      if (!dialog.open) return;
      checkout.replaceChildren(new Option(rows.length ? 'Select a checkout' : 'No checkouts in Documents/GitHub', ''),
        ...rows.map(row => new Option(row.name, row.path)));
      checkout.disabled = !rows.length;
      sync();
    }).catch(() => { if (dialog.open) checkout.options[0].text = 'Could not list Git checkouts'; });
    return sync;
  };

  /* A Finder-style folder picker over the Brain's Mac: places, a path bar, folders to open, and search below the folder in view. */
  H.workspace.pickFolder = function pickFolder(onPicked) {
    const browse = window.heliosDesktop?.chooseProjectFolder;
    const esc = H.h.esc;
    const recent = H.workspace.knownFolders().slice(0, 6);
    const LAST = 'helios.folderPicker.last';
    let pickedPath, pickedReal, view = null, timer = 0, seq = 0, pressedChosen = false, navigating = false;
    const enteredPath = value => {
      if (value===pickedPath) return pickedReal;
      const text=value.trim();
      return text.startsWith('~/') && view ? view.home+text.slice(1) : text;
    };
    const finish = (dialog, folder) => dialog.addEventListener('close', () => onPicked(folder), { once: true });
    H.openDialog({
      title: 'Choose folder',
      submit: 'Select folder',
      fields: '<div class="ws-fp">' +
          '<ui-input-group class="ws-fp-search"><ui-input><input class="input" type="search" name="q" placeholder="Search folders" aria-label="Search folders" autocomplete="off" spellcheck="false"></ui-input>' +
          '<ui-input-clear><button type="button" aria-label="Clear search">' + H.icon('x') + '</button></ui-input-clear></ui-input-group>' +
          '<nav class="ws-fp-side" aria-label="Places"></nav>' +
          '<div class="ws-fp-main"><div class="ws-fp-crumbs" aria-label="Current folder"></div>' +
          '<ui-listbox class="ws-fp-list" aria-label="Folders"></ui-listbox><p class="ws-fp-empty" hidden></p><p class="ws-fp-note" hidden></p></div>' +
        '</div>' +
        '<div class="ws-project-folder-field"><label class="field"><span>Folder path</span><ui-input><input class="input" name="path" autocomplete="off" spellcheck="false" placeholder="/Users/…/project"></ui-input></label>' +
        '<ui-button><button class="btn sm" type="button" data-go-to-path>Go to folder</button></ui-button></div>' +
        '<p class="hint">Browse this Brain’s home folder. To open a folder elsewhere, enter its absolute path and choose Select folder.</p>' +
        (browse ? '<button class="btn sm" type="button" data-native-folder>Browse on this Mac</button>' : ''),
      init(dialog) {
        dialog.classList.add('ws-fp-dlg');
        const form = dialog.querySelector('form'), { path, q } = form.elements, submit = form.querySelector('[type=submit]');
        const side = dialog.querySelector('.ws-fp-side'), crumbs = dialog.querySelector('.ws-fp-crumbs');
        const list = dialog.querySelector('.ws-fp-list'), note = dialog.querySelector('.ws-fp-note'), empty = dialog.querySelector('.ws-fp-empty'), error = dialog.querySelector('.dlg-error');
        /* the box shows the path as browsed (Documents/GitHub); choosing it hands back where it really is */
        const setPath = (shown, real) => { pickedPath = path.value = shown; pickedReal = real; };
        /* a path typed or pasted while a folder loads is Daniel's: the load doesn't write over it, until he browses again */
        let typed = false;
        path.addEventListener('input', () => { typed = true; });
        const place = (label, folder) => `<button type="button" class="ws-fp-place" data-go="${esc(folder)}" title="${esc(folder)}">${ENV_IC.folder}<span>${esc(label)}</span></button>`;
        const load = async (folder, query = '', fromPath = false) => {
          const mine = ++seq;
          navigating = !query;
          submit.disabled = list.inert = navigating;
          q.disabled = navigating && !!view && folder!==view.path;
          error.hidden = true;
          list.setAttribute('aria-busy', 'true');
          const params = new URLSearchParams();
          if (folder) params.set('path', folder);
          if (query) params.set('q', query);
          try {
            /* ui-sdk defines <ui-listbox> once its module loads: wait for it, since a property set before then hides the element's own */
            const [result] = await Promise.all([H.call('GET', '/api/harness/projects/folders' + (params.size ? '?' + params : '')), customElements.whenDefined('ui-listbox')]);
            list.loop = false;
            if (mine !== seq || !dialog.open) return;
            error.hidden = true;
            if (!view) side.innerHTML = '<span class="ws-fp-head">Places</span>' +
              [['Home', ''], ['Desktop', '/Desktop'], ['Documents', '/Documents'], ['Downloads', '/Downloads'], ['GitHub', '/Documents/GitHub']]
                .map(([label, rel]) => place(label, result.home + rel)).join('') +
              (recent.length ? '<span class="ws-fp-head">Recent</span>' + recent.map(f => place(f.split('/').pop() || f, f)).join('') : '');
            view = result;
            if (!query && !typed) { setPath(result.path, result.real); try { localStorage.setItem(LAST, result.path); } catch {} }
            paint();
          } catch (err) {
            if (mine !== seq || !dialog.open) return;
            if (!view && folder && !fromPath) { load(''); return; }   /* the remembered folder is gone: start at home */
            error.textContent = err.message;
            error.hidden = false;
          } finally {
            if (mine === seq) {
              navigating = false;
              submit.disabled = q.disabled = list.inert = false;
              list.removeAttribute('aria-busy');
            }
          }
        };
        const go = (folder, fromPath = false) => { q.value = ''; typed = false; clearTimeout(timer); return load(folder,'',fromPath); };
        dialog.querySelector('[data-go-to-path]').onclick = () => {
          const value = path.value===pickedPath ? pickedPath : enteredPath(path.value);
          if (!value?.startsWith('/')) {
            error.textContent = 'Enter an absolute folder path.';
            error.hidden = false;
            path.focus();
            return;
          }
          void go(value,true);
        };
        function paint() {
          const parts = view.path === view.home ? [] : view.path.slice(view.home.length + 1).split('/');
          crumbs.innerHTML = [['Home', view.home], ...parts.map((p, i) => [p, view.home + '/' + parts.slice(0, i + 1).join('/')])]
            .map(([label, folder], i, all) => i === all.length - 1 && !view.query
              ? `<span class="ws-fp-crumb" aria-current="location">${esc(label)}</span>`
              : `<button type="button" class="ws-fp-crumb" data-go="${esc(folder)}">${esc(label)}</button>`)
            .join('<span class="ws-fp-sep" aria-hidden="true">›</span>') +
            (view.query ? `<span class="ws-fp-sep" aria-hidden="true">›</span><span class="ws-fp-crumb" aria-current="location">Search “${esc(view.query)}”</span>` : '');
          list.api.clear();   /* item values are positions, so a new listing starts with nothing chosen */
          list.innerHTML = view.folders.map((f, i) =>
            `<ui-listbox-item class="ws-fp-row" value="${i}" label="${esc(f.name)}" title="${esc(f.real)}">${ENV_IC.folder}` +
            `<span class="ws-fp-name">${esc(f.name)}${view.query ? `<small>${esc(f.path.slice(view.home.length + 1, f.path.lastIndexOf('/')) || 'Home')}</small>` : ''}</span>` +
            (f.git ? `<span class="ws-fp-git">${ENV_IC.branch}Git</span>` : '') +
            `<button type="button" class="ws-fp-open" data-open="${i}" tabindex="-1" aria-label="Open ${esc(f.name)}">›</button></ui-listbox-item>`).join('');
          empty.hidden = !!view.folders.length;
          empty.textContent = view.query ? 'No matching folders' : 'No folders here';
          note.hidden = !view.truncated;
          note.textContent = 'Showing the first matches. Open a folder to search inside it.';
        }
        const chosen = () => list.value == null ? -1 : +list.value;
        const open = i => { const f = view?.folders[i]; if (f) go(f.path); };
        const up = () => { if (view?.query) go(view.path); else if (view?.parent) go(view.parent); };
        list.addEventListener('valuechange', e => { const f = view?.folders[+e.detail.value]; if (e.detail.value != null && f) setPath(f.path, f.real); });
        dialog.addEventListener('click', e => {
          const target = e.target.closest('[data-go]');
          if (target) { go(target.dataset.go); return; }
          const opener = e.target.closest('[data-open]');
          if (opener) { open(+opener.dataset.open); return; }
          /* a second tap on the chosen folder opens it, for touch screens without double-click */
          const row = e.target.closest('.ws-fp-row');
          if (row && pressedChosen && e.detail < 2 && matchMedia('(hover:none)').matches) open(chosen());
        });
        list.addEventListener('pointerdown', e => { pressedChosen = !!e.target.closest('.ws-fp-row[data-selected]'); }, true);
        list.addEventListener('dblclick', e => { if (e.target.closest('.ws-fp-row')) open(chosen()); });
        /* ui-sdk moves through the list (arrows, Home, End, Page keys, typing); these are the picker's own keys, taken before it sees them */
        list.addEventListener('keydown', e => {
          const k = e.key;
          if (k === 'ArrowDown' && e.metaKey || k === 'ArrowRight') { if (chosen() >= 0) open(chosen()); }
          else if (k === 'ArrowUp' && e.metaKey || k === 'ArrowLeft' || k === 'Backspace') up();
          else if (k === 'ArrowUp' && chosen() <= 0) q.focus();
          else if (k === 'Enter') form.requestSubmit();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }, true);
        q.addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(() => view && load(view.path, q.value.trim()), 250);
        });
        q.addEventListener('keydown', e => {
          if (e.key === 'ArrowDown' && view?.folders.length) { e.preventDefault(); list.api.setValue('0'); list.querySelector('.ws-fp-row')?.focus(); }
          else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); if (view) load(view.path, q.value.trim()); }
          else if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); go(view?.path || ''); }
        });
        let start = '';
        try { start = localStorage.getItem(LAST) || ''; } catch {}
        load(start);
        const native = dialog.querySelector('[data-native-folder]');
        if (native) native.onclick = async () => {
          native.disabled = true;
          try {
            const result = await browse();
            if (!dialog.open || !dialog.isConnected) return;
            if (!result?.ok) throw Error(result?.error || 'Could not choose a folder.');
            if (result.path) {
              finish(dialog, result.path);
              dialog.close();
            }
          } catch (err) {
            if (!dialog.open) return;
            error.textContent = err.message;
            error.hidden = false;
          } finally { native.disabled = false; }
        };
      },
      onSubmit(form, dialog) {
        clearTimeout(timer);
        if (navigating) return 'Wait for the folder to open.';
        const folder = enteredPath(form.elements.path.value);
        if (!folder.startsWith('/')) return 'Enter an absolute folder path.';
        finish(dialog, folder);
        return true;
      },
    });
  };

  H.workspace.isRemoteHost = () => !window.heliosDesktop && !['localhost', '127.0.0.1', '::1', ''].includes(location.hostname);

  const ENV_IC = {
    computer: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="8.5" rx="1.5"/><path d="M5.5 13.5h5M8 11v2.5"/></svg>',
    cloud: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.8 12.5h6.7a2.5 2.5 0 0 0 .3-4.98A3.8 3.8 0 0 0 4.4 6.7a2.8 2.8 0 0 0 .4 5.8Z"/></svg>',
    worktree: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.5h3.8l1.2 1.3h7a1 1 0 0 1 1 1v5.7a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z"/><path d="M6.2 9.5h3.6"/></svg>',
    chat: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.2h10a1.2 1.2 0 0 1 1.2 1.2v5.4a1.2 1.2 0 0 1-1.2 1.2H7l-3 2.2V12H3a1.2 1.2 0 0 1-1.2-1.2V5.4A1.2 1.2 0 0 1 3 4.2Z"/></svg>',
    folder: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.2h4l1.2 1.4h6.8a1 1 0 0 1 1 1v5.9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1v-7.3a1 1 0 0 1 1-1Z"/></svg>',
    branch: '<svg class="ws-env-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="3.5" r="1.6"/><circle cx="5" cy="12.5" r="1.6"/><circle cx="11.5" cy="5.5" r="1.6"/><path d="M5 5.1v5.8M11.5 7.1c0 2.3-2 3.3-6.5 3.3"/></svg>',
    chev: '<svg class="ws-env-chev" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3"/></svg>',
  };

  H.workspace.createEnvBar = function createEnvBar(handlers) {
    const esc = H.h.esc;
    const bar = document.createElement('div');
    bar.className = 'ws-env-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Workspace environment and permissions');

    const mkBtn = (cls, hasMenu = true) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ws-env-btn ' + cls;
      if (hasMenu) b.setAttribute('aria-haspopup', 'menu');
      return b;
    };
    const targetBtn = mkBtn('ws-env-target');
    const folderBtn = mkBtn('ws-env-folder');
    const branchBtn = mkBtn('ws-env-branch');
    branchBtn.hidden = true;
    const spacer = document.createElement('span');
    spacer.className = 'ws-env-spacer';
    const changesBtn = mkBtn('ws-env-changes', false);
    changesBtn.hidden = true;
    const permBtn = mkBtn('ws-env-perm');
    if (handlers.projectModeAttr) permBtn.dataset.wp = 'mode';

    bar.append(targetBtn, folderBtn, branchBtn, spacer, changesBtn, permBtn);
    /* This Computer and the folder sit beside the + in the composer, not above it */
    function placeInTools(tools) {
      if (!tools) return;
      targetBtn.classList.add('ws-env-docked');
      folderBtn.classList.add('ws-env-docked');
      const plus = tools.querySelector('.ws-link-btn');
      if (plus) plus.after(targetBtn, folderBtn);
      else tools.prepend(targetBtn, folderBtn);
      syncBar();
    }
    function syncBar() {
      bar.hidden = ![...bar.children].some(c => c !== spacer && !c.hidden);
    }
    targetBtn.onclick = () => handlers.onTarget?.(targetBtn);
    folderBtn.onclick = () => handlers.onFolder?.(folderBtn);
    branchBtn.onclick = () => handlers.onBranch?.(branchBtn);
    changesBtn.onclick = () => handlers.onChanges?.(changesBtn);
    permBtn.onclick = () => handlers.onPermissions?.(permBtn);

    function update({ target = 'computer', folderName = '', folderPath = '', branch = '', dirty = 0, mode = 'default', hidePermissions = false, hideFolder = false, permMuted = false, permNote = '' } = {}) {
      const targetMeta = target === 'worktree'
        ? { ic: ENV_IC.worktree, label: 'Worktree', tip: 'Working in an isolated Git worktree' }
        : target === 'cloud'
          ? { ic: ENV_IC.cloud, label: 'Cloud', tip: 'Run on Mac Studio via Tailscale (cloud models enabled)' }
          : target === 'chat'
            ? { ic: ENV_IC.chat, label: 'Chat only', tip: 'General chat without a project folder' }
            : { ic: ENV_IC.computer, label: 'This Computer', tip: 'Mac Studio (cloud models and local folders enabled)' };
      targetBtn.innerHTML = targetMeta.ic + '<span class="ws-env-label">' + esc(targetMeta.label) + '</span>' + ENV_IC.chev;
      targetBtn.title = targetMeta.tip;
      targetBtn.setAttribute('aria-label', 'Environment: ' + targetMeta.label);

      folderBtn.hidden = !!hideFolder;
      if (!hideFolder) {
        const fText = folderName || 'Select folder';
        folderBtn.classList.toggle('is-empty', !folderName);
        folderBtn.innerHTML = ENV_IC.folder + '<span class="ws-env-label">' + esc(fText) + '</span>' + ENV_IC.chev;
        folderBtn.title = folderPath || 'Choose a project folder';
        folderBtn.setAttribute('aria-label', folderName ? 'Folder: ' + folderName : 'Select folder');
      }

      branchBtn.hidden = !branch;
      if (branch) {
        branchBtn.innerHTML = ENV_IC.branch + '<span class="ws-env-label">' + esc(branch) + '</span>' + ENV_IC.chev;
        branchBtn.title = 'Branch: ' + branch;
        branchBtn.setAttribute('aria-label', 'Git branch: ' + branch);
      }

      changesBtn.hidden = !(dirty > 0);
      if (dirty > 0) {
        changesBtn.textContent = dirty + (dirty === 1 ? ' change' : ' changes');
        changesBtn.title = 'Review uncommitted Git changes';
      }

      permBtn.hidden = !!hidePermissions;
      if (handlers.projectModeAttr) {
        if (hidePermissions) delete permBtn.dataset.wp;
        else permBtn.dataset.wp = 'mode';
      }
      if (!hidePermissions) {
        const info = (H.LOCAL_PERMISSIONS || []).find(m => m[0] === mode) || (H.LOCAL_PERMISSIONS || [])[1] || ['default', 'Default'];
        const icon = (H.PERM_SVG && (H.PERM_SVG[mode] || H.PERM_SVG.default)) || '';
        permBtn.classList.toggle('is-muted', !!permMuted);
        permBtn.innerHTML = icon + '<span class="ws-env-label">' + esc(info[1]) + '</span>' + ENV_IC.chev;
        permBtn.title = 'Local Permissions: ' + info[1] + (permNote ? ' — ' + permNote : '');
        permBtn.setAttribute('aria-label', 'Local Permissions: ' + info[1]);
      }
      syncBar();
    }

    return { el: bar, targetBtn, folderBtn, branchBtn, changesBtn, permBtn, update, placeInTools };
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
