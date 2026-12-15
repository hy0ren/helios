(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const states = { queued: 'Scheduled', starting: 'Starting', running: 'Running', failed: 'Failed', done: 'Finished', cancelled: 'Cancelled' };
  const action = (label, act) => h.button(label, { size: 'sm', attrs: `data-night="${act}"` });
  const when = date => new Date(date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function row(item) {
    const open = ['queued', 'starting', 'running'].includes(item.state);
    const controls = open ? action('Cancel task', 'cancel') : item.reviewed ? action('Remove from history', 'remove') : action('Mark reviewed', 'review');
    const report = item.result || item.detail || '';
    return `<article data-night-id="${esc(item.id)}">` +
      h.lrow(esc(item.task), esc(item.label + ' on ' + item.tool + ', ' + when(item.at)),
        `<span>${states[item.state]}</span>` + controls) +
      (report ? `<details><summary>Read report</summary><pre>${esc(report)}</pre></details>` : '') +
      (!open && item.team && item.jobId ? action('View patch', 'patch') : '') + '</article>';
  }

  function history(items) {
    const pending = items.filter(i => ['queued', 'starting', 'running'].includes(i.state));
    const finished = items.filter(i => !pending.includes(i));
    return (pending.length ? h.group('Queue', pending.map(row).join('')) : '') +
      (finished.length ? h.group('Morning review', finished.map(row).join('')) : '');
  }

  function form(choices) {
    const next = new Date();
    next.setHours(23, 0, 0, 0);
    if (next.getTime() <= Date.now() + 60000) next.setDate(next.getDate() + 1);
    const value = new Date(next.getTime() - next.getTimezoneOffset() * 60000).toISOString().slice(0,16);
    return `<form class="night-form">
      <label>Task<textarea class="input" required maxlength="4000" name="task" placeholder="What should be ready by morning?"></textarea></label>
      <div class="night-fields">
        <ui-select default-value="${esc(choices[0].agent || 'team:' + choices[0].team)}" name="assignee">
        <ui-select-label>Assign to</ui-select-label>
        <ui-select-trigger><button type="button" class="input" aria-label="Assign to"><ui-select-value></ui-select-value></button></ui-select-trigger>
        <ui-select-content>${choices.map(c => `<ui-select-item value="${esc((c.team ? 'team:' : '') + (c.agent || c.team))}">${esc(c.label + ' (' + c.tool + ')')}</ui-select-item>`).join('')}</ui-select-content></ui-select>
        <label>Start in your time zone<input class="input" type="datetime-local" name="start" required value="${value}"></label>
      </div>
      <label hidden>Project folder on the Mac<input class="input" name="folder" placeholder="/Users/…"></label>
      <div>${h.button('Schedule task', {variant:'primary', attrs:'data-schedule-task'})}</div>
    </form>`;
  }

  H.addViews('briefing', { overnight: {
    live: true,
    render() {
      return h.pageHead('Overnight', 'Schedule work for an agent or team. Approvals still wait for you.', '<a class="btn" href="#/briefing/jobs">All jobs</a>') +
        '<div class="u-col night-work"><div data-planner></div><p aria-live="polite" data-night-status></p><div data-reports></div></div>';
    },
    mount(el) {
      const planner = el.querySelector('[data-planner]'), reports = el.querySelector('[data-reports]'), status = el.querySelector('[data-night-status]');
      if (!H.live) { status.textContent = 'Connect to the brain to schedule tasks.'; return; }
      let last, version = 0;
      const fail = e => { status.textContent = e.message; };
      async function refresh() {
        const n = ++version;
        const { items, choices } = await H.call('GET','/api/overnight');
        if (n !== version || !el.isConnected) return;
        if (!planner.firstChild) {
          const assigned = choices.find(c => c.agent && c.agent === H.state.overnightAgent);
          if (assigned) choices.unshift(...choices.splice(choices.indexOf(assigned), 1));
          delete H.state.overnightAgent;
          planner.innerHTML = choices.length ? form(choices) : h.empty('No active agents or teams available.');
          const editor = planner.querySelector('form');
          if (editor) {
            if (H.state.overnightDraft) {
              editor.elements.task.value = H.state.overnightDraft;
              delete H.state.overnightDraft;
            }
            const select = editor.querySelector('ui-select'), folder = editor.elements.folder, button = editor.querySelector('[data-schedule-task]');
            const showFolder = value => { folder.required = String(value).startsWith('team:'); folder.parentElement.hidden = !folder.required; };
            showFolder(select.value);
            select.addEventListener('valuechange', e => showFolder(e.detail.value));
            button.type = 'submit';
            editor.onsubmit = async e => {
              e.preventDefault();
              if (button.disabled) return;
              const who = select.value, task = editor.elements.task.value.trim();
              if (!who || !task) { status.textContent = 'Choose an agent or team and enter a task.'; return; }
              button.disabled = true;
              try {
                await H.call('POST','/api/overnight',{ task, at:new Date(editor.elements.start.value).toISOString(),
                  ...(who.startsWith('team:') ? {team:who.slice(5),project:folder.value.trim()} : {agent:who}) });
                editor.elements.task.value = '';
                status.textContent = 'Task scheduled.';
                await refresh();
              } catch (error) { fail(error); } finally { button.disabled = false; }
            };
          }
        }
        const key = JSON.stringify(items);
        if (key !== last) { reports.innerHTML = history(items); last = key; }
      }
      reports.onclick = async e => {
        const button = e.target.closest('[data-night]');
        if (!button) return;
        const article = button.closest('article'), act = button.dataset.night;
        const url = '/api/overnight/' + article.dataset.nightId + '/' + act;
        button.disabled = true;
        try {
          if (act === 'patch') {
            const {patch} = await H.call('GET',url);
            const pre = document.createElement('pre');
            pre.textContent = patch;
            button.replaceWith(pre);
          } else {
            await H.call('POST',url,{});
            status.textContent = { review:'Marked reviewed.', remove:'Removed from history.', cancel:'Task cancelled.' }[act];
            await refresh();
          }
        } catch (error) { fail(error); } finally { button.disabled = false; }
      };
      refresh().catch(fail);
      const timer = setInterval(() => refresh().catch(fail), 15000);
      return () => { version++; clearInterval(timer); };
    }
  } });
})();
