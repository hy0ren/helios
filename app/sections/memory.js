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
  const SHARE = 'Use with Claude and Codex', isSuggestion = m => !!m?.id.startsWith('suggestion-');
  const date = s => new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  const dayOf = s => date(s + 'T12:00:00');

  const origin = m => { const original = chat(m.source); return original ? `<a href="#/chats/${esc(m.source)}">${esc(original.title || 'Original chat')}</a>` : m.source === 'settings' ? 'Settings' : 'Past chat'; };
  const audience = m => m.claudeCodex ? 'Local, Claude and Codex' : m.sensitivity === 'cloud' ? 'Local and cloud' : 'Local only';
  const cloudBox = (label, on, s) => `<label class="mem-cloud"><ui-checkbox aria-label="${label}${s ? ': ' + esc(s.topic) : ''}"${on ? ' default-checked' : ''}${s ? ` data-memory-share="${esc(s.id)}"` : ''}><ui-checkbox-indicator aria-hidden="true">${h.icon('check', 's14')}</ui-checkbox-indicator></ui-checkbox>${label}</label>`;

  function row(m) {
    const flags = (m.pinned ? h.icon('pin', 's14') : '') + (m.conflict ? h.pill('Conflicting answers', 'need') : '') + (m.expired ? h.pill('Expired', 'warn') : m.stale ? h.pill('Review due', 'warn') : '') + (m.off ? h.pill('Not used') : '') + (m.duplicate ? h.pill('Repeats ' + esc(m.duplicate), 'warn') : '');
    const sources = (m.mergedSources || []).filter(id => id !== m.source).map(id => origin({ source: id }));
    const detail = `<span class="mem-value">${esc(m.text)}</span><span class="mem-meta">${esc(m.scope || 'personal')} · ${audience(m)} · ${origin(m)}${sources.length ? ' · Merged from ' + sources.join(', ') : ''} · ${date(m.created)}${m.reviewed ? ' · You confirmed it ' + date(m.reviewed) : ' · Never confirmed'}${m.until ? ' · Until ' + dayOf(m.until) : ''}${Number.isFinite(m.confidence) ? ' · Freshness ' + m.confidence + '%' : ''}</span>`;
    return h.lrow(`${esc(m.topic)} ${flags}`, detail, action(m.pinned ? 'Unpin' : 'Pin', 'pin', m, 'ghost') +
      (m.stale && !m.expired ? action('Still right', 'confirm-fact', m) : '') + action(m.off ? 'Use again' : 'Don’t use', 'use', m, 'ghost') +
      action('Edit', 'edit', m) + action('History', 'history', m, 'ghost') + action('Merge', 'merge', m) + action('Forget', 'forget', m, 'ghost') + (m.source !== 'settings' ? action('Forget source', 'forget-source', m, 'ghost') : ''), { cls: 'mem-row' });
  }
  function suggestionRow(s, ticked) {
    return h.lrow(esc(s.topic) + (s.conflict ? ' ' + h.pill('Differs from a saved memory', 'need') : ''),
      `<span class="mem-value">${esc(s.text)}</span><span class="mem-meta">${s.canShare ? '' : 'Local only · '}${origin(s)} · ${date(s.created)}</span>` +
        (s.canShare ? cloudBox(SHARE, ticked, s) : ''),
      action('Accept', 'accept', s) + action('Edit', 'edit', s) + action('Dismiss', 'dismiss', s, 'ghost'), { cls: 'mem-row mem-suggested' });
  }
  function editor(m, from, ticked) {
    const text = m?.text ?? from?.messages.findLast(x => x.role === 'user')?.text ?? '';
    const suggested = isSuggestion(m), share = suggested ? m.canShare : m?.claudeCodex, allow = !from && (!m || share || m.sensitivity === 'cloud');
    return h.group(suggested ? 'Edit suggestion' : m ? 'Edit memory' : 'New memory', `<form class="mem-editor">
      <label>Topic<input class="input" name="topic" autocomplete="off" spellcheck="false" required maxlength="80" value="${esc(m?.topic || '')}" placeholder="Meeting times"></label>
      <label>What to remember<textarea class="input" name="text" autocomplete="off" spellcheck="false" required maxlength="1000" rows="4" placeholder="I prefer afternoon meetings.">${esc(text)}</textarea></label>
      ${!m && !from ? `<ui-select data-memory-project default-value="personal"><ui-select-label>Scope</ui-select-label><ui-select-trigger><button type="button" class="input"><ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content><ui-select-item value="personal">Personal</ui-select-item>${H.data.list('projects').filter(p => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(p.id)).map(p => `<ui-select-item value="${esc(p.id)}">${esc(p.name)}</ui-select-item>`).join('')}</ui-select-content></ui-select><p>Project memories stay local and are recalled only in the selected project.</p>` : ''}
      <label>Stop using after (optional)<input class="input" type="date" name="until" min="${new Date().toLocaleDateString('en-CA')}" value="${esc(m?.until && !m.expired ? m.until : '')}"></label>
      ${allow ? cloudBox(share ? SHARE : 'Allow cloud models', suggested ? ticked : !!m) : ''}
      <p>${!allow ? 'Local models only. This memory stays on the Studio.' : share ? 'Claude and Codex can receive this memory while its chat stays shareable. Other cloud models never do.' : 'Cloud models can receive this memory when it matches a chat or is pinned. Keep private details local.'}</p>
      <div class="mem-actions">${action('Cancel', 'cancel')}<button type="submit" class="btn btn-primary">Save memory</button></div>
    </form>`, { sub: from ? 'From ' + esc(from.title) + '. Review the text before saving.' : 'Use one topic for each preference or decision.' });
  }
  function mount(root) {
    if (!root || !H.live) return;
    // Settings can rerender on a data refresh. Keep the current form and keyboard selection.
    if (activeRoot && activeRoot !== root) { root.replaceWith(activeRoot); return; }
    activeRoot = root;
    let items = [], from = pendingChat, editing, merging = false, busy = false, query = '', suggested = [], enabled;
    const ticked = new Set();   // boxes ticked on suggestions not reviewed yet
    pendingChat = null;
    const focus = selector => root.querySelector(selector)?.focus();
    function filter() {
      const term = query.trim().toLowerCase();
      const matches = items.filter(m => m.topic.toLowerCase().includes(term) || m.text.toLowerCase().includes(term));
      const due = m => m.stale || m.conflict || m.expired || m.duplicate, review = matches.filter(due);
      const current = matches.filter(m => !due(m));
      root.querySelector('.mem-count').textContent = term ? matches.length + ' of ' + items.length : items.length + ' saved';
      root.querySelector('.mem-results').innerHTML = matches.length
        ? current.map(row).join('') + (review.length ? h.group('Needs review', review.map(row).join(''), {
          sub: 'Helios skips expired and conflicting memories, and any you haven’t confirmed in 180 days.' }) : '')
        : h.lrow('No matching memories', 'Try another topic or phrase.', action('Clear search', 'clear'), { cls: 'mem-row' });
    }
    function review() {
      if (enabled === undefined) return h.group('', h.lrow('Suggestions unavailable', '', action('Retry', 'reload')));
      return h.group('', h.lrow('Suggest memories from chats', 'Each night Helios looks for lasting facts in what you wrote. Nothing is remembered until you accept it.',
        `<ui-switch class="set-pref-switch" data-memory-suggest aria-label="Suggest memories from chats"${enabled ? ' default-checked' : ''}><ui-switch-thumb></ui-switch-thumb></ui-switch>`)) +
        (suggested.length ? h.group('Suggested', suggested.map(s => suggestionRow(s, ticked.has(s.id))).join(''), {
          sub: `Tick “${SHARE}” to let those two receive a memory you accept. Everything else stays with local models.` }) : '');
    }
    async function loadSuggestions() {
      try { ({ enabled, suggestions: suggested } = await H.call('GET', '/api/memory/suggestions')); }
      catch { enabled = undefined; suggested = []; }   // saved memories still show
    }
    function draw(focusId) {
      editing = from = null; merging = false;
      if (!items.length) query = '';
      const content = items.length ? `<div class="mem-search">
          <input class="input" type="search" aria-label="Search memories" placeholder="Search topics and text" data-memory-search
            autocomplete="off" spellcheck="false" value="${esc(query)}">
          <span class="mem-count num" role="status"></span>
        </div><div class="mem-results"></div>`
        : '<p class="set-empty">No memories yet. Add one here or save your last message from a chat.</p>';
      root.innerHTML = review() + h.group('Saved preferences and decisions', content, {
        sub: 'Helios uses up to six memories per turn, starting with pinned ones. Local memories only apply to local replies.',
        actions: action('Export memories', 'export') + action('Add memory', 'add', null, 'primary') });
      if (items.length) filter();
      if (focusId) {
        const target = root.querySelector(`[data-item="${focusId}"]`);
        if (target) target.focus();
        else focus(query ? '[data-memory-search]' : '[data-memory-action="add"]');
      }
    }
    function clearSearch() {
      root.querySelector('[data-memory-search]').value = query = '';
      filter();
      focus('[data-memory-search]');
    }
    function edit(item) {
      editing = item;
      root.innerHTML = editor(item, from, ticked.has(item?.id));
      const project = root.querySelector('[data-memory-project]');
      if (project) project.items = [{ value: 'personal', label: 'Personal' }, ...H.data.list('projects').filter(p => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(p.id)).map(p => ({ value: p.id, label: p.name }))];
      focus('[name="topic"]');
    }
    function merge(item) {
      const candidates = items.filter(m => m.id !== item.id && m.scope === item.scope);
      if (!candidates.length) return void H.toast('No other memory in this scope to merge.');
      editing = item; merging = true;
      root.innerHTML = h.group('Merge memories', `<form class="mem-editor"><p>Review both memories and edit the combined text. The result stays local.</p>
        <ui-select data-merge-target><ui-select-label>Merge with</ui-select-label><ui-select-trigger><button type="button" class="input"><ui-select-value></ui-select-value></button></ui-select-trigger><ui-select-content>${candidates.map(m => `<ui-select-item value="${esc(m.id)}">${esc(m.topic)}: ${esc(m.text)}</ui-select-item>`).join('')}</ui-select-content></ui-select>
        <p>${esc(item.text)}</p><p data-merge-other></p>
        <label>Topic<input class="input" name="topic" required maxlength="80" value="${esc(item.topic)}"></label>
        <label>Combined memory<textarea class="input" name="text" required maxlength="1000" rows="4">${esc(item.text)}</textarea></label>
        <div class="mem-actions">${action('Cancel', 'cancel')}<button type="submit" class="btn btn-primary">Merge memories</button></div></form>`);
      const select = root.querySelector('[data-merge-target]');
      select.items = candidates.map(m => ({ value: m.id, label: m.topic + ': ' + m.text }));
      select.value = candidates[0].id;
      root.querySelector('[data-merge-other]').textContent = candidates[0].text;
      select.addEventListener('valuechange', e => { root.querySelector('[data-merge-other]').textContent = candidates.find(m => m.id === e.detail.value)?.text || ''; });
      focus('[name="topic"]');
    }
    async function load(focusId = editing?.id) {
      try {
        [items] = await Promise.all([H.call('GET', '/api/memory'), loadSuggestions()]);
        if (root === activeRoot) from ? edit() : draw(focusId);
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
        if (action === 'add') query = '';
        const at = suggested.findIndex(s => s.id === item?.id);
        const next = at < 0 ? item?.id : (suggested[at + 1] ?? suggested[at - 1])?.id;
        await loadSuggestions();   // what differs from a saved memory may have changed
        if (root === activeRoot) draw(action === 'forget' ? 'add' : next || 'add');
        H.toast(action === 'forget' ? 'Memory forgotten' : action === 'dismiss' ? 'Suggestion dismissed' : 'Memory saved');
      } catch (e) {
        const conflict = root.isConnected && /changed|refresh/i.test(e.message);
        const form = root.querySelector('.mem-editor');
        if (conflict && form) {
          // A stale revision must never overwrite a newer edit. Keep the draft until explicit dismissal.
          form.querySelector('[type="submit"]').disabled = true;
          form.querySelector('[data-memory-action="cancel"]').dataset.memoryAction = 'reload';
          form.querySelector('.mem-actions').insertAdjacentHTML('beforebegin',
            `<p role="alert">This ${isSuggestion(item) ? 'suggestion' : 'memory'} changed elsewhere. Copy any edits you want to keep, then cancel to reload the saved memories.</p>`);
          focus('[name="text"]');
        } else {
          H.toast(e.message);
          if (conflict || (isSuggestion(item) && !form)) await load(item?.id);
        }
      } finally { busy = false; root.removeAttribute('aria-busy'); }
    }
    root.addEventListener('input', e => {
      if (!e.target.matches('[data-memory-search]')) return;
      query = e.target.value;
      filter();
    });
    root.addEventListener('keydown', e => {
      if (!e.target.matches('[data-memory-search]') || e.key !== 'Escape' || !query || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      clearSearch();
    });
    root.addEventListener('submit', e => {
      e.preventDefault();
      const form = e.target, check = form.querySelector('ui-checkbox');
      if (merging) {
        const other = items.find(m => m.id === form.querySelector('[data-merge-target]')?.value);
        if (!other) return void H.toast('Choose a memory to merge.');
        return void save('merge', editing, { otherId: other.id, otherRevision: other.revision, topic: form.elements.topic.value, text: form.elements.text.value });
      }
      const selected = form.querySelector('[data-memory-project]')?.value;
      const project = selected && selected !== 'personal' ? selected : '';
      if (project && check?.checked) return void H.toast('Project memories stay local. Turn off cloud sharing.');
      save(isSuggestion(editing) ? 'accept' : editing ? 'edit' : 'add', editing, { topic: form.elements.topic.value, text: form.elements.text.value, until: form.elements.until.value,
        cloud: check?.checked === true, ...(project ? { scope: 'project:' + project } : {}), ...(from ? { chatId: from.id } : {}) });
    });
    root.addEventListener('checkedchange', async e => {
      const { memoryShare } = e.target.dataset, on = e.detail.value;
      if (memoryShare) return void ticked[on ? 'add' : 'delete'](memoryShare);
      if (!e.target.matches('[data-memory-suggest]') || on === enabled) return;
      try { ({ enabled } = await H.call('POST', '/api/memory/suggestions', { enabled: on })); }
      catch (error) { H.toast(error.message); }
      e.target.checked = enabled;
    }, true);
    root.addEventListener('click', e => {
      const button = e.target.closest('[data-memory-action]');
      if (!button || busy) return;
      const item = [...suggested, ...items].find(m => m.id === button.dataset.item);
      switch (button.dataset.memoryAction) {
        case 'add': case 'edit': edit(item); break;
        case 'merge': merge(item); break;
        case 'export': {
          const url = URL.createObjectURL(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }));
          const link = document.createElement('a'); link.href = url; link.download = 'helios-memories.json'; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000); break;
        }
        case 'confirm-fact': save('confirm', item); break;
        case 'pin': case 'use': case 'dismiss': save(button.dataset.memoryAction, item); break;
        case 'accept': save('accept', item, { topic: item.topic, text: item.text, cloud: ticked.has(item.id) }); break;
        case 'history': H.versions.open({ id: item.id, title: item.topic, onRestored: () => load(item.id) }); break;
        case 'clear': clearSearch(); break;
        case 'cancel': draw(editing?.id || 'add'); break;
        case 'reload': load(); break;
        case 'forget':
          editing = item;
          root.innerHTML = h.group('Forget this memory?', h.lrow(esc(item.topic), esc(item.text), action('Cancel', 'cancel') + action('Forget memory', 'confirm', null, 'danger'), { cls: 'mem-row' }),
            { sub: 'Helios will stop adding it to future prompts. A fingerprint prevents the same suggestion returning. Source messages and backups remain.' });
          focus('[data-memory-action="cancel"]'); break;
        case 'confirm': save('forget', editing); break;
        case 'forget-source':
          editing = item;
          root.innerHTML = h.group('Forget memories from this chat?', '<p>All memories and suggestions from this chat, including merged memories, will be removed. Fingerprints prevent exact suggestions returning. Source messages and backups remain.</p>' + action('Cancel', 'cancel') + action('Forget from chat', 'confirm-source', null, 'danger'));
          focus('[data-memory-action="cancel"]'); break;
        case 'confirm-source': save('forget-source', null, { source: editing.source }); break;
      }
    });
    load();
  }
  H.memory = { mount, fromChat(record) { pendingChat = record; H.openSettings('memory'); } };
})();
