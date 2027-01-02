/* Chat windows for the Chats workspace: one saved chat (or a new one) per window, with its own model,
   effort and Force local. Replies stream through H.chat.reply into nodes this pane owns. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const ic = H.icon;
  let count = 0;
  const cloudModels = new Set(['Claude','Codex','Antigravity']);
  const modelStore = 'helios.workspace.model-versions';
  function modelVersions() {
    try { return new Map(JSON.parse(localStorage.getItem(modelStore) || '[]')); }
    catch { return new Map(); }
  }
  /* the record's copy of a reply: as shown, or, for a stopped or failed one, what arrived (maybe a little more) then the brain's marker */
  const CUT = '> Reply interrupted';
  const saved = (text, shown) => text === shown || (text.endsWith(CUT) && text.slice(0, -CUT.length).trimEnd().startsWith(shown));
  /* Helios's turns render as Markdown; Daniel's stay as typed */
  function entry(role, text) {
    const node = document.createElement('div');
    node.className = 'entry ' + role;
    if (role === 'ai') { node.dataset.wsReply = ''; H.markdown(node, text, true); return node; }
    const p = node.appendChild(document.createElement('p'));
    p.style.whiteSpace = 'pre-wrap'; p.textContent = text;
    return node;
  }
  H.workspace.register('chat', (leaf, win) => {
    const n = ++count, st = { chatId: leaf.id || undefined };
    let model = H.prefs.model(), version = '', effort = H.prefs.effort(), local = false, note = null, nodes = [], baseline = null, shown = null;
    let envTarget = H.workspace.isRemoteHost?.() ? 'cloud' : 'computer', folderPath = '', branchName = '', branchBases = [], worktreeStart = 'HEAD', branchSeq = 0;
    let permMode = H.prefs.localPermissions(), permTouched = false, creatingProject = false;
    let modelChoiceChanged = false, pendingModelChoice, modelLookup, disposed = false;
    const remembered = st.chatId && modelVersions().get(st.chatId);
    if (H.acceptsChatModel(remembered?.provider,remembered?.version)) {
      model=remembered.provider;
      version=remembered.version;
      effort=remembered.effort || effort;
    }
    const thoughts = new Map();   /* a reply's text -> its thinking fold: live only, so it moves onto the saved reply instead of being lost */
    const record = () => st.chatId && H.data.list('chats').find(c => c.id === st.chatId);
    const node = document.createElement('div');
    node.className = 'ws-pane';
    node.innerHTML = `<div class="ws-log cx-log" role="log"><div class="ws-rec"></div><div class="cx-new"></div></div>` +
      `<div class="ws-dock"><div class="composer chat-compose"><div class="ws-ctx"></div><div class="comp-input">` +
      `<label class="sr-only" for="ws-in-${n}">Message</label><textarea id="ws-in-${n}" rows="1" placeholder="Ask Helios…"></textarea>` +
      `<div class="ws-compose-tools comp-foot">` +
      `<button class="comp-chip" type="button" data-cx="local" aria-pressed="false">Force local</button></div>` +
      `<div class="ws-compose-actions">` +
      H.effortChip('data-cx="model"', model, effort) +
      `<button class="round-btn send" type="button" aria-label="Send" data-cx="send">${ic('arrow-up')}</button>` +
      `<button class="round-btn mic" type="button" aria-pressed="false" aria-label="Talk to Helios" data-cx="mic">${ic('mic')}</button></div></div></div></div>`;
    const log = node.querySelector('.ws-log'), rec = node.querySelector('.ws-rec'), live = node.querySelector('.cx-new'), ta = node.querySelector('textarea');
    const composer = node.querySelector('.composer'), chip = node.querySelector('[data-cx="model"]'), localChip = node.querySelector('[data-cx="local"]');
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
    const updateDraft = () => { grow(); win.save(); };
    const paintChips = () => { H.paintModelChip(chip, model, effort, version); localChip.setAttribute('aria-pressed', String(local)); };
    function rememberVersion() {
      if (!st.chatId) return;
      const entries=modelVersions();
      const hadVersion=entries.delete(st.chatId);
      if (!version && !hadVersion) return;
      if (version) entries.set(st.chatId,{provider:model,version,effort});
      try { localStorage.setItem(modelStore,JSON.stringify([...entries].slice(-200))); } catch {}
    }
    function paintVersion() {
      paintChips();
      if (version) void H.loadExactModelCaps(model,version).then(paintChips);
    }
    const modelSelectionPath = id => '/api/chats/' + encodeURIComponent(id) + '/model-selection';
    function loadModelChoice() {
      if (!H.live || !st.chatId) return;
      let timeout;
      const remote=H.call('GET',modelSelectionPath(st.chatId)).catch(()=>null);
      modelLookup=Promise.race([remote,new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),4000);})])
        .then(result=>{
          if (disposed || modelChoiceChanged || result?.configured!==true) return;
          const chosen=result.selection;
          if (chosen && cloudModels.has(chosen.provider) && H.EFFORTS.some(([name])=>name===chosen.effort) &&
            (chosen.version==='' || H.acceptsChatModel(chosen.provider,chosen.version))) {
            model=chosen.provider; version=chosen.version; effort=chosen.effort;
          } else if (chosen===null && version) {
            model=H.prefs.model(); version=''; effort=H.prefs.effort();
          } else return;
          paintVersion();
          rememberVersion();
          win.save();
        }).finally(()=>{clearTimeout(timeout);modelLookup=null;});
    }
    const options = () => ({chatId:st.chatId,choice:model,model:version || undefined,effort,
      forceLocal:local,context:note ? [note.ref] : []});

    /* the saved transcript, then this window's turns until the record holds them. A saved turn replaces every live turn before it:
       those are saved earlier or never will be (a failed send, a briefing read aloud). A failed turn keeps its Retry while it is the latest,
       and a turn offering Ask locally stays live only while it is the last pair in the record. */
    function settle(messages) {
      if (!nodes.length || st.busy || !messages) return;
      let used = 0, at = baseline.length;
      for (let s = 0; s < nodes.length;) {
        const user = nodes[s], reply = nodes[s + 1]?.matches('.me') === false ? nodes[s + 1] : null, end = s + (reply ? 2 : 1);   /* a spoken turn may have no reply */
        const prompt = user.querySelector('p')?.textContent.trimEnd(), answer = reply?._md?.trimEnd() || '';
        const offer = reply?.querySelector(':scope > .chat-private');
        let i = !offer && reply?.querySelector(':scope > button') ? -1 : messages.findIndex((m, k) => k >= at && m.role === 'user' && m.text === prompt && messages[k + 1]?.role === 'assistant' && saved(messages[k + 1].text, answer));
        if (offer && i + 2 >= messages.length) i = -1;
        if (i >= 0) { at = i + 2; used = end; const fold = reply?.querySelector(':scope > .chat-thought:not([hidden])'); if (fold) thoughts.set(messages[i + 1].text, fold); }
        s = end;
      }
      if (!used) return;
      nodes.splice(0, used).forEach(x => x.remove());
      baseline = nodes.length ? messages.slice(0, at) : messages;
    }
    function draw() {
      const messages = record()?.messages;
      settle(messages);
      const list = nodes.length ? baseline : messages || [];
      if (list !== shown || list.length !== rec.childElementCount) {
        shown = list;
        rec.replaceChildren(...list.map(m => {
          const e = entry(m.role === 'user' ? 'me' : 'ai', m.text);
          if (m.role !== 'user' && thoughts.has(m.text)) e.insertBefore(thoughts.get(m.text), e.querySelector(':scope > .md'));
          if (m.target) { const who = document.createElement('div'); who.className = 'who'; who.textContent = H.chat.header(m); e.prepend(who); }
          if (m.sources) { const s = document.createElement('div'); s.className = 'chat-sources'; s.innerHTML = H.chat.sources(m.sources); e.appendChild(s); }
          return e;
        }));
      }
      if (!list.length && !nodes.length) rec.innerHTML = '<p class="ws-empty">Ask anything, or type @ to bring in a note.</p>';
    }
    const scroll = () => {
      if (!st.busy) draw();   /* a reply that ends after the record reloaded settles now, not at the next reload */
      if (st.chatId && st.chatId !== win.leaf.id) {
        rememberVersion();
        win.rekey({ kind: 'chat', id: st.chatId });
        if (H.live && pendingModelChoice) {
          const selection=pendingModelChoice;
          pendingModelChoice=undefined;
          H.call('PATCH',modelSelectionPath(st.chatId),{selection}).catch(e=>H.toast(e.message));
        }
      }
      H.chat.controls(composer, st); win.refresh();
      log.scrollTop = log.scrollHeight;
    };
    function turn(user) {
      if (!nodes.length) baseline = record()?.messages || [];
      rec.querySelector('.ws-empty')?.remove();
      const u = entry('me', user); nodes.push(u); live.appendChild(u);
      return u;
    }
    const dock = node.querySelector('.ws-dock');
    const links = H.workspace.attachTools({ pane: node, dock, textarea: ta, onChange: updateDraft });
    const folderLabel = p => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
    const envBar = H.workspace.createEnvBar({
      onTarget(anchor) {
        H.popMenu(anchor, [
          { head: 'Environment' },
          { label: 'This Computer', sub: 'Work on this Mac (cloud models & local folders allowed)', checked: envTarget === 'computer', run() { envTarget = 'computer'; paintEnv(); win.save(); } },
          { label: 'Cloud (Mac Studio)', sub: 'Use cloud models & Mac Studio folders via Tailscale', checked: envTarget === 'cloud', run() { envTarget = 'cloud'; if (local) { local = false; paintChips(); } paintEnv(); win.save(); } },
          { label: 'Worktree', sub: 'Start in an isolated Git worktree', checked: envTarget === 'worktree', run() { envTarget = 'worktree'; paintEnv(); win.save(); if (!folderPath) H.workspace.pickFolder(selectFolder); } },
          { label: 'Chat only', sub: 'General chat without a local folder', checked: envTarget === 'chat', run() { envTarget = 'chat'; folderPath = ''; branchName = ''; branchBases = []; worktreeStart = 'HEAD'; paintEnv(); win.save(); } },
          ...(folderPath ? [{ sep: true }, { label: 'View branch & worktree graph', icon: 'git', run: () => win.openSideTab?.('graph') }] : []),
        ], it => it.run?.(), { label: 'Environment' });
      },
      onFolder(anchor) {
        const known = H.workspace.knownFolders?.() || [];
        const items = [
          { head: 'Project folder' },
          ...known.slice(0, 12).map(p => ({
            label: folderLabel(p), sub: p, checked: p === folderPath, icon: 'folder',
            run: () => selectFolder(p),
          })),
          ...(!known.length ? [{ label: 'No recent folders', disabled: true }] : []),
          { sep: true },
          { label: 'Browse folder…', icon: 'plus', run: () => H.workspace.pickFolder(selectFolder) },
        ];
        if (folderPath) {
          const existing = H.workspace.projects?.().find(x => (x.projectRoot === folderPath || x.cwd === folderPath) && !x.archived);
          if (existing) items.push({ label: 'Open existing session', icon: 'terminal', run: () => H.workspace.open({ kind: 'project', id: existing.id }, 'tab') });
          items.push({ label: 'Clear folder (Chat only)', run() { envTarget = 'chat'; folderPath = ''; branchName = ''; branchBases = []; worktreeStart = 'HEAD'; paintEnv(); win.save(); } });
        }
        H.popMenu(anchor, items, it => it.run?.(), { label: 'Select folder' });
      },
      onBranch(anchor) {
        const prefix = 'refs/heads/';
        const others = branchBases.filter(ref => ref.slice(prefix.length) !== branchName).slice(0, 15);
        H.popMenu(anchor, [
          { head: 'Git branch' },
          { label: branchName || 'Current branch', checked: worktreeStart === 'HEAD', run() { worktreeStart = 'HEAD'; paintEnv(); } },
          ...others.map(ref => ({
            label: ref.slice(prefix.length),
            sub: 'Start worktree from this branch',
            checked: worktreeStart === ref,
            run() { envTarget = 'worktree'; worktreeStart = ref; branchName = ref.slice(prefix.length); paintEnv(); win.save(); H.toast('Will start a worktree from ' + branchName + ' on send'); },
          })),
          { sep: true },
          { label: 'View branch & worktree graph', icon: 'git', run: () => win.openSideTab?.('graph') },
          { label: 'Switch branch in folder…', icon: 'git', run: () => openAndSwitchBranch() },
          { label: 'Start in new worktree', icon: 'plus', run() { envTarget = 'worktree'; worktreeStart = 'HEAD'; paintEnv(); win.save(); } },
        ], it => it.run?.(), { label: 'Git branch' });
      },
      onPermissions(anchor) {
        H.openPermissionsMenu(anchor, permMode, mode => { permMode = mode; permTouched = true; paintEnv(); win.save(); });
      },
    });
    composer.prepend(envBar.el);
    dock.querySelector('.ws-compose-actions .send')?.before(envBar.permBtn);
    envBar.placeInTools(dock.querySelector('.ws-compose-tools'));
    function paintEnv() {
      envBar.update({
        target: envTarget,
        folderName: folderPath ? folderLabel(folderPath) : '',
        folderPath,
        branch: branchName,
        mode: permMode,
        hideFolder: envTarget === 'chat',
        hidePermissions: envTarget === 'chat',
        permMuted: !folderPath,
        permNote: !folderPath ? 'applies once a folder is selected' : '',
      });
    }
    async function openProjectInFolder(targetFolder, { exactCwd = false, placement, afterOpen } = {}) {
      if (!targetFolder || !H.live || creatingProject) return;
      creatingProject = true;
      try {
        const existing = H.workspace.projects?.().find(x => (exactCwd ? x.cwd === targetFolder : (x.projectRoot === targetFolder || x.cwd === targetFolder)) && !x.archived);
        let targetId = existing?.id;
        if (!targetId) {
          const effortMap = { Low: 'low', Medium: 'medium', High: 'high', 'Extra high': 'xhigh', Max: 'max' };
          const backend = local && !/^Local /.test(model) ? 'Local general' : model;
          const created = await H.call('POST', '/api/harness/sessions', {
            cwd: targetFolder,
            backend,
            ...(version && ['Claude', 'Codex', 'Antigravity'].includes(backend) ? { model: version } : {}),
            mode: permMode,
            effort: effortMap[effort] || 'medium',
          });
          targetId = created.id;
          H.addViews('chats', { [targetId]: H.workspace.view });
          await H.workspace.refreshProjects?.();
        }
        const hasExistingChat = !!(st.chatId && record()?.messages?.length);
        H.workspace.open({ kind: 'project', id: targetId }, placement || (hasExistingChat ? 'tab' : 'focus'));
        afterOpen?.(targetId);
      } catch (err) {
        H.toast(err.message);
      } finally {
        creatingProject = false;
      }
    }
    const openAndSwitchBranch = targetRef => openProjectInFolder(folderPath, {
      afterOpen: targetId => H.workspace.windows().find(w => w.leaf.kind === 'project' && w.leaf.id === targetId)?.pane?.chooseGitBranch?.(targetRef),
    });
    const openWorktreeSession = wtPath => openProjectInFolder(wtPath, { exactCwd: true, placement: 'tab' });
    async function inspectFolder(path) {
      const seq = ++branchSeq;
      if (!H.live || !path) { branchName = ''; branchBases = []; paintEnv(); return; }
      try {
        const res = await H.call('POST', '/api/harness/projects/worktree-bases', { folder: path });
        if (seq !== branchSeq || !node.isConnected) return;
        branchName = res?.branch || '';
        branchBases = Array.isArray(res?.bases) ? res.bases.filter(r => r.startsWith('refs/heads/')) : [];
        paintEnv();
      } catch {
        if (seq === branchSeq && node.isConnected) { branchName = ''; branchBases = []; paintEnv(); }
      }
    }
    function selectFolder(path) {
      folderPath = path;
      if (envTarget === 'chat') envTarget = H.workspace.isRemoteHost?.() ? 'cloud' : 'computer';
      branchName = ''; branchBases = []; worktreeStart = 'HEAD';
      paintEnv();
      win.save();
      inspectFolder(path);
    }
    paintEnv();

    async function send() {
      if (modelLookup) await modelLookup;
      if (disposed) return;
      if (links.reading()) { H.toast('Wait for the file to finish loading'); return; }
      const linked = links.format();
      const raw = ta.value.trim();
      const text = (/^\/debate(?:\s|$)/i.test(raw) ? [raw, linked] : [linked, raw]).filter(Boolean).join('\n\n');
      if (!text) { ta.focus(); return; }
      if (st.busy || creatingProject || H.hold(ta, send)) return;
      if (folderPath && H.live) {
        creatingProject = true;
        const savedRaw = ta.value;
        const pendingLinks = links.take();
        ta.value = ''; updateDraft();
        const effortMap = { Low: 'low', Medium: 'medium', High: 'high', 'Extra high': 'xhigh', Max: 'max' };
        const backend = local && !/^Local /.test(model) ? 'Local general' : model;
        const payload = {
          cwd: folderPath,
          backend,
          ...(version && ['Claude', 'Codex', 'Antigravity'].includes(backend) ? { model: version } : {}),
          mode: permMode,
          effort: effortMap[effort] || 'medium',
          firstMessage: text,
          ...(envTarget === 'worktree' ? { worktree: { name: 'chat-' + Math.random().toString(36).slice(2, 8), ...(worktreeStart !== 'HEAD' ? { start: worktreeStart } : {}) } } : {}),
        };
        try {
          const created = await H.call('POST', '/api/harness/sessions', payload);
          H.addViews('chats', { [created.id]: H.workspace.view });
          await H.workspace.refreshProjects?.();
          const hasExistingChat = !!(st.chatId && record()?.messages?.length);
          H.workspace.open({ kind: 'project', id: created.id }, hasExistingChat ? 'tab' : 'focus');
        } catch (err) {
          if (disposed) return;
          links.restore(pendingLinks);
          ta.value = [savedRaw,ta.value].filter(Boolean).join('\n\n'); updateDraft();
          H.toast(err.message);
        } finally {
          creatingProject = false;
        }
        return;
      }
      links.clear();
      ta.value = ''; updateDraft();
      ask({...options(),text});
    }
    st.unsent = (request, reply) => {
      const at = nodes.indexOf(reply);
      if (disposed || at < 1) return false;
      nodes.splice(at - 1, 2).forEach(x => x.remove());
      if (request.forceLocal) { local = true; paintChips(); }   /* it was for local models only, and stays so */
      ta.value = [request.text, ta.value].filter(Boolean).join('\n\n'); updateDraft();
      return true;
    };
    function ask(request) {
      turn(request.text);
      H.chat.reply(st, request, live, scroll, undefined, ask);   /* it renders the Markdown itself */
      const r = live.lastElementChild;   /* the reply itself carries _md, which settle() compares with the record */
      nodes.push(r); r.dataset.wsReply = '';
      if (request.forceLocal) r.dataset.wsLocal = '';   /* a forced-local turn stays local even if the chip is turned off */
      scroll();
    }
    const renderNote = () => H.chat.noteChip(node.querySelector('.ws-ctx'), note, () => { note = null; renderNote(); win.save(); });
    const openPicker = async (focusEffort=false) => {
      if (modelLookup) await modelLookup;
      if (disposed) return;
      updateDraft();
      H.modelMenu(chip, model, null, effort, null, null, {chat:true,model:version,async apply(selection) {
        const next=H.acceptsChatModel(selection.provider,selection.model) ? selection.model : '';
        const wanted=selection.effort || effort;
        const choice=cloudModels.has(selection.provider) ? {provider:selection.provider,version:next,effort:wanted} : null;
        modelChoiceChanged=true;
        if (H.live && st.chatId) await H.call('PATCH',modelSelectionPath(st.chatId),{selection:choice});
        else pendingModelChoice=choice;
        model=selection.provider;
        version=next;
        effort=wanted;
        for (const [key,on] of Object.entries(selection.flags)) H.prefs.set(key,on ? '1' : '');
        paintChips();
        rememberVersion();
        win.save();
      }},focusEffort);
    };
    const unbindNotes = H.chat.bindNotes(ta, 'ws-note-' + n, picked => { note = picked; renderNote(); updateDraft(); });
    const unbindSlash = H.chat.bindCommands(ta, 'ws-slash-' + n, { selection: () => ({model, version}), model: openPicker, effort: () => openPicker(true), local: () => localChip.click(), send,
      newChat: () => H.workspace.open({ kind: 'chat', id: '' }, 'right'), project: H.workspace.newProject && (() => H.workspace.newProject()) });
    ta.addEventListener('input', updateDraft);
    ta.addEventListener('focus', grow);
    ta.addEventListener('keydown', e => H.chatKeys.handle(e, send));
    node.addEventListener('click', e => {
      const b = e.target.closest('[data-cx]');
      if (!b) return;
      if (b.dataset.cx === 'send') { if (st.busy) st.controller?.abort(); else send(); }
      else if (b.dataset.cx === 'local') { local = !local; paintChips(); updateDraft(); }
      else if (b.dataset.cx === 'model') openPicker();
    });
    if (H.voice) H.voice.bind(node.querySelector('[data-cx="mic"]'), () => {
      let reply, thought;
      return {
        get request() { return modelLookup ? modelLookup.then(options) : options(); },
        receive(event, data) {
          if (event === 'heard' && data.text) turn(data.text);
          if ((event === 'text' || event === 'thinking') && !reply) { reply = entry('ai', ''); nodes.push(reply); live.appendChild(reply); thought = H.chat.thought(); reply.insertBefore(thought.el, reply.querySelector(':scope > .md')); }
          if (event === 'thinking') thought.think(data.t);
          if (event === 'done' || event === 'error') thought?.settle();
          if (event === 'text') { thought.settle(); H.markdown(reply, reply._md + data.t, true); }   /* spoken replies come in a few sentences: paint each at once */
          scroll();
        }
      };
    });
    const off = H.on('data', ({ type }) => { if (type === 'chats') { draw(); H.chat.controls(composer, st); } });
    const offPrefs = H.on('prefs', ({ key }) => {
      if (key === 'localPermissions' && !permTouched) { permMode = H.prefs.localPermissions(); paintEnv(); }
    });
    const find = H.workspace.chatFind(node, log);
    const patch = (body, done) => H.call('PATCH', '/api/chats/' + encodeURIComponent(st.chatId), body).then(() => done && H.toast(done), e => H.toast(e.message));
    const transcript = () => (record()?.messages || []).map(m => `**${m.role === 'user' ? 'Daniel' : 'Helios'}:** ${m.text}`).join('\n\n');
    function copy() {
      const text = transcript();
      Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => H.toast('Copied conversation'), () => H.toast('Couldn’t copy the conversation'));
    }
    async function branch() {
      try {
        const r = await H.call('POST', '/api/chats/' + encodeURIComponent(st.chatId) + '/branch', {});
        H.addViews('chats', { [r.id]: H.workspace.view });
        H.workspace.open({ kind: 'chat', id: r.id }, 'tab'); H.toast('Branched to a new chat');
      } catch (e) { H.toast(e.message); }
    }
    /* notes live on the pages of sections and pillars you added; the note is local-only like every page note */
    function saveNote() {
      const pages = H.data.list('spaces').flatMap(s => s.pages.map(p => ({ key: s.kind === 'pillar' ? `pillars/${s.id}:${p.id}` : `${s.id}/${p.id}`, label: `${s.label}: ${p.label}` })));
      if (!pages.length) { H.toast('Add a section or pillar page first; notes live on its pages.'); return; }
      const opts = pages.map(p => `<option value="${H.h.esc(p.key)}">${H.h.esc(p.label)}</option>`).join('');
      H.openDialog({ title: 'Save chat as note', submit: 'Save note',
        fields: H.dialogField('Title', 'title', '', '', record()?.title || 'Chat') + `<label class="field"><span>Page</span><select class="input" name="folder">${opts}</select><span class="hint">Saved as a private markdown file in your vault.</span></label>`,
        onSubmit(form) {
          const title = form.querySelector('[name="title"]').value.trim(), folder = form.querySelector('[name="folder"]').value;
          if (!title) return 'Give the note a title.';
          H.call('POST', '/api/notes', { folder, title, body: transcript() }).then(() => H.toast('Saved as a note'), e => H.toast(e.message));
          return true;
        } });
    }
    draw(); paintVersion(); loadModelChoice(); H.chat.controls(composer, st);
    function renameChat() {
      const r = record();
      if (!st.chatId || !r) { H.toast('Send a message to save this chat first.'); return; }
      H.openDialog({
        title: 'Rename chat',
        fields: H.dialogField('Name', 'title', '', '', r.title || ''),
        submit: 'Rename',
        onSubmit(form) {
          const title = form.querySelector('[name="title"]').value.trim();
          if (!title) return 'Give the chat a name.';
          H.call('PATCH', '/api/chats/' + encodeURIComponent(st.chatId), { title }).catch(e => H.toast(e.message));
          return true;
        },
      });
    }
    return {
      node,
      title: () => record()?.title || 'New chat',
      state: () => st.busy ? 'run' : '',
      get copyConversationLink() { return record() ? () => H.workspace.copyConversationLink(st.chatId) : null; },
      rename: renameChat,
      canRename: () => !!(st.chatId && record()),
      isPinned: () => !!record()?.pinned,
      canPin: () => !!(st.chatId && record()),
      togglePin: () => { const r = record(); if (r) patch({ pinned: !r.pinned }, r.pinned ? 'Chat unpinned' : 'Chat pinned'); },
      isArchived: () => !!record()?.archived,
      canArchive: () => !!(st.chatId && record()),
      toggleArchive: () => { const r = record(); if (r) patch({ archived: !r.archived }, r.archived ? 'Chat restored' : 'Chat archived'); },
      getFolder: () => folderPath || '',
      pickFolder: () => H.workspace.pickFolder(selectFolder),
      getBranch: () => branchName || '',
      getGitGraph: limit => folderPath ? H.call('POST', '/api/harness/projects/git-graph', { folder: folderPath, ...(limit ? { limit } : {}) }) : Promise.resolve(null),
      chooseGitBranch: ref => openAndSwitchBranch(ref),
      openWorktreeSession,
      startWorktreeFrom: (ref, name) => {
        envTarget = 'worktree';
        worktreeStart = ref || 'HEAD';
        if (name) branchName = name;
        paintEnv();
        win.save();
        H.toast(name ? 'Will start a worktree from ' + name + ' on send' : 'Will start a new worktree on send');
      },
      getModelLabel: () => version ? `${model} · ${version}` : `${model} (${effort})`,
      getPermLabel: () => envTarget === 'chat' ? 'Chat only' : ((H.LOCAL_PERMISSIONS || []).find(m => m[0] === permMode)?.[1] || 'Default'),
      get branchChat() { return st.chatId && record() ? branch : null; },
      copyTranscript: () => {
        if (!record()) { H.toast('Nothing to copy yet'); return; }
        copy();
      },
      saveNote,
      findInChat: () => find.open(),
      getSummaryData() {
        const msgs = record()?.messages || [];
        return {
          title: record()?.title || 'New chat',
          count: msgs.length,
          folderPath: folderPath || '',
          branchName: branchName || '',
          model: version ? `${model} (${version})` : `${model} (${effort})`,
          permMode: envTarget === 'chat' ? 'Chat only' : ((H.LOCAL_PERMISSIONS || []).find(m => m[0] === permMode)?.[1] || 'Default'),
          transcript: transcript(),
        };
      },
      extraMenu: () => {
        const r = record();
        return [
          { label: 'Find in chat', icon: 'search', disabled: !st.chatId || !r, run: () => find.open() },
          { label: 'Save as note', disabled: !st.chatId || !r, run: saveNote },
          ...(st.chatId && r ? [{ label: 'Move to Trash', icon: 'trash', run: () => H.trashChat(st.chatId) }] : []),
        ];
      },
      menu: () => {
        const r = record();
        const chooseFolder = { label: 'Choose project folder…', icon: 'folder', run: () => H.workspace.pickFolder(selectFolder) };
        if (!st.chatId || !r) return [chooseFolder];
        return [
        chooseFolder,
        { label: 'Rename', run: renameChat },
        { label: 'Find in chat', icon: 'search', run: () => find.open() },
        { label: r.pinned ? 'Unpin chat' : 'Pin chat', icon: 'pin', run: () => patch({ pinned: !r.pinned }, r.pinned ? 'Chat unpinned' : 'Chat pinned') },
        { label: 'Branch to new chat', run: branch },
        { label: 'Copy link', run: () => H.workspace.copyConversationLink(st.chatId) },
        { label: 'Copy as Markdown', run: copy },
        { label: 'Save as note', run: saveNote },
        { label: 'Remember my last message', disabled: !r.messages?.some(m => m.role === 'user'), run: () => H.memory.fromChat(r) },
        { label: r.archived ? 'Restore chat' : 'Archive chat', icon: 'archive', run: () => patch({ archived: !r.archived }, r.archived ? 'Chat restored' : 'Chat archived') },
        { label: 'Move to Trash', icon: 'trash', run: () => H.trashChat(st.chatId) }
        ];
      },
      appendDraft(text, focus = true) { ta.value += text; updateDraft(); if (focus) ta.focus(); },
      chooseMode: () => envBar.permBtn.click(),
      level: () => local ? 'local' : record()?.sensitivity || 'cloud',
      takesLocal: () => true,
      forceLocal() { local = true; paintChips(); win.save(); },
      save: () => ({
        model, ...(version ? {version} : {}), effort, local,
        ...(envTarget !== (H.workspace.isRemoteHost?.() ? 'cloud' : 'computer') ? {envTarget} : {}),
        ...(folderPath ? {folderPath} : {}),
        ...(permTouched ? {permMode} : {}),
        ...(ta.value ? {draft: ta.value, note} : {})
      }),
      restore(saved) {
        if (typeof saved.model === 'string') model = saved.model;
        version=H.acceptsChatModel(model,saved.version) ? saved.version : '';
        if (typeof saved.effort === 'string') effort = saved.effort;
        local = saved.local === true; paintVersion();
        if (['computer', 'cloud', 'worktree', 'chat'].includes(saved.envTarget)) envTarget = saved.envTarget;
        if (typeof saved.folderPath === 'string') { folderPath = saved.folderPath; if (folderPath) inspectFolder(folderPath); }
        if (typeof saved.permMode === 'string' && (H.LOCAL_PERMISSIONS || []).some(m => m[0] === saved.permMode)) {
          permMode = saved.permMode; permTouched = true;
        }
        paintEnv();
        if (typeof saved.draft === 'string') ta.value = saved.draft;
        if (typeof saved.note?.ref === 'string' && typeof saved.note?.title === 'string') { note = saved.note; renderNote(); }
        if (ta.value) requestAnimationFrame(grow);
      },
      destroy() { disposed=true; H.hold.cancel(ta); off(); offPrefs(); unbindNotes(); unbindSlash(); find.destroy(); links.dispose(); }
    };
  });
})();
