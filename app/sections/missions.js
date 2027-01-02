(function () {
  const H = window.Helios, h = H.h, esc = h.esc;
  const url = '#/command/missions';
  const api = '/api/missions';
  const titles = { active:'Active', paused:'Paused', cancelled:'Cancelled', archived:'Archived', completed:'Completed',
    todo:'To do', doing:'In progress', waiting:'Waiting', blocked:'Blocked', done:'Done' };
  const priorities = [['high','High'],['normal','Normal'],['low','Low']];
  const types = [['project','Project'],['agent','Agent'],['chat','Conversation'],['session','Project session'],['note','Vault note'],['file','File']];
  const views = [['list','List'],['board','Kanban'],['timeline','Timeline'],['dependencies','Dependencies']];
  const states = [['todo',titles.todo],['doing',titles.doing],['blocked',titles.blocked],['done',titles.done]];
  const dateFormat = new Intl.DateTimeFormat(undefined, { month:'short', day:'numeric', year:'numeric' });
  const date = d => d ? '<time datetime="' + esc(d) + '">' + dateFormat.format(new Date(d.length === 10 ? d + 'T12:00:00' : d)) + '</time>' : 'No due date';
  const path = id => url + '?mission=' + encodeURIComponent(id);
  const badge = (label, state) => `<span class="ms-state" data-state="${esc(state)}">${esc(label)}</span>`;
  const button = (label, action, id, variant='ghost', icon, name) => '<ui-button>' + h.button(label, { variant, icon,
    attrs:`data-ms-act="${action}"${id ? ' data-ms-id="' + esc(id) + '"' : ''}${name ? ' aria-label="' + esc(name) + '"' : ''}` }) + '</ui-button>';
  const paragraph = (text, cls='') => text ? `<p class="ms-text ${cls}">${esc(text)}</p>` : '';
  const taskLink = task => task ? `<b>${esc(task.title)}</b>` : 'Unknown task';
  const titleOf = (m,id) => m.tasks.find(t => t.id === id);

  function field(label,name,value='',{ type='text',max,required=false,placeholder='' }={}) {
    const attrs = `id="ms-${name}" name="${name}" class="input" ${max ? 'maxlength="' + max + '"' : ''}${type==='number' ? ' step="any"' : ''}${required ? ' required' : ''}${placeholder ? ' placeholder="' + esc(placeholder) + '"' : ''}`;
    const control = type === 'textarea' ? `<ui-textarea><textarea ${attrs} rows="3">${esc(value)}</textarea></ui-textarea>`
      : `<ui-input><input type="${type}" ${attrs} value="${esc(value)}"></ui-input>`;
    return `<ui-field class="ms-field"><ui-field-label for="ms-${name}">${label}</ui-field-label>${control}</ui-field>`;
  }

  const select = (label,name,choices,value) => `<ui-select class="ms-field" name="${name}" default-value="${esc(value)}">
    <ui-select-label>${label}</ui-select-label><ui-select-trigger><button type="button" class="input">
    <ui-select-value></ui-select-value>${h.icon('chevron-down','s12')}</button></ui-select-trigger>
    <ui-select-content class="ms-select" hidden>${choices.map(([id,label])=>`<ui-select-item value="${esc(id)}">${esc(label)}</ui-select-item>`).join('')}</ui-select-content></ui-select>`;

  const checkbox = (label, name, value, checked) => `<label class="ms-check"><ui-checkbox name="${name}" value="${esc(value)}"${checked ? ' default-checked' : ''}>
    <ui-checkbox-indicator aria-hidden="true">${h.icon('check','s12')}</ui-checkbox-indicator></ui-checkbox>${esc(label)}</label>`;
  const value = (form,name) => form.querySelector(`[name="${name}"]`).value;
  const fields = (form,...names) => Object.fromEntries(names.map(name=>[name,value(form,name)]));
  const assignmentRunning = a => ['queued','starting','running'].includes(a.state);

  function list(missions, selected, archived) {
    const matching = missions.filter(m => (m.status === 'archived') === archived);
    return `<aside class="ms-index" aria-label="Mission index"><div class="ms-head"><h2>${archived?'Archived':'Missions'}</h2>
      ${button(archived?'Show missions':'Show archive','archive-filter')}</div>
      ${matching.length ? `<ul>${matching.map(m => {
        const ground = m.summary.blocked ? 'Blocked' : m.summary.stalled ? 'Stalled' : titles[m.status];
        return `<li><a class="ms-index-row" href="${path(m.id)}"${m.id===selected?' aria-current="page"':''}>
          <strong>${esc(m.title)}</strong><span>${esc(ground)}</span></a></li>`;
      }).join('')}</ul>`:paragraph(archived?'No archived missions.':'Create a mission to plan and track a goal.','ms-muted')}</aside>`;
  }

  function taskRow(m, t, compact=false) {
    const ready = !m.blockedBy.length && !t.group && ['todo','doing'].includes(t.state) && !t.assignments.some(assignmentRunning);
    const editable = m.status === 'active';
    const taskTitle = (t.kind === 'milestone' ? h.icon('flag','s14') : '') + esc(t.title);
    const runs = t.assignments.map(a => `<details class="ms-run"><summary>${esc(a.agent)}: ${esc(titles[a.state] || a.state)}</summary>
      <p>Scheduled ${date(a.at)}</p>${paragraph(a.detail)}${paragraph(a.result)}${a.session ? `<a href="#/chats/${encodeURIComponent(a.session)}">Open project session</a>` : '<a href="#/briefing/overnight">Open Overnight</a>'}</details>`).join('');
    return `<li class="ms-task" data-task="${esc(t.id)}" data-depth="${Math.min(t.depth,4)}">
      <div class="ms-head"><h3>${taskTitle}</h3>${badge(titles[t.state],t.state)}</div>
      ${t.due ? `<div class="ms-meta">Due ${date(t.due)}</div>` : ''}
      ${compact ? '' : paragraph(t.description)}
      ${t.waitingFor.length ? `<div class="ms-meta">Waiting for ${t.waitingFor.map(id=>taskLink(titleOf(m,id))).join(', ')}</div>` : ''}
      ${paragraph(t.reason)}${t.evidence ? `<div class="ms-evidence"><strong>Evidence</strong>${paragraph(t.evidence)}</div>` : ''}
      ${runs}
      ${editable ? `<div class="ms-actions">${button('Edit','edit-task',t.id,'ghost',null,'Edit '+t.title)}
        ${!m.blockedBy.length && !t.group && t.state !== 'waiting' ? button('Update status','move',t.id,'ghost',null,'Update status for '+t.title) : ''}
        ${ready ? button('Assign','assign',t.id,'ghost',null,'Assign '+t.title) : ''}</div>` : ''}</li>`;
  }
  const taskList = (m,items,compact) => `<ul class="ms-tasks">${items.map(t=>taskRow(m,t,compact)).join('')}</ul>`;

  function workView(m,view) {
    if (view==='list') {
      const children=Map.groupBy(m.tasks,t=>t.parent);
      const ordered = (parent='') => (children.get(parent)||[]).flatMap(t=>[t,...ordered(t.id)]);
      return taskList(m,ordered());
    }
    if (view==='board') {
      const lanes = [['todo','To do'],['doing','In progress'],['blocked','Blocked or waiting'],['done','Done']];
      return `<div class="ms-board">${lanes.map(([state,label])=>{
        const items=m.tasks.filter(t=>!t.group&&(t.state===state||state==='blocked'&&t.state==='waiting'));
        return `<section><h3>${label} <span class="num">${items.length}</span></h3>${items.length ? taskList(m,items,true):paragraph('No tasks','ms-muted')}</section>`;
      }).join('')}</div>`;
    }
    if (view==='timeline') {
      const groups = Map.groupBy(m.tasks.slice().sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')),t=>t.due);
      return `<ol class="ms-timeline">${[...groups].map(([day,items])=>`<li><h3>${date(day)}</h3><ul>
        ${items.map(t=>`<li><strong>${esc(t.title)}</strong>${badge(titles[t.state],t.state)}</li>`).join('')}</ul></li>`).join('')}</ol>`;
    }
    if (!m.tasks.some(t=>t.parent||t.depends.length)) return paragraph('Add a prerequisite to see it here.','ms-muted');
    const edge = (label,ids) => ids.length ? `<p>${label} ${ids.map(id=>taskLink(titleOf(m,id))).join(', ')}</p>` : '';
    return `<ul class="ms-dependencies">${m.tasks.map(t=>{
      const blocks = m.tasks.filter(item=>item.depends.includes(t.id)).map(item=>item.id);
      return t.parent||t.depends.length||blocks.length ? `<li><div class="ms-head"><h3>${esc(t.title)}</h3>${badge(titles[t.state],t.state)}</div>
        ${edge('Milestone',t.parent?[t.parent]:[])}${edge('Depends on',t.depends)}${edge('Required by',blocks)}</li>` : '';
    }).join('')}</ul>`;
  }

  function tabs(m, selected) {
    if (!m.tasks.length) return paragraph('Add a task or milestone to get started.','ms-muted');
    return `<ui-tabs default-value="${esc(selected)}"><ui-tabs-list class="ms-tab-list" aria-label="Mission work views">${views.map(([id,label])=>
      `<ui-tabs-tab value="${id}"><button type="button">${label}</button></ui-tabs-tab>`).join('')}</ui-tabs-list>${views.map(([id])=>
      `<ui-tabs-panel value="${id}">${id===selected?workView(m,id):''}</ui-tabs-panel>`).join('')}</ui-tabs>`;
  }

  function linkDisplay(link) {
    const route = { project:'#/projects/', agent:'#/agents/control?agent=', chat:'#/chats/', session:'#/chats/' }[link.type];
    if (route) return `<a href="${route + encodeURIComponent(link.ref)}">${esc(link.ref)}</a>`;
    const note = link.type === 'note' && H.data?.list('notes').find(n=>n.provenance?.ref===link.ref && n.folder);
    return note ? `<a href="#/${note.folder.split('/').map(encodeURIComponent).join('/')}">${esc(link.ref)}</a>` : esc(link.ref);
  }

  function context(m) {
    const superseded = new Set(m.decisions.map(d=>d.supersedes));
    return `<section class="ms-section"><div class="ms-head"><h2>Linked context</h2>${button('Add link','link',null,'ghost','plus')}</div>
      ${m.links.length ? `<ul class="ms-links">${m.links.map((l,i)=>`<li><span class="ms-muted">${types.find(([type])=>type===l.type)[1]}</span>
      <div>${linkDisplay(l)}</div>${button('Remove','unlink',i+1,'ghost',null,'Remove '+l.ref)}</li>`).join('')}</ul>` : paragraph('Connect this mission to the work it belongs to.','ms-muted')}</section>
      <section class="ms-section"><div class="ms-head"><h2>Decisions</h2>${button('Record decision','decision',null,'ghost','plus')}</div>
      ${m.decisions.length ? `<ul class="ms-records">${m.decisions.slice().reverse().map(d=>`<li><div class="ms-head">
        <strong>${esc(d.text)}</strong>${superseded.has(d.id) ? badge('Superseded','paused') : button('Revise','decision',d.id,'ghost',null,'Revise '+d.text)}</div>
        <div class="ms-meta">${date(d.at)}</div>${paragraph(d.reason)}${d.supersedes ? paragraph('Revises '+m.decisions.find(previous=>previous.id===d.supersedes)?.text,'ms-muted') : ''}</li>`).join('')}</ul>` : paragraph('Keep the reason behind a decision with the mission.','ms-muted')}</section>`;
  }

  function review(m) {
    const activity = m.history.slice().reverse();
    return `<section class="ms-section"><h2>Mission review</h2><div class="ms-reviews">
      ${[['Today',m.review.day],['Last seven days',m.review.week]].map(([label,row])=>`<section><h3>${label}</h3>
        <dl>${[['Completed',row.completed],['Decisions',row.decisions],['Changes',row.changes]].map(([title,count])=>
          `<div><dt>${title}</dt><dd class="num">${count}</dd></div>`).join('')}</dl></section>`).join('')}</div>
      <details><summary>Activity history</summary><ol class="ms-records">${activity.map(a=>
        `<li><strong>${esc(a.text)}</strong><div class="ms-meta">${date(a.at)}</div></li>`).join('')}</ol></details></section>`;
  }

  function detail(m, selected) {
    const active = m.status === 'active', summary = m.summary;
    const canComplete = active && !m.blockedBy.length && summary.done === summary.total;
    const unmet = m.replan.length && m.deadline && m.replan.some(change=>change.due>m.deadline);
    return `<article class="ms-detail"><header class="ms-hero"><a class="ms-back" href="${url}">${h.icon('chevron-left','s14')} All missions</a>
      <div class="ms-hero-label">${badge(titles[m.status],m.status)}<span>${priorities.find(([id])=>id===m.priority)[1]} priority</span></div>
      <h2 data-ms-title tabindex="-1">${esc(m.title)}</h2>${m.objective===m.title ? '' : paragraph(m.objective)}
      ${m.deadline ? `<p class="ms-meta">Mission deadline ${date(m.deadline)}</p>` : ''}
      ${m.origin ? `<p><a href="#/comms/${encodeURIComponent(m.origin.channel)}${m.origin.thread?'?m='+encodeURIComponent(m.origin.thread):''}">Open originating conversation</a></p>` : ''}
      <div class="ms-actions">${button('Edit details','edit')}${button('Change status','status')}${canComplete?button('Complete mission','complete'):''}</div>
      </header><section class="ms-summary" aria-label="Mission progress">
      <div class="ms-head"><strong><span class="num">${summary.done} / ${summary.total}</span> complete</strong>
        ${summary.blocked ? badge('Blocked','blocked') : summary.stalled ? badge('Stalled','blocked') : ''}</div>
      ${summary.total ? `<progress aria-label="Completed mission work" value="${summary.done}" max="${summary.total}"></progress>` : ''}
      ${summary.next ? `<p><strong>Next</strong> ${esc(summary.next)}</p>` : ''}
      ${active && m.blockedBy.length ? `<p class="ms-muted">Waiting for ${m.blockedBy.map(dep=>dep.status==='unavailable'?esc(dep.title):
        `<a href="${path(dep.id)}">${esc(dep.title)}</a>`).join(', ')}.</p>` : paragraph(summary.reason,summary.stalled||summary.blocked?'ms-warning':'ms-muted')}
      ${m.replan.length ? `<div class="ms-head"><p>New dates available for <span class="num">${m.replan.length}</span> items.${unmet ? ' Some run past the mission deadline.' : ''}</p>
         ${button('Review new dates','replan')}</div>` : ''}</section>
      ${m.description || m.criteria || m.completionEvidence ? `<section class="ms-section"><h2>Mission brief</h2>${paragraph(m.description)}
      ${m.criteria ? `<h3>Success criteria</h3>${paragraph(m.criteria)}` : ''}
      ${m.completionEvidence ? `<h3>Completion evidence</h3>${paragraph(m.completionEvidence)}` : ''}</section>` : ''}
      <section class="ms-section"><div class="ms-head"><h2>Execution budget</h2>${button('Edit budget','budget')}</div>
      <p>${m.tasks.reduce((n,t)=>n+t.assignments.length,0)} assignments${m.budget?.maxRuns ? ' of '+m.budget.maxRuns+' allowed' : ' · no run limit'}</p>
      <p>${m.budget?.deadlineAt ? 'Stop after '+esc(new Date(m.budget.deadlineAt).toLocaleString()) : 'No stop time set'}</p>
      <p>${m.budget?.maxCostUsd!==undefined ? 'Cost ceiling $'+esc(String(m.budget.maxCostUsd))+' · assignments unavailable: provider cost cannot be capped' : 'Provider cost unknown'}</p></section>
      <section class="ms-section"><div class="ms-head"><h2>Work plan</h2>${active ? button('Add work','add-task',null,'ghost','plus') : ''}</div>${tabs(m,selected)}</section>
      ${context(m)}${review(m)}</article>`;
  }

  function missionForm(m,all) {
    const others = all.filter(entry=>entry.id!==m?.id);
    return field(m?'Title':'Goal','title',m?.title,{ max:m?240:4000,required:true,placeholder:m?'':'Help me launch this project over the next three weeks' }) +
      (m ? field('Objective','objective',m.objective,{type:'textarea',max:4000}) :
        checkbox('Draft milestones and tasks from my goal','plan','yes',true)) +
      field('Description','description',m?.description,{type:'textarea',max:32000}) + field('Success criteria','criteria',m?.criteria,{type:'textarea',max:8000}) +
      `<div class="ms-fields-pair">${select('Priority','priority',priorities,m?.priority||'normal')}${field('Deadline','deadline',m?.deadline,{type:'date'})}</div>` +
      (others.length ? `<fieldset><legend>Prerequisite missions</legend><div class="ms-prereqs">${others.map(entry=>
        checkbox(entry.title,'prerequisites',entry.id,m?.prerequisites.includes(entry.id))).join('')}</div></fieldset>` : '');
  }

  function taskForm(m,t) {
    const others = m.tasks.filter(item=>item.id!==t?.id);
    return field('Work title','title',t?.title,{required:true,max:240}) +
      field('Task details','description',t?.description,{type:'textarea',max:4000}) +
      `<div class="ms-fields-pair">${select('Type','kind',[['task','Task'],['milestone','Milestone']],t?.kind||'task')}
      ${field('Due date','due',t?.due,{type:'date'})}</div>` +
      select('Parent milestone','parent',[['root','No parent'],...others.filter(x=>x.kind==='milestone').map(x=>[x.id,x.title])],t?.parent||'root') +
      (others.length ? `<fieldset><legend>Prerequisites</legend><div class="ms-prereqs">
      ${others.map(x=>checkbox(x.title,'depends',x.id,t?.depends.includes(x.id))).join('')}</div></fieldset>` : '');
  }

  function mount(el) {
    if (!H.live) return;
    const root = el.querySelector('[data-ms-root]'), status = el.querySelector('[data-ms-status]');
    const abort = new AbortController();
    const id = H.query.mission, signal = abort.signal;
    let handoff = H.continuity?.takeMission(id);
    let data, loadError, dialog, archived = false, selected = handoff?.missionTab || 'list', saving = false, queued = false, request;
    const mission = () => data?.missions.find(m=>m.id===id);
    function paint() {
      if (signal.aborted) return;
      selected = root.querySelector('ui-tabs')?.value || selected;
      const m = mission();
      const focus = document.activeElement;
      const dataKey = root.contains(focus) ? focus.dataset.msAct : null;
      const focusId = focus?.dataset.msId;
      const focusedTab = root.contains(focus) && focus.closest('ui-tabs-tab')?.getAttribute('value');
      root.innerHTML = data ? `${loadError ? '<p role="alert">'+esc(loadError)+'</p>':''}
        ${data.unreadable ? `<p class="ms-warning" role="alert">${data.unreadable} mission ${data.unreadable===1?'record could':'records could'} not be read.</p>` : ''}
        <div class="ms-layout${m?' has-mission':''}">${list(data.missions,id,archived)}${m ? detail(m,selected) :
          id ? `<div><p>Mission could not be found.</p><a href="${url}">All missions</a></div>` : ''}</div>` :
        loadError ? `<p role="alert">${esc(loadError)}</p>` : h.skeletonRows(3);
      root.querySelector('ui-tabs')?.addEventListener('valuechange',e=>{
        selected = e.detail.value;
        for (const panel of e.currentTarget.querySelectorAll('ui-tabs-panel')) {
          panel.innerHTML = panel.getAttribute('value')===selected ? workView(m,selected) : '';
        }
      });
      if (data && handoff) {
        H.continuity.restorePosition(document.getElementById('main-scroll'),handoff.position);
        handoff = null;
      }
      if (dataKey) {
        const next = [...root.querySelectorAll('[data-ms-act]')].find(b=>b.dataset.msAct===dataKey&&b.dataset.msId===focusId);
        (next || root.querySelector('[data-ms-title]'))?.focus({preventScroll:true});
      } else if (focusedTab) {
        root.querySelector(`ui-tabs-tab[value="${focusedTab}"] button`)?.focus({preventScroll:true});
      }
    }
    async function refresh() {
      if (dialog || saving) { queued = true; return; }
      if (request || signal.aborted) return;
      request = H.call('GET',api,undefined,undefined,signal);
      try {
        data = await request;
        if (mission()?.status==='archived') archived=true;
        loadError = '';
      } catch (e) { loadError = e.message; }
      finally { request = null; }
      if (dialog) queued = true;
      else paint();
    }
    function showForm({ title, description, body='', submit, payload, confirm }) {
      if (dialog || signal.aborted) return;
      const back = document.activeElement, target = mission();
      const modal = dialog = document.createElement('ui-dialog');
      modal.className = 'view-missions-dialog';
      modal.innerHTML = `<ui-dialog-backdrop hidden></ui-dialog-backdrop><ui-dialog-content hidden class="ms-dialog">
        <ui-dialog-title as-child><h2>${esc(title)}</h2></ui-dialog-title>
        ${description ? `<ui-dialog-description>${esc(description)}</ui-dialog-description>` : ''}
        <form><div class="ms-fields">${body}</div><p role="alert" class="ms-warning" hidden></p><div class="ms-actions">
          <ui-dialog-close><button class="btn btn-ghost" type="button">Cancel</button></ui-dialog-close>
          <ui-button><button class="btn btn-primary" type="submit"${confirm ? ' data-agent-confirm="'+esc(confirm)+'"':''}>${esc(submit)}</button></ui-button>
        </div></form></ui-dialog-content>`;
      document.body.append(modal);
      const form = modal.querySelector('form'), fail = form.querySelector('[role="alert"]'), send = form.querySelector('[type="submit"]');
      const close = form.querySelector('ui-dialog-close button');
      let changed, created = false;
      modal.addEventListener('openchange',event=>{ if (!event.detail.value && saving) event.preventDefault(); });
      modal.addEventListener('openchangecomplete',event=>{
        if (event.detail.value) return;
        dialog = null;
        modal.remove();
        if (back?.isConnected) back.focus({preventScroll:true});
        if (created) { location.hash = path(changed.id); return; }
        if (changed) {
          data.missions = data.missions.map(m=>m.id===changed.id?changed:m);
          if (changed.status==='archived') archived=true;
          status.textContent = 'Mission updated.';
        }
        paint();
        if (queued || changed) { queued = false; refresh(); }
      });
      form.addEventListener('input',()=>{ fail.hidden=true; });
      form.addEventListener('submit',async e=>{
        e.preventDefault();
        if (saving) return;
        fail.hidden = true;
        saving = send.disabled = close.disabled = true;
        send.textContent = 'Saving…';
        let ok = false;
        try {
          const input = payload(form);
          const creating = input.action==='create';
          const response = await H.call('POST',api,creating?input:{id:target.id,revision:target.revision,...input},undefined,signal);
          changed = response.mission;
          created = creating;
          ok = true;
        } catch (e) {
          if (!signal.aborted) { fail.textContent = e.message; fail.hidden = false; queued = true; }
        } finally {
          saving = send.disabled = close.disabled = false;
          send.textContent = submit;
        }
        if (ok && !signal.aborted) modal.open = false;
      });
      customElements.whenDefined('ui-dialog-content').then(()=>{ if (dialog===modal && !signal.aborted) modal.open = true; });
    }

    function openAction(action, ref, owner) {
      if (action==='refresh') { refresh(); return; }
      if (action==='archive-filter') { archived = !archived; paint(); return; }
      const m = mission(), t = m && titleOf(m,ref);
      if (action==='create' || action==='edit') {
        const create=action==='create';
        const all = data?.missions||[];
        showForm({ title:create?'New mission':'Edit mission', body:missionForm(create?null:m,all), submit:create?'Create mission':'Save details',
          payload:form=>{
            const prereqs=[...form.querySelectorAll('[name="prerequisites"]')].filter(el=>el.checked).map(el=>el.value);
            const initial=m?.prerequisites.filter(id=>all.some(entry=>entry.id===id))||[];
            return { action, ...fields(form,'title','description','criteria','priority','deadline'),
              ...(create?{ plan:form.querySelector('[name="plan"]').checked }:{objective:value(form,'objective')}),
              ...(prereqs.length===initial.length&&prereqs.every(id=>initial.includes(id))?{}:{prerequisites:prereqs}) };
          } });
      } else if (action==='budget') {
        const b=m.budget||{}, local=b.deadlineAt ? new Date(new Date(b.deadlineAt).getTime()-new Date(b.deadlineAt).getTimezoneOffset()*60000).toISOString().slice(0,16) : '';
        showForm({ title:'Execution budget', description:'Leave a field blank for no limit. Cost-limited assignments cannot run until a provider supports a hard cap.',
          body:field('Maximum assignments','maxRuns',b.maxRuns??'',{type:'number'}) + field('Stop after','deadlineAt',local,{type:'datetime-local'}) + field('Cost ceiling (USD)','maxCostUsd',b.maxCostUsd??'',{type:'number'}),
          submit:'Save budget', payload:form=>({action:'edit',budget:{
            ...(value(form,'maxRuns') ? {maxRuns:Number(value(form,'maxRuns'))} : {}),
            ...(value(form,'deadlineAt') ? {deadlineAt:new Date(value(form,'deadlineAt')).toISOString()} : {}),
            ...(value(form,'maxCostUsd') ? {maxCostUsd:Number(value(form,'maxCostUsd'))} : {}) }}) });
      } else if (action==='add-task' || action==='edit-task') {
        showForm({ title:t?'Edit work':'Add work', body:taskForm(m,t), submit:t?'Save work':'Add to mission',
          payload:form=>({ action:'task', task:t?.id,...fields(form,'title','description','kind','due'),
            parent:value(form,'parent')==='root'?'':value(form,'parent'),
            depends:[...form.querySelectorAll('[name="depends"]')].filter(el=>el.checked).map(el=>el.value) }) });
      } else if (action==='status') {
        const choices = [['active','Active'],['paused','Paused'],['cancelled','Cancelled'],['archived','Archived']];
        showForm({ title:'Change mission status', body:select('Mission status','status',choices,m.status==='completed'?'archived':m.status),
          submit:'Save status', payload:form=>({action,status:value(form,'status')}) });
      } else if (action==='complete') {
        showForm({ title:'Complete mission', description:'Record how the result meets the mission’s success criteria.',
          body:field('Mission evidence','evidence','',{type:'textarea',max:4000,required:true}), submit:'Mark mission complete',
          payload:form=>({action:'status',status:'completed',evidence:value(form,'evidence')}) });
      } else if (action==='move') {
        showForm({ title:'Update task status', description:'Evidence is required for Done, and a reason is required for Blocked.',
          body:select('Task status','state',states,t.state) + field('Completion evidence','evidence',t.evidence,{type:'textarea',max:4000}) +
            field('Blocker reason','reason',t.reason,{type:'textarea',max:2000}), submit:'Save task status',
          payload:form=>({action, task:t.id,...fields(form,'state','evidence','reason')}) });
      } else if (action==='replan') {
        showForm({ title:'Review proposed dates', description:'Helios moved overdue dates forward in this proposal. The mission deadline stays the same.',
          body:`<ul class="ms-records">${m.replan.map(x=>`<li><strong>${esc(titleOf(m,x.id).title)}</strong><p>${date(titleOf(m,x.id).due)} to ${date(x.due)}</p></li>`).join('')}</ul>`,
          submit:'Apply dates', payload:()=>({action, changes:m.replan}) });
      } else if (action==='decision') {
        const previous=m.decisions.find(d=>d.id===ref);
        showForm({ title:previous?'Revise decision':'Record decision', description:previous?.text, submit:'Save decision',
          body:field('Decision','text','',{type:'textarea',max:2000,required:true}) +
            field('Reason','reason','',{type:'textarea',max:2000,required:true}),
          payload:form=>({action,...fields(form,'text','reason'),supersedes:previous?.id}) });
      } else if (action==='link') {
        showForm({ title:'Link context', description:'Enter the project or agent ID, saved chat ID, or path to a vault note or file.',
          body:select('Link type','type',types,'project') + field('Reference','ref','',{max:1000,required:true}), submit:'Add context link',
          payload:form=>({action,...fields(form,'type','ref')}) });
      } else if (action==='unlink') {
        const link=m.links[Number(ref)-1];
        showForm({ title:'Remove context link', description:link.ref, submit:'Remove link', payload:()=>({action,...link}) });
      } else if (action==='assign') {
        owner.disabled = true;
        H.call('GET','/api/overnight',undefined,undefined,signal).then(({choices})=>{
          const agents=choices.filter(x=>x.agent).map(x=>[x.agent,x.label]);
          if (!agents.length) { status.textContent = 'No agents are available in Overnight.'; return; }
          showForm({ title:'Schedule agent assignment', description:'The selected agent receives only the brief you enter. Use information safe to share with that agent.',
            body:select('Agent','agent',agents,agents[0][0]) + field('Start time','start','',{type:'datetime-local',required:true}) +
              field('Agent brief','brief','',{type:'textarea',max:4000,required:true}),
            submit:'Confirm and schedule', confirm:'Schedule the agent using the brief entered here.',
            payload:form=>({action, task:t.id, ...fields(form,'agent','brief'), at:new Date(value(form,'start')).toISOString(), confirm:true}) });
        }).catch(e=>{ if (!signal.aborted) status.textContent=e.message; }).finally(()=>{ owner.disabled=false; });
      }
    }

    el.addEventListener('click',e=>{
      const control=e.target.closest('[data-ms-act]');
      if (control) openAction(control.dataset.msAct,control.dataset.msId,control);
    });
    const off = H.on('source',({type})=>{ if (['overnight','reconnect'].includes(type)) refresh(); });
    const visible = () => { if (document.visibilityState==='visible') refresh(); };
    document.addEventListener('visibilitychange',visible,{signal});
    refresh();
    return () => { abort.abort(); off?.(); dialog?.remove(); };
  }

  H.addViews('command',{ missions:{ live:true, render() {
    const actions = H.live ? button('Refresh','refresh',null,'quiet','refresh') + button('New mission','create',null,'primary','plus') : '';
    return h.pageHead('Mission control','Plan long-term work and track its results.',actions) +
      (H.live ? '<p class="ms-status" data-ms-status role="status"></p><div data-ms-root aria-label="Missions"></div>' :
        paragraph('Connect to the brain to open your missions.','ms-muted'));
  },mount } });
})();
