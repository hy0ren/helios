// Native menus send a fixed command to the main app; editing and window roles stay native.
export function installMenu({ Menu, getMain, showMain, getCompanion, restartActions = [], platform = process.platform }) {
  const commands = [];
  function ready() {
    const window = getMain();
    return window && !window.isDestroyed() && window.webContents.getURL().split('#')[0] === 'helios://app/' && !window.webContents.isLoadingMainFrame();
  }
  function action(id, label, accelerator) {
    commands.push(id);
    return { id, label, ...(accelerator ? { accelerator } : {}), enabled: false, click() {
      if (!ready()) return;
      showMain(); getMain().webContents.send('helios:menu', id);
    } };
  }
  const menu = Menu.buildFromTemplate([
    { label: 'Helios', submenu: [
      { role: 'about', label: 'About Helios' }, { type: 'separator' },
      action('settings', 'Settings…', 'CmdOrCtrl+,'),
      { id: 'ask-helios', label: 'Ask Helios', click: () => getCompanion()?.open(false, true) },
      { type: 'separator' }, ...restartActions,
      ...(platform === 'darwin' ? [{ type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }] : []),
      { type: 'separator' }, { role: 'quit', label: 'Quit Helios' },
    ] },
    { label: 'File', submenu: [
      action('new-chat', 'New chat', 'CmdOrCtrl+N'), action('new-chat-tab', 'New chat tab', 'CmdOrCtrl+T'),
      { type: 'separator' }, action('new-project', 'New project…', 'CmdOrCtrl+Shift+N'), action('new-section', 'New section…'), action('new-pillar', 'New pillar…'),
      { type: 'separator' }, action('close-chat', 'Close chat tab', 'CmdOrCtrl+W'),
      { id: 'close-window', role: 'close', label: 'Close window', accelerator: 'CmdOrCtrl+Shift+W' },
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' },
      { type: 'separator' }, action('search', 'Search Helios…', 'CmdOrCtrl+K'),
      ...(platform === 'darwin' ? [{ type: 'separator' }, { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }] : []),
    ] },
    { label: 'View', submenu: [
      action('toggle-sidebar', 'Toggle sidebar', 'CmdOrCtrl+B'), action('toggle-panel', 'Toggle Helios panel', 'CmdOrCtrl+J'),
      { type: 'separator' }, action('back', 'Back', 'CmdOrCtrl+['), action('forward', 'Forward', 'CmdOrCtrl+]'),
      { label: 'Go to', submenu: [
        action('go-overview', 'Command center', 'CmdOrCtrl+1'), action('go-chats', 'Chats', 'CmdOrCtrl+2'), action('go-briefings', 'Briefings', 'CmdOrCtrl+3'),
        action('go-pillars', 'Pillars', 'CmdOrCtrl+4'), action('go-projects', 'Projects', 'CmdOrCtrl+5'), action('go-agents', 'Agent city', 'CmdOrCtrl+6'),
        action('go-connectors', 'Connectors', 'CmdOrCtrl+7'), action('go-plugins', 'Plugins', 'CmdOrCtrl+8'),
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
      { type: 'separator' }, action('next-chat', 'Next chat tab', 'CmdOrCtrl+Shift+]'), action('previous-chat', 'Previous chat tab', 'CmdOrCtrl+Shift+['),
      { type: 'separator' }, { id: 'show-main', label: 'Show Helios window', click: showMain },
      { id: 'show-orb', label: 'Show floating orb', click: () => getCompanion()?.collapse() },
      { id: 'hide-orb', label: 'Hide floating orb', click: () => getCompanion()?.hide() },
      ...(platform === 'darwin' ? [{ type: 'separator' }, { role: 'front' }] : []),
    ] },
  ]);
  Menu.setApplicationMenu(menu);
  function refresh() {
    const enabled = !!ready();
    commands.forEach(id => { menu.getMenuItemById(id).enabled = enabled; });
    const companion = !!getCompanion();
    ['ask-helios', 'show-orb', 'hide-orb'].forEach(id => { menu.getMenuItemById(id).enabled = companion; });
    const window = getMain(), exists = !!window && !window.isDestroyed();
    menu.getMenuItemById('always-on-top').enabled = exists;
    menu.getMenuItemById('always-on-top').checked = exists && window.isAlwaysOnTop();
  }
  refresh();
  return refresh;
}
