/* App commands share one registry across the palette, shortcuts and native menus. */
(function () {
  'use strict';
  const H = window.Helios, commands = new Map();
  const store = 'helios.shortcuts';
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? 'Meta' : 'Control';
  const alternate = mac ? 'Control' : 'Meta';
  const keyName = { BracketLeft:'[', BracketRight:']', Comma:',', Period:'.', Backquote:'`', Backslash:'\\', Slash:'/', Minus:'-', Equal:'=', Space:'Space' };
  const labels = { Control:mac ? '⌃' : 'Ctrl', Alt:mac ? '⌥' : 'Alt', Shift:mac ? '⇧' : 'Shift', Meta:mac ? '⌘' : 'Meta' };
  const reserved = new Set(['KeyA','KeyC','KeyF','KeyH','KeyL','KeyM','KeyP','KeyQ','KeyR','KeyS','KeyV','KeyX','KeyZ','Minus','Equal','Digit0']);
  let custom = {};
  try { custom = JSON.parse(localStorage.getItem(store)) || {}; } catch (_) {}

  function add(id,title,group,run,options = {}) {
    commands.set(id,{id,title,group,run,...options});
  }
  function chord(e) {
    if (!(e.ctrlKey || e.metaKey || e.altKey) || !(/^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2]))$/.test(e.code) || Object.hasOwn(keyName,e.code))) return '';
    return [e.ctrlKey && 'Control',e.altKey && 'Alt',e.shiftKey && 'Shift',e.metaKey && 'Meta',e.code].filter(Boolean).join('+');
  }
  function keys(binding) {
    if (!binding) return '';
    return binding.split('+').map(key => labels[key] || keyName[key] || key.replace(/^(Key|Digit)/,'')).join(mac ? ' ' : '+');
  }
  function binding(command) {
    const value = Object.hasOwn(custom,command.id) && custom[command.id];
    return typeof value === 'string' ? value : command.key;
  }
  function syncDesktop(capture = false) {
    window.heliosDesktop?.menuShortcuts?.(capture ? [] : [...commands.values()]
      .filter(c => c.key != null).map(c => [c.id,binding(c)]));
  }
  const allowed = c => !!c && (!c.when || c.when());
  const workspace = () => H.live && H.current?.section === 'chats' && H.workspace;
  const pane = () => workspace() && H.workspace.windows().find(w => w.focused)?.pane;
  const panel = () => H.panel.isOpen();
  function run(id) {
    const c = commands.get(id);
    if (!allowed(c)) return false;
    c.run();
    return true;
  }
  const activeDialog = () => [...document.querySelectorAll('dialog[open]:not(.settings-dlg)')].at(-1);
  const allowsDialog = (command, dialog) => !dialog || command?.inDialog?.(dialog);
  function runMenu(id) {
    return !!H.current?.section && !H.booting && allowsDialog(commands.get(id),activeDialog()) && run(id);
  }
  const click = id => () => document.getElementById(id)?.click();
  function remoteBrains() {
    const picker = window.HeliosRemoteBrains;
    let connect;
    H.openDialog({title:'Remote Brains',submit:'Open workspace',
      text:'Open projects on another Helios Brain on your tailnet. Use that Brain’s passkey or a new pairing link.',
      fields:picker.fields,
      init(dialog) {
        connect = picker.bind(dialog.querySelector('form'),()=>{ if (dialog.open) dialog.close(); });
      },
      onSubmit() { queueMicrotask(()=>{ void connect(); }); return ''; }
    });
  }
  const panelTab = () => { H.panel.tabs.open(); H.panel.ask(''); };
  const step = direction => {
    if (workspace()) H.workspace.stepTab(direction);
    else if (direction > 0) H.panel.tabs.next();
    else H.panel.tabs.prev();
  };
  add('palette','Command palette','Navigation',() => H.search.open('> '),{key: mod === 'Meta' ? 'Shift+Meta+KeyP' : 'Control+Shift+KeyP'});
  add('search','Search Helios','Navigation',() => H.search.open(),{key: mod+'+KeyK'});
  add('continuity','Continue on another device','Navigation',() => H.continuity.open(),{when:()=>H.live && !!H.continuity});
  add('settings','Open Settings','Navigation',() => H.openSettings(),{key: mod+'+Comma'});
  add('back','Go back','Navigation',click('tb-back'),{key: mod+'+BracketLeft'});
  add('forward','Go forward','Navigation',click('tb-fwd'),{key: mod+'+BracketRight'});
  add('toggle-sidebar','Toggle sidebar','View',click('tb-side'),{key: mod+'+KeyB'});
  add('toggle-panel','Toggle Helios panel','View',() => H.panel.toggle(),{key: mod+'+KeyJ',alias:mod+'+Backslash'});
  add('new-chat','New chat','Chats',() => workspace() ? H.workspace.newTab() : panelTab(),{key: mod+'+KeyN'});
  add('new-chat-tab','New chat tab','Chats',() => run('new-chat'),{key: mod+'+KeyT'});
  add('new-invisible-chat','New invisible chat','Chats',() => {
    if (!workspace()) H.navigate('chats','start');
    // Chats may still be loading: wait for its windows, unless Daniel goes elsewhere or it never arrives.
    let arrived = false;
    const open = tries => {
      if (workspace()) arrived = true; else if (arrived) return;
      if (arrived && H.workspace.newInvisible && H.workspace.windows().length) H.workspace.newInvisible();
      else if (tries) setTimeout(open,50,tries-1);
      else H.toast('Chats didn’t load, so no invisible chat was opened');
    };
    open(600);
  },{key: '',when:() => H.live});
  add('close-chat','Close chat tab','Chats',() => {
    if (workspace()) H.workspace.closeActiveTab();
    else { const tab = H.panel.tabs.list().find(t => t.active); if (tab) H.panel.tabs.close(tab.id); }
  },{key: mod+'+KeyW',when:() => workspace() || panel()});
  const shift = key => (mac ? 'Shift+Meta' : 'Control+Shift')+'+'+key;
  add('favorite-page','Toggle current page favorite','Navigation',() => H.favorites.toggle(),{key:mac ? 'Alt+Meta+KeyF' : 'Control+Alt+KeyF',when:() => H.favorites?.canToggle()});
  add('customize-dashboard','Customize dashboard','View',() => document.querySelector('[data-dashboard-open]')?.click(),{key:shift('KeyD'),when:() => H.current.section === 'command' && H.current.page === 'overview'});
  const closedChatTab = () => workspace() && H.workspace.canReopenTab();
  add('reopen-closed-tab','Reopen closed tab','Chats',() => {
    const preview = pane()?.reopenPreviewTab;
    if (closedChatTab() && (!preview || document.activeElement?.closest('.ws-tabs'))) H.workspace.reopenTab();
    else preview?.();
  },{key:shift('KeyT'),when:() => closedChatTab() || pane()?.reopenPreviewTab});
  add('switch-conversation','Switch conversation','Chats',() => H.search.openConversations(),{key:shift('KeyU'),when:() => H.live});
  add('copy-conversation-link','Copy conversation link','Chats',() => pane().copyConversationLink(),{key:shift('KeyC'),when:() => pane()?.copyConversationLink});
  add('open-conversation-link','Open conversation link','Chats',() => H.workspace.openConversationLink(),{key:'',when:() => H.live && H.workspace?.openConversationLink});
  add('copy-prompt-link','Copy prompt link','Chats',() => H.workspace.copyPromptLink(),{key:'',when:() => H.live && H.current.section==='chats' && H.workspace?.copyPromptLink});
  add('next-chat','Next chat tab','Chats',() => step(1),{key:shift('BracketRight'),when:() => workspace() || panel()});
  add('previous-chat','Previous chat tab','Chats',() => step(-1),{key:shift('BracketLeft'),when:() => workspace() || panel()});
  add('move-chat-tab-left','Move chat tab left','Chats',() => H.workspace.moveActiveTab(-1),{key:'',when:() => workspace() && H.workspace.canMoveActiveTab(-1)});
  add('move-chat-tab-right','Move chat tab right','Chats',() => H.workspace.moveActiveTab(1),{key:'',when:() => workspace() && H.workspace.canMoveActiveTab(1)});
  add('split-right','Split chat right','Chats',() => H.workspace.open({kind:'chat',id:''},'right'),{key:'',when:workspace});
  add('split-down','Split chat down','Chats',() => H.workspace.open({kind:'chat',id:''},'down'),{key:'',when:workspace});
  add('new-project-chat','New project chat','Project chat',() => H.workspace.pickProject(),{key:'',when:() => H.live && H.workspace?.pickProject});
  add('clone-project','Clone repository','Project chat',() => H.workspace.cloneProject(),{key:'',when:() => H.live && H.workspace?.cloneProject});
  add('remote-brains','Open remote workspace','Project chat',remoteBrains,{key:'',when:() => !!window.heliosDesktop?.openRemoteBrain});
  add('open-project-folder','Open project folder','Project chat',() => H.workspace.newProject('',undefined,{browse:true}),{
    key:window.heliosDesktop?.chooseProjectFolder ? mod+'+KeyO' : '',
    when:() => H.live && H.workspace?.newProject,
    inDialog:dialog => !dialog.inert && dialog.querySelector('[data-browse-folder]')
  });
  add('toggle-terminal','Toggle project terminal','Project chat',() => pane().toggleTerminal(),{
    ...(window.heliosDesktop?.projectTerminal ? {hint:'Control+Backquote'} : {key:'Control+Backquote'}),
    when:() => !!pane()?.toggleTerminal
  });
  add('toggle-preview','Toggle project preview','Project chat',() => pane().togglePreview(),{key:'',when:() => !!pane()?.togglePreview});
  add('project-servers','Open project servers','Project chat',() => pane().showProjectServers(),{key:'',when:() => !!pane()?.showProjectServers});
  add('new-preview-tab','New preview tab','Project chat',() => pane().newPreviewTab(),{key:'',when:() => pane()?.newPreviewTab && (window.heliosDesktop?.previewTabs || window.heliosRemotePreview?.previewTabs)});
  add('reopen-preview-tab','Reopen closed preview tab','Project chat',() => pane().reopenPreviewTab(),{key:'',when:() => pane()?.reopenPreviewTab});
  add('close-preview-tab','Close preview tab','Project chat',() => pane().previewTabs.closeTab(),{key:'',when:() => pane()?.previewTabs});
  add('next-preview-tab','Next preview tab','Project chat',() => pane().previewTabs.step(1),{key:'',when:() => pane()?.previewTabs});
  add('previous-preview-tab','Previous preview tab','Project chat',() => pane().previewTabs.step(-1),{key:'',when:() => pane()?.previewTabs});
  add('git-changes','Open Git changes','Project chat',() => pane().openGitChanges(),{key:'',when:() => pane()?.openGitChanges});
  add('switch-git-branch','Switch Git branch','Project chat',() => pane().chooseGitBranch(),{key:shift('KeyG'),when:() => pane()?.chooseGitBranch});
  add('project-files','Search project files','Project chat',() => pane().openFiles(),{key:'',when:() => pane()?.openFiles});
  add('project-content-search','Search project file contents','Project chat',() => pane().searchProjectContents(),{
    key:shift('KeyF'),when:() => pane()?.searchProjectContents,
    inDialog:dialog => !dialog.inert && pane()?.projectFileDialog === dialog
  });
  add('related-sessions','Open related sessions','Project chat',() => pane().showRelatedSessions(),{key:'',when:() => pane()?.showRelatedSessions});
  add('checkpoints','Open checkpoints','Project chat',() => pane().showCheckpoints(),{key:'',when:() => pane()?.showCheckpoints});
  add('review-github-pull-request','Review GitHub pull request','Project chat',() => pane().reviewPullRequest(),{key:'',when:() => pane()?.reviewPullRequest});
  add('open-github-issue','Open GitHub issue','Project chat',() => pane().openIssueLink(),{key:'',when:() => pane()?.openIssueLink});
  add('new-session-in-project','New session in this project','Project chat',() => pane().newSession(),{key:'',when:() => pane()?.newSession});
  add('project-side-chat','Start a side chat','Project chat',() => pane().startSideChat(),{key:'',when:() => pane()?.startSideChat});
  add('choose-session-model','Choose session model','Project chat',() => pane().chooseModel(),{key:shift('KeyM'),when:() => pane()?.chooseModel});
  add('choose-permission-mode','Choose permission mode','Project chat',() => pane().chooseMode(),{key:shift('KeyA'),when:() => pane()?.chooseMode});
  add('new-project','New vault project','Projects',() => H.dialogs.addProject(),{key:shift('KeyN')});
  add('new-section','New section','Navigation',() => H.dialogs.addSection());
  add('new-pillar','New pillar','Navigation',() => H.dialogs.addPillar());
  const sections = {command:'go-overview',chats:'go-chats',briefing:'go-briefings',pillars:'go-pillars',projects:'go-projects',agents:'go-agents',connectors:'go-connectors',plugins:'go-plugins'};
  const desktopSections = [...Object.keys(sections),'comms'];
  const numbered = H.sections.filter(s => !s.hidden && !s.unnumbered);
  H.sections.filter(s => !s.hidden).forEach(s => {
    const position = window.heliosDesktop ? desktopSections.indexOf(s.id) : numbered.indexOf(s);
    add(sections[s.id] || 'go-'+s.id,'Go to '+s.label,'Navigation',() => H.navigate(s.id,s.id === 'command' ? 'overview' : undefined),
      {key: position >= 0 && position < 9 ? mod+'+Digit'+(position+1) : ''});
  });
  for (const [id,title,section] of [['calendar','Calendar','briefing'],['jobs','Jobs','briefing'],['schedule','Schedule','briefing'],['models','Local models','command'],['usage','Usage','command'],['trash','Trash','command']]) {
    add('go-'+id,'Open '+title,'Navigation',() => H.navigate(section,id),{key:''});
  }

  const targets = {search:'#tb-search','toggle-sidebar':'#tb-side','toggle-panel':'#tb-panel, #orb-fab','new-chat-tab':'#hp-new, .ws-tab-new','close-chat':'.hp-tab-x, .ws-tab-close'};
  function updateHints(root = document) {
    function hint(node,id) {
      const value = keys(binding(commands.get(id)));
      if (value) node.dataset.keys = value;
      else node.removeAttribute('data-keys');
    }
    for (const [id,selector] of Object.entries(targets)) root.querySelectorAll(selector).forEach(node => hint(node,id));
    root.querySelectorAll('#rail-secs [data-sec]').forEach(node => {
      const section = node.dataset.sec, id = sections[section] || 'go-'+section;
      if (commands.has(id)) hint(node,id);
    });
  }
  function save(id,value) {
    custom = {...custom};
    if (value === commands.get(id).key) delete custom[id];
    else custom[id] = value;
    try { localStorage.setItem(store,JSON.stringify(custom)); } catch (_) { H.toast('Shortcut changed for this visit'); }
    updateHints();
  }
  function matches(c,value) {
    const current = binding(c);
    if (current === value) return true;
    if (current !== c.key) return false;
    if (c.alias === value) return true;
    const parts = value.split('+');
    const index = parts.indexOf(alternate);
    if (index < 0 || parts.includes(mod)) return false;
    parts[index] = mod;
    const key = parts.pop();
    const canonical = ['Control','Alt','Shift','Meta'].filter(p => parts.includes(p)).concat(key).join('+');
    return canonical === c.key || canonical === c.alias;
  }
  function conflict(command,value) {
    if (!value) return '';
    const existing = [...commands.values()].find(c => c !== command && (matches(c,value) || c.hint === value));
    if (existing) return 'Already used by '+existing.title+'.';
    const parts = value.split('+'), code = parts.at(-1);
    const system = value === shift('KeyW') || value === 'Alt+Meta+Space' || value === 'Shift+Meta+KeyY'
      || (parts.includes('Meta') || parts.includes('Control')) && !parts.includes('Shift') && !parts.includes('Alt') && reserved.has(code);
    return system ? 'Reserved by the browser or system.' : '';
  }
  function edit(id, after) {
    const c = commands.get(id);
    if (!c || c.key == null) return;
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg shortcut-capture';
    dlg.setAttribute('aria-label',c.title+' shortcut');
    dlg.innerHTML = '<h2></h2><input class="input" aria-label="Press a shortcut" readonly><p role="status" aria-live="polite"></p>' +
      '<div class="shortcut-buttons"><button type="button" class="btn" data-reset>Reset to default</button><button type="button" class="btn" data-clear>Clear shortcut</button>' +
      '<button type="button" class="btn btn-ghost" data-cancel>Cancel</button><button type="button" class="btn btn-primary" data-save>Save shortcut</button></div>';
    dlg.querySelector('h2').textContent = c.title+' shortcut';
    const input = dlg.querySelector('input'), status = dlg.querySelector('[role=status]'), submit = dlg.querySelector('[data-save]');
    let pending = binding(c), saved = false;
    function draw(message = '') {
      input.value = keys(pending);
      input.placeholder = 'Press a shortcut';
      status.textContent = message;
      submit.disabled = !!message;
    }
    function capture(e) {
      if (e.key === 'Escape' || e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey || e.isComposing) return;
      e.preventDefault(); e.stopPropagation();
      const next = chord(e);
      if (!next) return;
      pending = next;
      draw(conflict(c,pending));
    }
    const done = () => { save(id,pending); saved = true; dlg.close(); };
    input.addEventListener('keydown',capture);
    dlg.querySelector('[data-reset]').onclick = () => { pending = c.key; draw(conflict(c,pending)); };
    dlg.querySelector('[data-clear]').onclick = () => { pending = ''; draw(); };
    dlg.querySelector('[data-cancel]').onclick = () => dlg.close();
    submit.onclick = done;
    dlg.addEventListener('close',() => { dlg.remove(); syncDesktop(); if (saved) after?.(); });
    document.body.append(dlg);
    syncDesktop(true);
    dlg.showModal(); draw(); input.focus();
  }
  document.addEventListener('keydown',e => {
    if (e.defaultPrevented || e.isComposing || !H.current?.section || H.booting) return;
    const value = chord(e);
    if (!value) return;
    const dialog = activeDialog();
    const command = [...commands.values()].find(c => matches(c,value) && allowed(c) && allowsDialog(c,dialog));
    if (command) { e.preventDefault(); if (!e.repeat) command.run(); }
  });
  H.on('start',() => { updateHints(); syncDesktop(); });
  H.on('render',() => updateHints());
  function reset() {
    custom = {};
    try { localStorage.removeItem(store); } catch (_) {}
    updateHints(); syncDesktop();
  }
  H.commands = {run, runMenu, edit, reset, updateHints,
    all: () => [...commands.values()].map(c => ({...c,available:allowed(c),shortcut:keys(binding(c) || c.hint)}))};
})();
