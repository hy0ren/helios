(() => {
  'use strict';
  window.createProjectActions = (get, request, focusTab) => {
    const dialog = get('actions'), open = get('actions-open'), list = get('actions-list');
    const form = get('action-editor'), cancel = get('action-cancel'), error = get('actions-error');
    const {name, command} = form.elements;
    let binding, editing, saved = [], busy = false;

    function reset() {
      editing = undefined;
      form.reset();
      cancel.hidden = true;
    }
    function render() {
      list.replaceChildren();
      if (!saved.length) list.textContent = busy ? 'Loading saved actions…' : 'No saved actions';
      for (const action of saved) {
        const row = document.createElement('div'), title = document.createElement('strong'), code = document.createElement('code');
        title.textContent = action.name;
        code.textContent = action.command;
        row.append(title, code);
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
        } else {
          saved = result.actions;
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
      reset();
      dialog.showModal();
      perform('actions-list');
    };
    get('actions-close').onclick = () => dialog.close();
    cancel.onclick = () => { reset(); name.focus(); };
    form.onsubmit = event => {
      event.preventDefault();
      perform('action-save', {id:editing, name:name.value.trim(), command:command.value});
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
