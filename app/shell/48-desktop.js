/* The desktop companion follows the canonical chat/project selection, never renderer tab IDs. */
(function () {
  const H = window.Helios, desktop = window.heliosDesktop;
  if (!desktop) return;
  const routes = new Map([
    ['go-overview', ['command', 'overview']], ['go-chats', ['chats']], ['go-briefings', ['briefing']],
    ['go-pillars', ['pillars']], ['go-projects', ['projects']], ['go-agents', ['agents']], ['go-connectors', ['connectors']], ['go-plugins', ['plugins']], ['go-calendar', ['briefing', 'calendar']],
    ['go-jobs', ['command', 'jobs']], ['go-models', ['command', 'models']], ['go-usage', ['command', 'usage']], ['go-trash', ['command', 'trash']],
  ]);
  if (desktop.onMenu) desktop.onMenu(command => {
    if (!H.current?.section || document.querySelector('dialog[open]')) return;
    const route = routes.get(command);
    if (route) { H.navigate(...route); return; }
    switch (command) {
      case 'new-chat': case 'new-chat-tab': H.panel.tabs.open(); H.panel.ask(''); break;
      case 'close-chat': {
        if (!H.panel.isOpen()) break;
        const tab = H.panel.tabs.list().find(t => t.active);
        if (tab) H.panel.tabs.close(tab.id);
        break;
      }
      case 'next-chat': H.panel.open({ focus: true }); H.panel.tabs.next(); break;
      case 'previous-chat': H.panel.open({ focus: true }); H.panel.tabs.prev(); break;
      case 'new-project': H.dialogs.addProject(); break;
      case 'new-section': H.dialogs.addSection(); break;
      case 'new-pillar': H.dialogs.addPillar(); break;
      case 'settings': H.openSettings(); break;
      case 'search': H.search.open(); break;
      case 'toggle-sidebar': document.getElementById('tb-side')?.click(); break;
      case 'toggle-panel': H.panel.toggle(); break;
      case 'back': document.getElementById('tb-back')?.click(); break;
      case 'forward': document.getElementById('tb-fwd')?.click(); break;
    }
  });
  function sync() {
    const current = H.current || {}, panel = H.panel && H.panel.selection ? H.panel.selection() : {};
    let selected = panel;
    if (current.section === 'chats' && /^chat-[0-9a-f-]{36}$/.test(current.page)) selected = { chatId: current.page };
    else if (current.section === 'projects') {
      const project = H.data.list('projects').find(p => p.id === current.page);
      if (project && /^Projects\/.+\.md$/.test(project.provenance?.ref || '')) selected = { ...panel, projectRef: project.provenance.ref };
    }
    const value = {};
    if (selected.chatId) value.chatId = selected.chatId;
    if (selected.projectRef) value.projectRef = selected.projectRef;
    desktop.selection(value).catch(() => {});
  }
  H.on('desktop-selection', sync); H.on('navigate', sync);
  H.on('start', function () {
    sync();
    const orb = document.getElementById('orb-fab');
    if (orb) orb.addEventListener('click', function (event) { event.preventDefault(); event.stopImmediatePropagation(); sync(); desktop.companion(); }, true);
  });
  window.addEventListener('focus', sync);
})();
