(function () {
  'use strict';
  const H = window.Helios, h = H.h, esc = h.esc;
  const states = { queued: 'Scheduled', starting: 'Starting', running: 'Running', failed: 'Failed', done: 'Finished', cancelled: 'Cancelled' };
  const action = (label, act) => h.button(label, { size: 'sm', attrs: `data-night="${act}"` });
  const when = date => new Date(date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  const active = item => ['queued', 'starting', 'running'].includes(item.state);
  function row(item) {
    const open = active(item);
    const controls = open ? action('Cancel task', 'cancel') : item.reviewed ? action('Remove from history', 'remove') : action('Mark reviewed', 'review');
    const report = item.result || item.detail || '';
    return `<article aria-label="${esc(item.task)}" data-night-id="${esc(item.id)}" data-state="${esc(item.state)}">` +
      h.lrow(esc(item.task), esc(item.label + ' on ' + item.tool + ', ' + when(item.at)),
        `<span>${states[item.state]}</span>` + controls) +
      (report ? `<details><summary>Read report</summary><pre tabindex="0" aria-label="Report">${esc(report)}</pre></details>` : '') +
      (!open && item.team && item.jobId ? `<div class="night-patch">${action('View patch', 'patch')}<span role="status"></span></div>` : '') + '</article>';
  }

  function history(reports, items) {
    if (!reports.firstChild) reports.innerHTML = h.group('Queue', '<p class="night-empty">Nothing scheduled. New tasks will appear here.</p>') + h.group('Morning review', '');
    const [queue, review] = reports.querySelectorAll('.lgroup-body');
    const statesById = new Map(items.map(item => [item.id, item.state]));
    const rows = new Map();
    let focused;
    // A task's state changes as it runs. Once finished, only the review action can change.
    for (const article of reports.querySelectorAll('article')) {
      const id = article.dataset.nightId;
      if (statesById.get(id) === article.dataset.state) rows.set(id, article);
      else {
        if (article.contains(document.activeElement)) focused = id;
        article.remove();
      }
    }
    for (const [body, group] of [[queue, items.filter(active)], [review, items.filter(i => !active(i))]]) {
      let next = body.querySelector('article');
      for (const item of group) {
        const article = rows.get(item.id);
        if (!article) {
          if (next) next.insertAdjacentHTML('beforebegin', row(item));
          else body.insertAdjacentHTML('beforeend', row(item));
          continue;
        }
        const button = article.querySelector('[data-night="review"]');
        if (button && item.reviewed) {
          button.dataset.night = 'remove';
          button.textContent = 'Remove from history';
        }
        next = article.nextElementSibling;
      }
    }
    queue.querySelector('.night-empty').hidden = !!queue.querySelector('article');
    review.closest('section').hidden = !review.firstChild;
    if (focused && document.activeElement === document.body) {
      const replacement = reports.querySelector(`[data-night-id="${CSS.escape(focused)}"] button`);
      (replacement || reports.querySelector('button') || reports.parentNode.querySelector('textarea'))?.focus();
    }
  }

  const reviewKinds = {code:'Implementation',review:'Review',research:'Research',writing:'Writing'};
  function suggestions(choices) {
    const kinds = Object.entries(reviewKinds);
    const display = kinds.map(([key,label])=>{
      const candidates = choices.flatMap(choice=>(choice.recommendations || []).filter(n=>n.kind===key).map(n=>({...n,choice})))
        .sort((a,b)=>a.rank-b.rank);
      if (!candidates.length) return '';
      return `<section><h3>${label}</h3><ul>${candidates.map(({choice,accepted,reviewed})=>
        `<li><ui-button><button type="button" class="btn" data-night-assignee="${esc(choice.agent)}" aria-label="Choose ${esc(choice.label)} for ${label.toLowerCase()}">Choose ${esc(choice.label)}</button></ui-button>
          <span>${accepted} of ${reviewed} accepted · ${esc(choice.tool)}${choice.model ? ' / '+esc(choice.model) : ' / default model'}</span></li>`).join('')}</ul></section>`;
    }).join('');
    return display || '<p>No available agent has enough eligible reviews to suggest an assignment.</p>';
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
      <ui-collapsible class="night-suggestions">
        <ui-collapsible-trigger><button type="button" class="btn btn-ghost">Choose using review history ${H.icon('chevron-down','s12')}</button></ui-collapsible-trigger>
        <ui-collapsible-panel hidden><p>Suggestions use at least five independent reviews for the same work type, tool and model setting.</p><div data-night-suggestions></div></ui-collapsible-panel>
      </ui-collapsible>
      <label hidden>Project folder on the Mac<input class="input" name="folder" placeholder="/Users/…"></label>
      <div>${h.button('Schedule task', {variant:'primary', attrs:'data-schedule-task disabled'})}</div>
    </form>`;
  }

  H.addViews('briefing', { overnight: {
    live: true,
    renderOnData: false,
    render() {
      return h.pageHead('Overnight', 'Schedule work for an agent or team. Approvals still wait for you.', '<a class="btn" href="#/briefing/jobs">All jobs</a>') +
        '<div class="u-col night-work"><div data-planner></div><p aria-live="polite" data-night-status></p><div data-reports></div></div>';
    },
    mount(el) {
      const planner = el.querySelector('[data-planner]'), reports = el.querySelector('[data-reports]'), status = el.querySelector('[data-night-status]');
      if (!H.live) { status.textContent = 'Connect to the brain to schedule tasks.'; return; }
      let version = 0, displayed = new Set(), recommendations = '';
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
            displayed = new Set(choices.map(c=>c.agent).filter(Boolean));
            const select = editor.querySelector('ui-select'), folder = editor.elements.folder, button = editor.querySelector('[data-schedule-task]');
            const showFolder = value => { folder.required = String(value).startsWith('team:'); folder.parentElement.hidden = !folder.required; };
            customElements.whenDefined('ui-select').then(() => {
              if (!editor.isConnected) return;
              showFolder(select.value);
              button.disabled = false;
            });
            select.addEventListener('valuechange', e => showFolder(e.detail.value));
            editor.addEventListener('click', event=>{
              const choice = event.target.closest('[data-night-assignee]');
              if (!choice || !select.api) return;
              select.api.setValue(choice.dataset.nightAssignee,{source:'user'});
              select.querySelector('ui-select-trigger button')?.focus({preventScroll:true});
            });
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
        const panel = planner.querySelector('[data-night-suggestions]');
        const next = panel && suggestions(choices.filter(c=>displayed.has(c.agent)));
        if (next && next!==recommendations && !panel.contains(document.activeElement)) {
          panel.innerHTML = next;
          recommendations = next;
        }
        history(reports, items);
      }
      reports.onclick = async e => {
        const button = e.target.closest('[data-night]');
        if (!button || button.hasAttribute('aria-disabled')) return;
        const article = button.closest('article'), act = button.dataset.night;
        const url = '/api/overnight/' + article.dataset.nightId + '/' + act;
        button.setAttribute('aria-disabled','true');
        try {
          if (act === 'patch') {
            const message = article.querySelector('.night-patch [role="status"]');
            message.textContent = 'Loading patch…';
            try {
              const {patch} = await H.call('GET',url);
              const pre = document.createElement('pre');
              pre.tabIndex = 0;
              pre.setAttribute('aria-label','Patch');
              pre.textContent = patch;
              message.textContent = '';
              button.parentNode.append(pre);
              if (document.activeElement === button) pre.focus();
              button.remove();
            } catch (error) {
              message.textContent = error.message === 'Could not access overnight work'
                ? 'No patch available yet. Try again later or check Jobs for changes.'
                : 'Could not load the patch. ' + error.message;
            }
          } else {
            await H.call('POST',url,{});
            status.textContent = { review:'Marked reviewed.', remove:'Removed from history.', cancel:'Task cancelled.' }[act];
            await refresh();
          }
        } catch (error) { fail(error); } finally { button.removeAttribute('aria-disabled'); }
      };
      refresh().catch(fail);
      const timer = setInterval(() => refresh().catch(fail), 15000);
      return () => { version++; clearInterval(timer); };
    }
  } });
})();
