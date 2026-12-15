(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  let pendingChat, activeRoot;
  H.on('navigate', ({ section, page }) => {
    if (section !== 'settings' || page !== 'memory') activeRoot = pendingChat = null;
  });
  const action = (label, kind, item, variant = 'quiet') => h.button(label, { variant, size: 'sm',
    attrs: `data-memory-action="${kind}"` + (item ? ` data-item="${esc(item.id)}" aria-label="${label} ${esc(item.topic)}"` : '') });
  const chat = id => H.data.list('chats').find(c => c.id === id);
  const date = s => new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  function row(m) {
    const original = chat(m.source);
    const source = original ? `<a href="#/chats/${esc(m.source)}">${esc(original.title || 'Original chat')}</a>` : m.source === 'settings' ? 'Settings' : 'Past chat';
    const flags = (m.pinned ? h.icon('pin', 's14') : '') + (m.conflict ? h.pill('Conflicting answers', 'need') : '') + (m.stale ? h.pill('Review due', 'warn') : '');
    const detail = `<span class="mem-value">${esc(m.text)}</span><span class="mem-meta">${m.sensitivity === 'cloud' ? 'Local and cloud' : 'Local only'} · ${source} · ${date(m.created)}${date(m.updated) !== date(m.created) ? ' · Updated ' + date(m.updated) : ''}</span>`;
    return h.lrow(`${esc(m.topic)} ${flags}`, detail, action(m.pinned ? 'Unpin' : 'Pin', 'pin', m, 'ghost') +
      action('Edit', 'edit', m) + action('Forget', 'forget', m, 'ghost'), { cls: 'mem-row' });
  }
  function editor(m, from) {
    const text = m?.text ?? from?.messages.findLast(x => x.role === 'user')?.text ?? '';
    const allow = !from && (!m || m.sensitivity === 'cloud');
    return h.group(m ? 'Edit memory' : 'New memory', `<form class="mem-editor">
      <label>Topic<input class="input" name="topic" required maxlength="80" value="${esc(m?.topic || '')}" placeholder="Meeting times"></label>
      <label>What to remember<textarea class="input" name="text" required maxlength="1000" rows="4" placeholder="I prefer afternoon meetings.">${esc(text)}</textarea></label>
      ${allow ? `<label class="mem-cloud"><ui-checkbox aria-label="Allow cloud models"${m ? ' default-checked' : ''}><ui-checkbox-indicator aria-hidden="true">${h.icon('check', 's14')}</ui-checkbox-indicator></ui-checkbox>Allow cloud models</label>` : ''}
      <p>${!allow ? 'Local models only. This memory stays on the Studio.' : 'Cloud models can receive this memory when it matches a chat or is pinned. Keep private details local.'}</p>
      <div class="mem-actions">${action('Cancel', 'cancel')}<button type="submit" class="btn btn-primary">Save memory</button></div>
    </form>`, { sub: from ? 'From ' + esc(from.title) + '. Review the text before saving.' : 'Use one topic for each preference or decision.' });
  }
  function mount(root) {
    if (!root || !H.live) return;
    // Settings can rerender on a data refresh. Keep the current form and keyboard selection.
    if (activeRoot && activeRoot !== root) { root.replaceWith(activeRoot); return; }
    activeRoot = root;
    let items = [], from = pendingChat, editing, busy = false;
    pendingChat = null;
    const focus = selector => root.querySelector(selector)?.focus();
    function draw(focusId) {
      editing = from = null;
      const review = items.filter(m => m.stale || m.conflict);
      const current = items.filter(m => !m.stale && !m.conflict);
      root.innerHTML = h.group('Saved preferences and decisions', current.map(row).join('') ||
        `<p class="set-empty">${items.length ? 'All memories need review.' : 'No memories yet. Add one here or save your last message from a chat.'}</p>`, {
        sub: 'Helios uses up to six memories per chat turn. Pinned memories come first, then matching topics. Local memories only apply to local replies.',
        actions: action('Add memory', 'add', null, 'primary') }) +
        (review.length ? h.group('Needs review', review.map(row).join(''), { sub: 'Helios skips conflicting answers and memories older than 180 days. Edit and save to confirm, or forget outdated entries.' }) : '');
      if (focusId) focus(focusId === 'add' ? '[data-memory-action="add"]' : `[data-item="${focusId}"]`);
    }
    function edit(item) {
      editing = item;
      root.innerHTML = editor(item, from);
      focus('[name="topic"]');
    }
    async function load() {
      try {
        items = await H.call('GET', '/api/memory');
        if (root === activeRoot) from ? edit() : draw();
      } catch {
        root.innerHTML = h.group('', h.lrow('Memory unavailable', '', action('Retry', 'reload')));
      }
    }
    async function save(action, item, values = {}) {
      if (busy) return;
      busy = true;
      root.setAttribute('aria-busy', 'true');
      try {
        items = await H.call('POST', '/api/memory', { action, ...(item ? { id: item.id, revision: item.revision } : {}), ...values });
        if (root === activeRoot) draw(action === 'forget' ? 'add' : item?.id || 'add');
        H.toast(action === 'forget' ? 'Memory forgotten' : 'Memory saved');
      } catch (e) {
        H.toast(e.message);
        if (root.isConnected && /changed|refresh/i.test(e.message)) await load();
      } finally { busy = false; root.removeAttribute('aria-busy'); }
    }
    root.addEventListener('submit', e => {
      e.preventDefault();
      const form = e.target, check = form.querySelector('ui-checkbox');
      save(editing ? 'edit' : 'add', editing, { topic: form.elements.topic.value, text: form.elements.text.value,
        cloud: check?.checked === true, ...(from ? { chatId: from.id } : {}) });
    });
    root.addEventListener('click', e => {
      const button = e.target.closest('[data-memory-action]');
      if (!button || busy) return;
      const item = items.find(m => m.id === button.dataset.item);
      switch (button.dataset.memoryAction) {
        case 'add': case 'edit': edit(item); break;
        case 'pin': save('pin', item); break;
        case 'cancel': draw(editing?.id || 'add'); break;
        case 'reload': load(); break;
        case 'forget':
          editing = item;
          root.innerHTML = h.group('Forget this memory?', h.lrow(esc(item.topic), esc(item.text), action('Cancel', 'cancel') + action('Forget memory', 'confirm', null, 'danger'), { cls: 'mem-row' }),
            { sub: 'Helios will stop adding it to future prompts. Existing chat messages won’t change.' });
          focus('[data-memory-action="cancel"]'); break;
        case 'confirm': save('forget', editing); break;
      }
    });
    load();
  }
  H.memory = { mount, fromChat(record) { pendingChat = record; H.openSettings('memory'); } };
})();
