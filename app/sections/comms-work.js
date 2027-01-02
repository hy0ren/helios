(function () {
  const H = window.Helios, esc = H.h.esc, api = '/api/missions';
  const button = (name, action) => `<button type="button" class="btn ghost" data-work="${action}">${name}</button>`;
  const active = a => ['queued','starting','running'].includes(a.state);
  function card(m) {
    const next = m.tasks.find(t => !t.group && ['todo','doing'].includes(t.state) && !t.assignments.some(active));
    const runs = m.tasks.flatMap(t => t.assignments.map(a => `<details><summary>${esc(a.agent)} · ${esc(a.state)}</summary>
      <p>${esc(t.title)}</p><p>${esc(a.detail || a.result || a.at)}</p>
      ${a.session ? `<a href="#/chats/${encodeURIComponent(a.session)}">Review project turn</a>` : active(a) ? button('Cancel assignment','stop-' + esc(a.id)) : ''}</details>`)).join('');
    const sessions = (m.links || []).filter(l=>l.type==='session').map(l=>
      `<div data-session="${esc(l.ref)}"><a href="#/chats/${encodeURIComponent(l.ref)}">Open project session</a><p></p>
      ${button('Find files','files')}
      ${m.status==='active' && next && !m.blockedBy.length ? button('Send project brief','project') : ''}</div>`).join('');
    return `<article data-mission="${esc(m.id)}">
      <a href="#/command/missions?mission=${encodeURIComponent(m.id)}">${esc(m.title)}</a>
      <p>${esc(m.status)} · ${m.summary.done} of ${m.summary.total} complete</p>
      <p>${esc(m.summary.reason || m.summary.next)}</p>
      <details><summary>Tasks and evidence</summary><ol>${m.tasks.map(t=>`<li>${esc(t.title)} (${esc(t.state)})${t.evidence?`<p>${esc(t.evidence)}</p>`:''}</li>`).join('')}</ol></details>${runs}${sessions}
      ${m.status === 'active' ? button('Link project session','session') : ''}
      ${m.status === 'active' ? button('Pause','paused') : m.status === 'paused' ? button('Resume','active') : ''}
      ${m.status === 'active' && next && !m.blockedBy.length ? button('Assign next task','assign') + button('Record evidence','evidence') : ''}
      </article>`;
  }
  function mount(root, {channel, thread, project}) {
    const controller = new AbortController(), {signal} = controller;
    const call = (method, path, body) => H.call(method,path,body,undefined,signal);
    root.innerHTML = `<p>These plans stay in Helios. Only a separately confirmed assignment sends a brief to an agent.</p>
      ${button('Start a Helios mission','create')}<div role="status"></div><div data-editor></div><div data-linked></div>
      <a href="#/command/missions">All missions</a>`;
    if (channel === 'dm-helios') {
      const reminders = document.createElement('div');
      root.append(reminders);
      H.commsFollowUps(reminders, thread || undefined, signal);
    }
    const editor = root.querySelector('[data-editor]'), list = root.querySelector('[data-linked]'), status = root.querySelector('[role=status]');
    let missions = [], busy = false, generation = 0, previous = '';
    const error = e => { if (!signal.aborted) status.textContent = e.message || 'Could not load missions.'; };
    async function refresh() {
      const version = ++generation;
      const data = await call('GET',api);
      if (signal.aborted || version !== generation) return;
      missions = data.missions.filter(m => {
        if (m.origin?.channel !== channel || (m.origin.thread || '') !== (thread || '')) return false;
        if (channel !== 'dm-helios') return true;
        const links = (m.links || []).filter(l=>l.type==='project');
        return project ? links.some(l=>l.ref===project) : !links.length;
      });
      const markup = missions.map(card).join('') || '<p>No linked missions yet.</p>';
      if (previous !== markup) {
        list.innerHTML = markup;
        previous = markup;
      }
      for (const row of list.querySelectorAll('[data-session]')) {
        const path = '/api/harness/sessions/' + encodeURIComponent(row.dataset.session);
        Promise.all([call('GET',path),call('GET',path+'/checks')]).then(([session,{checks}])=>{
          if (signal.aborted || generation!==version) return;
          row.querySelector('a').textContent = session.title || 'Open project session';
          const check = checks[0], attempt = check?.attempts.at(-1);
          row.querySelector('p').textContent = [session.backend,session.state,session.pendingPermissionId?'Needs approval':'',
            attempt ? 'Latest check ' + attempt.state : 'No recorded checks', check?.stopReason].filter(Boolean).join(' · ');
        }).catch(()=>{ if (!signal.aborted) row.querySelector('p').textContent='Session status unavailable'; });
      }
    }
    async function save(path, body) {
      if (busy) return;
      busy = true;
      generation++;
      try {
        await call('POST',path,body);
        editor.replaceChildren();
        status.textContent = body.action === 'create' ? 'Plan saved. No agent has started.' : 'Updated.';
        await refresh();
      } finally { busy = false; }
    }
    async function open(action, m, sessionId) {
      const base = m && {id:m.id,revision:m.revision};
      if (action === 'dismiss') { editor.replaceChildren(); root.querySelector('[data-work=create]').focus(); return; }
      if (action === 'paused' || action === 'active') return save(api,{...base,action:'status',status:action});
      if (action.startsWith('stop-')) return save('/api/overnight/' + encodeURIComponent(action.slice(5)) + '/cancel',{});
      const task = m?.tasks.find(t => !t.group && ['todo','doing'].includes(t.state) && !t.assignments.some(active));
      let fields = '', title = 'Review and create plan', agents = [], session;
      const path = '/api/harness/sessions/' + encodeURIComponent(sessionId);
      if (action === 'files' || action === 'project') {
        session = await call('GET',path);
        if (signal.aborted) return;
        const source = `<p>${esc(session.title)} (${esc(session.backend)})</p><p>${esc(session.cwd || '')}</p>`;
        if (action === 'files') {
          title = 'Search filenames';
          fields = source + '<label>File name<input class="input" name="q" required maxlength="200"></label><div data-found></div>';
        } else {
          if (session.state !== 'idle' || session.archived || session.openedBy) throw Error('Choose an idle project session.');
          title = 'Confirm project brief';
          fields = source + `<p>${esc(task.title)}</p><p>Only this new brief goes to the selected project. Its existing context and permissions apply. Review private information before sending.</p>
            <label>Project brief<textarea class="input" rows="4" name="brief" maxlength="4000" required></textarea></label>`;
        }
      }
      else if (action === 'create') {
        fields = '<p>Write your own brief. Review any copied instructions before saving. Only this plan is created.</p>' +
          '<label>Mission brief<textarea name="title" class="input" rows="4" maxlength="4000" required></textarea></label>' +
          '<label>Success criteria<textarea name="criteria" class="input" rows="2" maxlength="2000"></textarea></label>' +
          '<label>Maximum assignments<input class="input" name="limit" type="number" min="1" max="12000" value="3" required></label>';
      } else if (action === 'session') {
        const sessions = await call('GET','/api/harness/sessions');
        agents = sessions.filter(s=>!s.archived && !(m.links || []).some(l=>l.ref===s.id))
          .map(s=>({agent:s.id,label:s.title,tool:s.backend}));
        if (!agents.length) throw Error('Open a project session in Chats first.');
        title = 'Link session';
        fields = `<p>Track a project and its checks here. No messages or files are sent.</p>
          <ui-select default-value="${esc(agents[0].agent)}"><ui-select-label>Project session</ui-select-label>
          <ui-select-trigger><button type="button" class="input"><ui-select-value></ui-select-value></button></ui-select-trigger>
          <ui-select-content hidden>${agents.map(a=>`<ui-select-item value="${esc(a.agent)}">${esc(a.label)} (${esc(a.tool)})</ui-select-item>`).join('')}</ui-select-content></ui-select>`;
      } else if (action === 'assign') {
        agents = (await call('GET','/api/overnight')).choices.filter(c=>c.agent);
        if (!agents.length) throw Error('No available agents. Check Overnight.');
        title = 'Confirm and schedule';
        fields = `<p>${esc(task.title)}</p><p>Only the new brief goes to the selected agent. Leave out private material. Starts in one minute.</p>
          <ui-select default-value="${esc(agents[0].agent)}"><ui-select-label>Executor</ui-select-label>
          <ui-select-trigger><button class="input" type="button"><ui-select-value></ui-select-value></button></ui-select-trigger>
          <ui-select-content hidden>${agents.map(a=>`<ui-select-item value="${esc(a.agent)}">${esc(a.label)} (${esc(a.tool)})</ui-select-item>`).join('')}</ui-select-content></ui-select>
          <label>Agent brief<textarea class="input" name="brief" rows="4" maxlength="4000" required></textarea></label>`;
      } else {
        title = 'Complete task';
        fields = `<p>${esc(task.title)}</p><label>Completion evidence<textarea class="input" name="evidence" rows="4" maxlength="4000" required></textarea></label>`;
      }
      if (signal.aborted) return;
      editor.innerHTML = `<form>${fields}<button class="btn primary" type="submit">${title}</button>${button('Dismiss','dismiss')}</form>`;
      const form = editor.querySelector('form'), select = form.querySelector('ui-select');
      if (select) select.items = agents.map(a=>({label:a.label+' ('+a.tool+')',value:a.agent}));
      form.querySelector('textarea,input,button').focus();
      form.onsubmit = e => {
        e.preventDefault();
        const input = new FormData(form);
        if (action === 'files') {
          const found = form.querySelector('[data-found]');
          found.textContent = 'Searching…';
          call('POST',path+'/files',{kind:'search',q:input.get('q')}).then(result=>{
            found.replaceChildren();
            if (!result.paths.length) found.textContent = 'No matches.';
            for (const name of result.paths.slice(0,40)) {
              const file = document.createElement('button');
              file.type='button'; file.className='btn btn-ghost'; file.textContent=name;
              file.onclick=async()=>{
                try {
                  const data=await call('GET',path+'/files?kind=file&path='+encodeURIComponent(name));
                  const preview=document.createElement('pre');
                  preview.textContent=data.binary?'Binary file':(data.text||'').slice(0,8000)+(data.truncated||data.text?.length>8000?'…':'');
                  found.replaceChildren(name+' · '+(data.revision || 'No revision'),preview);
                } catch(e) { error(e); }
              };
              found.append(file);
            }
            if (result.capped || result.paths.length>40) found.append('Narrow your search to see more.');
          }).catch(error);
          return;
        }
        const body = action === 'create' ? {action,title:input.get('title'),criteria:input.get('criteria'),plan:true,
          origin:{channel,...(thread ? {thread} : {})},project,budget:{maxRuns:Number(input.get('limit'))}} :
          action === 'project' ? {...base,action,task:task.id,session:sessionId,backend:session.backend,updatedAt:session.updatedAt,brief:input.get('brief'),confirm:true} :
          action === 'session' ? {...base,action:'link',type:'session',ref:select.value} :
          action === 'assign' ? {...base,action,task:task.id,agent:select.value,brief:input.get('brief'),at:new Date(Date.now()+60000).toISOString(),confirm:true} :
          {...base,action:'move',task:task.id,state:'done',evidence:input.get('evidence')};
        save(api,body).catch(error);
      };
    }
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-work]');
      if (!b || busy) return;
      const id = b.closest('article')?.dataset.mission;
      open(b.dataset.work,missions.find(m=>m.id===id),b.closest('[data-session]')?.dataset.session).catch(error);
    },{signal});
    refresh().catch(error);
    const timer = setInterval(()=> {
      if (!root.isConnected) return dispose();
      if (!busy && !document.hidden) refresh().catch(error);
    },15000);
    function dispose() { clearInterval(timer); controller.abort(); }
    return dispose;
  }
  H.commsWork = {mount};
})();
