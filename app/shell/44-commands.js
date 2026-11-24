/* App commands share one registry across the palette, shortcuts and native menus. */
(function () {
  'use strict';
  const H = window.Helios, commands = new Map();
  const store = 'helios.shortcuts';
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? 'Meta' : 'Control';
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
  const click = id => () => document.getElementById(id)?.click();
  const panelTab = () => { H.panel.tabs.open(); H.panel.ask(''); };
  const step = direction => {
    if (workspace()) H.workspace.stepTab(direction);
    else if (direction > 0) H.panel.tabs.next();
    else H.panel.tabs.prev();
  };
  add('palette','Command palette','Navigation',() => H.search.open('> '),{key: mod === 'Meta' ? 'Shift+Meta+KeyP' : 'Control+Shift+KeyP'});
  add('search','Search Helios','Navigation',() => H.search.open(),{key: mod+'+KeyK'});
  add('settings','Open Settings','Navigation',() => H.openSettings(),{key: mod+'+Comma'});
  add('back','Go back','Navigation',click('tb-back'),{key: mod+'+BracketLeft'});
  add('forward','Go forward','Navigation',click('tb-fwd'),{key: mod+'+BracketRight'});
  add('toggle-sidebar','Toggle sidebar','View',click('tb-side'),{key: mod+'+KeyB'});
  add('toggle-panel','Toggle Helios panel','View',() => H.panel.toggle(),{key: mod+'+KeyJ',alias:mod+'+Backslash'});
  add('new-chat','New chat','Chats',() => workspace() ? H.workspace.newTab() : panelTab(),{key: mod+'+KeyN'});
  add('new-chat-tab','New chat tab','Chats',() => run('new-chat'),{key: mod+'+KeyT'});
  add('close-chat','Close chat tab','Chats',() => {
    if (workspace()) H.workspace.closeActiveTab();
    else { const tab = H.panel.tabs.list().find(t => t.active); if (tab) H.panel.tabs.close(tab.id); }
  },{key: mod+'+KeyW',when:() => workspace() || panel()});
  const shift = key => (mac ? 'Shift+Meta' : 'Control+Shift')+'+'+key;
  add('next-chat','Next chat tab','Chats',() => step(1),{key:shift('BracketRight'),when:() => workspace() || panel()});
  add('previous-chat','Previous chat tab','Chats',() => step(-1),{key:shift('BracketLeft'),when:() => workspace() || panel()});
  add('split-right','Split chat right','Chats',() => H.workspace.open({kind:'chat',id:''},'right'),{key:'',when:workspace});
  add('split-down','Split chat down','Chats',() => H.workspace.open({kind:'chat',id:''},'down'),{key:'',when:workspace});
  add('new-project-chat','New project chat','Project chat',() => H.workspace.newProject(),{key:'',when:() => H.live && H.workspace?.newProject});
  add('toggle-terminal','Toggle project terminal','Project chat',() => pane().toggleTerminal(),{hint:'Control+Backquote',when:() => pane()?.toggleTerminal && window.heliosDesktop?.projectTerminal});
  add('toggle-preview','Toggle project preview','Project chat',() => pane().togglePreview(),{key:'',when:() => pane()?.togglePreview && window.heliosDesktop?.projectPreview});
  add('git-changes','Open Git changes','Project chat',() => pane().openGitChanges(),{key:'',when:() => pane()?.openGitChanges});
  add('new-project','New vault project','Projects',() => H.dialogs.addProject(),{key:shift('KeyN')});
  add('new-section','New section','Navigation',() => H.dialogs.addSection());
  add('new-pillar','New pillar','Navigation',() => H.dialogs.addPillar());
  const sections = {command:'go-overview',chats:'go-chats',briefing:'go-briefings',pillars:'go-pillars',projects:'go-projects',agents:'go-agents',connectors:'go-connectors',plugins:'go-plugins'};
  const desktopSections = [...Object.keys(sections),'comms'];
  H.sections.filter(s => !s.hidden).forEach((s,i) => {
    const position = window.heliosDesktop ? desktopSections.indexOf(s.id) : i;
    add(sections[s.id] || 'go-'+s.id,'Go to '+s.label,'Navigation',() => H.navigate(s.id,s.id === 'command' ? 'overview' : undefined),
      {key: position >= 0 && position < 9 ? mod+'+Digit'+(position+1) : ''});
  });
  for (const [id,title,section] of [['calendar','Calendar','briefing'],['jobs','Jobs','command'],['models','Local models','command'],['usage','Usage','command'],['trash','Trash','command']]) {
    add('go-'+id,'Open '+title,'Navigation',() => H.navigate(section,id),{key:''});
  }

  const targets = {search:'#tb-search','toggle-sidebar':'#tb-side','toggle-panel':'#tb-panel, #orb-fab','new-chat-tab':'#hp-new, .ws-tab-new','close-chat':'.hp-tab-x, .ws-tab-close'};
  function updateHints(root = document) {
    for (const [id,selector] of Object.entries(targets)) {
      root.querySelectorAll(selector).forEach(node => {
        const value = keys(binding(commands.get(id)));
        if (value) node.dataset.keys = value;
        else node.removeAttribute('data-keys');
      });
    }
  }
  function save(id,value) {
    custom = {...custom};
    if (value === commands.get(id).key) delete custom[id];
    else custom[id] = value;
    try { localStorage.setItem(store,JSON.stringify(custom)); } catch (_) { H.toast('Shortcut changed for this visit'); }
    updateHints();
  }
  const matches = (c,value) => binding(c) === value || binding(c) === c.key && c.alias === value;
  function conflict(command,value) {
    if (!value) return '';
    const existing = [...commands.values()].find(c => c !== command && (matches(c,value) || c.hint === value));
    if (existing) return 'Already used by '+existing.title+'.';
    const parts = value.split('+'), code = parts.at(-1);
    const system = value === shift('KeyW') || value === 'Alt+Meta+Space'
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
    let pending = binding(c);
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
    const done = () => { save(id,pending); dlg.close(); after?.(); };
    input.addEventListener('keydown',capture);
    dlg.querySelector('[data-reset]').onclick = () => { pending = c.key; draw(conflict(c,pending)); };
    dlg.querySelector('[data-clear]').onclick = () => { pending = ''; draw(); };
    dlg.querySelector('[data-cancel]').onclick = () => dlg.close();
    submit.onclick = done;
    dlg.addEventListener('close',() => dlg.remove());
    document.body.append(dlg);
    dlg.showModal(); draw(); input.focus();
  }
  document.addEventListener('keydown',e => {
    if (e.defaultPrevented || e.isComposing || !H.current?.section || H.booting || document.querySelector('dialog[open]')) return;
    const value = chord(e);
    if (!value) return;
    const command = [...commands.values()].find(c => matches(c,value) && allowed(c));
    if (command) { e.preventDefault(); if (!e.repeat) command.run(); }
  });
  H.on('start',() => updateHints());
  H.on('render',() => updateHints());
  H.commands = {run, edit, updateHints,
    all: () => [...commands.values()].map(c => ({...c,available:allowed(c),shortcut:keys(binding(c) || c.hint)}))};
})();
