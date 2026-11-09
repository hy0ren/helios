/* Command center > Trash: everything deleted in the app waits here until it's restored or erased for good. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const when = at => at ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  function fill(el) {
    const box = el.querySelector('#trash-list'); if (!box) return;
    if (!H.live) { box.innerHTML = h.empty('Sample mode has no trash.'); return; }
    H.call('GET', '/api/trash').then(list => {
      if (!box.isConnected) return;
      el.querySelector('[data-tr="empty"]').hidden = !list.length;
      box.innerHTML = list.length ? `<div class="rows">` + list.map(x => `<div class="row"><div class="row-main"><div class="row-title">${esc(x.name)}</div><div class="row-meta">${esc(x.kind)}${x.at ? ', deleted ' + when(x.at) : ''}</div></div>` +
        `<div class="row-trail">${h.button('Restore', { size: 'sm', attrs: `data-tr="restore" data-id="${esc(x.id)}" aria-label="Restore ${esc(x.name)}"` })}${h.button('Delete for good', { variant: 'ghost', size: 'sm', attrs: `data-tr="purge" data-id="${esc(x.id)}" data-name="${esc(x.name)}" aria-label="Delete ${esc(x.name)} for good"` })}</div></div>`).join('') + `</div>` : h.empty('Nothing in the trash.');
    }, e => { box.innerHTML = h.empty(esc(e.message)); });
  }
  const erase = (title, text, submit, path, el) => H.openDialog({ title, text, fields: '', submit,
    onSubmit() { H.call('DELETE', path).then(() => { H.toast('Deleted for good'); fill(el); }, e => H.toast(e.message)); return true; } });
  H.addViews('command', { trash: { live: true,
    render: () => h.pageHead('Trash', 'Deleted projects, pages, notes, people and agents. They stay in your vault until you delete them for good.', h.button('Empty trash', { variant: 'ghost', attrs: 'data-tr="empty" hidden' })) +
      h.panel('Deleted', '', '<div id="trash-list"></div>', { status: 'none' }),
    mount(el) {
      fill(el);
      const onClick = e => {
        const b = e.target.closest('[data-tr]'); if (!b) return;
        const act = b.dataset.tr, id = b.dataset.id;
        if (act === 'restore') H.call('POST', `/api/trash/${id}/restore`).then(() => { H.toast('Restored'); fill(el); }, err => H.toast(err.message));
        else if (act === 'purge') erase(`Delete ${b.dataset.name} for good?`, 'This erases it from your vault and can’t be undone.', 'Delete for good', '/api/trash/' + id, el);
        else erase('Empty the trash?', 'This erases everything in it from your vault and can’t be undone.', 'Empty trash', '/api/trash', el);
      };
      el.addEventListener('click', onClick);
      return () => el.removeEventListener('click', onClick);
    } } });
})();
