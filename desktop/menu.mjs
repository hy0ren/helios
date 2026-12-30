// Native menus send a fixed command to the main app; editing and window roles stay native.
import { STARTUP_URL } from './startup.mjs';

const modifiers = { Control:'Control', Alt:'Alt', Shift:'Shift', Meta:'Super' };
const punctuation = { BracketLeft:'[', BracketRight:']', Comma:',', Period:'.', Backquote:'`', Backslash:'\\', Slash:'/', Minus:'-', Equal:'=', Space:'Space' };
const nativeDefaults = {
  settings:'CmdOrCtrl+,', 'new-chat':'CmdOrCtrl+N', 'new-chat-tab':'CmdOrCtrl+T',
  'new-project':'CmdOrCtrl+Shift+N', 'close-chat':'CmdOrCtrl+W', search:'CmdOrCtrl+K', palette:'CmdOrCtrl+Shift+P',
  'switch-conversation':'CmdOrCtrl+Shift+U',
  'open-project-folder':'CmdOrCtrl+O', 'project-content-search':'CmdOrCtrl+Shift+F',
  'toggle-sidebar':'CmdOrCtrl+B', 'toggle-panel':'CmdOrCtrl+J', back:'CmdOrCtrl+[', forward:'CmdOrCtrl+]',
  'go-overview':'CmdOrCtrl+1', 'go-chats':'CmdOrCtrl+2', 'go-briefings':'CmdOrCtrl+3', 'go-pillars':'CmdOrCtrl+4',
  'go-projects':'CmdOrCtrl+5', 'go-agents':'CmdOrCtrl+6', 'go-connectors':'CmdOrCtrl+7', 'go-plugins':'CmdOrCtrl+8', 'go-comms':'CmdOrCtrl+9',
  'next-chat':'CmdOrCtrl+Shift+]', 'previous-chat':'CmdOrCtrl+Shift+[', 'reopen-closed-tab':'CmdOrCtrl+Shift+T'
};
function acceleratorFor(value, platform) {
  if (typeof value !== 'string' || value.length > 60) return '';
  const parts = value.split('+'), code = parts.pop();
  if (!parts.length || new Set(parts).size !== parts.length || !parts.every(part => Object.hasOwn(modifiers,part))) return '';
  const key = Object.hasOwn(punctuation,code) ? punctuation[code]
    : /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2]))$/.test(code) ? code.replace(/^(Key|Digit)/,'') : '';
  return key ? parts.map(part => part === 'Meta' && platform === 'darwin' ? 'Command' : modifiers[part]).concat(key).join('+') : '';
}

export function installMenu({ Menu, getMain, showMain, getCompanion, restartActions = [], invisible, platform = process.platform }) {
  const commands = [];
  const fixed = new Set();
  let menu, applied = JSON.stringify(nativeDefaults);
  function ready(command) {
    const window = getMain();
    if (!window || window.isDestroyed() || window.webContents.isLoadingMainFrame()) return false;
    const url = window.webContents.getURL();
    return url.split('#')[0] === 'helios://app/' || command==='remote-brains' && url===STARTUP_URL;
  }
  function action(id, label, accelerator) {
    commands.push(id);
    if (accelerator) fixed.add(id);
    return { id, label, ...(accelerator ? { accelerator } : {}), enabled: false, click() {
      if (!ready(id)) return;
      showMain(); getMain().webContents.send('helios:menu', id);
    } };
  }
  const template = [
    { label: 'Helios', submenu: [
      { role: 'about', label: 'About Helios' }, { type: 'separator' },
      { id:'check-updates',label:'Check for updates…',click() {
        if (ready('check-updates')) { showMain(); getMain().webContents.send('helios:menu','check-updates'); }
      } },
      action('settings', 'Settings…'),
      { id: 'ask-helios', label: 'Ask Helios', click: () => getCompanion()?.open(false, true) },
      { type: 'separator' }, ...restartActions,
      ...(platform === 'darwin' ? [{ type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }] : []),
      { type: 'separator' }, { role: 'quit', label: 'Quit Helios' },
    ] },
    { label: 'File', submenu: [
      action('new-chat', 'New chat'), action('new-chat-tab', 'New chat tab'), action('new-invisible-chat', 'New invisible chat'),
      { type: 'separator' }, action('open-project-folder', 'Open project folder…'), action('clone-project', 'Clone repository…'), action('new-project', 'New project…'), action('new-project-chat', 'New project chat…'), action('new-section', 'New section…'), action('new-pillar', 'New pillar…'),
      action('remote-brains', 'Remote Brains…'),
      { type: 'separator' }, action('close-chat', 'Close chat tab'), action('reopen-closed-tab','Reopen closed tab'),
      { id: 'close-window', role: 'close', label: 'Close window', accelerator: 'CmdOrCtrl+Shift+W' },
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' },
      { type: 'separator' }, action('search', 'Search Helios…'), action('palette', 'Command palette…'), action('switch-conversation', 'Switch conversation…'),
      action('project-content-search', 'Search project file contents…'),
      ...(platform === 'darwin' ? [{ type: 'separator' }, { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }] : []),
    ] },
    { label: 'View', submenu: [
      action('toggle-sidebar', 'Toggle sidebar'), action('toggle-panel', 'Toggle Helios panel'),
      action('toggle-terminal', 'Toggle project terminal', 'Control+`'),
      action('toggle-preview', 'Toggle project preview'),
      action('project-servers','Project servers…'),
      { label:'Preview tabs', submenu:[
        action('new-preview-tab','New preview tab'), action('close-preview-tab','Close preview tab'),
        action('reopen-preview-tab','Reopen closed preview tab'),
        action('next-preview-tab','Next preview tab'), action('previous-preview-tab','Previous preview tab'),
      ] },
      action('git-changes', 'Open Git changes'),
      { type: 'separator' }, action('back', 'Back'), action('forward', 'Forward'),
      { label: 'Go to', submenu: [
        action('go-overview', 'Command center'), action('go-chats', 'Chats'), action('go-map', 'Map'), action('go-comms', 'Comms'), action('go-briefings', 'Briefings'),
        action('go-pillars', 'Pillars'), action('go-projects', 'Projects'), action('go-agents', 'Agent city'),
        action('go-connectors', 'Connectors'), action('go-plugins', 'Plugins'),
        { type: 'separator' }, action('go-calendar', 'Calendar'), action('go-jobs', 'Jobs'), action('go-models', 'Local models'), action('go-usage', 'Usage'), action('go-trash', 'Trash'),
      ] },
      { type: 'separator' }, { role: 'reload' }, { role: 'forceReload' },
      { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { label: 'Window', role: 'windowMenu', submenu: [
      { role: 'minimize' }, { role: 'zoom' },
      { id: 'always-on-top', label: 'Keep Helios on top', type: 'checkbox', checked: false, click(item) {
        showMain(); getMain()?.setAlwaysOnTop(item.checked);
      } },
      { id: 'invisible', label: 'Hide from screen sharing', type: 'checkbox', checked: false, click(item) { invisible?.set(item.checked); } },
      { type: 'separator' }, action('next-chat', 'Next chat tab'), action('previous-chat', 'Previous chat tab'),
      { type: 'separator' }, { id: 'show-main', label: 'Show Helios window', click: showMain },
      { id: 'show-orb', label: 'Show floating orb', click: () => getCompanion()?.collapse() },
      { id: 'hide-orb', label: 'Hide floating orb', click: () => getCompanion()?.hide() },
      ...(platform === 'darwin' ? [{ type: 'separator' }, { role: 'front' }] : []),
    ] },
  ];
  function build(shortcuts) {
    function assign(items) {
      return items.map(item => {
        if (item.submenu) return {...item,submenu:assign(item.submenu)};
        const shortcut = Object.hasOwn(shortcuts,item.id) && shortcuts[item.id];
        return shortcut ? {...item,accelerator:shortcut} : item;
      });
    }
    menu = Menu.buildFromTemplate(assign(template));
    Menu.setApplicationMenu(menu);
    refresh();
  }
  function refresh() {
    commands.forEach(id => { menu.getMenuItemById(id).enabled = ready(id); });
    const companion = !!getCompanion();
    ['ask-helios', 'show-orb', 'hide-orb'].forEach(id => { menu.getMenuItemById(id).enabled = companion; });
    const window = getMain(), exists = !!window && !window.isDestroyed();
    menu.getMenuItemById('invisible').enabled = !!invisible;
    menu.getMenuItemById('invisible').checked = !!invisible?.on;
    menu.getMenuItemById('always-on-top').enabled = exists;
    menu.getMenuItemById('always-on-top').checked = exists && window.isAlwaysOnTop();
  }
  build(nativeDefaults);
  refresh.setShortcuts = values => {
    if (!Array.isArray(values) || values.length > 80) return;
    const shortcuts = {};
    for (const value of values) {
      if (!Array.isArray(value) || value.length !== 2) continue;
      const [id,binding] = value;
      if (!commands.includes(id) || fixed.has(id)) continue;
      const accelerator = acceleratorFor(binding,platform);
      if (accelerator) shortcuts[id] = accelerator;
    }
    const fingerprint = JSON.stringify(shortcuts);
    if (fingerprint === applied) return;
    applied = fingerprint;
    build(shortcuts);
  };
  return refresh;
}
