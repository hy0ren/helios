/* The desktop companion follows the canonical chat/project selection, never renderer tab IDs. */
(function () {
  const H = window.Helios, desktop = window.heliosDesktop;
  if (!desktop) return;
  if (desktop.onMenu) desktop.onMenu(command => {
    if (!H.current?.section || document.querySelector('dialog[open]:not(.settings-dlg)')) return;
    H.commands.run(command);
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
