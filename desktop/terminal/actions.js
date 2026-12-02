(() => {
  'use strict';
  window.createProjectActions = (get, request, focusTab) => {
    const dialog = get('actions'), open = get('actions-open'), list = get('actions-list');
    const form = get('action-editor'), cancel = get('action-cancel'), error = get('actions-error');
    const importOpen = get('action-import-open'), importPanel = get('action-import');
    const importList = get('action-import-candidates'), importSummary = get('action-import-summary');
    const importConfirm = get('action-import-confirm'), importBack = get('action-import-back');
    const backgroundSetting = get('action-background-setting'), backgroundInput = get('action-background');
    const {name, command, stopOnSettle, runOnSettle, runOnWorktreeCreate} = form.elements;
    let binding, editing, preview, saved = [], background = null, busy = false;

    function reset() {
      editing = undefined;
      form.reset();
      cancel.hidden = true;
    }
    function showSettlement(container, action) {
      for (const [enabled, text] of [[action.stopOnSettle, 'Stops when chat settles'], [action.runOnSettle, 'Runs in worktree when chat settles'], [action.runOnWorktreeCreate, 'Runs when a worktree chat is created']]) {
        if (!enabled) continue;
        const note = document.createElement('small');
        note.className = 'action-settlement-note';
        note.textContent = text;
        container.append(note);
      }
    }
    function render() {
      list.hidden = form.hidden = importOpen.hidden = !!preview;
      backgroundSetting.hidden = !!preview;
      backgroundInput.checked = background !== null;
      backgroundInput.disabled = busy;
      importOpen.disabled = busy;
      importPanel.hidden = !preview;
      if (preview) {
        const {candidates,selected,skipped} = preview;
        importSummary.hidden = !skipped && !!candidates.length;
        importSummary.textContent = !candidates.length ? 'No new actions to import'
          : skipped + (skipped === 1 ? ' entry skipped' : ' entries skipped');
        importConfirm.disabled = busy || !selected.size;
        importBack.disabled = busy;
        importList.replaceChildren(...candidates.map((candidate, index)=>{
          const label = document.createElement('label'), input = document.createElement('input');
          const title = document.createElement('strong'), code = document.createElement('code');
          input.type = 'checkbox';
          input.checked = selected.has(index);
          input.disabled = busy;
          input.onchange = () => {
            if (input.checked) selected.add(index);
            else selected.delete(index);
            importConfirm.disabled = !selected.size;
          };
          title.textContent = candidate.name;
          code.textContent = candidate.command;
          label.append(input,title,code);
          showSettlement(label,candidate);
          return label;
        }));
        return;
      }
      list.replaceChildren();
      if (!saved.length) list.textContent = busy ? 'Loading saved actions…' : 'No saved actions';
      for (const action of saved) {
        const row = document.createElement('div'), title = document.createElement('strong'), code = document.createElement('code');
        title.textContent = action.name;
        code.textContent = action.command;
        row.append(title, code);
        showSettlement(row,action);
        const add = (label, onClick, disabled = false) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.setAttribute('aria-label', label + ' ' + action.name);
          button.disabled = busy || disabled;
          button.onclick = onClick;
          row.append(button);
        };
        add('Run', () => perform('action-run', action.id), !binding?.canAdd);
        add('Edit', () => {
          editing = action.id;
          name.value = action.name;
          command.value = action.command;
          stopOnSettle.checked = action.stopOnSettle === true;
          runOnSettle.checked = action.runOnSettle === true;
          runOnWorktreeCreate.checked = action.runOnWorktreeCreate === true;
          cancel.hidden = false;
          name.focus();
        });
        add('Remove', () => perform('action-remove', action.id));
        list.append(row);
      }
      for (const field of form.elements) field.disabled = busy;
    }
    function showError(message) {
      error.textContent = message ?? '';
      error.hidden = !message;
    }
    async function perform(action, value) {
      if (busy || !binding || !dialog.open) return;
      const handle = binding.handle, tab = binding.tab;
      busy = true;
      showError();
      render();
      try {
        const result = await request(action, value, tab, handle);
        if (!dialog.open || binding?.handle !== handle) return;
        if (!result?.ok) throw Error(result?.error || 'Could not access project actions');
        if (action === 'action-run') {
          dialog.close();
          focusTab(result.tab);
        } else if (action === 'action-import-preview') {
          const candidates = [], indices = [];
          for (const [index, candidate] of result.candidates.entries()) {
            if (saved.some(action=>action.name===candidate.name&&action.command===candidate.command)) continue;
            candidates.push(candidate);
            indices.push(index);
          }
          preview = {token:result.token,candidates,indices,selected:new Set(),skipped:result.skipped+result.candidates.length-candidates.length};
        } else {
          if (Array.isArray(result.actions)) saved = result.actions;
          if ('background' in result) background = result.background;
          if (action === 'action-import') preview = undefined;
          if (action === 'action-save' || action === 'action-remove' && editing === value) reset();
        }
      } catch (e) {
        if (dialog.open && binding?.handle === handle) showError(e.message);
      } finally {
        busy = false;
        if (dialog.open) render();
      }
    }
    open.onclick = () => {
      if (!binding || busy || dialog.open) return;
      saved = [];
      background = null;
      preview = undefined;
      reset();
      dialog.showModal();
      perform('actions-list');
    };
    get('actions-close').onclick = () => dialog.close();
    backgroundInput.onchange = () => perform('action-background', backgroundInput.checked);
    importOpen.onclick = async () => {
      await perform('action-import-preview');
      if (preview && dialog.open) (importList.querySelector('input') ?? importBack).focus();
    };
    importBack.onclick = () => {
      preview = undefined;
      showError();
      render();
      importOpen.focus();
    };
    importConfirm.onclick = async () => {
      if (!preview) return;
      const {token,selected,indices} = preview;
      await perform('action-import',{token,indices:[...selected].map(index=>indices[index])});
      if (!preview && dialog.open) importOpen.focus();
    };
    cancel.onclick = () => { reset(); name.focus(); };
    form.onsubmit = event => {
      event.preventDefault();
      perform('action-save', {id:editing, name:name.value.trim(), command:command.value, stopOnSettle:stopOnSettle.checked, runOnSettle:runOnSettle.checked, runOnWorktreeCreate:runOnWorktreeCreate.checked});
    };
    return state => {
      if (dialog.open && binding?.handle !== state.handle) dialog.close();
      const capacityChanged = binding?.canAdd !== state.canAdd;
      binding = state;
      open.disabled = false;
      if (dialog.open && capacityChanged) render();
    };
  };
})();
