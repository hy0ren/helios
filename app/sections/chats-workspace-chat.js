/* Chat windows for the Chats workspace: one saved chat (or a new one) per window, with its own model,
   effort and Force local. Replies stream through H.chat.reply into nodes this pane owns. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H || !H.workspace) return;
  const ic = H.icon;
  let count = 0;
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
      `<div class="ws-compose-tools comp-foot"><button class="comp-chip" type="button" data-cx="local" aria-pressed="false">Force local</button>` +
      H.effortChip('data-cx="model"', model, effort) + `</div>` +
      `<div class="ws-compose-actions">` +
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
    const options = () => ({chatId:st.chatId,choice:model,model:version || undefined,effort,
      forceLocal:local,context:note ? [note.ref] : []});

    /* the saved transcript, then this window's turns until the record holds them. A saved turn replaces every live turn before it:
       those are saved earlier or never will be (a failed send, a briefing read aloud). A failed turn keeps its Retry while it is the latest. */
    function settle(messages) {
      if (!nodes.length || st.busy || !messages) return;
      let used = 0, at = baseline.length;
      for (let s = 0; s < nodes.length;) {
        const user = nodes[s], reply = nodes[s + 1]?.matches('.me') === false ? nodes[s + 1] : null, end = s + (reply ? 2 : 1);   /* a spoken turn may have no reply */
        const prompt = user.querySelector('p')?.textContent.trimEnd(), answer = reply?._md?.trimEnd() || '';
        const i = reply?.querySelector('button') ? -1 : messages.findIndex((m, k) => k >= at && m.role === 'user' && m.text === prompt && messages[k + 1]?.role === 'assistant' && saved(messages[k + 1].text, answer));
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
      if (st.chatId && st.chatId !== win.leaf.id) { rememberVersion(); win.rekey({ kind: 'chat', id: st.chatId }); }
      H.chat.controls(composer, st); win.refresh();
      log.scrollTop = log.scrollHeight;
    };
    function turn(user) {
      if (!nodes.length) baseline = record()?.messages || [];
      rec.querySelector('.ws-empty')?.remove();
      const u = entry('me', user); nodes.push(u); live.appendChild(u);
      return u;
    }
    function send() {
      const text = ta.value.trim();
      if (!text) { ta.focus(); return; }
      if (st.busy) return;
      ta.value = ''; updateDraft();
      turn(text);
      H.chat.reply(st, {...options(),text}, live, scroll);   /* it renders the Markdown itself */
      const r = live.lastElementChild;   /* the reply itself carries _md, which settle() compares with the record */
      nodes.push(r); r.dataset.wsReply = '';
      if (local) r.dataset.wsLocal = '';   /* a forced-local turn stays local even if the chip is turned off */
      scroll();
    }
    function renderNote() {
      const box = node.querySelector('.ws-ctx'); box.replaceChildren();
      if (!note) return;
      const c = document.createElement('span'), x = document.createElement('button');
      c.className = 'comp-chip ctx'; c.textContent = note.title;
      x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove note context'); x.onclick = () => { note = null; renderNote(); win.save(); };
      c.appendChild(x); box.appendChild(c);
    }
    const openPicker = (focusEffort=false) => {
      updateDraft();
      H.modelMenu(chip, model, null, effort, null, null, {chat:true,model:version,apply(selection) {
        model=selection.provider;
        version=H.acceptsChatModel(model,selection.model) ? selection.model : '';
        effort=selection.effort || effort;
        for (const [key,on] of Object.entries(selection.flags)) H.prefs.set(key,on ? '1' : '');
        paintChips();
        rememberVersion();
        win.save();
      }},focusEffort);
    };
    const unbindNotes = H.chat.bindNotes(ta, 'ws-note-' + n, picked => { note = picked; renderNote(); updateDraft(); });
    const unbindSlash = H.chat.bindCommands(ta, 'ws-slash-' + n, { model: openPicker, effort: () => openPicker(true), local: () => localChip.click(), send,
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
        request:options(),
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
    const find = H.workspace.chatFind ? H.workspace.chatFind(node, log) : null;
    const patch = (body, done) => H.call('PATCH', '/api/chats/' + encodeURIComponent(st.chatId), body).then(() => done && H.toast(done), e => H.toast(e.message));
    const transcript = () => (record()?.messages || []).map(m => `**${m.role === 'user' ? 'Daniel' : 'Helios'}:** ${m.text}`).join('\n\n');
    function copy() {
      const text = transcript();
      Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => H.toast('Copied conversation'), () => H.toast('Couldn’t copy the conversation'));
    }
    async function branch() {
      try {
        const r = await H.call('POST', '/api/chats/' + encodeURIComponent(st.chatId) + '/branch', {});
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
    draw(); paintVersion(); H.chat.controls(composer, st);
    return {
      node,
      title: () => record()?.title || 'New chat',
      state: () => st.busy ? 'run' : '',
      get copyConversationLink() { return record() ? () => H.workspace.copyConversationLink(st.chatId) : null; },
      menu: () => {
        const r = record();
        if (!st.chatId || !r) return [{ label: 'Send a message to save this chat first', disabled: true, run() {} }];
        return [
        { label: 'Rename', run: () => H.openDialog({ title: 'Rename chat', fields: H.dialogField('Name', 'title', '', '', record()?.title || ''), submit: 'Rename',
          onSubmit(form) { const title = form.querySelector('[name="title"]').value.trim(); if (!title) return 'Give the chat a name.'; H.call('PATCH', '/api/chats/' + encodeURIComponent(st.chatId), { title }).catch(e => H.toast(e.message)); return true; } }) },
        { label: 'Find in chat', icon: 'search', disabled: !find, run: () => find.open() },
        { label: r.pinned ? 'Unpin chat' : 'Pin chat', icon: 'pin', run: () => patch({ pinned: !r.pinned }, r.pinned ? 'Chat unpinned' : 'Chat pinned') },
        { label: 'Branch to new chat', run: branch },
        { label: 'Copy link', run: () => H.workspace.copyConversationLink(st.chatId) },
        { label: 'Copy as Markdown', run: copy },
        { label: 'Save as note', run: saveNote },
        { label: r.archived ? 'Restore chat' : 'Archive chat', icon: 'archive', run: () => patch({ archived: !r.archived }, r.archived ? 'Chat restored' : 'Chat archived') },
        { label: 'Move to Trash', icon: 'trash', run: () => H.trashChat(st.chatId) }
        ];
      },
      appendDraft(text) { ta.value += text; updateDraft(); ta.focus(); },
      level: () => local ? 'local' : record()?.sensitivity || 'cloud',
      takesLocal: () => true,
      forceLocal() { local = true; paintChips(); win.save(); },
      save: () => ({ model, ...(version ? {version} : {}), effort, local, ...(ta.value ? {draft: ta.value, note} : {}) }),
      restore(saved) {
        if (typeof saved.model === 'string') model = saved.model;
        version=H.acceptsChatModel(model,saved.version) ? saved.version : '';
        if (typeof saved.effort === 'string') effort = saved.effort;
        local = saved.local === true; paintVersion();
        if (typeof saved.draft === 'string') ta.value = saved.draft;
        if (typeof saved.note?.ref === 'string' && typeof saved.note?.title === 'string') { note = saved.note; renderNote(); }
        if (ta.value) requestAnimationFrame(grow);
      },
      destroy() { off(); unbindNotes(); unbindSlash(); find?.destroy(); }
    };
  });
})();
