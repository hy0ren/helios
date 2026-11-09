/* The Chats section lists the real saved chats (the same store the Helios panel writes to), newest first. */
(function () {
  'use strict';
  const H = window.Helios;
  const deleting = new Set();
  H.trashChat = async id => {
    if (!H.live || deleting.has(id)) return;
    deleting.add(id);
    try {
      await H.call('DELETE', '/api/chats/' + encodeURIComponent(id));
      H.toast('Moved chat to Trash', { action: { label: 'View Trash', run: () => H.navigate('command', 'trash') } });
    } catch (e) { H.toast(e.message); }
    finally { deleting.delete(id); }
  };
  H.on('start', () => {
    document.querySelector('#tree').addEventListener('click', e => {
      const button = e.target.closest('[data-chat-trash]');
      if (!button) return;
      e.preventDefault(); button.disabled = true;
      H.trashChat(button.dataset.chatTrash).finally(() => { button.disabled = false; });
    });
  });
  H.on('data', ({ type }) => {
    if (type !== 'chats' || !H.live) return;
    const sec = H.sections.find(s => s.id === 'chats'), list = H.data.list('chats').slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    sec.tree = [{ group: true, label: 'Recent', items: list.map(c => ({ id: c.id, label: c.title || 'Untitled chat', icon: 'message', kind: 'note' })) }];
    sec.def = list.length ? list[0].id : 'start';
    if (H.buildTree && H.current.section) H.buildTree(false);
    if (H.current.section === 'chats' && H.current.page !== 'start' && !list.some(c => c.id === H.current.page)) H.navigate('chats', sec.def);
  });
  H.addViews('chats', { start: { live: true, render: () => H.h.pageHead('Chats', 'Everything you talk about with Helios, in one place.') +
    H.h.empty('No chats yet. Start one in the Helios panel and it shows up here.', H.h.button('New chat', { variant: 'primary', attrs: 'data-start-chat' })),
    mount(el) { el.addEventListener('click', e => { if (e.target.closest('[data-start-chat]')) H.panel.ask('', { title: 'New chat' }); }); } } });
})();
