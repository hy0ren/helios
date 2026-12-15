/* Project window and subagent watch/talk window views. The preview lives in chats-workspace-project-window-preview.js. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const {
    esc, BASE, GONE, MODES, PERM_SVG, openPermissionsMenu, EFFORT, flagOf, TOOLS, OWN, own, carryEditsField,
    openBesideProject, folder, turnLabel, draftSeparator, record,
    organizationChanged, displayTitle, isProject, el, arg, ownerChatReferences, ownerUploadReferences, openStoredProjectUpload, projectChat,
    composer, installPromptStash, follow, writer, commitLink, pullLocation,
    openProjectFiles,
    openPullReview, openHostedReview, hostedReviewLink, openGitReview, trackChanges,
    modelCaps, noModelCaps, capsKey,
    requestModelCaps, suggestWorktreeBranch, refresh, cacheSession,
    firstMessageDrafts, projectFind
  } = wsp;

  /* ---------- project windows ---------- */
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
    const reviewWatchers = new Set();
    function notifyReviewChanges() {
      for (const notify of reviewWatchers) notify();
    }
    function recordedFileLocation(value) {
      const absolute = value?.startsWith('/');
      const root = absolute ? [s?.cwd,...(s?.dirs || [])].filter(path=>path && value.startsWith(path+'/'))
        .sort((a,b)=>b.length-a.length)[0] : undefined;
      const repository = root===s?.cwd ? undefined : root;
      const path = root ? value.slice(root.length+1) : value;
      const filePath = (!absolute || root) && path?.split('/').every(part=>part && part!=='.' && part!=='..') ? path : undefined;
      return {repository,path,filePath};
    }
    function openRecordedFile(path) {
      const {filePath,repository} = recordedFileLocation(path);
      if (filePath) return (line,expectedLine)=>openWorkingFile({file:filePath,repository,line,expectedLine});
    }
    function recordedFiles(turnId,repository) {
      const files = turns.get(turnId)?.review?.files;
      if (!files) return [];
      return [...files].flatMap(([key,file])=>{
        const {repository:checkout,path,filePath} = recordedFileLocation(file.path);
        if (checkout!==repository) return [];
        return [{key,path:path || file.label,filePath,patches:file.patches,status:file.status,statusLabel:file.statusLabel}];
      });
    }
    log.addEventListener('click', event => {
      const source = event.target.closest('[data-ws-reply] button[data-project-file]');
      if (source) {
        const {projectFile,line,end} = source.dataset;
        const absolute = projectFile.startsWith('/');
        const root = absolute ? [s?.cwd,...(s?.dirs || [])].filter(path=>path && projectFile.startsWith(path+'/'))
          .sort((a,b)=>b.length-a.length)[0] : s?.cwd;
        if (!root) {
          H.toast('This file is outside the project folder');
          return;
        }
        openWorkingFile({
          file:absolute ? projectFile.slice(root.length+1) : projectFile,
          repository:root===s.cwd ? undefined : root,
          line:line ? Number(line) : undefined, end:end ? Number(end) : undefined
        });
        return;
      }
      const anchor = event.target.closest('[data-ws-reply] a[href]');
      if (!anchor || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const pull = pullLocation(anchor.href);
      if (pull) {
        event.preventDefault();
        openPullReview(id,pull,addReviewDraft,applySession);
        return;
      }
      const hosted=hostedReviewLink(anchor.href);
      if(hosted){event.preventDefault();openHostedReview(id,hosted,addReviewDraft);return;}
      if (H.workspace.openGithubIssue?.(id,anchor.href)) { event.preventDefault(); return; }
      const lookup = commitLink(anchor);
      if (!lookup) return;
      event.preventDefault();
      showGitReview({ href: anchor.href, lookup });
    });
    const handoffNotice = el('div', 'ws-lineage faint');
    handoffNotice.hidden = true;
    chat.prepend(handoffNotice);
    const setupNotice = el('div', 'ws-lineage');
    setupNotice.hidden = true;
    setupNotice.setAttribute('role','status');
    chat.prepend(setupNotice);

    let gitBarState = { branch: '', localBranches: [], worktrees: [], isLinked: false, dirty: 0 };
    let envBar = null, preferCloud = !!H.workspace.isRemoteHost?.();
    function paintEnvBar() {
      if (!envBar || !s) return;
      envBar.update({
        target: gitBarState.isLinked ? 'worktree' : (preferCloud ? 'cloud' : 'computer'),
        folderName: folder(s.cwd),
        folderPath: s.cwd,
        branch: gitBarState.branch,
        dirty: gitBarState.dirty,
        mode: s.mode || 'default',
        hidePermissions: own(s.backend),
      });
    }
    async function refreshGitBar() {
      if (!node.isConnected) return;
      const isLinked = !!(s?.projectRoot && s.cwd && s.projectRoot !== s.cwd);
      try {
        const [status, wtRes, basesRes] = await Promise.all([
          H.call('GET', `${BASE}/${id}/git`).catch(() => null),
          H.call('GET', `${BASE}/${id}/git?worktrees=1`).catch(() => null),
          s?.cwd ? H.call('POST', '/api/harness/projects/worktree-bases', { folder: s.cwd }).catch(() => null) : null,
        ]);
        if (!node.isConnected) return;
        const branch = status?.branch || basesRes?.branch || '';
        const worktrees = Array.isArray(wtRes?.worktrees) ? wtRes.worktrees : [];
        const localBranches = Array.isArray(basesRes?.bases) ? basesRes.bases.filter(r => r.startsWith('refs/heads/')) : [];
        const dirty = status ? (Array.isArray(status.files) ? status.files.length : ((status.working?.length || 0) + (status.staged?.length || 0))) : 0;
        gitBarState = { branch, localBranches, worktrees, isLinked, dirty };
      } catch {
        gitBarState = { branch: '', localBranches: [], worktrees: [], isLinked, dirty: 0 };
      }
      paintEnvBar();
    }
    async function openWorktreeSession(wtPath) {
      const existing = wsp.list.find(x => x.cwd === wtPath && !x.archived);
      if (existing) {
        openBesideProject(existing.id);
        return;
      }
      try {
        const created = await H.call('POST', BASE, {
          cwd: wtPath,
          backend: s?.backend || 'Auto',
          ...(s?.model ? { model: s.model } : {}),
          mode: s?.mode || 'default',
          effort: s?.effort || 'medium',
        });
        H.addViews('chats', { [created.id]: H.workspace.view });
        await refresh();
        openBesideProject(created.id);
      } catch (err) {
        H.toast(err.message);
      }
    }
    async function switchToFolder(targetFolder) {
      if (!targetFolder || targetFolder === s?.cwd) return;
      const existing = wsp.list.find(x => (x.cwd === targetFolder || x.projectRoot === targetFolder) && !x.archived);
      if (existing) {
        H.workspace.open({ kind: 'project', id: existing.id }, 'tab');
        return;
      }
      try {
        const created = await H.call('POST', BASE, {
          cwd: targetFolder,
          backend: s?.backend || 'Auto',
          ...(s?.model ? { model: s.model } : {}),
          mode: s?.mode || H.prefs.localPermissions(),
          effort: s?.effort || 'medium',
        });
        H.addViews('chats', { [created.id]: H.workspace.view });
        await refresh();
        H.workspace.open({ kind: 'project', id: created.id }, 'tab');
      } catch (err) {
        H.toast(err.message);
      }
    }
    function openAddWorktreeDialog(startRef) {
      if (!s) return;
      const startBranch = typeof startRef === 'string' && startRef
        ? startRef.replace(/^refs\/(?:heads|remotes)\//, '')
        : '';
      H.openDialog({
        title: 'Add worktree',
        submit: 'Create worktree',
        fields: (startBranch ? `<p class="faint">Starts from branch <strong>${esc(startBranch)}</strong>.</p>` : '') +
          H.dialogField('Worktree folder name', 'name', 'feature-name', 'Created beside the repository root.') +
          H.dialogField('New branch name', 'branch', 'helios/feature-name', 'Leave blank for detached HEAD.') +
          (startBranch ? '' : carryEditsField),
        init(dialog) {
          suggestWorktreeBranch(dialog, id);
          const nameInput = dialog.querySelector('[name="name"]');
          const branchInput = dialog.querySelector('[name="branch"]');
          if (nameInput && branchInput) {
            let touched = false;
            branchInput.addEventListener('input', () => { touched = true; });
            nameInput.addEventListener('input', () => {
              if (touched) return;
              const slug = nameInput.value.trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
              if (slug) branchInput.value = (branchInput.dataset.prefix || 'helios/') + slug;
            });
          }
        },
        onSubmit(form, dialog) {
          const submit = form.querySelector('[type=submit]');
          if (submit.disabled) return 'Creating worktree…';
          const name = form.elements.name.value.trim();
          const branch = form.elements.branch.value.trim();
          const carryEdits = !!form.elements.carryEdits?.checked;
          if (!name) return 'Enter a worktree folder name.';
          submit.disabled = true;
          const worktree = { name, ...(startRef ? { start: startRef } : {}), ...(branch ? { branch } : {}), ...(carryEdits ? { carryEdits: true } : {}) };
          H.call('POST', BASE, {
            cwd: s.projectRoot || s.cwd,
            backend: s.backend,
            ...(s.model ? { model: s.model } : {}),
            mode: s.mode,
            effort: s.effort || 'medium',
            worktree,
          }).then(async created => {
            H.addViews('chats', { [created.id]: H.workspace.view });
            await refresh();
            if (dialog.open) dialog.close();
            openBesideProject(created.id);
            refreshGitBar();
            H.toast('Worktree created');
          }, err => {
            if (!dialog.open) return;
            const m = dialog.querySelector('.dlg-error');
            m.textContent = err.message;
            m.hidden = false;
            submit.disabled = false;
          });
          return 'Creating worktree…';
        },
      });
    }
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
    function resetAgentContext() {
      return H.call('POST', `${BASE}/${id}/context-reset`, {});
    }
    /* commands Helios answers itself: they never reach the model */
    function windowCommand(text,attached) {
      const name = text.trim();
      if (!['/clear','/context','/compact'].includes(name)) return;
      if (attached) return Promise.reject(Error(name === '/clear' ? 'Remove attachments before starting a new agent session.' : 'Remove attachments before using this command.'));
      if (name === '/clear') return resetAgentContext();
      if (name === '/context') return context.open(messageInput);
      void context.compact();   /* it answers when the summary is written: the composer stays free meanwhile */
      return Promise.resolve();
    }
    function postProjectPrompt(text,images,localOnly,chatReferences) {
      const command = windowCommand(text,images.length);
      if (command) return command;
      const side = /^\/(?:side|btw)(?=\s|$)/i.exec(text);
      if (side && chatReferences.length) return Promise.reject(Error('Use Send in a project chat to include chat references.'));
      if (side) return startSideChat(text.slice(side[0].length).trim(),images.length ? images : undefined,localOnly);
      return H.call('POST', `${BASE}/${id}/messages`, {text,...(chatReferences.length ? {chatReferences} : {}),...(images.length === 1 ? {image:images[0]} : images.length ? {images} : {}),...(localOnly ? {localOnly:true} : {})});
    }
    const steerButton = el('button','btn sm','Steer');
    const alternateControl = el('ui-button');
    alternateControl.append(steerButton);
    alternateControl.dataset.agentConfirm = 'Sends the current project draft.';
    steerButton.type = 'button';
    alternateControl.hidden = steerButton.hidden = true;
    function updateSteerShortcut() {
      const shortcut=H.chatKeys.alternateShortcut();
      const queue=H.chatKeys.projectFollowup()==='steer';
      steerButton.textContent=queue ? 'Queue' : 'Steer';
      steerButton.title=(queue ? 'Send this draft after the current turn' : 'Send this draft at the next model step')+' ('+shortcut.label+')';
      steerButton.setAttribute('aria-keyshortcuts',shortcut.keys);
    }
    updateSteerShortcut();
    const offSteerShortcut = H.on('prefs', ({key}) => {
      if (key==='sendShortcut'||key==='projectFollowup') { updateSteerShortcut(); draft.refreshFollowup(); }
    });
    const draft = composer(dock, 'Tell Helios what to do in this folder…', postProjectPrompt,
      () => [...sent.values()].map(turn => ({text:turn.promptText,localOnly:s?.sensitivity==='local'})), {images:true,files:`${BASE}/${id}/files`,save:win.save,takesLocal,
        references:{currentId:id,enabled:()=>!!s && !s.openedBy && !s.noninteractive &&
          ['Auto','Claude','Codex','Free','Local general','Local coder'].includes(s.backend)},
        pane: node, onOpenProjectFiles: () => showProjectFiles(), getPreviewUrl: () => pv?.preview?.url || '',
        canSteer:()=>!steerButton.hidden && !steerButton.disabled,
        async postSteer(text,localOnly) {
          const command = windowCommand(text);
          if (command) return command;
          const turnId=s?.steerTurnId;
          if (!turnId) throw Error('The current turn is unavailable for steering');
          steerButton.disabled=true;
          steerButton.textContent='Steering…';
          try { await H.call('POST',`${BASE}/${id}/steer/${turnId}`,{text,localOnly}); }
          finally { steerButton.disabled=false; updateSteerShortcut(); }
        },
        openQuote(source) {
          const reply = log.querySelector(`[data-quote-source="${source}"]`);
          if (!reply) return false;
          log.scrollTop += reply.getBoundingClientRect().top - log.getBoundingClientRect().top;
          reply.focus({preventScroll:true});
          return true;
        }
      });
    steerButton.onclick = () => draft.alternate();
    dock.querySelector('.ws-compose-actions').prepend(alternateControl);
    envBar = H.workspace.createEnvBar ? H.workspace.createEnvBar({
      projectModeAttr: true,
      onTarget(anchor) {
        if (!s) return;
        const items = [
          { head: 'Environment' },
          { label: 'This Computer', sub: s.projectRoot || s.cwd, checked: !gitBarState.isLinked && !preferCloud, run: () => { preferCloud = false; if (gitBarState.isLinked && s.projectRoot) openWorktreeSession(s.projectRoot); else paintEnvBar(); } },
          { label: 'Cloud (Mac Studio)', sub: 'Mac Studio over Tailscale · ' + folder(s.projectRoot || s.cwd), checked: !gitBarState.isLinked && preferCloud, run: () => { preferCloud = true; if (gitBarState.isLinked && s.projectRoot) openWorktreeSession(s.projectRoot); else paintEnvBar(); } },
          { label: 'Worktree', sub: gitBarState.isLinked ? folder(s.cwd) : 'Create or switch worktree', checked: gitBarState.isLinked, run: () => { if (!gitBarState.isLinked) openAddWorktreeDialog(); } },
          ...(gitBarState.worktrees.length ? [{ sep: true }, { head: 'Worktrees' }, ...gitBarState.worktrees.map(wt => ({
            label: wt.branch || 'Detached HEAD', sub: folder(wt.path), run: () => openWorktreeSession(wt.path),
          }))] : []),
          { sep: true },
          { label: 'Add worktree…', icon: 'plus', run: () => openAddWorktreeDialog() },
          { label: 'View branch & worktree graph', icon: 'git', run: () => win.openSideTab?.('graph') },
          { label: 'New plain chat', icon: 'message', run: () => H.workspace.open({ kind: 'chat', id: '' }, 'tab') },
        ];
        H.popMenu(anchor, items, it => it.run?.(), { label: 'Environment' });
      },
      onFolder(anchor) {
        if (!s) return;
        const others = (H.workspace.knownFolders?.() || []).filter(p => p !== s.cwd).slice(0, 12);
        const items = [
          { head: 'Project folder' },
          { label: folder(s.cwd), sub: s.cwd, checked: true, icon: 'folder', run: () => {} },
          ...others.map(p => ({ label: folder(p), sub: p, icon: 'folder', run: () => switchToFolder(p) })),
          { sep: true },
          { label: 'Browse folder…', icon: 'plus', run: () => H.workspace.pickFolder(switchToFolder) },
          { label: `New session in ${folder(s.projectRoot || s.cwd)}…`, icon: 'terminal', run: () => H.workspace.newProject(s.projectRoot || s.cwd) },
          { label: 'Project files…', icon: 'note', run: () => showProjectFiles() },
        ];
        H.popMenu(anchor, items, it => it.run?.(), { label: 'Project folder' });
      },
      onBranch(anchor) {
        const prefix = 'refs/heads/';
        const others = gitBarState.localBranches.filter(ref => ref.slice(prefix.length) !== gitBarState.branch).slice(0, 12);
        const items = [
          { head: 'Git branch' },
          { label: gitBarState.branch || 'Detached HEAD', checked: true, run: () => chooseGitBranch() },
          ...others.map(ref => ({ label: ref.slice(prefix.length), run: () => chooseGitBranch(ref) })),
          { label: 'Switch or create branch…', icon: 'git', run: () => chooseGitBranch() },
          { sep: true },
          { label: 'View branch & worktree graph', icon: 'git', run: () => win.openSideTab?.('graph') },
          { label: 'Add worktree…', icon: 'plus', run: () => openAddWorktreeDialog() },
          { label: 'Review Git changes…', run: () => showGitReview() },
        ];
        H.popMenu(anchor, items, it => it.run?.(), { label: 'Git branch' });
      },
      onChanges: () => showGitReview(),
      onPermissions: anchor => s && !own(s.backend) && openPermissionsMenu(anchor, s.mode, mode => config({ mode })),
    }) : null;
    if (envBar) {
      dock.querySelector('.composer')?.prepend(envBar.el);
      const sendBtn = dock.querySelector('.ws-compose-actions .send');
      if (sendBtn && envBar.permBtn) sendBtn.before(envBar.permBtn);
      envBar.placeInTools?.(dock.querySelector('.ws-compose-tools'));
    }
    paintEnvBar();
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
      dock.querySelector('.comp-input textarea').focus();
    };
    const firstMessage = firstMessageDrafts.get(id);
    if (firstMessage !== undefined) {
      firstMessageDrafts.delete(id);
      draft(firstMessage,false);
    }
    let fileDialog, dockedFiles;
    const attachProjectExcerpt = excerpt => node.isConnected && draft.attachFile(excerpt);
    const focusProjectDraft = () => dock.querySelector('.comp-input textarea').focus();
    const openWorkingFile = source => win.openSideTab('files',source);
    const showProjectFiles = (mode = 'search', source) => {
      const dialog = fileDialog = openProjectFiles(id,attachProjectExcerpt,focusProjectDraft,mode,source,s?.dirs,{
        openDocked:document.querySelector('dialog:modal') ? undefined : openWorkingFile
      });
      dialog.addEventListener('close',()=>{ if (fileDialog === dialog) fileDialog = undefined; },{once:true});
    };
    function mountProjectFiles(mount,source) {
      if (dockedFiles) {
        mount.replaceChildren(dockedFiles.element);
        if (source) dockedFiles.openFile(source);
      } else dockedFiles = openProjectFiles(id,attachProjectExcerpt,focusProjectDraft,'search',source,s?.dirs,{mount,attachPath:draft});
      if (source) dockedFiles.focus(source);
    }
    function showGitReview(linked,repository) {
      openGitReview(id, addReviewDraft, linked, undefined, source => showProjectFiles('search',source),repository);
    }
    function readGitReview(query = {},repository) {
      const params = new URLSearchParams({...query,...(repository ? {repository} : {})});
      return H.call('GET',`${BASE}/${id}/git`+(params.size ? '?'+params : ''));
    }
    function searchProjectContents() {
      if (!fileDialog?.open) { showProjectFiles('content'); return; }
      if (fileDialog.inert) return;
      const mode = fileDialog.querySelector('select');
      if (mode.value === 'content') { fileDialog.close(); return; }
      mode.value = 'content';
      mode.dispatchEvent(new Event('change'));
      fileDialog.querySelector('input[type=search]').focus();
    }
    function addReviewDraft(content, dialog) {
      if (!node.isConnected) { H.toast('Reopen this project session to add the change to its draft'); return; }
      const message = dock.querySelector('.comp-input textarea');
      if (typeof content !== 'string') {
        if (!draft.attachDiff(content)) return false;
        if (dialog?.open) dialog.addEventListener('close',()=>message.focus(),{once:true});
        else message.focus();
        return true;
      }
      draft((message.value ? '\n\n' : 'What should I know about this change?\n\n') + content);
    }
    installPromptStash(dock, id, draft);
    const git = el('button', 'btn sm ws-git-button', 'Git');
    git.type = 'button';
    git.setAttribute('aria-label', 'Git changes');
    git.onclick = () => showGitReview();
    dock.querySelector('.ws-compose-tools').append(git);
    async function chooseGitBranch(initialRef) {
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
            if (typeof initialRef === 'string' && initialRef && branches.includes(initialRef)) choice.value = initialRef;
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
              refreshGitBar();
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
    const modelEffort = () => own(s.backend) && s.backend!=='Antigravity' ? '' :
      H.effortText(s.backend, EFFORT[s.effort] || 'Medium', modelFlags());
    function showSteering(available) {
      alternateControl.hidden=steerButton.hidden=!available;
      draft.refreshFollowup();
      log.querySelectorAll('[data-queue-steer]').forEach(button=>{button.hidden=!available;});
    }
    function refreshModelHead() {
      context.refresh();
      refreshQueuePause();
      showSteering(!!s.steerTurnId);
      paintEnvBar();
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
        draft.refreshReferences();
        if (!canTerminal()) terminal?.close();
        syncTerminal();
        if (changed) cacheSession(v);
        showHandoffNotice(); showSetupNotice(); refreshModelHead(); refreshGitBar();
      }, e => { if (sequence === loadSequence && /not found/i.test(e.message)) win.close(); });
    };
    const config = (patch, onError = e => H.toast(e.message)) => H.call('POST', `${BASE}/${id}/config`, patch).then(v => { s = v; draft.refreshReferences(); refreshModelHead(); return true; }, onError);
    const context = wsp.projectContext({id,node,win,config,timeline,turns});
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
      turn = { group, option, sub, out: writer(group, false, true), subs: new Map(), tasks: new Map(), reply: null, prompt: null, queued: null, changeCalls: new Map() };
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
    const messageInput = dock.querySelector('.comp-input textarea');
    const queuePause = el('div', 'ws-queued faint');
    const queuePauseStatus = el('span', null, 'Queued messages paused');
    const resumeControl = el('ui-button');
    const nextControl = el('ui-button'), sendNext = el('button','btn sm','Send next');
    sendNext.type='button';
    const macQueueKeys = /Mac|iP/.test(navigator.platform);
    sendNext.setAttribute('aria-keyshortcuts',(macQueueKeys ? 'Meta' : 'Control')+'+Shift+Enter');
    sendNext.title = 'Send the first paused message ('+(macQueueKeys ? 'Command' : 'Ctrl')+' + Shift + Enter)';
    nextControl.dataset.agentConfirm = 'Runs the first paused message in this project.';
    nextControl.append(sendNext);
    const resumeQueue = el('button', 'btn sm', 'Resume queued messages');
    resumeQueue.type = 'button';
    resumeControl.dataset.agentConfirm = 'Runs queued messages in this project.';
    resumeControl.append(resumeQueue);
    queuePause.append(queuePauseStatus,nextControl,resumeControl);
    queuePause.hidden = true;
    dock.before(queuePause);
    const queuedHead = () => log.querySelector('[data-queue-turn]')?.dataset.queueTurn;
    let activeQueueTurn, sendingNext = false;
    function refreshQueuePause() {
      const paused = !!s?.queuePaused;
      queuePause.hidden = !paused || !queuedHead();
      if (queuePause.hidden && queuePause.contains(document.activeElement)) messageInput.focus();
      sendNext.disabled = sendingNext || !!activeQueueTurn || !!s?.worktreeSetup || !!s?.archived || !!s?.worktreeCleanup;
      log.querySelectorAll('[data-queue-status]').forEach(status => {
        status.textContent = paused ? 'Queued · paused' : 'Queued';
      });
    }
    resumeQueue.onclick = async () => {
      if (resumeQueue.disabled) return;
      const hadFocus = document.activeElement === resumeQueue;
      resumeQueue.disabled = true;
      try {
        applySession(await H.call('POST', `${BASE}/${id}/resume-queue`, {}));
        if (hadFocus && !s?.queuePaused) messageInput.focus();
      }
      catch (error) { H.toast(error.message); }
      finally { resumeQueue.disabled = false; }
    };
    sendNext.onclick = async () => {
      const turn = queuedHead(), hadFocus = document.activeElement===sendNext;
      if (!turn || queuePause.hidden || sendNext.disabled) return;
      sendingNext = true; refreshQueuePause();
      try {
        await H.call('POST',`${BASE}/${id}/send-next-queued/${turn}`,{});
        if (hadFocus) messageInput.focus();
      } catch (error) { H.toast(error.message); }
      finally { sendingNext = false; refreshQueuePause(); }
    };
    function queuedShortcut(event, paused) {
      if (paused===queuePause.hidden) return;
      if(event.defaultPrevented||event.isComposing||event.key!=='Enter'||!event.shiftKey||event.altKey||
          !(macQueueKeys ? event.metaKey&&!event.ctrlKey : event.ctrlKey&&!event.metaKey)||
          !node.closest('.ws-win.focus'))return;
      if(event.target!==messageInput&&event.target.closest('input, textarea, select, [contenteditable]'))return;
      const action=paused ? sendNext : log.querySelector('[data-queue-steer]:not([hidden])');
      if(!action||action.disabled)return;
      event.preventDefault();
      if(!event.repeat)action.click();
    }
    chat.addEventListener('keydown',event=>queuedShortcut(event,true),true);
    chat.addEventListener('keydown',event=>queuedShortcut(event,false));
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
      const row = el('div', 'ws-queued faint');
      const status = el('span', null, s?.queuePaused ? 'Queued · paused' : 'Queued');
      status.dataset.queueStatus = '';
      row.append(status);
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
      refreshQueuePause();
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
    function renderPromptReferences(turn, refs, text) {
      const body = turn.prompt?.firstElementChild;
      if (!body) return;
      const matches = [], approved = new Set(Array.isArray(refs) ? refs : []);
      if (approved.size) ownerChatReferences(text,matches);
      const links = matches.filter(match=>approved.has(match.id)).map(match=>{
        const source=projectChat(match.id);
        return {...match,title:source ? displayTitle(source) || 'Project chat':'Unavailable project chat',available:!!source};
      });
      turn.chatReferences = [...new Set(links.map(link=>link.id))];
      if(turn.ownPrompt)links.push(...ownerUploadReferences(text).map(file=>({...file,title:file.name,available:true,upload:true})));
      links.sort((a,b)=>a.start-b.start);
      const presentation = JSON.stringify(links);
      if (turn.presentedText===text && turn.referencePresentation===presentation) return;
      turn.presentedText=text; turn.referencePresentation=presentation;
      body.classList.toggle('ws-chat-references-sent',!!links.length);
      body.replaceChildren();
      let at=0;
      for (const {id:ref,start,end,title,available,upload} of links) {
        if(start<at)continue;
        body.append(text.slice(at,start));
        const button = el('button','ws-chat-reference-open',title);
        button.type = 'button'; button.disabled = !available;
        button.setAttribute('aria-label',upload ? 'Open uploaded file '+title : available ? 'Open '+title : title);
        if(upload)button.onclick=()=>openStoredProjectUpload(id,{id:ref,name:title});
        else if (available) button.onclick = () => H.workspace.open({kind:'project',id:ref},'tab');
        body.append(button);
        at=end;
      }
      body.append(text.slice(at));
    }
    function revealCompletedReview(turn,turnId) {
      if (turn.outcome!=='success' || !turn.ownPrompt || document.hidden || H.current.section!=='chats' ||
          !node.isConnected || !node.closest('.ws-win.focus') || document.querySelector('dialog[open]')) return;
      if (turn.review && H.prefs.flag('gitAutoReviewChanges')) {
        const repository = recordedFiles(turnId,undefined).length ? undefined
          : (s?.dirs || []).find(path=>recordedFiles(turnId,path).length);
        win.revealTurnReview(turnId,repository);
      }
      if (H.prefs.flag('gitAutoReviewPulls')) {
        const pulls = new Map();
        for (const anchor of turn.group.querySelectorAll('[data-ws-reply] a[href]')) {
          const location = pullLocation(anchor.href);
          if (location && !pulls.has(location.link)) pulls.set(location.link,location);
        }
        if (pulls.size===1) openPullReview(id,pulls.values().next().value,addReviewDraft,applySession);
      }
    }
    function apply(e,replay) {
      eventSequence = Math.max(eventSequence,e.seq);
      timeline.stick(() => {
        if (e.t === 'queue_state') {
          if (s) { s = { ...s, queuePaused: e.paused }; refreshQueuePause(); }
          else void load();
          return;
        }
        if (e.t === 'rewind') {
          e.removed.forEach(removeRenderedTurn);
          context.rewind(e.removed);
          notifyReviewChanges();
          select.parentElement.hidden = select.options.length < 3;
          latestHandoff = [...sent].findLast(([,turn])=>turn.hasForkActions)?.[0] || '';
          for (const [role,row] of lastSubRows) if (!log.contains(row)) lastSubRows.delete(role);
          void load();
          return;
        }
        if (e.t === 'context_reset') {
          timeline.add(el('div', 'ws-context-reset', 'New agent session'));
          void load();
          return;
        }
        if (context.apply(e,replay)) return;
        const turn = getTurn(e), { out, group, subs, tasks } = turn;
        if (trackChanges(turn,e,addReviewDraft,openRecordedFile)) notifyReviewChanges();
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
            if (e.screenshot) turn.prompt.append(el('p','faint',e.imageCount > 1 ? `${e.imageCount} images attached` : 'Image attached'));
            turn.ownPrompt = !e.from;
            turn.promptText = e.v;
            renderPromptReferences(turn,e.chatReferences,e.v);
            turn.prompt.tabIndex = -1;
            const copyLink = el('button', 'btn btn-icon ws-turn-link');
            copyLink.type = 'button';
            copyLink.innerHTML = H.icon('link');
            copyLink.setAttribute('aria-label','Copy turn link');
            copyLink.dataset.tip = 'Copy turn link';
            copyLink.onclick = () => H.workspace.copyConversationLink(id, e.turnId);
            turn.prompt.append(copyLink);
            if (s && e.queueResumed) { s = { ...s, queuePaused: false }; refreshQueuePause(); }
            if (pending.size > 1 || s?.queuePaused) showQueued(turn, e);
            break;
          case 'queue_cancelled':
            pending.delete(e.turnId);
            hideQueued(turn);
            if (s && e.queuePaused === false) { s = { ...s, queuePaused: false }; refreshQueuePause(); }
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
            if (turn.option) turn.option.textContent = turnLabel(e.text);
            renderPromptReferences(turn,turn.chatReferences,e.text);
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
            if (e.state==='idle') { if (activeQueueTurn===e.turnId) activeQueueTurn=undefined; }
            else activeQueueTurn=e.turnId;
            refreshQueuePause();
            if (e.state === 'waiting' || e.state === 'idle') showSteering(false);
            else if (e.state === 'running') load();
            if (e.state === 'thinking' && turn.ownPrompt) sent.set(e.turnId, turn);
            if (e.state === 'idle') {
              if (!replay) context.refresh();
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
            if (!replay) revealCompletedReview(turn,e.turnId);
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
      draft.refreshReferences();
      for (const turn of turns.values()) if (turn.chatReferences?.length) renderPromptReferences(turn,turn.chatReferences,turn.promptText);
      showHandoffNotice(); win.refresh();
    });
    const offSetup = H.on('project-sessions', () => {
      draft.refreshReferences();
      for (const turn of turns.values()) if (turn.chatReferences?.length) renderPromptReferences(turn,turn.chatReferences,turn.promptText);
      const current = wsp.list.find(item => item.id === id);
      if (current && s?.worktreeSetup !== current.worktreeSetup) { s = current; syncTerminal(); showSetupNotice(); refreshQueuePause(); win.refresh(); }
    });
    const offRender = H.on('render',scheduleJump);
    const stream = follow(id, apply, () => win.close());
    load();
    const running = () => context.compacting() || !!activeQueueTurn || pending.size > 0 && !s?.queuePaused;
    function applySession(summary) {
      ++loadSequence;
      s = summary;
      draft.refreshReferences();
      if (!canTerminal()) terminal?.close();
      syncTerminal();
      showSetupNotice();
      refreshGitBar();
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
        dock.querySelector('.comp-input textarea').focus();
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
        dock.querySelector('.comp-input textarea').focus();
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
    const pv = wsp.projectPreview({ node, id, draft, git, terminalButton, session: () => s });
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
    function reviewHostedRequest(provider) {
      const gitlab=provider==='gitlab';
      H.openDialog({
        title:gitlab?'Review GitLab merge request':'Review Bitbucket pull request',submit:'Review',
        fields:H.dialogField(gitlab?'Merge request link':'Pull request link','link',gitlab?'https://gitlab.com/group/project/-/merge_requests/123':'https://bitbucket.org/workspace/project/pull-requests/123'),
        onSubmit(form,dialog){
          const review=hostedReviewLink(form.elements.link.value.trim());
          if(review?.provider!==provider)return gitlab?'Enter a GitLab.com merge request link.':'Enter a Bitbucket Cloud pull request link.';
          dialog.addEventListener('close',()=>openHostedReview(id,review,addReviewDraft),{once:true});
          return true;
        }
      });
    }
    function browseHostedReviews(provider) {
      const gitlab=provider==='gitlab', host=gitlab?'GitLab':'Bitbucket', item=gitlab?'merge request':'pull request';
      const endpoint=`${BASE}/${id}/pull/${provider}-list`;
      const picker=(name,label,value,options)=>`<ui-select data-${name} default-value="${esc(value)}"><ui-select-trigger><button type="button" class="input" aria-label="${label}">`+
        '<ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content>'+
        options.map(([key,title])=>`<ui-select-item value="${esc(key)}">${esc(title)}</ui-select-item>`).join('')+'</ui-select-content></ui-select>';
      H.openDialog({title:`${host} ${item}s`,submit:'Close',
        fields:'<div class="ws-github-inbox ws-hosted-list"><div class="ws-github-filters" data-filters hidden></div><div class="ws-github-search" data-search-row hidden>'+
          '<label class="field"><span>Search titles</span><input class="input" type="search" maxlength="120" autocomplete="off"></label>'+
          '<ui-button><button class="btn sm" type="button" data-search>Search</button></ui-button></div>'+
          `<p class="faint" role="status">Finding ${host} remotes…</p><div class="ws-github-results ws-github-group"><ul></ul></div>`+
          '<div class="ws-pull-pages" hidden><button class="btn sm" type="button" data-prev>Previous</button><button class="btn sm" type="button" data-next>Next</button></div></div>',
        init(dialog){
          dialog.querySelector('[data-cancel]').hidden=true;
          const filters=dialog.querySelector('[data-filters]'), search=dialog.querySelector('input[type=search]');
          const results=dialog.querySelector('.ws-github-results ul'), status=dialog.querySelector('[role=status]');
          const prev=dialog.querySelector('[data-prev]'), next=dialog.querySelector('[data-next]');
          let repository='', state='opened', query='', page=1, request=0;
          async function load(number){
            const current=++request;
            status.textContent=`Loading ${item}s…`;
            results.replaceChildren();
            prev.parentElement.hidden=true;
            try {
              const value=await H.call('GET',endpoint+'?'+new URLSearchParams({repository,state,q:query,page:number}));
              if(!dialog.open||current!==request)return;
              page=number;
              for(const entry of value.entries){
                const review=hostedReviewLink(entry.link);
                if(review?.provider!==provider)continue;
                const button=el('button','btn sm',`${gitlab?'!':'#'}${entry.number} ${entry.title || 'Untitled '+item}`);
                button.type='button';
                button.onclick=()=>{
                  dialog.addEventListener('close',()=>openHostedReview(id,review,addReviewDraft),{once:true});
                  dialog.close();
                };
                const row=el('li');
                const label={opened:'Open',merged:'Merged',closed:'Closed'}[entry.state];
                row.append(button,el('span','faint',[entry.draft?'Draft':label,entry.author].filter(Boolean).join(' · ')));
                results.append(row);
              }
              status.textContent=results.childElementCount ? `Page ${page}` : `No matching ${item}s on this page.`;
              prev.disabled=page<=1;
              next.disabled=!value.more;
              prev.parentElement.hidden=prev.disabled&&next.disabled;
            } catch(error) { if(dialog.open&&current===request)status.textContent=error.message; }
          }
          function searchTitles(){ query=search.value.trim(); void load(1); }
          dialog.querySelector('[data-search]').onclick=searchTitles;
          search.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();searchTitles();}};
          prev.onclick=()=>load(page-1);
          next.onclick=()=>load(page+1);
          H.call('GET',endpoint).then(({repositories})=>{
            if(!dialog.open)return;
            if(!repositories.length){status.textContent=`No ${host} remotes in this checkout.`;return;}
            repository=repositories[0];
            filters.innerHTML=picker('repository',`${host} repository`,repository,repositories.map(value=>[value,value]))+
              picker('state',gitlab?'Merge request state':'Pull request state',state,[['opened','Open'],['merged','Merged'],['closed','Closed'],['all','All states']]);
            filters.hidden=dialog.querySelector('[data-search-row]').hidden=false;
            filters.querySelector('[data-repository]').addEventListener('valuechange',event=>{
              if(!repositories.includes(event.detail.value)||repository===event.detail.value)return;
              repository=event.detail.value;
              void load(1);
            });
            filters.querySelector('[data-state]').addEventListener('valuechange',event=>{
              if(!event.detail.value||state===event.detail.value)return;
              state=event.detail.value;
              void load(1);
            });
            void load(1);
          }).catch(error=>{if(dialog.open)status.textContent=error.message;});
        },onSubmit:()=>true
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
    async function copyTranscript() {
      const lines = [];
      for (const el of log.querySelectorAll('.ws-turn > .entry')) {
        if (el.classList.contains('me')) {
          const text = el.querySelector('p')?.textContent || '';
          if (text) lines.push(`**Daniel:** ${text}`);
        } else if (el.dataset.wsReply !== undefined) {
          const text = (el._md ?? el.querySelector('.md')?.textContent ?? '').trimEnd();
          if (text) lines.push(`**Helios:** ${text}`);
        }
      }
      if (!lines.length) { H.toast('Nothing to copy yet'); return; }
      try {
        await navigator.clipboard.writeText(lines.join('\n\n'));
        H.toast('Copied conversation');
      } catch {
        H.toast('Couldn’t copy the conversation');
      }
    }
    function getSummaryData() {
      const turnList = [];
      for (const el of log.querySelectorAll('.ws-turn > .entry')) {
        if (el.classList.contains('me')) turnList.push('me');
        else if (el.dataset.wsReply !== undefined) turnList.push('ai');
      }
      return {
        title: s ? displayTitle(s) : record(id)?.title || 'Project',
        count: turnList.length,
        folderPath: s?.cwd || '',
        branchName: gitBarState.branch || '',
        model: s?.backend || '',
        effort: EFFORT[s?.effort] || 'Medium',
        permMode: (MODES.find(m => m[0] === s?.mode) || MODES[1])[1],
        dirty: gitBarState.dirty || 0,
      };
    }
    const contextItems = () => !context.ready() ? [] : [
      { label: 'Context', run: () => context.open().catch(err => H.toast(err.message)) },
      { label: 'Compact session', disabled: !context.canCompact(), run: context.compact },
    ];
    return {
      node,
      title: () => s ? displayTitle(s) : record(id)?.title || 'Project',
      state: () => asks.size ? 'you' : running() ? 'run' : '',
      rename: () => s && renameSession(),
      isPinned: () => !!s?.pinned,
      togglePin: () => s && !s.archived && organizeSession('pinned', !s.pinned, s.pinned ? 'Session unpinned' : 'Session pinned'),
      canPin: () => !!s && !s.archived,
      isArchived: () => !!s?.archived,
      toggleArchive: () => s && !s.worktreeCleanup && organizeSession('archived', !s.archived, s.archived ? 'Session restored' : 'Session archived'),
      canArchive: () => !!s && !s.worktreeCleanup,
      getFolder: () => s?.cwd || '',
      getBranch: () => gitBarState.branch || '',
      getModelLabel: () => {
        if (!s) return '';
        const effort = modelEffort();
        return [s.backend,s.model].filter(Boolean).join(' ') + (effort ? ' ('+effort.replaceAll(' · ', ', ')+')' : '');
      },
      getPermLabel: () => s ? (own(s.backend) ? 'On its own' : (MODES.find(m => m[0] === s.mode) || MODES[1])[1]) : '',
      getDirtyCount: () => gitBarState.dirty || 0,
      getSubs: () => Array.isArray(s?.subs) ? [...s.subs] : [],
      openSub: role => openBesideProject && H.workspace.open({ kind: 'sub', id, role }, 'right'),
      getReviewRepositories: () => s?.dirs || [],
      getReviewTurns: () => [...turns].reverse().flatMap(([id,turn])=>turn.review
        ? [{id,subject:turn.option?.textContent || 'Earlier turn'}] : []).slice(0,100),
      getReviewTurnFiles: recordedFiles,
      onReviewTurnChanges(notify) {
        reviewWatchers.add(notify);
        return () => reviewWatchers.delete(notify);
      },
      addReviewDraft,
      getGitStatus: repository => readGitReview({},repository).catch(error=>{
        if (repository) throw error;
        return null;
      }),
      getGitPatch: (path, kind, ignoreWhitespace, repository) =>
        readGitReview({path,kind,...(ignoreWhitespace ? {ignoreWhitespace:'1'} : {})},repository).catch(error=>{
          if (repository) throw error;
          return null;
        }),
      getGitRevision: readGitReview,
      getGitGraph: (limit) => H.call('GET', `${BASE}/${id}/git?` + new URLSearchParams({ graph: '1', ...(limit ? { limit: String(limit) } : {}) })),
      getGitCommitFiles: (commit) => H.call('GET', `${BASE}/${id}/git?` + new URLSearchParams({ graph: '1', commit })),
      stageGitFile: (path, action) => H.call('POST', `${BASE}/${id}/git/index`, { path, action }),
      openIde: target => openProjectTool(target),
      openWorktreeSession,
      openAddWorktreeDialog,
      continueInWorktree: () => latestHandoff && !forking && continueInWorktree(latestHandoff),
      canContinueInWorktree: () => !!latestHandoff && !forking,
      copyTranscript,
      getSummaryData,
      findInChat: () => find.open(),
      extraMenu: () => !s ? [] : [
        { label: 'New agent session', run: () => resetAgentContext().catch(err => H.toast(err.message)) },
        ...contextItems(),
        ...(window.heliosDesktop?.openProject ? [
          { label: 'Open in Terminal', icon: 'terminal', run: () => openProjectTool('terminal') },
          { label: 'Open in Finder', icon: 'folder', run: () => openProjectTool('finder') },
          ...(window.heliosDesktop.openProjectFile ? [
            { label: 'Open checkout in VS Code', run: () => openProjectTool('vscode') },
            { label: 'Open checkout in Cursor', run: () => openProjectTool('cursor') },
          ] : [])
        ] : []),
        ...(canTerminal() ? [{label:'Project terminal',icon:'terminal',run:openProjectTerminal}] : []),
        { label: 'Continue in new session', disabled: !latestHandoff || forking, run: () => forkSession(latestHandoff) },
        { label: 'Related sessions', run: showRelatedSessions },
        { label: 'Conversation versions', run: showRewindHistory },
        { label: 'Checkpoints', run: showCheckpoints },
        ...(s.worktreeGroup && s.worktreeCleanup !== 'removed' ? [{ label: 'Clean up workspace…', disabled: running() || cleaningWorkspace, run: cleanWorkspace }] : []),
        { label: 'Switch Git branch…', run: chooseGitBranch },
        { label: 'Project files', icon: 'folder', run: showProjectFiles },
        { label: 'Find in chat', icon: 'search', run: find.open },
        { label: 'Review GitHub pull request', run: reviewPullRequest },
        { label: 'Review GitLab merge request', run: () => reviewHostedRequest('gitlab') },
        { label: 'Browse GitLab merge requests', run: () => browseHostedReviews('gitlab') },
        { label: 'Browse Bitbucket pull requests', run: () => browseHostedReviews('bitbucket') },
        { label: 'Review Bitbucket pull request', run: () => reviewHostedRequest('bitbucket') },
        { label: 'Open GitHub issue', run: openIssueLink },
        ...(s.pullRequests?.length ? [{ label:s.pullRequests.length===1?'Review linked pull request':'Review linked pull requests',run:showLinkedPulls }] : []),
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
      ],
      menu: () => !s ? [{ label: 'Loading session…', disabled: true }] : [
        { label: 'Rename session', run: renameSession },
        { label: 'New agent session', run: () => resetAgentContext().catch(err => H.toast(err.message)) },
        ...contextItems(),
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
        { label: 'Review GitLab merge request', run: () => reviewHostedRequest('gitlab') },
        { label: 'Browse GitLab merge requests', run: () => browseHostedReviews('gitlab') },
        { label: 'Browse Bitbucket pull requests', run: () => browseHostedReviews('bitbucket') },
        { label: 'Review Bitbucket pull request', run: () => reviewHostedRequest('bitbucket') },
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
      headHtml: () => !s ? '' : `<span class="ws-folder" data-tip="${esc(s.cwd)}">${esc(folder(s.cwd))}</span>` +
        H.modelChip(`data-wp="model"${s.model ? ` data-tip="${esc(s.model)}"` : ''}`, s.backend, modelEffort(), undefined, s.model) +
        context.chipHtml() +
        (own(s.backend) ? '<span class="comp-chip">On its own</span>' : '') +
        (s.githubIssues?.length ? `<button class="comp-chip" type="button" data-wp="issues" aria-label="Linked GitHub issues">Issues ${s.githubIssues.length}</button>` : '') +
        (running() ? '<button class="btn sm" type="button" data-wp="stop">Stop</button>' : ''),
      onHead(e) {
        const b = e.target.closest('[data-wp]');
        if (!b || !s) return;
        const act = b.dataset.wp;
        if (act === 'model') openModelMenu(b);
        else if (act === 'context') context.toggle();
        else if (act === 'issues') showLinkedIssues();
        else if (act === 'stop') H.call('POST', `${BASE}/${id}/interrupt`, {}).catch(err => H.toast(err.message));
      },
      appendDraft: draft,
      get toggleTerminal() { return canTerminal() ? toggleTerminal : null; },
      get togglePreview() { return pv.previewButton ? () => pv.previewButton.click() : null; },
      get showProjectServers() { return pv.previewDesktop?.projectServers ? pv.showProjectServers : null; },
      newPreviewTab() { if (pv.preview) pv.preview.addTab(); else pv.openProjectPreview(); },
      get reopenPreviewTab() { return pv.previewDesktop?.previewTabs && pv.closedPreviewTabs.length ? pv.reopenPreviewTab : null; },
      get previewTabs() { return pv.previewDesktop?.previewTabs ? pv.preview : null; },
      openGitChanges: repository => showGitReview(undefined,repository),
      get chooseGitBranch() { return s ? chooseGitBranch : null; },
      openFiles: showProjectFiles,
      openWorkingFile,
      mountProjectFiles,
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
      destroy() { document.removeEventListener('selectionchange',updateCite); fileDialog?.close(); dockedFiles?.dispose(); context.destroy(); draft.dispose(); pv.preview?.close(); terminal?.close(); find.destroy(); stream.stop(); off(); offSetup(); offRender(); offSteerShortcut(); offTerminalHealth(); cancelAnimationFrame(jumpFrame); }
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
        const i = mine.indexOf(e.v), ta = dock.querySelector('.comp-input textarea');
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
