/* Command center > Trash: deleted items stay here until restored or erased for good. */
(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const selected = new Set();
  let entries = [], busy = false, ready = false, active = null, revision = 0, error = '';
  const when = at => at ? new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  function sync(el) {
    if (!el || !el.isConnected) return;
    const all = el.querySelector('#trash-all'), count = selected.size;
    all.checked = !!entries.length && count === entries.length;
    all.indeterminate = count > 0 && count < entries.length;
    el.querySelector('#trash-count').textContent = busy ? 'Working…' : count + ' selected';
    el.querySelector('[data-tr="empty"]').hidden = !entries.length;
    el.querySelector('#trash-list').setAttribute('aria-busy', String(busy));
    el.querySelectorAll('[data-tr], input').forEach(control => {
      control.disabled = busy || !ready || (control === all ? !entries.length : /-selected$/.test(control.dataset.tr || '') && !count);
      if (control.hasAttribute('data-tr-select')) control.checked = selected.has(control.dataset.trSelect);
    });
  }
  async function fill(el) {
    const box = el?.querySelector('#trash-list'); if (!box) return;
    if (!H.live) { box.innerHTML = h.empty('Sample mode has no trash.'); el.querySelector('.trash-tools').hidden = true; return; }
    const current = ++revision;
    try {
      const list = await H.call('GET', '/api/trash');
      if (active !== el || !box.isConnected || current !== revision) return;
      entries = list;
      ready = true;
      const ids = new Set(entries.map(x => x.id));
      selected.forEach(id => { if (!ids.has(id)) selected.delete(id); });
      box.innerHTML = list.length ? '<div class="rows">' + list.map(x => `<div class="row trash-row"><label class="trash-check"><input type="checkbox" data-tr-select="${esc(x.id)}" aria-label="Select ${esc(x.name)}"></label>` +
        `<div class="row-main"><div class="row-title">${esc(x.name)}</div><div class="row-meta">${esc(x.from.startsWith('Chats/') ? 'Chat' : x.kind)}${x.at ? ', deleted ' + when(x.at) : ''}</div></div>` +
        `<div class="row-trail">${h.button('Restore', { size: 'sm', attrs: `data-tr="restore" data-id="${esc(x.id)}" aria-label="Restore ${esc(x.name)}"` })}${h.button('Delete for good', { variant: 'ghost', size: 'sm', attrs: `data-tr="purge" data-id="${esc(x.id)}" aria-label="Delete ${esc(x.name)} for good"` })}</div></div>`).join('') + '</div>' : h.empty('Nothing in the trash.');
      sync(el);
    } catch (e) {
      if (active === el && current === revision) {
        if (!ready) box.innerHTML = h.empty('Trash couldn’t be loaded. Reopen this page to retry.');
        showError(e.message);
      }
    }
  }
  function showError(message) {
    error = message;
    const box = active?.querySelector('#trash-error');
    if (box) { box.textContent = message; box.hidden = !message; }
  }
  async function batch(action, items) {
    if (busy || !items.length) return;
    busy = true; showError(''); sync(active);
    let done = 0; const failed = [];
    try {
      // Bound concurrent requests while keeping a large selection responsive.
      for (let start = 0; start < items.length; start += 4) {
        const group = items.slice(start, start + 4);
        const results = await Promise.allSettled(group.map(x => H.call(action === 'restore' ? 'POST' : 'DELETE', '/api/trash/' + encodeURIComponent(x.id) + (action === 'restore' ? '/restore' : ''))));
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') { done++; selected.delete(group[i].id); }
          else { selected.add(group[i].id); failed.push(result.reason?.message || 'Request failed'); }
        });
      }
      if (done) H.toast(action === 'restore' ? `Restored ${done} ${done === 1 ? 'item' : 'items'}` : `Deleted ${done} ${done === 1 ? 'item' : 'items'} for good`);
      if (active) await fill(active);
      if (failed.length) showError(`${failed.length} ${failed.length === 1 ? 'item couldn’t' : 'items couldn’t'} be ${action === 'restore' ? 'restored' : 'deleted'}. ${failed[0]}`);
    } finally { busy = false; sync(active); }
  }
  function erase(items) {
    if (!items.length) return;
    H.openDialog({ title: items.length === 1 ? `Delete ${items[0].name} for good?` : `Delete ${items.length} items for good?`,
      text: 'This permanently erases the selected items from your vault and can’t be undone.',
      fields: '<ul class="trash-confirm">' + items.map(x => `<li>${esc(x.name)}</li>`).join('') + '</ul>', submit: 'Delete for good',
      onSubmit() { batch('purge', items); return true; } });
  }
  H.on('navigate', ({ section, page }) => { if (section !== 'command' || page !== 'trash') selected.clear(); });
  H.addViews('command', { trash: { live: true,
    render: () => h.pageHead('Trash', 'Deleted chats, projects, pages, notes, people and agents. Restore them or delete them for good.', h.button('Empty trash', { variant: 'ghost', attrs: 'data-tr="empty" hidden' })) +
      h.panel('Deleted', '', '<div class="trash-tools"><label class="trash-check"><input id="trash-all" type="checkbox">Select all</label><span id="trash-count" role="status">0 selected</span><span class="spacer"></span>' +
        h.button('Restore selected', { size: 'sm', attrs: 'data-tr="restore-selected" disabled' }) + h.button('Delete selected', { variant: 'ghost', size: 'sm', attrs: 'data-tr="purge-selected" disabled' }) + '</div>' +
        '<p id="trash-error" class="trash-error" role="alert" hidden></p><div id="trash-list">Loading…</div>', { status: 'none' }),
    mount(el) {
      active = el; ready = false; showError(error); sync(el); fill(el);
      const change = e => {
        if (busy || !ready) return;
        if (e.target.id === 'trash-all') {
          selected.clear(); if (e.target.checked) entries.forEach(x => selected.add(x.id));
        } else if (e.target.hasAttribute('data-tr-select')) {
          if (e.target.checked) selected.add(e.target.dataset.trSelect); else selected.delete(e.target.dataset.trSelect);
        } else return;
        sync(el);
      };
      const click = e => {
        const button = e.target.closest('[data-tr]'); if (!button || busy || !ready) return;
        const action = button.dataset.tr;
        const items = action === 'empty' ? entries.slice() : action.endsWith('-selected') ? entries.filter(x => selected.has(x.id)) : entries.filter(x => x.id === button.dataset.id);
        if (action.startsWith('restore')) batch('restore', items); else erase(items);
      };
      el.addEventListener('change', change); el.addEventListener('click', click);
      return () => { el.removeEventListener('change', change); el.removeEventListener('click', click); if (active === el) active = null; };
    } } });
})();
