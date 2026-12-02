/* Project window and subagent watch/talk window views, plus preview find/diagnostics helpers. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const {
    esc, BASE, GONE, MODES, EFFORT, flagOf, TOOLS, OWN, own, carryEditsField,
    openBesideProject, folder, turnLabel, draftSeparator, record,
    organizationChanged, displayTitle, isProject, el, arg,
    composer, installPromptStash, follow, writer, commitLink, pullLocation,
    openProjectFiles, findBar,
    openPullReview, openGitReview, trackChanges,
    modelCaps, noModelCaps, capsKey,
    requestModelCaps, suggestWorktreeBranch, refresh, cacheSession,
    firstMessageDrafts, projectFind
  } = wsp;

  /* ---------- project windows ---------- */
  function previewFind(panel,slot,desktop,getHandle) {
    const button=panel.querySelector('[data-preview-find]');
    if (!button) return null;
    const bar=findBar('Find in preview');
    bar.classList.add('ws-preview-find');
    slot.before(bar);
    const input=bar.querySelector('input'), status=bar.querySelector('[role=status]');
    const [previous,next,dismiss]=bar.querySelectorAll('button');
    let version=0,timer,handle,address;
    const results = (text, hasMatches=false) => {
      status.textContent=text;
      previous.disabled=next.disabled=!hasMatches;
    };
    async function search(direction) {
      clearTimeout(timer);
      const current=++version, token=getHandle(), query=input.value;
      if (!token || bar.hidden || !query.trim()) {
        if (token) desktop.previewStopFind(token);
        results('');
        return;
      }
      results('Searching…');
      const result=await desktop.previewFind(token,query,direction).catch(()=>null);
      if (current!==version || token!==getHandle() || bar.hidden) return;
      if (!result?.ok) { results(result?.canceled ? '' : 'Search unavailable'); return; }
      results(result.matches ? `${result.ordinal} of ${result.matches}` : 'No matches',result.matches>0);
    }
    function open() {
      if (button.disabled || !getHandle()) return;
      const wasHidden=bar.hidden;
      bar.hidden=false;
      button.setAttribute('aria-expanded','true');
      input.focus(); input.select();
      if (wasHidden) void search(0);
    }
    function close(focus=false) {
      if (bar.hidden) return;
      version++; clearTimeout(timer);
      if (handle) desktop.previewStopFind(handle);
      bar.hidden=true;
      button.setAttribute('aria-expanded','false');
      results('');
      if (focus) button.focus();
    }
    button.onclick=()=>bar.hidden ? open() : close(true);
    input.oninput=()=>{
      version++; clearTimeout(timer); results(input.value.trim() ? 'Searching…' : '');
      if (!input.value.trim()) void search(0);
      else timer=setTimeout(()=>search(0),100);
    };
    input.onkeydown=event=>{
      if (event.isComposing) return;
      if (event.key==='Enter') { event.preventDefault(); void search(event.shiftKey ? -1 : 1); }
      else if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
    };
    previous.onclick=()=>search(-1);
    next.onclick=()=>search(1);
    dismiss.onclick=()=>close(true);
    const off=desktop.onPreviewOpenFind(token=>{if (token===getHandle()) open();});
    return {update(ready,url) {
      const token=getHandle(), changed=token!==handle;
      if (!ready || changed || (url && url!==address)) close();
      if (changed) input.value='';
      handle=token; address=url;
      button.disabled=!ready || !token;
    },destroy() {close(); off();}};
  }

  function previewDiagnostics(panel,desktop,getHandle) {
    const button=panel.querySelector('[data-preview-console]');
    if (!button) return null;
    const section=el('section','ws-preview-console');
    section.hidden=true;
    section.setAttribute('aria-label','Preview console');
    section.innerHTML='<div class="ws-preview-console-tools">' + (desktop.previewNetwork
      ? '<div class="ws-preview-diagnostic-switch" role="group" aria-label="Preview diagnostics"><button class="btn sm" type="button" data-feed="console" aria-pressed="true">Console</button><button class="btn sm" type="button" data-feed="network" aria-pressed="false">Network</button></div>'
      : '<strong>Console</strong>') +
      '<select class="input" aria-label="Console levels"><option value="all">All levels</option><option value="problems">Warnings and errors</option></select>' +
      '<button class="btn sm" type="button" data-clear-feed>Clear console</button></div><div data-console-output tabindex="0" aria-label="Console messages"></div>';
    panel.append(section);
    const levels=section.querySelector('select'), clearButton=section.querySelector('[data-clear-feed]');
    const output=section.querySelector('[data-console-output]');
    let timer, run=0, handle, version=-1, messages=[], discarded=0, feed='console';
    function render() {
      const following=output.scrollHeight-output.scrollTop-output.clientHeight<30;
      const content=document.createDocumentFragment();
      const network=feed==='network';
      if (discarded) content.append(el('p','faint',discarded+(network ? ' earlier requests discarded' : ' earlier messages discarded')));
      const problem=row=>network ? row.failed||row.status>=400 : row.level==='warning'||row.level==='error';
      const visible=levels.value==='problems' ? messages.filter(problem) : messages;
      if (!visible.length) content.append(el('p','faint',network
        ? (messages.length ? 'No failed requests' : 'No network requests')
        : (messages.length ? 'No warnings or errors' : 'No console messages')));
      for (const message of visible) {
        const line=el('div','ws-preview-console-line');
        if (network) {
          line.dataset.level=problem(message) ? 'error' : 'info';
          line.append(el('span','ws-preview-console-level',message.failed ? 'Failed' : message.status),
            el('span',null,message.method+' '+message.path),el('small','faint',message.duration+' ms'));
        } else {
          line.dataset.level=message.level;
          line.append(el('span','ws-preview-console-level',message.level),el('span',null,message.text));
          if (message.source) line.append(el('small','faint',message.source + (message.line ? ':'+message.line : '')));
        }
        content.append(line);
      }
      const top=output.scrollTop;
      output.replaceChildren(content);
      output.scrollTop=following ? output.scrollHeight : top;
    }
    function stop() { clearTimeout(timer); run++; }
    function bind(token) {
      if (token===handle) return;
      handle=token; version=-1; messages=[]; discarded=0; render();
    }
    async function poll(serial) {
      const token=getHandle();
      bind(token);
      const read=feed==='network' ? desktop.previewNetwork : desktop.previewConsole;
      const result=token ? await read(token,version).catch(()=>null) : null;
      if (run!==serial || section.hidden) return;
      if (token===getHandle() && result?.messages) {
        ({version,messages,discarded}=result);
        render();
      }
      timer=setTimeout(()=>poll(serial),400);
    }
    function close() {
      stop(); section.hidden=true; button.setAttribute('aria-expanded','false');
    }
    button.onclick=()=>{
      if (!section.hidden) { close(); return; }
      section.hidden=false;
      button.setAttribute('aria-expanded','true');
      render();
      void poll(run);
    };
    levels.onchange=render;
    for (const choice of section.querySelectorAll('[data-feed]')) choice.onclick=()=>{
      if (feed===choice.dataset.feed) return;
      stop(); feed=choice.dataset.feed; version=-1; messages=[]; discarded=0;
      const network=feed==='network';
      section.setAttribute('aria-label',network?'Preview network':'Preview console');
      output.setAttribute('aria-label',network?'Network requests':'Console messages');
      levels.setAttribute('aria-label',network?'Network filter':'Console levels');
      levels.options[0].textContent=network?'All requests':'All levels';
      levels.options[1].textContent=network?'Failed requests':'Warnings and errors';
      levels.value='all';
      clearButton.textContent=network?'Clear network':'Clear console';
      for (const toggle of section.querySelectorAll('[data-feed]')) toggle.setAttribute('aria-pressed',String(toggle===choice));
      render();
      void poll(run);
    };
    clearButton.onclick=async()=>{
      stop();
      const serial=run;
      clearButton.disabled=true;
      const clear=feed==='network' ? desktop.previewClearNetwork : desktop.previewClearConsole;
      const result=await clear(getHandle()).catch(()=>null);
      clearButton.disabled=false;
      if (serial!==run || section.hidden) return;
      if (!result?.ok) H.toast('Could not clear preview diagnostics');
      void poll(serial);
    };
    return {
      update() { const token=getHandle(); bind(token); button.disabled=!token; if (!token) close(); },
      setVisible(visible) { stop(); if (visible && !section.hidden) void poll(run); },
      close
    };
  }

  const previewServersKey = 'helios.project-preview.servers', previewServerLimit = 48;
  const previewHosts = new Set(['127.0.0.1','localhost','[::1]']);
  function savedPreviewServers() {
    try {
      const rows = JSON.parse(localStorage.getItem(previewServersKey));
      return new Map(Array.isArray(rows) ? rows.slice(-previewServerLimit).filter(row => {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string') return false;
        const url = URL.parse(row[1]);
        return url && ['http:','https:'].includes(url.protocol) && previewHosts.has(url.hostname) &&
          url.port && url.port !== '4100' && row[1] === url.origin + '/';
      }) : []);
    } catch { return new Map(); }
  }
  function rememberPreviewServer(cwd, origin) {
    const address = origin + '/', servers = savedPreviewServers();
    if (servers.get(cwd) === address) return;
    servers.delete(cwd);
    servers.set(cwd,address);
    try { localStorage.setItem(previewServersKey,JSON.stringify([...servers].slice(-previewServerLimit))); }
    catch { /* Preference storage may be unavailable. */ }
  }

  H.workspace.register('project', (leaf, win) => {
    const id = leaf.id, asks = new Map(), turns = new Map(), pending = new Set(), sent = new Map();
    const lastSubRows = new Map();
    let s = wsp.list.find(x => x.id === id) || null;
    let latestHandoff = '', forking = false, pendingJump, jumpFrame, eventSequence = 0;
    const node = el('div', 'ws-pane ws-project-layout'), chat = el('div', 'ws-pane ws-project-chat');
    chat.innerHTML = '<div class="ws-turn-nav" hidden><select class="input" aria-label="Jump to turn"><option value="">Jump to turn</option></select></div>' +
      '<div class="ws-log ws-proj-log cx-log" role="log"></div><div class="ws-dock"></div>';
    node.append(chat);
    const log = node.querySelector('.ws-log'), select = node.querySelector('select'), timeline = writer(log);
    const find = projectFind(node, log);
    log.addEventListener('click', event => {
      const anchor = event.target.closest('[data-ws-reply] a[href]');
      if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const pull = pullLocation(anchor.href);
      if (pull) {
        event.preventDefault();
        openPullReview(id,pull,addReviewDraft,applySession);
        return;
      }
      if (H.workspace.openGithubIssue?.(id,anchor.href)) { event.preventDefault(); return; }
      const lookup = commitLink(anchor);
      if (!lookup) return;
      event.preventDefault();
      openGitReview(id, addReviewDraft, { href: anchor.href, lookup });
    });
    const handoffNotice = el('div', 'ws-lineage faint');
    handoffNotice.hidden = true;
    chat.prepend(handoffNotice);
    const setupNotice = el('div', 'ws-lineage');
    setupNotice.hidden = true;
    setupNotice.setAttribute('role','status');
    chat.prepend(setupNotice);
    function showSetupNotice() {
      setupNotice.replaceChildren();
      const state = s?.worktreeSetup;
      setupNotice.hidden = state !== 'pending' && state !== 'failed';
      if (setupNotice.hidden) return;
      setupNotice.append(el('span','faint',state === 'pending' ? 'Waiting for worktree setup before the first turn. ' : 'Worktree setup failed. '));
      const action = (label,outcome) => {
        const button = el('button','btn sm',label);
        button.type = 'button';
        button.onclick = async () => {
          button.disabled = true;
          try { applySession(await H.call('POST', `${BASE}/${id}/worktree-setup`, {outcome})); }
          catch (error) { H.toast(error.message); button.disabled = false; }
        };
        setupNotice.append(button);
      };
      if (state === 'failed') action('Retry setup','retry');
      action('Run without waiting','skip');
    }
    function finishJump() {
      const turn = turns.get(pendingJump), target = turn?.prompt || turn?.group;
      if (!target?.isConnected || !node.closest('.ws-win.focus')) return;
      pendingJump = undefined;
      log.scrollTop += target.getBoundingClientRect().top - log.getBoundingClientRect().top;
      target.focus({preventScroll:true});
    }
    function scheduleJump() {
      if (!pendingJump || jumpFrame) return;
      jumpFrame = requestAnimationFrame(() => {
        jumpFrame = undefined;
        finishJump();
      });
    }
    function jumpToTurn(turnId) {
      pendingJump = turnId;
      finishJump();
      scheduleJump();
    }
    select.onchange = () => {
      if (select.value) jumpToTurn(select.value);
      select.value = '';
    };
    const dock = node.querySelector('.ws-dock');
    const takesLocal = () => String(s?.backend || '').startsWith('Local');
    const canStartSideChat = () => s && !s.archived && !s.sideOf && !s.openedBy && !own(s.backend);
    async function startSideChat(text,image,localOnly,dialog) {
      if (!text) throw Error('Enter a question for the side chat.');
      if (image) throw Error('Send the image from the side chat after it opens.');
      const {id:sideId} = await H.call('POST',`${BASE}/${id}/side-chat`,{text,...(localOnly?{localOnly:true}:{})});
      H.addViews('chats',{[sideId]:H.workspace.view});
      const refreshed = refresh();
      const open = async () => {
        await refreshed;
        if (H.current.section==='chats') openBesideProject(sideId);
        else H.navigate('chats',sideId);
      };
      const notify = () => H.toast('Side chat started',{action:{label:'Open side chat',run:open}});
      const show = () => {
        if (node.isConnected && node.closest('.ws-win.focus')) openBesideProject(sideId);
        else notify();
      };
      if (!dialog) show();
      else if (dialog.open && !dialog.inert) {
        dialog.addEventListener('close',show,{once:true});
        dialog.close();
      } else notify();
    }
    function showStartSideChat() {
      H.openDialog({
        title:'Start a side chat',submit:'Ask in side chat',
        text:'Start with the completed turns from this project chat.',
        fields:'<label class="field"><span>Question</span><textarea class="input" name="question" rows="4" maxlength="200000"></textarea></label>',
        init(dialog) { dialog.querySelector('textarea').focus(); },
        onSubmit(form,dialog) {
          const text = form.elements.question.value.trim(), submit = form.querySelector('[type=submit]');
          if (!text) return 'Enter a question for the side chat.';
          if (submit.disabled) return 'Starting side chat…';
          submit.disabled = true;
          const error = form.querySelector('.dlg-error');
          startSideChat(text,undefined,false,dialog).catch(err=>{
            error.textContent = err.message;
            error.hidden = false;
          }).finally(()=>{ submit.disabled = false; });
          return 'Starting side chat…';
        }
      });
    }
    function postProjectPrompt(text,image,localOnly) {
      const side = /^\/(?:side|btw)(?=\s|$)/i.exec(text);
      if (side) return startSideChat(text.slice(side[0].length).trim(),image,localOnly);
      return H.call('POST', `${BASE}/${id}/messages`, {text,...(image ? {image} : {}),...(localOnly ? {localOnly:true} : {})});
    }
    const steerButton = el('button','btn sm','Steer');
    steerButton.type = 'button';
    steerButton.hidden = true;
    function updateSteerShortcut() {
      const shortcut=H.chatKeys.alternateShortcut();
      steerButton.title='Send this draft at the next model step ('+shortcut.label+')';
      steerButton.setAttribute('aria-keyshortcuts',shortcut.keys);
    }
    updateSteerShortcut();
    const offSteerShortcut = H.on('prefs', ({key}) => { if (key==='sendShortcut') updateSteerShortcut(); });
    const draft = composer(dock, 'Tell Helios what to do in this folder…', postProjectPrompt,
      () => [...sent.values()].map(turn => turn.promptText), {images:true,files:`${BASE}/${id}/files`,save:win.save,takesLocal,
        canSteer:()=>!steerButton.hidden && !steerButton.disabled,
        async postSteer(text,localOnly) {
          const turnId=s?.steerTurnId;
          if (!turnId) throw Error('The current turn is unavailable for steering');
          steerButton.disabled=true;
          steerButton.textContent='Steering…';
          try { await H.call('POST',`${BASE}/${id}/steer/${turnId}`,{text,localOnly}); }
          finally { steerButton.disabled=false; steerButton.textContent='Steer'; }
        },
        openQuote(source) {
          const reply = log.querySelector(`[data-quote-source="${source}"]`);
          if (!reply) return false;
          log.scrollTop += reply.getBoundingClientRect().top - log.getBoundingClientRect().top;
          reply.focus({preventScroll:true});
          return true;
        }
      });
    steerButton.onclick = () => draft.steer();
    dock.querySelector('.ws-compose-actions').prepend(steerButton);
    const cite = el('button','btn sm ws-cite','Cite in composer');
    cite.type = 'button';
    cite.hidden = true;
    dock.querySelector('.comp-input').before(cite);
    function selectedQuote() {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const common = range.commonAncestorContainer;
      const body = (common.nodeType === Node.ELEMENT_NODE ? common : common.parentElement)?.closest('.md');
      const reply = body?.parentElement;
      if (!reply?.dataset.quoteSource || !log.contains(reply)) return;
      const text = selection.toString().trim();
      if (text) return {text,source:Number(reply.dataset.quoteSource),
        localOnly:(s?.sensitivity || record(id)?.sensitivity || 'cloud') !== 'cloud' || reply.hasAttribute('data-ws-local')};
    }
    const updateCite = () => { cite.hidden = !selectedQuote(); };
    document.addEventListener('selectionchange',updateCite);
    cite.addEventListener('pointerdown',e=>e.preventDefault());
    cite.onclick = () => {
      const quote = selectedQuote();
      if (!quote) return;
      if (!draft.attachQuote(quote)) { H.toast('This quote would make the draft too long.'); return; }
      window.getSelection().removeAllRanges();
      updateCite();
      dock.querySelector('textarea').focus();
    };
    const firstMessage = firstMessageDrafts.get(id);
    if (firstMessage !== undefined) {
      firstMessageDrafts.delete(id);
      draft(firstMessage,false);
    }
    let fileDialog;
    const showProjectFiles = (mode = 'search') => {
      const dialog = fileDialog = openProjectFiles(id,excerpt=>node.isConnected && draft.attachFile(excerpt),()=>dock.querySelector('textarea').focus(),mode);
      dialog.addEventListener('close',()=>{ if (fileDialog === dialog) fileDialog = undefined; },{once:true});
    };
    function searchProjectContents() {
      if (!fileDialog?.open) { showProjectFiles('content'); return; }
      if (fileDialog.inert) return;
      const mode = fileDialog.querySelector('select');
      if (mode.value === 'content') { fileDialog.close(); return; }
      mode.value = 'content';
      mode.dispatchEvent(new Event('change'));
      fileDialog.querySelector('input[type=search]').focus();
    }
    function addReviewDraft(text) {
      if (!node.isConnected) { H.toast('Reopen this project session to add the change to its draft'); return; }
      const existing = dock.querySelector('textarea').value;
      draft((existing ? '\n\n' : 'What should I know about this change?\n\n') + text);
    }
    installPromptStash(dock, id, draft);
    const git = el('button', 'btn sm ws-git-button', 'Git');
    git.type = 'button';
    git.setAttribute('aria-label', 'Git changes');
    git.onclick = () => openGitReview(id, addReviewDraft);
    dock.querySelector('.ws-compose-tools').append(git);
    async function chooseGitBranch() {
      const url = `${BASE}/${id}/git`;
      const prefix = 'refs/heads/';
      try {
        const status = await H.call('GET', url);
        if (!node.isConnected || !node.closest('.ws-win.focus')) return;
        if (!status) throw Error('Open a Git checkout to switch branches.');
        const branches = status.bases.filter(ref => ref.startsWith(prefix) && ref.slice(prefix.length) !== status.branch);
        let preview;
        H.openDialog({
          title: 'Switch Git branch', submit: branches.length ? 'Review switch' : 'Review new branch',
          fields: '<label class="field"><span>Local branch</span><select class="input" name="branch">' +
            branches.map(ref => '<option value="'+esc(ref)+'">'+esc(ref.slice(prefix.length))+'</option>').join('') +
            '<option value="">Create a branch…</option></select></label>' +
            '<label class="field" data-new-branch hidden><span>Branch name</span><input class="input" name="newBranch" maxlength="200" autocomplete="off" spellcheck="false"></label>' +
            '<div data-branch-preview aria-live="polite"></div>',
          init(dialog) {
            const choice = dialog.querySelector('select'), field = dialog.querySelector('[data-new-branch]');
            const name = field.querySelector('input');
            function reset() {
              const creating = !choice.value;
              preview = undefined;
              field.hidden = !creating;
              dialog.querySelector('[data-branch-preview]').replaceChildren();
              dialog.querySelector('[type=submit]').textContent = creating ? 'Review new branch' : 'Review switch';
            }
            choice.addEventListener('change', () => {
              reset();
              if (!choice.value) name.focus();
            });
            name.addEventListener('input', reset);
            reset();
            (choice.value ? choice : name).focus();
          },
          onSubmit(form, dialog) {
            const {branch,newBranch} = form.elements, creating = !branch.value;
            const name = newBranch.value.trim();
            if (creating && !name) return 'Enter a branch name.';
            const target = creating ? {ref:prefix+name, create:true} : {ref:branch.value};
            const submit = form.querySelector('[type=submit]');
            const review = dialog.querySelector('[data-branch-preview]');
            const message = dialog.querySelector('.dlg-error');
            if (submit.disabled) return '';
            submit.disabled = branch.disabled = newBranch.disabled = true;
            void (async () => {
              if (!preview) {
                const result = await H.call('POST', url+'/preview-switch-branch', target);
                if (!dialog.open) return;
                const list = el('ul');
                for (const path of result.paths.slice(0, 12)) list.append(el('li', null, path));
                if (result.paths.length > 12) list.append(el('li', null, (result.paths.length - 12)+' more paths'));
                review.replaceChildren(
                  el('p', null, (result.current || 'Detached HEAD')+' → '+result.branch),
                  el('p', 'faint', result.path),
                  creating ? el('p', 'faint', 'Starts at commit '+result.from.slice(0,12)) :
                    result.paths.length ? list : el('p', 'faint', 'No files differ between these branches.')
                );
                preview = result;
                submit.textContent = creating ? 'Create and switch' : 'Switch branch';
                return;
              }
              const input = {...target, revision:preview.revision};
              let saved;
              if (window.heliosDesktop?.switchGitBranch) {
                saved = await window.heliosDesktop.switchGitBranch(id, input);
                if (saved.cancelled) return;
                if (!saved.ok) throw Error(saved.error);
              } else {
                const step = await H.auth.stepUp();
                if (!dialog.open) return;
                saved = await H.call('POST', url+'/submit-switch-branch', input, {'X-Helios-StepUp':step});
              }
              dialog.close();
              H.toast(creating ? 'Created and switched to '+saved.branch : 'Switched to '+saved.branch);
            })().then(() => { message.hidden = true; }, error => {
              preview = undefined;
              review.replaceChildren();
              submit.textContent = creating ? 'Review new branch' : 'Review switch';
              message.textContent = error.message;
              message.hidden = false;
            }).finally(() => {
              submit.disabled = branch.disabled = newBranch.disabled = false;
            });
            return preview ? 'Confirming…' : 'Preparing preview…';
          }
        });
      } catch (error) {
        if (node.isConnected) H.toast(error.message);
      }
    }
    async function openRelatedSession(relatedId, turnId) {
      try {
        const related = await H.call('GET', BASE+'/'+relatedId);
        if (!node.isConnected || !node.closest('.ws-win.focus')) return;
        H.addViews('chats',{[related.id]:H.workspace.view});
        const pane = openBesideProject(related.id);
        if (turnId) pane?.jumpToTurn(turnId);
      } catch { if (node.isConnected) H.toast('This related session is unavailable'); }
    }
    let lineageKey;
    function showHandoffNotice() {
      const source = s?.forkedFrom;
      const parentId = s?.sideOf || source?.id;
      const title = parentId && (record(parentId)?.title || wsp.list.find(item=>item.id===parentId)?.title);
      const key = parentId && JSON.stringify([parentId,s.sideOf,source?.turnId,source?.omitted,title]);
      if (key===lineageKey) return;
      lineageKey=key;
      handoffNotice.hidden = !parentId;
      handoffNotice.replaceChildren();
      if (!parentId) return;
      if (s.sideOf) {
        node.querySelectorAll('[data-side-reply]').forEach(button=>{button.hidden=false;});
        const link = el('button','btn sm','Open parent chat');
        link.type = 'button';
        link.onclick = () => openRelatedSession(parentId);
        handoffNotice.append(el('span',null,title ? 'Side chat from '+title : 'Side chat'),link);
        return;
      }
      const link = el('button', 'btn sm', 'Open source turn');
      link.type = 'button';
      link.onclick = () => openRelatedSession(source.id,source.turnId);
      handoffNotice.append(el('span',null,title?'Continued from '+title:'Continued from another session'),link);
      if (source.omitted) handoffNotice.append(el('small',null,`Earlier history from ${source.omitted} ${source.omitted===1?'turn remains':'turns remain'} in the source session.`));
    }
    function showRelatedSessions() {
      H.openDialog({
        title:'Related sessions', submit:'Close',
        fields:'<p class="faint" role="status">Loading related sessions…</p><div class="ws-related-sessions"></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden=true;
          const rows=dialog.querySelector('.ws-related-sessions'), status=dialog.querySelector('[role=status]');
          H.call('GET',BASE).then(sessions=>{
            if (!dialog.open || dialog.inert) return;
            const source = s?.forkedFrom;
            const parent = source && sessions.find(session=>session.id===source.id);
            const children = sessions.filter(session=>!session.sideOf && session.forkedFrom?.id===id)
              .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            const sides = sessions.filter(session=>session.sideOf===id && !session.archived)
              .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
            function add(session,turnId) {
              const button = el('button','btn sm',session.title);
              button.type = 'button';
              button.onclick = () => {
                dialog.addEventListener('close',()=>openRelatedSession(session.id,turnId),{once:true});
                dialog.close();
              };
              rows.append(button);
            }
            if (source) {
              rows.append(el('h3',null,'Source session'));
              if (parent) add(parent,source.turnId);
              else rows.append(el('p','faint','Source session unavailable'));
            }
            if (children.length) {
              rows.append(el('h3',null,'Continued from this session'));
              children.forEach(child=>add(child));
            }
            if (sides.length) {
              rows.append(el('h3',null,'Side chats'));
              sides.forEach(side=>add(side));
            }
            status.hidden=!!source || children.length>0 || sides.length>0;
            status.textContent=status.hidden?'':'No related sessions yet';
          },()=>{ if (dialog.open) status.textContent='Could not load related sessions'; });
        },
        onSubmit:()=>true
      });
    }
    const modelFlags = () => ({ ...flagOf(s), capabilities:s.model ? modelCaps.get(capsKey(s.backend,s.model))?.value || noModelCaps : undefined });
    function showSteering(available) {
      steerButton.hidden=!available;
      log.querySelectorAll('[data-queue-steer]').forEach(button=>{button.hidden=!available;});
    }
    function refreshModelHead() {
      showSteering(!!s.steerTurnId);
      if (s.model) {
        const {backend,model} = s, entry = requestModelCaps(backend,model);
        if (!entry.value) entry.pending.then(() => {
          if (node.isConnected && s.backend===backend && s.model===model) win.refresh();
        });
      }
      win.refresh();
    }
    let loadSequence = 0;
    const load = () => {
      const sequence = ++loadSequence;
      return H.call('GET', `${BASE}/${id}`).then(v => {
        if (sequence !== loadSequence) return;
        const changed = organizationChanged(s, v);
        s = v;
        if (!canTerminal()) terminal?.close();
        syncTerminal();
        if (changed) cacheSession(v);
        showHandoffNotice(); showSetupNotice(); refreshModelHead();
      }, e => { if (sequence === loadSequence && /not found/i.test(e.message)) win.close(); });
    };
    const config = (patch, onError = e => H.toast(e.message)) => H.call('POST', `${BASE}/${id}/config`, patch).then(v => { s = v; refreshModelHead(); return true; }, onError);
    function openModelMenu(button) {
      const {backend,model} = s;
      function show(anchor) {
        const extraTools = TOOLS.filter(t => !H.MODELS.some(m => m[0] === t));
        H.modelMenu(anchor, backend, v => config({ backend: v }), own(backend) && backend!=='Antigravity' ? null : EFFORT[s.effort] || 'Medium', v => config({ effort: Object.keys(EFFORT).find(k => EFFORT[k] === v) }),
          s.forkedFrom || !extraTools.length ? [] : [{ sep: true }, { head: OWN }, ...extraTools.map((t,i) => ({ label:t, ...(H.MODELS.length+i<9 ? { key:String(H.MODELS.length+i+1) } : {}), checked:t===backend }))],
          { ...modelFlags(), model, apply: selection => {
            const patch = { backend:selection.provider, model:['Claude','Codex','Antigravity'].includes(selection.provider) ? selection.model || null : null, ...selection.flags };
            const effort = Object.keys(EFFORT).find(k => k === selection.effort || EFFORT[k] === selection.effort);
            if (effort) patch.effort = effort;
            return config(patch);
          } });
      }
      if (!model) { show(button); return; }
      const entry = requestModelCaps(backend,model);
      if (entry.value) { show(button); return; }
      entry.pending.then(() => {
        if (!node.isConnected || s.backend!==backend || s.model!==model) return;
        win.refresh();
        const anchor = node.closest('.ws-win')?.querySelector('[data-wp="model"]');
        if (anchor) show(anchor);
      });
    }

    function getTurn(e) {
      let turn = turns.get(e.turnId);
      if (turn) return turn;
      const group = timeline.add(el('div', 'ws-turn'));
      group.tabIndex = -1;
      const sub = e.t === 'user' ? e.sub : undefined;
      let option;
      if (!sub) {
        option = el('option', null, e.t === 'user' ? turnLabel(e.v) : 'Earlier turn');
        option.value = e.turnId;
        select.append(option);
        select.parentElement.hidden = select.options.length < 3;
      }
      turn = { group, option, sub, out: writer(group, false), subs: new Map(), tasks: new Map(), reply: null, prompt: null, queued: null, changeCalls: new Map() };
      turns.set(e.turnId, turn);
      pending.add(e.turnId);
      return turn;
    }
    function subRow(turn, role) {
      const { subs, out } = turn;
      if (subs.has(role)) return subs.get(role);
      const prior = turn.sub === role && lastSubRows.get(role);
      if (prior) { subs.set(role, prior); return prior; }
      const row = el('div', 'ws-sub'), open = el('button', 'btn sm', 'Open');
      row.dataset.s = 'run';
      open.type = 'button'; open.setAttribute('aria-label', 'Open ' + role);
      open.onclick = () => H.workspace.open({ kind: 'sub', id, role }, 'right');
      row.append(el('span', 'ws-dot'), el('b', null, role), el('span', 'ws-step faint'), open);
      subs.set(role, row);
      lastSubRows.set(role, row);
      return out.add(row);
    }
    const step = (turn, role, text) => { subRow(turn, role).querySelector('.ws-step').textContent = text; };
    const gist = text => text.split('\n').map(l => l.replace(/[*_#`]+/g, '').trim()).filter(Boolean).pop() || '';
    async function forkSession(turnId, before = false, worktree, dialog) {
      if (forking) return;
      forking = true;
      try {
        const fork = await H.call('POST', `${BASE}/${id}/fork`, { turnId, ...(before ? { before: true } : {}), ...(worktree ? { worktree } : {}) });
        const dismissed = dialog && (!dialog.open || dialog.inert);
        if (dialog?.open && !dismissed) await new Promise(resolve => {
          // The dialog restores focus to the source when its close event runs.
          dialog.addEventListener('close', resolve, { once:true });
          dialog.close();
        });
        await refresh();
        if (dismissed) { H.toast('Worktree and session created'); return; }
        if (node.isConnected) win.focus();
        const opened = openBesideProject(fork.id);
        if (before) opened?.appendDraft(fork.draft);
      } catch (error) {
        if (dialog?.open) {
          const message = dialog.querySelector('.dlg-error');
          message.textContent = error.message;
          message.hidden = false;
        } else H.toast(error.message);
      }
      finally { forking = false; }
    }
    function continueInWorktree(turnId, checkpoint, repositories) {
      const grouped = checkpoint ? repositories > 1 : Boolean(s?.worktreeGroup);
      H.openDialog({
        title: checkpoint ? 'Continue from checkpoint' : 'Continue in new worktree', submit: 'Continue',
        text: grouped ? (checkpoint ? 'The new workspace restores each repository from the checkpoint and carries over the conversation through that turn.'
          : 'Each repository gets a new checkout at its current commit. The new session carries over the conversation.')
          : checkpoint ? 'The new worktree restores the saved code and the conversation through the checkpoint’s turn.'
          : 'The new checkout starts at the current commit. The new session carries over the conversation.',
        fields: '<label class="field"><span>Worktree folder name</span><input class="input" name="name" maxlength="100" autocomplete="off" spellcheck="false"></label>' +
          '<label class="field"><span>Worktree branch</span><input class="input" name="branch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
          '<span class="hint">Leave blank for detached HEAD.</span></label>' + (checkpoint ? '' : carryEditsField),
        init(dialog) { suggestWorktreeBranch(dialog,id); },
        onSubmit(form, dialog) {
          const name = form.elements.name.value.trim(), branch = form.elements.branch.value.trim();
          if (!name) return 'Enter a worktree folder name.';
          void forkSession(turnId, false, {
            name, ...(branch ? { branch } : {}),
            ...(checkpoint ? { checkpoint } : form.elements.carryEdits.checked ? { carryEdits: true } : {})
          }, dialog);
          return 'Creating worktree and session…';
        }
      });
    }
    function showCheckpoints() {
      const url = `${BASE}/${id}/checkpoints`;
      let saving = false;
      async function restoreCheckpoint(parent, entry, button) {
        button.disabled = true;
        try {
          const git = `${BASE}/${id}/git`;
          const preview = await H.call('POST', git + '/preview-restore', { checkpoint: entry.id });
          if (!parent.open) return;
          const staged = new Set(preview.stagedPaths);
          const currentCommit = preview.currentCommit ?? preview.commit;
          const repositoryFields = preview.repositories?.map(repository => {
            const staged = new Set(repository.stagedPaths);
            return '<p><strong>' + esc(repository.path) + '</strong><br><span class="faint">Snapshot ' +
              esc(repository.commit.slice(0,12)) + ' · Current commit ' + esc(repository.currentCommit.slice(0,12)) + '</span></p>' +
              (repository.paths.length ? '<ul>' + repository.paths.map(path => '<li>' + esc(path) +
                (staged.has(path) ? ' <small class="faint">· Staged after restore</small>' : '') + '</li>').join('') + '</ul>'
                : '<p class="faint">No files will change.</p>');
          }).join('');
          H.openDialog({
            title: 'Restore checkpoint here', submit: preview.paths.length ? 'Restore here' : 'Close',
            text: 'Restore “' + preview.label + '” ' + (preview.repositories ? 'across these repositories' : 'in ' + preview.path) + '. Your branch and conversation are preserved. Helios saves the current edits in a recovery checkpoint before restoring.',
            fields: repositoryFields ?? ((currentCommit!==preview.commit
              ? '<p class="faint">Restoring snapshot '+esc(preview.commit.slice(0,12))+
                ' onto current commit '+esc(currentCommit.slice(0,12))+'.</p>' : '') + (preview.paths.length
              ? '<ul>' + preview.paths.map(path => '<li>' + esc(path) +
                (staged.has(path) ? ' <small class="faint">· Staged after restore</small>' : '') + '</li>').join('') + '</ul>'
              : '<p class="faint">No files will change.</p>')),
            onSubmit(form, dialog) {
              if (!preview.paths.length) return true;
              const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
              if (submit.disabled) return 'Waiting for confirmation…';
              submit.disabled = true;
              void (async () => {
                try {
                  const input = { checkpoint: entry.id, revision: preview.revision };
                  let result;
                  if (window.heliosDesktop?.restoreCheckpoint) {
                    result = await window.heliosDesktop.restoreCheckpoint(id, input);
                    if (result.cancelled) { error.hidden = true; return; }
                    if (!result.ok) throw Error(result.error);
                  } else {
                    const step = await H.auth.stepUp();
                    if (!dialog.open) return;
                    result = await H.call('POST', git + '/submit-restore', input, { 'X-Helios-StepUp': step });
                  }
                  dialog.close();
                  if (parent.open) refreshCheckpoints(parent);
                  H.toast('Checkpoint restored. Recovery checkpoint “' + result.recovery.label + '” saved.');
                } catch (e) {
                  error.textContent = e.name === 'NotAllowedError' ? 'Restore cancelled' : e.message;
                  error.hidden = false;
                } finally { submit.disabled = false; }
              })();
              return 'Waiting for confirmation…';
            }
          });
        } catch (error) { H.toast(error.message); }
        finally { button.disabled = false; }
      }
      function deleteCheckpoint(parent, entry) {
        let deleting = false;
        H.openDialog({
          title: 'Delete checkpoint', submit: 'Delete checkpoint',
          text: `Delete “${entry.label}” from this session?`, fields: '',
          onSubmit(_form, dialog) {
            if (!deleting) {
              deleting = true;
              H.call('POST', url + '/' + entry.id, {}).then(() => {
                dialog.close();
                if (parent.open) refreshCheckpoints(parent);
              }, error => {
                deleting = false;
                const message = dialog.querySelector('.dlg-error');
                message.textContent = error.message; message.hidden = false;
              });
            }
            return 'Deleting checkpoint…';
          }
        });
      }
      async function refreshCheckpoints(dialog) {
        const target = dialog.querySelector('.ws-checkpoint-list');
        target.replaceChildren(el('p', 'faint', 'Loading checkpoints…'));
        try {
          const entries = await H.call('GET', url);
          if (!dialog.open) return;
          target.replaceChildren();
          if (!entries.length) target.append(el('p', 'faint', 'No saved checkpoints'));
          for (const entry of entries) {
            const row = el('div', 'ws-checkpoint-row');
            const view = el('button', 'btn sm', 'Continue from checkpoint'), restore = el('button', 'btn sm', 'Restore here'), remove = el('button', 'btn sm', 'Delete');
            view.type = restore.type = remove.type = 'button';
            remove.setAttribute('aria-label', 'Delete ' + entry.label);
            restore.setAttribute('aria-label', 'Restore ' + entry.label + ' here');
            view.onclick = () => { dialog.close(); continueInWorktree(entry.turnId, entry.id, entry.repositories); };
            restore.onclick = () => restoreCheckpoint(dialog, entry, restore);
            remove.onclick = () => deleteCheckpoint(dialog, entry);
            const meta = (entry.before ? 'Before turn · ' : entry.automatic ? 'After turn · ' : '') + entry.commit.slice(0, 12) + (entry.repositories > 1 ? ' · ' + entry.repositories + ' repositories' : '') + ' · ' + new Date(entry.createdAt).toLocaleString();
            view.hidden = Boolean(entry.before);
            row.append(el('strong', null, entry.label), el('small', 'faint', meta), view, restore, remove);
            target.append(row);
          }
        } catch (error) { target.textContent = error.message; }
      }
      H.openDialog({
        title: 'Checkpoints', submit: 'Save checkpoint',
        text: 'Save the current commit, staged and unstaged edits, and new project files with the conversation through the latest finished turn.',
        fields: '<label class="ws-carry-edits"><input type="checkbox" name="automatic" aria-describedby="ws-checkpoint-retention"> Save automatic checkpoints</label>' +
          '<div class="hint" id="ws-checkpoint-retention">Keeps up to five recent snapshots after turns. Linked worktrees also save snapshots before turns.</div>' +
          '<div class="ws-checkpoint-list" aria-live="polite"></div>' +
          H.dialogField('Checkpoint name', 'label', 'Before the refactor'),
        init(dialog) {
          dialog.querySelector('[name="label"]').maxLength = 100;
          const automatic = dialog.querySelector('[name="automatic"]');
          automatic.checked = Boolean(s?.autoCheckpoint);
          automatic.onchange = async () => {
            automatic.disabled = true;
            try { applySession(await H.call('POST', url + '/automatic', { enabled: automatic.checked })); }
            catch (error) { H.toast(error.message); }
            finally { automatic.checked = Boolean(s?.autoCheckpoint); automatic.disabled = false; }
          };
          refreshCheckpoints(dialog);
        },
        onSubmit(form, dialog) {
          const label = form.elements.label.value.trim(), message = dialog.querySelector('.dlg-error');
          if (!label) return 'Enter a checkpoint name.';
          if (!saving) {
            saving = true;
            H.call('POST', url, { label }).then(() => {
              form.elements.label.value = ''; message.hidden = true;
              if (dialog.open) refreshCheckpoints(dialog);
              H.toast('Checkpoint saved');
            }, error => { message.textContent = error.message; message.hidden = false; })
              .finally(() => { saving = false; });
          }
          return 'Saving checkpoint…';
        }
      });
    }
    function editFromHere(turn, turnId) {
      const sequence = eventSequence, git = `${BASE}/${id}/git`;
      let preview;
      H.openDialog({
        title: 'Edit from here', submit: 'Return prompt to composer',
        text: 'Return to this point in the conversation. The earlier conversation stays available in Conversation versions.',
        fields: '<div data-rewind-files hidden><label class="ws-carry-edits"><input type="checkbox" name="restoreFiles"> Restore worktree files too</label>' +
          '<div data-rewind-paths hidden></div></div>',
        init(dialog) {
          if (!s?.projectRoot || s.projectRoot === s.cwd) return;
          H.call('POST',git+'/preview-rewind',{turnId,sequence}).then(result=>{
            if (!dialog.open || !result.paths.length) return;
            preview = result;
            const box = dialog.querySelector('[data-rewind-files]'), paths = box.querySelector('[data-rewind-paths]');
            paths.append(el('p','faint','Files from the checkpoint before this turn'));
            for(const repository of result.repositories ?? [{paths:result.paths}]) {
              if(repository.path)paths.append(el('p',null,repository.path));
              if(!repository.paths.length){paths.append(el('p','faint','No files will change.'));continue;}
              const list=el('ul');
              for(const path of repository.paths)list.append(el('li',null,path));
              paths.append(list);
            }
            dialog.querySelector('[name="restoreFiles"]').onchange = event => { paths.hidden = !event.target.checked; };
            box.hidden = false;
          }).catch(()=>{});
        },
        onSubmit(form, dialog) {
          const current = draft.text();
          if (current.length + draftSeparator(current,turn.promptText).length + turn.promptText.length > 200_000) {
            return 'Save or shorten the current draft first.';
          }
          const submit = form.querySelector('[type=submit]');
          if (submit.disabled) return 'Rewinding…';
          submit.disabled = true;
          void (async()=>{
            let saved;
            if (preview && form.elements.restoreFiles.checked) {
              const input = {turnId,sequence,revision:preview.revision};
              if (window.heliosDesktop?.rewindWithRestore) {
                saved = await window.heliosDesktop.rewindWithRestore(id,input);
                if (saved.cancelled) return;
                if (!saved.ok) throw Error(saved.error);
              } else {
                const step = await H.auth.stepUp();
                if (!dialog.open) return;
                saved = await H.call('POST',git+'/submit-rewind',input,{'X-Helios-StepUp':step});
              }
            } else saved = await H.call('POST', `${BASE}/${id}/rewind/${turnId}`, {revision:sequence});
            await draft.restoreStash(saved,false);
            dialog.addEventListener('close',()=>messageInput.focus(),{once:true});
            dialog.close();
            if (saved.recovery) H.toast('Saved recovery checkpoint “'+saved.recovery.label+'”.');
            if (saved.hadImage) H.toast('Attach the original image again before sending.');
          })().catch(error=>{
            const message = dialog.querySelector('.dlg-error');
            message.textContent = error.message;
            message.hidden = false;
          }).finally(()=>{submit.disabled=false;});
          return 'Rewinding…';
        }
      });
    }
    function showRewindHistory() {
      const url = `${BASE}/${id}/rewind`;
      H.openDialog({
        title: 'Conversation versions', submit: 'Close',
        fields: '<div class="ws-rewind-history" aria-live="polite">Loading conversation versions…</div>',
        init(dialog) {
          const list = dialog.querySelector('.ws-rewind-history');
          H.call('GET',url).then(versions=>{
            list.replaceChildren();
            if (!versions.length) list.textContent = 'No saved conversation versions.';
            for (const version of versions) {
              const row = el('div','ws-stash-entry'), actions = el('div','ws-stash-actions');
              const open = el('button','btn sm','Open in new session');
              open.type = 'button';
              open.onclick = async () => {
                open.disabled = true;
                try {
                  const result = await H.call('POST',url,{revision:version.revision});
                  await refresh();
                  if (dialog.open && !dialog.inert) {
                    dialog.addEventListener('close',()=>openBesideProject(result.id),{once:true});
                    dialog.close();
                  } else H.toast('Conversation recovered',{action:{label:'Open session',run:()=>openBesideProject(result.id)}});
                } catch(error) { H.toast(error.message); }
                finally { open.disabled=false; }
              };
              actions.append(open);
              row.append(el('p',null,version.prompt),el('p','faint',version.count+' archived '+(version.count===1?'turn':'turns')),actions);
              list.append(row);
            }
          }).catch(error=>{list.textContent=error.message;});
        },
        onSubmit:()=>true
      });
    }
    function addForkButtons(turn, turnId) {
      const actions = el('div', 'ws-fork-actions');
      function add(label, tip, before) {
        const button = el('button', 'btn sm', label);
        button.type = 'button';
        button.dataset.tip = tip;
        button.onclick = async () => {
          const buttons = actions.querySelectorAll('button');
          buttons.forEach(b => { b.disabled = true; });
          try { await forkSession(turnId, before); }
          finally { buttons.forEach(b => { b.disabled = false; }); }
        };
        actions.appendChild(button);
      }
      add('Fork here', 'Continue this conversation in a new project window', false);
      const edit = el('button','btn sm','Edit from here');
      edit.type = 'button';
      edit.onclick = () => editFromHere(turn,turnId);
      actions.append(edit);
      add('Edit in new session', 'Edit this prompt with the conversation before it', true);
      if (turn.outcome==='success' && turn.group.querySelector('[data-ws-reply]')) {
        const handoff = el('button','btn sm','Add reply to parent draft');
        handoff.type = 'button';
        handoff.dataset.sideReply = '';
        handoff.hidden = !s?.sideOf;
        handoff.onclick = async () => {
          handoff.disabled = true;
          try {
            const {parentId,text,localOnly} = await H.call('GET',`${BASE}/${id}/side-chat/${turnId}`);
            if (!node.isConnected || !node.closest('.ws-win.focus')) {
              H.toast('Reopen the side chat to add its reply');
              return;
            }
            H.addViews('chats',{[parentId]:H.workspace.view});
            const parent = openBesideProject(parentId);
            if (!parent?.appendDraft) throw Error('The parent draft is unavailable');
            const existing = parent.appendDraft.text();
            const excerpt = (existing ? '\n\n' : '')+'Side chat reply\n\n'+text;
            if (existing.length+excerpt.length>200_000) throw Error('Shorten the parent draft before adding this reply');
            if (localOnly) parent.markDraftLocal();
            parent.appendDraft(excerpt);
          } catch(error) { H.toast(error.message); }
          finally { handoff.disabled = false; }
        };
        actions.appendChild(handoff);
      }
      turn.out.add(actions);
    }
    function previousQueued(group) {
      for (let item = group.previousElementSibling; item; item = item.previousElementSibling) {
        if (item.dataset.queueTurn) return item.dataset.queueTurn;
      }
      return '';
    }
    function refreshMoveButtons() {
      log.querySelectorAll('[data-queue-move]').forEach(button => {
        button.disabled = !!button.dataset.busy || !previousQueued(button.closest('.ws-turn'));
      });
    }
    function hideQueued(turn) {
      if (!turn.queued) return;
      turn.queued.remove(); turn.queued = null;
      delete turn.group.dataset.queueTurn;
      refreshMoveButtons();
    }
    function removeRenderedTurn(turnId) {
      const turn = turns.get(turnId);
      if (!turn) return;
      turn.option?.remove();
      turn.group.remove();
      pending.delete(turnId);
      sent.delete(turnId);
      turns.delete(turnId);
    }
    function editQueued(turn) {
      const turnId = turn.group.dataset.queueTurn, revision = turn.revision;
      if (!turnId) return;
      H.openDialog({
        title: 'Edit queued message', submit: 'Save',
        fields: '<label class="field"><span>Message</span><textarea class="input" name="message" rows="5" maxlength="200000"></textarea></label>',
        init(d) {
          const input = d.querySelector('textarea');
          input.value = turn.prompt.firstElementChild.textContent;
          input.focus();
        },
        onSubmit(form, d) {
          const text = form.elements.message.value.trim();
          if (!text) return 'Enter a message.';
          const save = d.querySelector('[type="submit"]');
          if (save.disabled) return 'Saving…';
          save.disabled = true;
          H.call('POST', `${BASE}/${id}/edit-queued/${turnId}`, { text, revision }).then(() => d.close(), error => {
            save.disabled = false;
            const message = d.querySelector('.dlg-error');
            message.textContent = error.message; message.hidden = false;
          });
          return 'Saving…';
        }
      });
    }
    const messageInput = dock.querySelector('textarea');
    const macQueueKeys = /Mac|iP/.test(navigator.platform);
    chat.addEventListener('keydown',event=>{
      if(event.defaultPrevented||event.isComposing||event.key!=='Enter'||!event.shiftKey||event.altKey||
          !(macQueueKeys ? event.metaKey&&!event.ctrlKey : event.ctrlKey&&!event.metaKey)||
          !node.closest('.ws-win.focus'))return;
      if(event.target!==messageInput&&event.target.closest('input, textarea, select, [contenteditable]'))return;
      const steer=log.querySelector('[data-queue-steer]:not([hidden])');
      if(!steer||steer.disabled)return;
      event.preventDefault();
      if(!event.repeat)steer.click();
    });
    messageInput.setAttribute('aria-keyshortcuts','Alt+ArrowUp');
    messageInput.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.isComposing || event.key !== 'ArrowUp' || !event.altKey ||
          event.shiftKey || event.metaKey || event.ctrlKey || messageInput.selectionStart || messageInput.selectionEnd) return;
      const turn = [...turns.values()].findLast(item=>item.group.dataset.queueTurn);
      if (!turn) return;
      event.preventDefault();
      if (!event.repeat) editQueued(turn);
    });
    function showQueued(turn, e) {
      const row = el('div', 'ws-queued faint', 'Queued');
      if (!e.from) {
        turn.group.dataset.queueTurn = e.turnId;
        turn.revision = e.seq;
        const edit = el('button', 'btn sm', 'Edit');
        edit.type = 'button';
        edit.setAttribute('aria-label', 'Edit queued message');
        edit.onclick = () => editQueued(turn);
        const move = el('button', 'btn sm', 'Move up');
        move.type = 'button';
        move.dataset.queueMove = '';
        move.onclick = async () => {
          const before = previousQueued(turn.group);
          if (!before) return;
          move.dataset.busy = 'true'; move.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/move-queued/${e.turnId}`, { before }); }
          catch (error) { H.toast(error.message); }
          finally { delete move.dataset.busy; refreshMoveButtons(); }
        };
        const cancel = el('button', 'btn sm', 'Cancel');
        cancel.type = 'button';
        cancel.setAttribute('aria-label', 'Cancel queued message');
        cancel.onclick = async () => {
          cancel.disabled = true;
          try { await H.call('POST', `${BASE}/${id}/cancel-queued/${e.turnId}`, {}); }
          catch (error) { H.toast(error.message); cancel.disabled = false; }
        };
        const steer = el('button','btn sm','Steer now');
        steer.type='button';
        steer.dataset.queueSteer='';
        steer.hidden=steerButton.hidden;
        steer.onclick=async()=>{
          const turnId=s?.steerTurnId;
          if(!turnId||steer.disabled)return;
          steer.disabled=true;
          try { await H.call('POST',`${BASE}/${id}/steer-queued/${e.turnId}`,{turnId}); }
          catch(error) { H.toast(error.message); }
          finally { steer.disabled=false; }
        };
        row.append(edit, move, steer, cancel);
      }
      turn.queued = turn.prompt.appendChild(row);
      refreshMoveButtons();
    }
    function ask(e, out) {
      const box = el('div', 'ws-ask'), acts = el('div', 'acts');
      box.append(el('p', null, `${e.sub || 'Helios'} wants to use ${e.name}`), el('pre', null, JSON.stringify(e.input ?? {}, null, 2)), el('p', 'faint', e.reason));
      for (const [decision, label] of [['allow', 'Allow'], ['always', 'Always allow'], ['deny', 'Deny']]) {
        const b = el('button', 'btn sm' + (decision === 'allow' ? ' btn-primary' : ''), label);
        b.type = 'button';
        b.onclick = () => {
          acts.querySelectorAll('button').forEach(x => { x.disabled = true; });
          H.call('POST', `${BASE}/${id}/permissions/${encodeURIComponent(e.id)}`, { decision })
            .catch(err => { H.toast(err.message); acts.querySelectorAll('button').forEach(x => { x.disabled = false; }); });
        };
        acts.appendChild(b);
      }
      box.appendChild(acts); asks.set(e.id, box); out.add(box);
    }
    function apply(e) {
      eventSequence = Math.max(eventSequence,e.seq);
      timeline.stick(() => {
        if (e.t === 'rewind') {
          e.removed.forEach(removeRenderedTurn);
          select.parentElement.hidden = select.options.length < 3;
          latestHandoff = [...sent].findLast(([,turn])=>turn.hasForkActions)?.[0] || '';
          for (const [role,row] of lastSubRows) if (!log.contains(row)) lastSubRows.delete(role);
          void load();
          return;
        }
        const turn = getTurn(e), { out, group, subs, tasks } = turn;
        trackChanges(turn, e, addReviewDraft);
        if (e.sub) {   /* a subagent's steps, words and Daniel's messages to it fold into its row; its prompts still need Daniel here */
          const thought = turn.subThought || (turn.subThought = {});   /* its reasoning so far: the row shows the latest line until its next step */
          if (e.t === 'thinking') { thought[e.sub] = ((thought[e.sub] || '') + e.v).slice(-4000); step(turn, e.sub, gist(thought[e.sub])); return; }
          thought[e.sub] = '';
          if (e.t === 'permission') ask(e, out);
          else step(turn, e.sub, e.t === 'tool_call' ? `${e.name} ${arg(e.input)}` : e.t === 'tool_result' ? e.summary : e.t === 'text' || e.t === 'user' ? e.v : e.message || '');
          if (e.t === 'user' && !e.queued && !e.undelivered) subRow(turn, e.sub).dataset.s = 'run';
          return;
        }
        switch (e.t) {
          case 'user':
            if (s?.settled || s?.snoozedUntil) void load();
            turn.prompt = out.entry('me', e.v, e.from ? `From ${e.from.title}` : '');
            if (e.screenshot) turn.prompt.append(el('p','faint','Image attached'));
            turn.ownPrompt = !e.from;
            turn.promptText = e.v;
            turn.prompt.tabIndex = -1;
            const copyLink = el('button', 'btn btn-icon ws-turn-link');
            copyLink.type = 'button';
            copyLink.innerHTML = H.icon('link');
            copyLink.setAttribute('aria-label','Copy turn link');
            copyLink.dataset.tip = 'Copy turn link';
            copyLink.onclick = () => H.workspace.copyConversationLink(id, e.turnId);
            turn.prompt.append(copyLink);
            if (pending.size > 1) showQueued(turn, e);
            break;
          case 'queue_cancelled':
            pending.delete(e.turnId);
            hideQueued(turn);
            out.line('Cancelled before starting', 'faint');
            break;
          case 'steer': {
            if(e.queuedTurnId){
              removeRenderedTurn(e.queuedTurnId);
              select.parentElement.hidden = select.options.length < 3;
              refreshMoveButtons();
            }
            out.entry('me',e.v,'Steered this turn');
            break;
          }
          case 'queue_edited':
            if (turn.prompt) turn.prompt.firstElementChild.textContent = e.text;
            if (turn.option) turn.option.textContent = turnLabel(e.text);
            turn.promptText = e.text;
            turn.revision = e.seq;
            break;
          case 'queue_moved': {
            const before = turns.get(e.before);
            if (!before) break;
            before.group.before(group);
            if (turn.option) before.option?.before(turn.option);
            refreshMoveButtons();
            break;
          }
          case 'thinking':   /* live only (never replayed): the fold sits above the words it leads to */
            if (!turn.reply || turn.reply !== group.lastElementChild) turn.reply = out.entry('ai', '');
            if (!turn.reply._thought) { turn.reply._thought = H.chat.thought(); turn.reply.insertBefore(turn.reply._thought.el, turn.reply.querySelector(':scope > .md')); }
            turn.reply._thought.think(e.v);
            break;
          case 'text':
            if (!turn.reply || turn.reply !== group.lastElementChild) turn.reply = out.entry('ai', '');
            if (!turn.reply.dataset.quoteSource) {
              turn.reply.dataset.quoteSource = e.seq;
              turn.reply.tabIndex = -1;
            }
            turn.reply._thought?.settle();
            out.say(turn.reply, e.v);
            break;
          case 'tool_call':
            turn.reply?._thought?.settle();
            if (e.name === 'task' && typeof e.input?.role === 'string') { tasks.set(e.id, e.input.role); step(turn, e.input.role, String(e.input.prompt || '')); }
            else out.tool(e);
            break;
          case 'tool_result': {
            const role = tasks.get(e.id);
            if (role) { step(turn, role, e.summary); subRow(turn, role).dataset.s = ''; } else out.result(e);
            break;
          }
          case 'permission': ask(e, out); break;
          case 'permission_resolved': asks.get(e.id)?.remove(); asks.delete(e.id); break;
          case 'approval': {
            const p = out.line(`Waiting for your approval in Helios: ${e.action}`), b = el('button', 'btn sm', 'Open approvals');
            b.type = 'button'; b.onclick = () => H.navigate('command', 'overview');
            p.append(' ', b); break;
          }
          case 'backend': out.line(`Running on ${e.target}: ${e.reason}`, 'faint'); load(); break;
          case 'error': out.line(e.message, 'faint'); break;
          case 'checkpoint': {
            if (!turn.checkpointStatus) {
              turn.checkpointStatus = out.line('', 'faint');
              turn.checkpointStatus.setAttribute('aria-live', 'polite');
            }
            turn.checkpointStatus.textContent = e.state === 'saving' ? 'Saving checkpoint…'
              : e.state === 'saved' ? 'Checkpoint saved' : 'Checkpoint could not be saved. ' + e.message;
            break;
          }
          case 'status':
            hideQueued(turn);
            if (e.state === 'waiting' || e.state === 'idle') showSteering(false);
            else if (e.state === 'running') load();
            if (e.state === 'thinking' && turn.ownPrompt) sent.set(e.turnId, turn);
            if (e.state === 'idle') {
              pending.delete(e.turnId); turn.reply = null; subs.forEach(r => { r.dataset.s = ''; });
              if (!turn.hasForkActions && sent.has(e.turnId)) {
                addForkButtons(turn, e.turnId);
                turn.hasForkActions = true;
                latestHandoff = e.turnId;
              }
            }
            break;
          case 'done':
            hideQueued(turn);
            turn.outcome = e.outcome ?? 'success';
            if (turn.ownPrompt && e.outcome !== 'error' && e.outcome !== 'interrupted') sent.set(e.turnId, turn);
            if (turn.reply) { turn.reply._thought?.settle(); H.markdown(turn.reply, turn.reply._md, true); }
            turn.reply = null;
            load();
            break;
        }
      });
      scheduleJump();
      win.refresh();
    }
    const off = H.on('data', ({ type }) => {
      if (type !== 'chats') return;
      const chat = H.data.list('chats').find(row => row.id === id);
      if (s && chat && organizationChanged(s, chat)) void load();
      showHandoffNotice(); win.refresh();
    });
    const offSetup = H.on('project-sessions', () => {
      const current = wsp.list.find(item => item.id === id);
      if (current && s?.worktreeSetup !== current.worktreeSetup) { s = current; syncTerminal(); showSetupNotice(); win.refresh(); }
    });
    const offRender = H.on('render',scheduleJump);
    const stream = follow(id, apply, () => win.close());
    load();
    const running = () => pending.size > 0;
    function applySession(summary) {
      ++loadSequence;
      s = summary;
      if (!canTerminal()) terminal?.close();
      syncTerminal();
      showSetupNotice();
      cacheSession(summary);
      refreshModelHead();
    }
    let cleaningWorkspace = false;
    async function cleanWorkspace() {
      if (cleaningWorkspace || running()) return;
      cleaningWorkspace = true;
      let dialogOpen = false;
      win.refresh();
      const url = `${BASE}/${id}/git`;
      const refreshed = async () => { await Promise.all([load(), refresh()]); };
      const removed = async () => {
        terminal?.close();
        if (terminalButton) terminalButton.hidden = true;
        await refreshed();
        H.toast('Workspace cleaned up');
      };
      try {
        if (window.heliosDesktop?.removeWorktreeGroup) {
          const result = await window.heliosDesktop.removeWorktreeGroup(id);
          if (result.cancelled) return;
          if (!result.ok) throw Error(result.error);
          await removed();
          return;
        }
        const preview = await H.call('POST',url+'/preview-remove-worktree-group',{});
        const cleanupDialog = H.openDialog({
          title:'Clean up workspace',submit:'Clean up workspace',
          text:'These checkout folders will be removed. The conversation will be archived.',
          fields:'<div class="ws-cleanup-paths"><p>'+esc(preview.path)+'</p><ul>'+preview.repositories.map(repository =>
            '<li><strong>'+esc(repository.path)+'</strong><small>'+esc(repository.missing ? 'Checkout already absent.' : repository.branch ? 'Branch '+repository.branch+' will be kept.' : 'The commit is kept by an existing branch or tag.')+'</small></li>').join('')+'</ul></div>',
          onSubmit(form,dialog) {
            const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
            if (submit.disabled) return 'Waiting for confirmation…';
            submit.disabled = true;
            void (async () => {
              try {
                const step = await H.auth.stepUp();
                if (!dialog.open) return;
                await H.call('POST',url+'/submit-remove-worktree-group',{revision:preview.revision},{'X-Helios-StepUp':step});
                dialog.close();
                await removed();
              } catch (e) {
                error.textContent = e.name==='NotAllowedError' ? 'Cleanup cancelled' : e.message;
                error.hidden = false;
                await refreshed();
              } finally { submit.disabled = false; }
            })();
            return 'Waiting for confirmation…';
          }
        });
        dialogOpen = true;
        cleanupDialog.addEventListener('close', () => { cleaningWorkspace = false; win.refresh(); }, {once:true});
      } catch (error) {
        H.toast(error.message);
        await refreshed();
      } finally { if (!dialogOpen) { cleaningWorkspace = false; win.refresh(); } }
    }
    function renameSession() {
      let saving = false;
      H.openDialog({
        title: 'Rename session', submit: 'Save',
        fields: `<label class="field"><span>Session title</span><input class="input" name="title" maxlength="100" value="${esc(displayTitle(s))}"></label>`,
        init(dialog) { dialog.querySelector('input').select(); },
        onSubmit(form, dialog) {
          const title = form.elements.title.value.trim();
          if (!title) return 'Enter a session title.';
          if (!saving) {
            saving = true;
            H.call('POST', `${BASE}/${id}/title`, { title }).then(summary => {
              const row = record(id);
              if (row) row.title = summary.title;
              applySession(summary);
              dialog.close();
            }, error => {
              saving = false;
              const message = dialog.querySelector('.dlg-error');
              message.textContent = error.message;
              message.hidden = false;
            });
          }
          return 'Saving title…';
        }
      });
    }
    async function organizeSession(key, value, message, onError = error => H.toast(error.message)) {
      const previous = key === 'snoozedUntil' ? s.snoozedUntil ?? null : !value;
      try {
        applySession(await H.call('POST', `${BASE}/${id}/organization`, { [key]: value }));
        if (message) H.toast(message, { action: { label: 'Undo', run: () => organizeSession(key, previous) } });
        return true;
      } catch (error) { onError(error); return false; }
    }
    function showSnoozeSession() {
      let saving = false;
      H.openDialog({
        title: 'Snooze session', submit: 'Snooze',
        fields: '<label class="field"><span>Wake session</span><select class="input" name="duration">' +
          '<option value="1h">In one hour</option><option value="tomorrow">Tomorrow morning</option>' +
          '<option value="1w">In one week</option><option value="indefinite">Until I wake it</option>' +
          '<option value="custom">Choose date and time</option></select></label>' +
          '<label class="field" hidden><span>Wake date and time</span><input class="input" type="datetime-local" name="wakeAt"></label>',
        init(dialog) {
          const duration = dialog.querySelector('[name="duration"]'), wakeAt = dialog.querySelector('[name="wakeAt"]');
          duration.focus();
          duration.addEventListener('change', () => { wakeAt.parentElement.hidden = duration.value !== 'custom'; });
        },
        onSubmit(form, dialog) {
          const duration = form.elements.duration.value;
          let value;
          if (duration === 'indefinite') value = 'indefinite';
          else {
            const date = new Date();
            if (duration === '1h') date.setTime(date.getTime() + 60 * 60 * 1000);
            else if (duration === '1w') date.setTime(date.getTime() + 7 * 24 * 60 * 60 * 1000);
            else if (duration === 'tomorrow') { date.setDate(date.getDate() + 1); date.setHours(9, 0, 0, 0); }
            else date.setTime(new Date(form.elements.wakeAt.value).getTime());
            if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) return 'Choose a future date and time.';
            value = date.toISOString();
          }
          if (!saving) {
            saving = true;
            organizeSession('snoozedUntil', value, 'Session snoozed', error => {
              const status = dialog.querySelector('.dlg-error');
              status.textContent = error.message;
              status.hidden = false;
            }).then(ok => { if (ok) dialog.close(); else saving = false; });
          }
          return 'Saving…';
        }
      });
    }
    async function openProjectTool(target) {
      try {
        const result = await window.heliosDesktop.openProject(id, target);
        if (!result.ok) H.toast(result.error);
      } catch (error) { H.toast(error.message); }
    }
    let terminal, terminalHeight;
    const canTerminal = () => !s?.worktreeCleanup && (!!window.heliosDesktop?.projectTerminal ||
      !s?.archived && !s?.worktreeSetup && !!H.conn?.health?.remoteTerminal && !!H.mountRemoteTerminal);
    const terminalButton = el('button','btn sm','Terminal');
    const syncTerminal = () => { terminalButton.hidden = !canTerminal(); };
    const offTerminalHealth = H.on('health',syncTerminal);
    terminalButton.type = 'button';
    terminalButton.setAttribute('aria-expanded','false');
    terminalButton.onclick = () => terminal ? terminal.close() : openProjectTerminal();
    git.after(terminalButton);
    syncTerminal();
    function toggleTerminal() {
      if (!canTerminal()) return;
      if (terminal) {
        terminal.close();
        dock.querySelector('textarea').focus();
      } else openProjectTerminal();
    }
    function openProjectTerminal() {
      if (terminal || !canTerminal() || !node.isConnected) return;
      const desktop = window.heliosDesktop, panel = el('section','ws-terminal-dock');
      const grip = el('div','ws-terminal-grip'), header = el('div','ws-terminal-head'), close = el('button','btn sm','Close');
      const actions = el('div','ws-terminal-actions'), maximize = el('button','btn sm','Maximize');
      const slot = el('div','ws-terminal-slot','Opening terminal…');
      panel.setAttribute('aria-label','Project terminal');
      grip.tabIndex = 0;
      grip.setAttribute('role','separator');
      grip.setAttribute('aria-label','Resize project terminal');
      grip.setAttribute('aria-orientation','horizontal');
      const minHeight = 208;
      grip.setAttribute('aria-valuemin',String(minHeight));
      slot.id = 'ws-terminal-slot-'+id;
      grip.setAttribute('aria-controls',slot.id);
      close.type = maximize.type = 'button';
      close.onclick = () => terminal?.close(true);
      maximize.setAttribute('aria-label','Maximize terminal');
      maximize.onclick = () => {
        const expanded = chat.classList.toggle('ws-terminal-maximized');
        maximize.textContent = expanded ? 'Restore size' : 'Maximize';
        maximize.setAttribute('aria-label',expanded ? 'Restore terminal size' : 'Maximize terminal');
      };
      slot.setAttribute('role','status');
      actions.append(maximize,close);
      header.append(el('strong',null,'Terminal'),actions);
      panel.append(grip,header,slot);
      chat.append(panel);
      panel.style.setProperty('--terminal-min',minHeight+'px');
      const maxHeight = () => Math.max(minHeight,Math.floor(chat.clientHeight*0.65));
      const setHeight = height => {
        terminalHeight = Math.max(minHeight,Math.min(maxHeight(),Math.round(height)));
        panel.style.setProperty('--terminal-height',terminalHeight+'px');
      };
      if (terminalHeight) panel.style.setProperty('--terminal-height',terminalHeight+'px');
      let drag;
      grip.onpointerdown = event => {
        if (event.button !== 0 || !event.isPrimary) return;
        grip.setPointerCapture(event.pointerId);
        drag = {id:event.pointerId,y:event.clientY,height:panel.offsetHeight};
        layout();
      };
      grip.onpointermove = grip.onpointerup = event => {
        if (drag?.id === event.pointerId) setHeight(drag.height+drag.y-event.clientY);
      };
      grip.onlostpointercapture = () => { drag = undefined; layout(); };
      grip.onkeydown = event => {
        const height = panel.offsetHeight;
        const next = {ArrowUp:height+24,ArrowDown:height-24,Home:minHeight,End:maxHeight()}[event.key];
        if (typeof next !== 'number') return;
        event.preventDefault();
        setHeight(next);
      };
      terminalButton?.setAttribute('aria-expanded','true');
      let handle;
      const bounds = () => {
        const {x,y,width,height} = slot.getBoundingClientRect();
        return {x,y,width,height};
      };
      const layout = () => {
        grip.setAttribute('aria-valuemax',String(maxHeight()));
        grip.setAttribute('aria-valuenow',String(panel.offsetHeight));
        if (!handle) return;
        const rect = bounds();
        const blocked = drag || H.current.section !== 'chats' || !node.closest('.ws-win.focus') || document.querySelector('dialog[open]');
        desktop.terminalLayout(handle,blocked || rect.width<120 || rect.height<80 ? false : rect);
      };
      const closePanel = focus => {
        terminal = null;
        chat.classList.remove('ws-terminal-maximized');
        panel.remove();
        terminalButton.setAttribute('aria-expanded','false');
        if (focus) terminalButton.focus();
      };
      if (!desktop?.projectTerminal) {
        const destroy = H.mountRemoteTerminal(slot,id,()=>terminal?.close(true));
        const size = new ResizeObserver(layout);
        size.observe(panel);
        layout();
        terminal = {close(focus=false) { destroy(); size.disconnect(); closePanel(focus); }};
        return;
      }
      const size = new ResizeObserver(layout), changes = new MutationObserver(layout);
      size.observe(slot);
      size.observe(chat);
      changes.observe(document.body,{childList:true});
      changes.observe(node.closest('.ws-win'),{attributes:true,attributeFilter:['class']});
      window.addEventListener('resize',layout);
      document.addEventListener('scroll',layout,true);
      const offNavigation = H.on('navigate',layout);
      const off = desktop.onTerminalHidden(value => { if (value === handle) terminal?.close(); });
      const offExcerpt = desktop.onTerminalExcerpt(excerpt => {
        if (!handle || excerpt?.handle !== handle || excerpt.id !== id || !panel.isConnected) return;
        if (!draft.attachTerminal(excerpt)) { H.toast('This terminal excerpt would make the draft too long.'); return; }
        terminal?.close();
        dock.querySelector('textarea').focus();
      });
      terminal = {close(focus=false) {
        if (handle) desktop.terminalLayout(handle,null);
        size.disconnect(); changes.disconnect(); off(); offExcerpt(); offNavigation();
        window.removeEventListener('resize',layout);
        document.removeEventListener('scroll',layout,true);
        closePanel(focus);
      }};
      requestAnimationFrame(async () => {
        if (!panel.isConnected) return;
        try {
          const result = await desktop.projectTerminal(id,bounds());
          if (!result.ok) throw Error(result.error);
          if (!panel.isConnected) { desktop.terminalLayout(result.handle,null); return; }
          handle = result.handle;
          slot.textContent = '';
          layout();
        } catch (error) { slot.textContent = error.message; }
      });
    }
    let preview, previewSerial = 0;
    const closedPreviewTabs = [];
    const previewDesktop = window.heliosDesktop?.projectPreview ? window.heliosDesktop : window.heliosRemotePreview;
    const previewCredential = () => window.heliosRemotePreview ? H.auth.headers()['X-Helios-Session'] : undefined;
    const previewButton = previewDesktop?.projectPreview ? el('button','btn sm','Preview') : null;
    if (previewButton) {
      previewButton.type = 'button';
      previewButton.setAttribute('aria-expanded','false');
      previewButton.onclick = () => preview ? preview.close() : openProjectPreview();
      (terminalButton || git).after(previewButton);
    }
    if (previewButton && previewDesktop.projectServers) {
      const servers = el('button','btn sm','Servers');
      servers.type = 'button';
      servers.setAttribute('aria-label','Project servers');
      servers.onclick = showProjectServers;
      previewButton.after(servers);
    }
    function showProjectServers() {
      H.openDialog({
        title:'Project servers', submit:'Close',
        fields:'<p role="status"></p><div class="ws-git-files" data-project-servers></div><button type="button" class="btn sm" data-refresh>Refresh</button>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const status = dialog.querySelector('[role=status]'), rows = dialog.querySelector('[data-project-servers]');
          const refresh = dialog.querySelector('[data-refresh]');
          async function read() {
            refresh.disabled = true;
            status.textContent = 'Checking project terminals…';
            rows.replaceChildren();
            const result = await previewDesktop.projectServers(id,previewCredential()).catch(()=>null);
            if (!dialog.open || dialog.inert) return;
            refresh.disabled = false;
            if (!result?.ok) { status.textContent = result?.error || 'Could not check project servers'; return; }
            status.textContent = result.servers.length ? '' : window.heliosRemotePreview
              ? 'Enable preview before starting a remote shell, then run a Node dev server.'
              : 'Start a dev server in a Helios project terminal, then refresh.';
            for (const {address,shell} of result.servers) {
              const button = el('button','btn sm','Open '+address);
              button.type = 'button';
              const row = el('div','ws-project-server');
              row.append(button,el('small','faint',shell));
              button.onclick = () => {
                dialog.addEventListener('close',()=>{
                  if (!node.isConnected || !node.closest('.ws-win.focus')) return;
                  if (!preview) openProjectPreview();
                  preview?.openAddress(address);
                },{once:true});
                dialog.close();
              };
              rows.append(row);
            }
          }
          refresh.onclick = read;
          void read();
        },
        onSubmit:()=>true
      });
    }
    function openProjectPreview(reopening) {
      if (preview || !node.isConnected) return;
      const panel = el('section','ws-project-preview');
      panel.setAttribute('aria-label','Project preview');
      const bar = el('div','ws-preview-tabbar'), list = el('div','ws-preview-tabs');
      list.setAttribute('role','tablist');
      list.setAttribute('aria-label','Preview tabs');
      const add = el('button','btn btn-icon ws-preview-tab-new');
      add.type = 'button';
      add.setAttribute('aria-label','New preview tab');
      add.dataset.tip = 'New preview tab';
      add.innerHTML = H.icon('plus');
      bar.append(list,add);
      const body = el('div','ws-preview-body');
      if (previewDesktop.previewTabs) panel.append(bar);
      panel.append(body);
      node.append(panel);
      previewButton.setAttribute('aria-expanded','true');

      const tabs = [];
      let selected;
      function select(tab) {
        if (!tab || selected === tab) return;
        const previous = selected;
        selected = tab;
        if (previous) {
          previous.button.setAttribute('aria-selected','false');
          previous.button.tabIndex = -1;
          previous.view.node.hidden = true;
          previous.view.layout();
        }
        tab.view.node.hidden = false;
        tab.button.setAttribute('aria-selected','true');
        tab.button.tabIndex = 0;
        tab.button.scrollIntoView({block:'nearest',inline:'nearest'});
        tab.view.layout();
      }
      function close(focus=false) {
        tabs.splice(0).forEach(tab=>tab.view.destroy());
        preview = null;
        panel.remove();
        previewButton.setAttribute('aria-expanded','false');
        if (focus) previewButton.focus();
      }
      function closeTab(tab) {
        const index = tabs.indexOf(tab);
        if (index<0) return;
        closedPreviewTabs.push({address:tab.view.address() || '',index});
        if (closedPreviewTabs.length>12) closedPreviewTabs.shift();
        if (tabs.length===1) { close(true); return; }
        tabs.splice(index,1);
        tab.view.destroy();
        tab.row.remove();
        if (tab===selected) select(tabs[Math.min(index,tabs.length-1)]);
        selected.button.focus();
      }
      function addTab(initial='', index=tabs.length) {
        const number = ++previewSerial, key = 'ws-preview-'+id+'-'+number;
        const row = el('div','ws-preview-tab-item'), button = el('button','ws-preview-tab'), remove = el('button','ws-preview-tab-close');
        button.type = remove.type = 'button';
        button.id = key+'-tab';
        button.setAttribute('role','tab');
        button.setAttribute('aria-controls',key);
        remove.innerHTML = H.icon('x');
        const tab = {row,button};
        function label(address) {
          const url = URL.parse(address);
          const title = url ? url.host+url.pathname : 'Preview '+number;
          button.textContent = title;
          button.title = title;
          remove.setAttribute('aria-label','Close tab '+title);
        }
        label(initial);
        tab.view = createPreviewTab(key,initial,label,() => close(true));
        const next = tabs[index];
        tabs.splice(index,0,tab);
        button.onclick = () => { select(tab); button.focus(); };
        button.onkeydown = event => {
          const index = tabs.indexOf(tab);
          let next;
          if (event.key==='ArrowLeft') next = (index+tabs.length-1)%tabs.length;
          else if (event.key==='ArrowRight') next = (index+1)%tabs.length;
          else if (event.key==='Home') next = 0;
          else if (event.key==='End') next = tabs.length-1;
          else if (event.key==='Delete') { event.preventDefault(); closeTab(tab); return; }
          else return;
          event.preventDefault();
          select(tabs[next]);
          tabs[next].button.focus();
        };
        remove.onclick = () => closeTab(tab);
        row.append(button,remove);
        list.insertBefore(row,next?.row || null);
        body.insertBefore(tab.view.node,next?.view.node || null);
        select(tab);
        tab.view.focusAddress();
        return tab;
      }
      preview = {close,addTab,closeTab:()=>closeTab(selected), openAddress(address) {
        const existing = tabs.find(tab=>tab.view.address()===address);
        if (existing) { select(existing); existing.button.focus(); return; }
        const target = selected.view.empty() ? selected : addTab();
        target.view.openAddress(address);
      }, step(direction) {
        if (tabs.length<2) return;
        select(tabs[(tabs.indexOf(selected)+direction+tabs.length)%tabs.length]);
        selected.button.focus();
      }};
      add.onclick = () => addTab();
      return addTab(reopening === undefined ? savedPreviewServers().get(s?.cwd) : reopening);
    }
    function reopenPreviewTab() {
      if (!node.isConnected || !closedPreviewTabs.length) return;
      const {address,index} = closedPreviewTabs.at(-1);
      const tab = preview ? preview.addTab(address,index) : openProjectPreview(address);
      if (!tab) return;
      closedPreviewTabs.pop();
      if (address) tab.view.openAddress(address);
    }
    function createPreviewTab(key, initial, label, closePanel) {
      const desktop = previewDesktop, panel = el('div','ws-preview-tab-panel');
      panel.id = key;
      panel.setAttribute('role','tabpanel');
      panel.setAttribute('aria-labelledby',key+'-tab');
      panel.innerHTML = '<form>' + (desktop.previewNavigate
        ? '<button class="btn sm" type="button" aria-label="Preview back" data-preview-back disabled>←</button><button class="btn sm" type="button" aria-label="Preview forward" data-preview-forward disabled>→</button>' : '') +
        '<input class="input" aria-label="Preview address" type="text" placeholder="http://127.0.0.1:3000" required maxlength="2048" spellcheck="false" autocomplete="off">' +
        '<button class="btn sm" type="submit">Go</button><button class="btn sm" type="button" data-close aria-label="Close preview">Close</button></form>' +
        '<div class="ws-preview-actions"><span role="status" class="faint">Enter the address of your dev server on this Mac.</span>' +
        '<button class="btn sm" type="button" data-preview-reload disabled>Reload</button><button class="btn sm" type="button" data-note disabled>Annotate</button>' +
        (desktop.previewPick ? '<button class="btn sm" type="button" data-pick-element disabled>Pick element</button>' : '') +
        (desktop.previewScreenshot ? '<button class="btn sm" type="button" data-preview-screenshot disabled>Copy screenshot</button>' : '') +
        (desktop.previewAttach ? '<button class="btn sm" type="button" data-preview-attach disabled>Attach screenshot</button>' : '') +
        (desktop.previewConsole ? '<button class="btn sm" type="button" data-preview-console aria-expanded="false" disabled>' +
          (desktop.previewNetwork ? 'Diagnostics' : 'Console') + '</button>' : '') +
        (desktop.previewFind ? '<button class="btn sm" type="button" data-preview-find aria-expanded="false" disabled>Find in preview</button>' : '') +
        (desktop.previewViewport ? '<select class="input" aria-label="Preview viewport" data-preview-viewport disabled><option value="fit">Fit panel</option>' +
          '<option value="phone">Phone · 390 × 844</option><option value="tablet">Tablet · 768 × 1024</option><option value="desktop">Desktop · 1280 × 800</option></select>' : '') + '</div>' +
        '<div class="ws-preview-slot"></div>';
      const form = panel.querySelector('form'), input = form.querySelector('input'), go = form.querySelector('[type=submit]');
      const reload = panel.querySelector('[data-preview-reload]'), note = panel.querySelector('[data-note]');
      const pick = panel.querySelector('[data-pick-element]');
      const screenshot = panel.querySelector('[data-preview-screenshot]');
      const attach = panel.querySelector('[data-preview-attach]');
      const viewport = panel.querySelector('[data-preview-viewport]');
      const back = panel.querySelector('[data-preview-back]'), forward = panel.querySelector('[data-preview-forward]');
      const slot = panel.querySelector('.ws-preview-slot'), status = panel.querySelector('[role=status]');
      let handle, picking = false, copying = false, previewState, destroyed = false, visible = false, lastBounds = '';
      const consoleView=previewDiagnostics(panel,desktop,()=>handle);
      const findView=previewFind(panel,slot,desktop,()=>handle);
      let navigation, displayedAddress = initial;
      if (displayedAddress) {
        input.value = displayedAddress;
        status.textContent = 'Select Go to open your last dev server.';
      }
      const texts = {loading:'Loading preview…',ready:'Preview ready',error:'Could not load the project preview',closed:'Preview closed'};
      const state = value => {
        previewState = value;
        status.textContent = picking && value==='ready' ? 'Click an element or press Escape.' : texts[value];
        reload.disabled = !handle || value === 'loading';
        consoleView?.update();
        findView?.update(visible && value==='ready'&&!picking,navigation?.address);
        note.disabled = picking || value !== 'ready';
        for (const button of [screenshot,attach]) if (button) button.disabled = picking || copying || value!=='ready';
        if (viewport) viewport.disabled = picking || copying || value!=='ready';
        if (pick) { pick.disabled = value!=='ready'; pick.textContent = picking ? 'Cancel pick' : 'Pick element'; }
        if (back && forward) {
          back.disabled = !navigation?.back || value==='loading' || picking;
          forward.disabled = !navigation?.forward || value==='loading' || picking;
        }
      };
      const layout = () => {
        if (!handle) return;
        const {x,y,width,height} = slot.getBoundingClientRect();
        const on = !panel.hidden && panel.isConnected && H.current.section==='chats' && !!node.closest('.ws-win.focus') && !document.querySelector('dialog[open]') &&
          width>=120 && height>=80;
        const bounds = on ? [x,y,width,height].join(':') : '';
        if (visible!==on) {
          visible = on;
          consoleView?.setVisible(on);
          findView?.update(on && previewState==='ready' && !picking,navigation?.address);
        }
        if (lastBounds===bounds) return;
        lastBounds = bounds;
        desktop.previewLayout(handle,on ? {x,y,width,height} : false);
      };
      const size = new ResizeObserver(layout), changes = new MutationObserver(layout);
      size.observe(slot);
      changes.observe(document.body,{childList:true});
      changes.observe(node.closest('.ws-win'),{attributes:true,attributeFilter:['class']});
      window.addEventListener('resize',layout);
      document.addEventListener('scroll',layout,true);
      const offNavigate = H.on('navigate',layout);
      const offState = desktop.onPreviewState((token,value,location) => {
        if (token !== handle || !Object.hasOwn(texts,value)) return;
        if (value === 'closed') { handle = undefined; lastBounds = ''; }
        navigation = location;
        if (location?.address) {
          if (document.activeElement!==input || input.value===displayedAddress) input.value=location.address;
          displayedAddress=location.address;
          label(displayedAddress);
        }
        state(value);
      });
      async function load(token,address) {
        const cwd = s?.cwd;
        state('loading');
        const result = await desktop.previewLoad(token,address).catch(()=>null);
        if (token !== handle) return;
        if (!result?.ok) state('error');
        else if (cwd && result.origin) rememberPreviewServer(cwd,result.origin);
      }
      form.onsubmit = async event => {
        event.preventDefault();
        go.disabled = true;
        const previousState = previewState;
        state('loading');
        try {
          displayedAddress=input.value;
          const result = await desktop.projectPreview(id,displayedAddress,handle,previewCredential());
          if (!result.ok) throw Error(result.error);
          if (destroyed) { desktop.previewLayout(result.handle,null); return; }
          if (handle!==result.handle) lastBounds = '';
          handle = result.handle;
          label(result.address);
          layout();
          if (viewport) await desktop.previewViewport(handle,viewport.value);
          await load(handle,result.address);
        } catch (error) {
          if (!destroyed) {
            state(handle && previousState ? previousState : 'error');
            status.textContent = error.message;
          }
        }
        finally { go.disabled = false; }
      };
      reload.onclick = () => load(handle);
      if (viewport) viewport.onchange = async () => {
        const result=await desktop.previewViewport(handle,viewport.value).catch(()=>null);
        if (visible && !result?.ok) H.toast('Could not change the preview viewport');
      };
      async function capture(toDraft) {
        const token = handle;
        copying = true;
        state(previewState);
        const result=await (toDraft ? desktop.previewAttach(token) : desktop.previewScreenshot(token)).catch(()=>null);
        copying = false;
        if (destroyed) return;
        state(previewState);
        if (token!==handle || !visible) return;
        if (!result?.ok) H.toast(result?.error || 'Could not capture the preview screenshot');
        else if (!toDraft) H.toast('Preview screenshot copied');
        else draft.attachScreenshot(result.image);
      }
      if (screenshot) screenshot.onclick = () => capture(false);
      if (attach) attach.onclick = () => capture(true);
      if (back && forward) {
        const navigate = async offset => {
          const result=await desktop.previewNavigate(handle,offset).catch(()=>null);
          if (visible && !result?.ok) H.toast('This preview page is unavailable');
        };
        back.onclick = () => navigate(-1);
        forward.onclick = () => navigate(1);
      }
      note.onclick = async () => {
        const token = handle, result = await desktop.previewAddress(token).catch(()=>null);
        if (token !== handle || !visible) return;
        if (!result?.ok) { H.toast('Open the page before annotating it'); return; }
        annotate(result);
      };
      if (pick) pick.onclick = async () => {
        if (picking) { await desktop.previewCancelPick(handle); return; }
        const token = handle;
        picking = true;
        state('ready');
        layout();
        const result = await desktop.previewPick(token).catch(()=>null);
        picking = false;
        if (destroyed) return;
        state(previewState);
        if (token===handle && visible && previewState==='ready' && result?.ok) annotate(result);
      };
      function annotate(result) {
        H.openDialog({title:'Annotate preview',submit:'Add to draft',
          textHtml:result.selector ? '<code>'+esc(result.selector)+'</code>' : undefined,
          fields:'<label class="field">Note<textarea class="input" name="note" rows="4" maxlength="2000" required></textarea></label>',
          onSubmit(form) {
            const text = form.elements.note.value.trim();
            if (!text) return 'Enter a note about this page';
            const context = `Preview note for ${result.address}\n${result.selector ? 'Element: '+result.selector+'\n' : ''}${text}`;
            const previous = draft.text();
            if (previous.length + context.length + 2 > 200_000) return 'This note would make the draft too long';
            draft((previous ? '\n\n' : '')+context,false);
            return true;
          }
        });
        layout();
      }
      panel.querySelector('[data-close]').onclick = closePanel;
      return {node:panel,layout,focusAddress:()=>input.focus(),address:()=>navigation?.address,
        empty:()=>!handle && !go.disabled, openAddress(address) { input.value = address; form.requestSubmit(); },
        destroy() {
        destroyed = true;
        visible = false;
        if (handle) desktop.previewLayout(handle,null);
        handle = undefined;
        consoleView?.close();
        findView?.destroy();
        panel.remove(); size.disconnect(); changes.disconnect(); offNavigate(); offState();
        window.removeEventListener('resize',layout);
        document.removeEventListener('scroll',layout,true);
      }};
    }
    function openPR(link) {
      const location = pullLocation(link);
      if (location) openPullReview(id,location,addReviewDraft,applySession);
    }
    function showLinkedPulls() {
      const links = s?.pullRequests ?? [];
      if (links.length === 1) { openPR(links[0].url); return; }
      H.openDialog({
        title:'Linked pull requests', submit:'Close',
        fields:'<div class="ws-git-files" data-linked-pulls></div>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const rows = dialog.querySelector('[data-linked-pulls]');
          for (const {url} of links) {
            const button = el('button','btn sm','Review PR #'+url.split('/').at(-1));
            button.type = 'button';
            button.onclick = () => {
              dialog.addEventListener('close',()=>openPR(url),{once:true});
              dialog.close();
            };
            rows.append(button);
          }
        },
        onSubmit:()=>true,
      });
    }
    function reviewPullRequest() {
      H.openDialog({
        title: 'Review GitHub pull request', submit: 'Review',
        fields: H.dialogField('Pull request link', 'link', 'https://github.com/owner/repo/pull/123'),
        onSubmit(form, dialog) {
          const link = form.elements.link.value.trim();
          if (!pullLocation(link)) return 'Enter a GitHub pull request link.';
          dialog.addEventListener('close', () => openPR(link), { once:true });
          return true;
        }
      });
    }
    function showLinkedIssues() {
      H.openDialog({
        title:'Linked GitHub issues',submit:'Close',
        fields:'<div class="ws-stash-list" data-linked-issues></div><p class="faint" role="status"></p>',
        init(dialog) {
          dialog.querySelector('[data-cancel]').hidden = true;
          const rows = dialog.querySelector('[data-linked-issues]'), status = dialog.querySelector('[role=status]');
          function paint() {
            rows.replaceChildren();
            for (const issue of s.githubIssues || []) {
              const number = issue.url.split('/').at(-1), row = el('div','ws-stash-entry'), controls = el('div','ws-stash-actions');
              const open = el('button','btn sm','Open issue'), remove = el('button','btn sm','Unlink');
              open.type = remove.type = 'button';
              open.setAttribute('aria-label','Open issue #'+number);
              remove.setAttribute('aria-label','Unlink issue #'+number);
              open.onclick = () => {
                dialog.addEventListener('close',()=>H.workspace.openGithubIssue(id,issue.url),{once:true});
                dialog.close();
              };
              remove.onclick = async () => {
                remove.disabled = true;
                try {
                  await H.workspace.setGithubIssueLink(id,issue.url,true);
                  status.textContent = 'Issue unlinked';
                  paint();
                } catch(error) { status.textContent = error.message; remove.disabled = false; }
              };
              controls.append(open,remove);
              row.append(el('p',null,'#'+number+' '+issue.title),el('p','faint',new URL(issue.url).pathname.split('/').slice(1,3).join('/')),controls);
              rows.append(row);
            }
            if (!rows.childElementCount) rows.append(el('p','faint','No linked issues'));
          }
          paint();
        },
        onSubmit:()=>true,
      });
    }
    function openIssueLink() {
      H.openDialog({
        title:'Open GitHub issue',submit:'Open',
        fields:H.dialogField('GitHub issue link','link','https://github.com/owner/repo/issues/123'),
        onSubmit(form,dialog) {
          const link = form.elements.link.value.trim();
          if (!H.workspace.openGithubIssue(id,link,dialog)) return 'Enter a GitHub issue link.';
          return true;
        }
      });
    }
    return {
      node,
      title: () => s ? displayTitle(s) : record(id)?.title || 'Project',
      state: () => asks.size ? 'you' : running() ? 'run' : '',
      menu: () => !s ? [{ label: 'Loading session…', disabled: true }] : [
        { label: 'Rename session', run: renameSession },
        { label: 'Copy link', run: () => H.workspace.copyConversationLink(id) },
        ...(window.heliosDesktop?.openProject ? [
          { label: 'Open in Terminal', icon: 'terminal', run: () => openProjectTool('terminal') },
          { label: 'Open in Finder', icon: 'folder', run: () => openProjectTool('finder') },
          ...(window.heliosDesktop.openProjectFile ? [
            { label: 'Open checkout in VS Code', run: () => openProjectTool('vscode') },
            { label: 'Open checkout in Cursor', run: () => openProjectTool('cursor') },
          ] : [])
        ] : []),
        ...(canTerminal() ? [{label:'Project terminal',icon:'terminal',run:openProjectTerminal}] : []),
        ...(canStartSideChat() ? [{label:'Start a side chat',run:showStartSideChat}] : []),
        { label: 'Continue in new session', disabled: !latestHandoff || forking, run: () => forkSession(latestHandoff) },
        { label: 'Continue in new worktree', disabled: !latestHandoff || forking, run: () => continueInWorktree(latestHandoff) },
        { label: 'Related sessions', run: showRelatedSessions },
        { label: 'Conversation versions', run: showRewindHistory },
        { label: 'Checkpoints', run: showCheckpoints },
        ...(s.worktreeGroup && s.worktreeCleanup !== 'removed' ? [{ label: 'Clean up workspace…', disabled: running() || cleaningWorkspace, run: cleanWorkspace }] : []),
        { label: 'Switch Git branch…', run: chooseGitBranch },
        { label: 'Project files', icon: 'folder', run: showProjectFiles },
        { label: 'Find in chat', icon: 'search', run: find.open },
        { label: 'Review GitHub pull request', run: reviewPullRequest },
        { label: 'Open GitHub issue', run: openIssueLink },
        ...(s.pullRequests?.length ? [{ label:s.pullRequests.length===1?'Review linked pull request':'Review linked pull requests',run:showLinkedPulls }] : []),
        ...(!s.archived ? [{
          label: s.pinned ? 'Unpin session' : 'Pin session', icon: 'pin',
          run: () => organizeSession('pinned', !s.pinned, s.pinned ? 'Session unpinned' : 'Session pinned')
        }] : []),
        ...(!s.archived && !s.settled && !s.sideOf ? [{
          label: s.snoozedUntil ? 'Wake session' : 'Snooze session',
          sub: !s.snoozedUntil ? undefined : s.snoozedUntil === 'indefinite' ? 'Snoozed indefinitely' :
            `Wakes ${new Date(s.snoozedUntil).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`,
          run: () => s.snoozedUntil ? organizeSession('snoozedUntil', null, 'Session awake') : showSnoozeSession()
        }] : []),
        ...(!s.archived && !s.sideOf ? [{
          label: s.settled ? 'Return to active' : 'Settle session',
          disabled: !s.settled && running(),
          run: () => organizeSession('settled', !s.settled, s.settled ? 'Session active' : 'Session settled')
        }] : []),
        ...(!s.archived && !s.sideOf ? [{
          label: s.autoSettle === false ? 'Turn on auto-settle' : 'Turn off auto-settle',
          sub: s.autoSettle === false ? 'Auto-settle is off' : 'After 7 idle days or when watched pull requests close',
          run: () => organizeSession('autoSettle', s.autoSettle === false, s.autoSettle === false ? 'Auto-settle on' : 'Auto-settle off')
        }] : []),
        ...(!s.worktreeCleanup ? [{ label: s.archived ? 'Restore session' : 'Archive session', icon: 'archive',
          run: () => organizeSession('archived', !s.archived, s.archived ? 'Session restored' : 'Session archived') }] : [])
      ],
      headHtml: () => !s ? '' : `<span class="ws-folder" data-tip="${esc(s.cwd)}">${esc(folder(s.cwd))}</span>` + (own(s.backend)
        ? H.modelChip(`data-wp="model"${s.model ? ` data-tip="${esc(s.model)}"` : ''}`, s.backend, s.model || '') + '<span class="comp-chip">On its own</span>'
        : H.modelChip(`data-wp="model"${s.model ? ` data-tip="${esc(s.model)}"` : ''}`, s.backend, H.effortText(s.backend, EFFORT[s.effort] || 'Medium', modelFlags())) +
        `<button class="comp-chip" type="button" data-wp="mode" aria-haspopup="menu" aria-label="Mode: ${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}">${esc((MODES.find(m => m[0] === s.mode) || MODES[0])[1])}</button>`) +
        (s.githubIssues?.length ? `<button class="comp-chip" type="button" data-wp="issues" aria-label="Linked GitHub issues">Issues ${s.githubIssues.length}</button>` : '') +
        (running() ? '<button class="btn sm" type="button" data-wp="stop">Stop</button>' : ''),
      onHead(e) {
        const b = e.target.closest('[data-wp]');
        if (!b || !s) return;
        const act = b.dataset.wp;
        if (act === 'model') openModelMenu(b);
        else if (act === 'mode') H.popMenu(b, MODES.map(m => ({ label: m[1], value: m[0], checked: m[0] === s.mode })), it => config({ mode: it.value }));
        else if (act === 'issues') showLinkedIssues();
        else if (act === 'stop') H.call('POST', `${BASE}/${id}/interrupt`, {}).catch(err => H.toast(err.message));
      },
      appendDraft: draft,
      get toggleTerminal() { return canTerminal() ? toggleTerminal : null; },
      get togglePreview() { return previewButton ? () => previewButton.click() : null; },
      get showProjectServers() { return previewDesktop?.projectServers ? showProjectServers : null; },
      newPreviewTab() { if (preview) preview.addTab(); else openProjectPreview(); },
      get reopenPreviewTab() { return previewDesktop?.previewTabs && closedPreviewTabs.length ? reopenPreviewTab : null; },
      get previewTabs() { return previewDesktop?.previewTabs ? preview : null; },
      openGitChanges: () => git.click(),
      get chooseGitBranch() { return s ? chooseGitBranch : null; },
      openFiles: showProjectFiles,
      searchProjectContents,
      get projectFileDialog() { return fileDialog; },
      showRelatedSessions,
      get startSideChat() { return canStartSideChat() ? showStartSideChat : null; },
      get copyConversationLink() { return s ? () => H.workspace.copyConversationLink(id) : null; },
      get showCheckpoints() { return s ? showCheckpoints : null; },
      get reviewPullRequest() { return s ? reviewPullRequest : null; },
      get openIssueLink() { return s ? openIssueLink : null; },
      get newSession() { return s ? () => H.workspace.newProject(s.cwd, s.projectRoot || s.cwd) : null; },
      get chooseModel() { return s ? () => node.closest('.ws-win')?.querySelector('[data-wp="model"]')?.click() : null; },
      get chooseMode() { return s && !own(s.backend) ? () => node.closest('.ws-win')?.querySelector('[data-wp="mode"]')?.click() : null; },
      jumpToTurn,
      applySession,
      openPullReview: openPR,
      save: draft.save,
      restore: draft.restore,
      markDraftLocal: draft.markLocal,
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      takesLocal,
      reconnect: () => stream.reconnect(),
      destroy() { document.removeEventListener('selectionchange',updateCite); fileDialog?.close(); draft.dispose(); preview?.close(); terminal?.close(); find.destroy(); stream.stop(); off(); offSetup(); offRender(); offSteerShortcut(); offTerminalHealth(); cancelAnimationFrame(jumpFrame); }
    };
  }, isProject);

  /* ---------- subagent windows: Daniel talks to it while the brain keeps its conversation; otherwise watch-only ---------- */
  H.workspace.register('sub', (leaf, win) => {
    const id = leaf.id, role = leaf.role, tasks = new Set(), pending = [], mine = [];   /* mine: texts sent from this window, which an undelivered one goes back to */
    const node = el('div', 'ws-pane'), log = el('div', 'ws-log cx-log'), dock = el('div', 'ws-dock'), foot = el('p', 'ws-watch faint'), out = writer(log);
    let running = false, talk = false, said = false, reply = null, model = '', s = null;
    const takesLocal = () => String(model || s?.backend || '').startsWith('Local');
    log.setAttribute('role', 'log');
    node.append(log, dock, foot);
    const draft = composer(dock, `Tell ${role}…`, text => { mine.push(text); return H.call('POST', `${BASE}/${id}/subs/${encodeURIComponent(role)}/messages`, { text })
      .catch(e => { mine.splice(mine.indexOf(text), 1); if (e.message === GONE) talking(false); throw e; }); }, undefined, {save:win.save,takesLocal});
    const talking = on => { talk = on; dock.hidden = !on; foot.hidden = on; };
    const load = () => H.call('GET', `${BASE}/${id}`).then(v => { s = v; talking(Array.isArray(v.subs) && v.subs.includes(role)); win.refresh(); }, () => {});
    const parent = () => record(id)?.title || 'the project window';
    const paintFoot = () => { foot.textContent = `Watching only. Replies go to ${parent()}.`; };
    /* Daniel's message: a queued one waits under its line; delivered, it moves after the answer it waited for */
    function heard(e) {
      if (e.undelivered) {   /* it stopped or failed before reading it: say so, and give the text back if the box is empty */
        const at = pending.findIndex(p => p.v === e.v);
        if (at < 0) return;
        const [p] = pending.splice(at, 1);
        p.q.className = 'ws-undelivered faint'; p.q.textContent = `Not delivered, ${role} ${e.undelivered === 'error' ? 'ran into an error' : 'stopped'}`;
        const i = mine.indexOf(e.v), ta = dock.querySelector('textarea');
        if (i >= 0) { mine.splice(i, 1); if (talk && !ta.value.trim()) draft(e.v); }
        return;
      }
      if (e.queued) { const m = out.entry('me', e.v); pending.push({ v: e.v, m, q: m.appendChild(el('p', 'ws-queued faint', `Queued, ${role} will read this after its current step`)) }); return; }
      running = true;
      const at = pending.findIndex(p => p.v === e.v);
      if (at < 0) { out.entry('me', e.v); return; }
      const [p] = pending.splice(at, 1);
      p.q.remove(); out.add(p.m);
    }
    const stream = follow(id, e => {
      out.stick(() => {
        const k = e.turnId + ':' + e.id;
        if (!e.sub && e.t === 'tool_call' && e.name === 'task' && e.input?.role === role) {
          tasks.add(k); running = true; said = false; model = e.input.model || '';
          out.entry('me', String(e.input.prompt || ''), 'Task');
          if (!talk) load();
        }
        else if (!e.sub && e.t === 'tool_result' && tasks.has(k)) { running = false; if (!said) out.entry('ai', e.summary, role); }   /* older logs kept no words, only the result */
        else if (!e.sub && e.t === 'status' && e.state === 'idle') { running = false; reply?._thought?.settle(); }
        else if (e.sub === role) {
          if (e.t === 'user') heard(e);
          else if (e.t === 'thinking') {   /* live only: the fold sits above the words it leads to */
            if (!reply || reply !== log.lastElementChild) reply = out.entry('ai', '', role);
            if (!reply._thought) { reply._thought = H.chat.thought(); reply.insertBefore(reply._thought.el, reply.querySelector(':scope > .md')); }
            reply._thought.think(e.v);
          }
          else if (e.t === 'text') { said = true; if (!reply || reply !== log.lastElementChild) reply = out.entry('ai', '', role); reply._thought?.settle(); out.say(reply, e.v); }
          else if (e.t === 'tool_call') { reply?._thought?.settle(); out.tool(e); }
          else if (e.t === 'tool_result') out.result(e);
          else if (e.t === 'permission') out.line(`Asked to use ${e.name}: ${e.reason}`, 'faint');
          else if (e.t === 'error') out.line(e.message, 'faint');
        }
      });
      win.refresh();
    }, () => win.close());
    const off = H.on('data', ({ type }) => { if (type === 'chats') paintFoot(); });
    talking(false); paintFoot(); load();
    return {
      node,
      title: () => role,
      state: () => running ? 'run' : '',
      get appendDraft() { return talk ? draft : undefined; },   /* Send to… offers it only while it can take a message */
      save: draft.save,
      restore: draft.restore,
      markDraftLocal: draft.markLocal,
      level: () => s?.sensitivity || record(id)?.sensitivity || 'cloud',
      /* its model: the task's own pick, else the project's (a team member's model isn't on the wire) */
      takesLocal,
      destroy() { draft.dispose(); stream.stop(); off(); }
    };
  });
})();
