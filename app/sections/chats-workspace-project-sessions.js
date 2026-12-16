/* Project session list, model/effort helpers, project organization, new/clone project dialogs, and chat find. */
(function () {
  'use strict';
  const H = window.Helios, wsp = H?._wsp;
  if (!H || !H.workspace || !wsp) return;
  const {
    esc, BASE, MODES, EFFORT, TOOLS, OWN, own, carryEditsField,
    openBesideProject, folder, organizationChanged, el,
    findPattern, findBar, findHighlights
  } = wsp;

  /* ---------- the session list (the Chats tree's Projects group) ---------- */
  const organizationUrl = '/api/harness/projects/organization';
  const modelOptions = () => H.MODELS.map(([model]) => `<option value="${esc(model)}">${esc(H.modelLabel(model))}</option>`).join('');
  const checkoutField = label => `<label class="field"><span>${label}</span><select class="input" name="checkout"><option value="folder">Use project folder</option><option value="worktree">Create worktree</option></select></label>`;
  const repositoryPaths = value => [...new Set(value.split(/\r?\n/).filter(path=>path.trim()))];
  const validRepositoryPaths = paths => paths.length<=32 && paths.every(path=>path.startsWith('/'));
  const versionField = '<label class="field" hidden><span>Model version</span><input class="input" name="model" maxlength="80" autocomplete="off" spellcheck="false" placeholder="Use global model"></label><datalist></datalist>';
  const effortField = '<label class="field" hidden><span>Reasoning effort</span><select class="input" name="effort"></select></label>';
  let organization = [], organizationVersion = 0, organizationLoaded = false, organizationLoading = false;
  let modelListId = 0;
  function modelVersion(dialog, backend, input = dialog.querySelector('[name="model"]')) {
    const options = input.parentElement.nextElementSibling;
    options.id = 'ws-model-list-'+(++modelListId);
    input.setAttribute('list',options.id);
    let catalog;
    return (value = '') => {
      const kind = backend().toLowerCase();
      input.disabled = kind!=='claude' && kind!=='codex' && kind!=='antigravity';
      input.parentElement.hidden = input.disabled;
      input.value = value;
      options.replaceChildren();
      if (input.disabled) return;
      catalog ??= H.call('GET','/api/agent-models').catch(() => null);
      catalog.then(data => {
        if (dialog.open && backend().toLowerCase()===kind) {
          options.replaceChildren(...(data?.[kind]?.models || []).map(({id,label}) => new Option(label,id)));
        }
      });
    };
  }
  const selectedModel = form => form.elements.model.disabled ? '' : form.elements.model.value.trim();
  const modelCaps = new Map(), noModelCaps = {levels:[]};
  const capsKey = (backend,model) => backend+':'+model;
  function requestModelCaps(backend,model) {
    const key = capsKey(backend,model), found = modelCaps.get(key);
    if (found && (!found.value || found.expires>Date.now())) return found;
    const query = new URLSearchParams({provider:backend.toLowerCase(),model});
    const entry = { pending:H.call('GET','/api/models/capabilities?'+query).then(value => {
      entry.value = value;
      entry.expires = Date.now()+5*60_000;
      return value;
    }, () => {
      if (modelCaps.get(key)===entry) modelCaps.delete(key);
      return noModelCaps;
    }) };
    modelCaps.delete(key);
    modelCaps.set(key,entry);
    if (modelCaps.size>32) modelCaps.delete(modelCaps.keys().next().value);
    return entry;
  }
  function sessionEffort(form) {
    const {backend,effort,model} = form.elements;
    let request = 0;
    function update(wanted = effort.value) {
      const current = ++request, provider = backend.value, version = selectedModel(form);
      function render(capabilities) {
        const view = own(provider) ? {levels:[],shown:''} : H.effortView(provider,EFFORT[wanted] || EFFORT.medium,{capabilities});
        const levels = Object.entries(EFFORT).filter(([,label]) => view.levels.includes(label));
        effort.replaceChildren(...levels.map(([key,label]) => new Option(label,key,label===view.shown,label===view.shown)));
        if (!levels.length && version) effort.add(new Option('',wanted || 'medium',true,true));
        effort.closest('label').hidden = !levels.length;
        effort.disabled = false;
      }
      if (!version || !/^[A-Za-z0-9][\w.:-]{0,79}$/.test(version)) { render(); return; }
      const entry = requestModelCaps(provider,version);
      if (entry.value) { render(entry.value); return; }
      effort.disabled = true;
      effort.replaceChildren(new Option(EFFORT[wanted] || EFFORT.medium,wanted || 'medium',true,true));
      entry.pending.then(caps => {
        if (current===request && form.isConnected && selectedModel(form)===version) render(caps);
      });
    }
    model.addEventListener('change',() => update());
    return update;
  }
  async function updateProjectOrganization(folder, patch) {
    organization = await H.call('POST', organizationUrl, { folder, ...patch });
    organizationVersion++;
    H.emit('project-sessions');
    H.chatsTree();
  }
  async function loadOrganization() {
    const version = organizationVersion;
    const rows = await H.call('GET', organizationUrl);
    if (version === organizationVersion) { organization = rows; H.emit('project-sessions'); }
    organizationLoaded = true;
  }
  function prefixedWorktreeBranch(prefix,name) {
    const suffix = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
    return prefix && suffix ? prefix+suffix.slice(0,120-prefix.length).replace(/-$/,'') : '';
  }
  function bindWorktreeBranch(name,branch) {
    let prefix = '', manual = !!branch.value;
    function suggest() {
      if (manual) return;
      branch.value = prefixedWorktreeBranch(prefix,name.value);
    }
    name.addEventListener('input',suggest);
    branch.addEventListener('input',() => { manual = true; });
    return (next, reset = false) => {
      prefix = next || '';
      if (reset) manual = false;
      suggest();
    };
  }
  function suggestWorktreeBranch(dialog,id) {
    const {name,branch} = dialog.querySelector('form').elements;
    const setPrefix = bindWorktreeBranch(name,branch);
    const session = wsp.list.find(item => item.id===id);
    function apply(source) {
      if (source && dialog.open) setPrefix(organization.find(item => item.folder===(source.projectRoot || source.cwd))?.defaults?.branchPrefix);
    }
    apply(session);
    Promise.all([loadOrganization(),session || H.call('GET',`${BASE}/${id}`)]).then(([,source]) => apply(source)).catch(() => {});
  }
  H.workspace.suggestWorktreeBranch = suggestWorktreeBranch;
  function loadInitialOrganization() {
    if (organizationLoaded || organizationLoading) return;
    organizationLoading = true;
    loadOrganization().then(() => H.chatsTree?.()).catch(() => {}).finally(() => { organizationLoading = false; });
  }
  async function refresh() {
    let next;
    try { next = await H.call('GET', BASE); } catch (e) { return; }
    const previous = new Map(wsp.list.map(session => [session.id,session]));
    wsp.list = next;
    for (const session of wsp.list) notifyTerminalSettlement(session, previous.get(session.id));
    H.addViews('chats', Object.fromEntries(wsp.list.map(s => [s.id, H.workspace.view])));
    H.emit('project-sessions');
    if (H.chatsTree) H.chatsTree();
  }
  H.workspace.projects = () => {
    const rows = new Map(H.data.list('chats').map(chat=>[chat.id,chat]));
    return wsp.list.map(session=>{
      const row = rows.get(session.id);
      return {...session,title:row?.title || session.title,workspaceState:row?.workspaceState,workspaceActivityAt:row?.workspaceActivityAt};
    })
      .sort((a,b)=>String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  };
  H.workspace.projectOrganization = () => organization;
  H.workspace.chatFind = (node, log) => projectFind(node, log, ':scope > :is(.ws-rec,.cx-new) > .entry', 'Find in chat');
  H.workspace.reviewGithubPull = (id, link) => {
    const linked = H.workspace.projects().find(session => !session.archived && session.pullRequests?.some(pr => pr.url === link));
    openBesideProject(linked?.id || id)?.openPullReview(link);
  };
  H.workspace.discussGithubIssue = (id, title, link) => {
    const pane = openBesideProject(id);
    if (pane) pane.appendDraft('Help me understand this GitHub issue.\n\n' + title + '\n' + link);
  };
  function cacheSession(summary) {
    const at = wsp.list.findIndex(item=>item.id===summary.id);
    const previous = wsp.list[at];
    if (at >= 0) wsp.list[at] = summary;
    else wsp.list.push(summary);
    notifyTerminalSettlement(summary, previous);
    H.emit('project-sessions');
    H.chatsTree();
  }
  function notifyTerminalSettlement(session, previous) {
    if (!previous || !!session.settled !== !!previous.settled || session.settlement?.id !== previous.settlement?.id ||
        session.worktreeSetup !== previous.worktreeSetup || session.worktreeSetupAttempt !== previous.worktreeSetupAttempt) {
      window.heliosDesktop?.terminalSessionChanged?.(session.id, session.settled === true, session.worktreeCreatedAt !== undefined);
    }
  }
  H.workspace.openGithubIssueDraft = (session,draft) => {
    cacheSession(session);
    H.addViews('chats',{[session.id]:H.workspace.view});
    openBesideProject(session.id)?.appendDraft(draft);
  };
  H.workspace.setGithubIssueLink = async (id, link, remove) => {
    const summary = await H.call('POST',BASE+'/'+id+'/pull/issue-link',{link,remove});
    const pane = H.workspace.windows().find(w=>w.leaf.kind==='project'&&w.leaf.id===id)?.pane;
    if (pane) pane.applySession(summary);
    else cacheSession(summary);
    return summary;
  };
  function projectSessionDefaults(path) {
    const saved = organization.find(p => p.folder===path)?.defaults;
    H.openDialog({
      title: 'Session defaults', textHtml: `Settings for new sessions in <strong>${esc(path)}</strong>.`, submit: 'Save',
      fields: `<label class="field"><span>Model</span><select class="input" name="backend">${modelOptions()}</select></label>` + versionField + effortField + checkoutField('Default checkout') +
        '<label class="field"><span>Worktree branch prefix</span><input class="input" name="branchPrefix" maxlength="60" placeholder="feature/" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Suggest a branch name from the worktree folder name.</span></label>',
      init(dialog) {
        const form = dialog.querySelector('form'), {backend,checkout,branchPrefix} = form.elements;
        const setModelVersion = modelVersion(dialog,() => backend.value);
        const updateEffort = sessionEffort(form);
        backend.value = saved?.backend || 'Auto';
        checkout.value = saved?.checkout || 'folder';
        branchPrefix.value = saved?.branchPrefix || '';
        setModelVersion(saved?.model);
        updateEffort(saved?.effort || 'medium');
        backend.onchange = () => { setModelVersion(); updateEffort(); };
        if (saved) {
          const reset = el('button','btn btn-ghost','Reset defaults');
          reset.type = 'button';
          reset.onclick = () => {
            backend.value = 'Auto';
            checkout.value = 'folder';
            branchPrefix.value = '';
            setModelVersion();
            updateEffort('medium');
            form.requestSubmit();
          };
          form.querySelector('.dlg-foot').prepend(reset);
        }
      },
      onSubmit(form, dialog) {
        const {backend,effort,checkout,branchPrefix} = form.elements, button = form.querySelector('[type=submit]'), error = form.querySelector('.dlg-error');
        if (button.disabled) return '';
        button.disabled = true;
        const model = selectedModel(form);
        const prefix = branchPrefix.value.trim();
        const defaults = {backend:backend.value, effort:effort.value || 'medium', ...(model ? {model} : {}),
          ...(checkout.value==='worktree' ? {checkout:'worktree'} : {}), ...(prefix ? {branchPrefix:prefix.endsWith('/') ? prefix : prefix+'/'} : {})};
        const standard = defaults.backend==='Auto' && defaults.effort==='medium' && !defaults.checkout && !defaults.branchPrefix;
        updateProjectOrganization(path,{defaults:standard?null:defaults}).then(
          () => dialog.close(), e => { error.textContent = e.message; error.hidden = false; }
        ).finally(() => { button.disabled = false; });
        return '';
      }
    });
  }
  function projectRepositories(path) {
    const browse = window.heliosDesktop?.chooseProjectFolder;
    H.openDialog({
      title: 'Repositories', textHtml: `Additional repositories for new sessions in <strong>${esc(path)}</strong>.`, submit: 'Save',
      fields: '<label class="field"><span>Repository folders</span><textarea class="input" name="repositories" rows="4" maxlength="32768" spellcheck="false" placeholder="One absolute folder path per line"></textarea></label>' +
        (browse ? '<button class="btn sm" type="button" data-browse-repository>Browse for a repository</button>' : '') +
        '<p class="hint">These paths are offered when starting a session and can be changed there.</p>',
      init(dialog) {
        const form = dialog.querySelector('form'), input = form.elements.repositories;
        input.value = (organization.find(item => item.folder===path)?.repositories || []).join('\n');
        const button = dialog.querySelector('[data-browse-repository]');
        if (button) button.onclick = async () => {
          button.disabled = true;
          try {
            const result = await browse();
            if (!dialog.open || dialog.inert) return;
            if (!result?.ok) throw Error(result?.error || 'Could not choose a folder.');
            if (result.path) input.value = [input.value,result.path].filter(Boolean).join('\n');
          } catch (error) {
            if (dialog.open && !dialog.inert) { const target = dialog.querySelector('.dlg-error'); target.textContent = error.message; target.hidden = false; }
          } finally { button.disabled = false; }
        };
      },
      onSubmit(form, dialog) {
        const repositories = repositoryPaths(form.elements.repositories.value);
        if (!validRepositoryPaths(repositories)) return 'Enter up to 32 absolute repository folder paths, one per line.';
        const button = form.querySelector('[type=submit]'), error = form.querySelector('.dlg-error');
        if (button.disabled) return '';
        button.disabled = true;
        updateProjectOrganization(path,{repositories}).then(() => dialog.close(), e => { error.textContent = e.message; error.hidden = false; })
          .finally(() => { button.disabled = false; });
        return '';
      }
    });
  }
  function organizeProjects() {
    H.openDialog({
      title: 'Organize projects', submit: 'Close',
      fields: '<div class="ws-stash-list"></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const target = dialog.querySelector('.ws-stash-list');
        const folders = () => [...new Set([...wsp.list.map(s => s.projectRoot || s.cwd), ...organization.map(p => p.folder)])].sort();
        function render() {
          target.replaceChildren();
          for (const path of folders()) {
            const state = organization.find(p => p.folder === path) || {};
            const row = el('div', 'ws-stash-entry'), actions = el('div', 'ws-stash-actions');
            row.dataset.projectFolder = path;
            row.append(el('p', null, path));
            if (state.archived) row.append(el('span', 'faint', 'Archived'));
            const defaults = el('button','btn sm','Session defaults');
            defaults.type = 'button';
            defaults.onclick = () => projectSessionDefaults(path);
            actions.appendChild(defaults);
            const repositories = el('button','btn sm','Repositories');
            repositories.type = 'button';
            repositories.onclick = () => projectRepositories(path);
            actions.appendChild(repositories);
            function add(label, key) {
              const button = el('button', 'btn sm', label);
              button.type = 'button';
              button.onclick = async () => {
                target.querySelectorAll('button').forEach(b => { b.disabled = true; });
                try {
                  await updateProjectOrganization(path, { [key]: !state[key] });
                } catch (error) { H.toast(error.message); }
                finally { if (dialog.open) render(); }
              };
              actions.appendChild(button);
            }
            if (!state.archived) add(state.pinned ? 'Unpin' : 'Pin', 'pinned');
            add(state.archived ? 'Unarchive' : 'Archive', 'archived');
            row.appendChild(actions);
            target.appendChild(row);
          }
          if (!target.childElementCount) target.appendChild(el('p', 'faint', 'No projects yet'));
        }
        target.appendChild(el('p', 'faint', 'Loading projects…'));
        loadOrganization().then(() => { if (dialog.open) { H.chatsTree(); render(); } }, error => { target.textContent = error.message; });
      },
      onSubmit: () => true
    });
  }
  const firstMessageDrafts = new Map();
  const firstMessageField = '<label class="field"><span>First message draft</span>' +
    '<textarea class="input" name="firstMessage" rows="4" maxlength="200000" placeholder="What should Helios work on in this repository?"></textarea></label>';
  let resumeClone;
  H.workspace.cloneProject = function () {
    if (resumeClone) { resumeClone(); return; }
    const browse = window.heliosDesktop?.chooseProjectFolder;
    let preview, pickedParent;
    H.openDialog({
      title: 'Clone repository', submit: 'Review clone',
      text: 'Clone from GitHub, GitLab.com, or Bitbucket Cloud into an existing folder. Branch and file links clone the repository’s default branch.',
      fields: H.dialogField('Repository', 'repository', 'HTTPS repository URL or GitHub owner/repo') +
        '<div class="ws-project-folder-field"><label class="field"><span>Parent folder</span><input class="input" name="parent" autocomplete="off" spellcheck="false" placeholder="An absolute path"></label>' +
        (browse ? '<button type="button" class="btn" data-browse-clone-folder>Browse folder</button>' : '') +
        '</div><div data-clone-review></div>' + firstMessageField,
      init(dialog) {
        const form = dialog.querySelector('form'), button = dialog.querySelector('[data-browse-clone-folder]');
        form.querySelector('[data-cancel]').insertAdjacentHTML('beforebegin',
          '<ui-button data-clone-stop hidden><button class="btn btn-ghost" type="button">Cancel clone</button></ui-button>');
        if (button) button.onclick = async () => {
          const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
          button.disabled = submit.disabled = true;
          try {
            const result = await browse();
            if (!dialog.open || dialog.inert || !dialog.isConnected) return;
            if (!result?.ok) throw new Error(result?.error || 'Could not choose a folder.');
            if (result.path) { pickedParent = result.path; form.elements.parent.value = result.path; error.hidden = true; form.elements.parent.focus(); }
          } catch (err) {
            if (dialog.open && !dialog.inert && dialog.isConnected) { error.textContent = err.message; error.hidden = false; }
          } finally { button.disabled = submit.disabled = false; }
        };
      },
      onSubmit(form, dialog) {
        const submit = form.querySelector('[type=submit]'), error = dialog.querySelector('.dlg-error');
        const review = form.querySelector('[data-clone-review]');
        const controls = [form.elements.repository, form.elements.parent, form.querySelector('[data-browse-clone-folder]')].filter(Boolean);
        if (submit.disabled) return 'Waiting for confirmation…';
        const entered = form.elements.parent.value;
        const parent = entered===pickedParent ? entered : entered.trim();
        if (!preview && (!form.elements.repository.value.trim() || !parent)) return 'Enter a repository and parent folder.';
        submit.disabled = true;
        controls.forEach(control => control.disabled = true);
        void (async () => {
          let reopen;
          const cancel = form.querySelector('[data-cancel]');
          const stop = form.querySelector('[data-clone-stop]'), stopButton=stop.querySelector('button');
          try {
            if (!preview) {
              preview = await H.call('POST', '/api/harness/projects/preview-clone', {
                repository: form.elements.repository.value.trim(), parent
              });
              if (!dialog.open || dialog.inert) return;
              review.replaceChildren(el('p', null, 'Repository: ' + preview.repository), el('p', null, 'Destination: ' + preview.path));
              const edit = el('button','btn sm','Edit clone details');
              edit.type = 'button';
              edit.onclick = () => {
                if (submit.disabled) return;
                preview = undefined;
                review.replaceChildren();
                controls.forEach(control=>{ control.disabled = false; });
                submit.textContent = 'Review clone';
                form.elements.repository.focus();
              };
              review.append(edit);
              submit.textContent = 'Clone repository';
              error.hidden = true;
              return;
            }
            submit.textContent = 'Cloning…';
            cancel.textContent = 'Hide';
            const resumeAfterClose = () => resumeClone?.();
            reopen = () => {
              if (dialog.isConnected && (dialog.inert || !dialog.open)) {
                dialog.addEventListener('close', resumeAfterClose, {once:true});
                return;
              }
              if (!dialog.open) {
                document.body.append(dialog);
                dialog.showModal();
              }
              form.elements.firstMessage.focus();
            };
            resumeClone = reopen;
            queueMicrotask(() => { if (dialog.open && !dialog.inert) form.elements.firstMessage.focus(); });
            const native=window.heliosDesktop, canCancel=preview.cancellable&&(!native?.cloneProject||native.cancelClone);
            const requestId=canCancel?crypto.randomUUID():undefined;
            const requestCancel=async()=>{
              stopButton.disabled=true;
              try{
                const {requested}=await (native?.cancelClone ? native.cancelClone(requestId) :
                  H.call('POST','/api/harness/projects/cancel-clone',{requestId}));
                if(stopButton.onclick!==requestCancel)return;
                if(requested){submit.textContent='Cancelling…';return;}
                throw Error('The clone is starting or finishing. Try again if it is still running.');
              }catch(err){
                if(stopButton.onclick===requestCancel){error.textContent=err.message;error.hidden=false;stopButton.disabled=false;}
              }
            };
            stopButton.onclick=requestCancel;
            let result;
            if (native?.cloneProject) {
              stop.hidden=!canCancel;
              result=await native.cloneProject({repository:preview.repository,parent:preview.parent,requestId});
            } else {
              const step = await H.auth.stepUp();
              if (!dialog.open || dialog.inert) return;
              stop.hidden=!canCancel;
              result = await H.call('POST', '/api/harness/projects/submit-clone', {
                repository: preview.repository, parent: preview.parent, revision: preview.revision, requestId
              }, {'X-Helios-StepUp': step});
            }
            if (result?.cancelled) {
              submit.textContent='Clone repository';
              error.textContent='Clone cancelled.';
              error.hidden=false;
              if(!dialog.open)H.toast(error.textContent);
              return;
            }
            if (!result?.path) throw Error(result?.error || 'Could not clone the repository');
            const setup = () => {
              if (resumeClone !== setup) return;
              resumeClone = undefined;
              H.workspace.newProject(result.path, undefined, {firstMessage:form.elements.firstMessage.value});
            };
            resumeClone = setup;
            if (!dialog.open || dialog.inert) {
              H.toast('Repository cloned to ' + result.path, {action:{label:'Set up project',run:setup}});
              return;
            }
            dialog.addEventListener('close', setup, {once: true});
            dialog.close();
          } catch (err) {
            preview = undefined;
            review.replaceChildren();
            submit.textContent = 'Review clone';
            error.textContent = err.name === 'NotAllowedError' ? 'Clone cancelled' : err.message;
            error.hidden = false;
            if (!dialog.open) H.toast(error.textContent);
          } finally {
            stop.hidden=true;
            stopButton.disabled=false;
            stopButton.onclick=null;
            if (reopen && resumeClone === reopen) resumeClone = undefined;
            cancel.textContent = 'Cancel';
            submit.disabled = false;
            if (!preview) controls.forEach(control => control.disabled = false);
          }
        })();
        return preview ? 'Cloning repository…' : 'Checking repository…';
      }
    });
  };
  function projectFolderDrop(target, onPicked, ready) {
    const resolveFolder = window.heliosDesktop?.resolveDroppedProjectFolder;
    if (!resolveFolder) return;
    const accepting = event => ready() && event.dataTransfer?.types.includes('Files');
    const clear = () => target.classList.remove('ws-project-drop-active');
    target.addEventListener('dragover', event => {
      if (!accepting(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      target.classList.add('ws-project-drop-active');
    });
    target.addEventListener('dragleave', event => {
      if (!target.contains(event.relatedTarget)) clear();
    });
    target.addEventListener('drop', async event => {
      clear();
      if (!accepting(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const files = event.dataTransfer.files;
      if (files.length!==1) { H.toast('Drop one project folder at a time.'); return; }
      try {
        const result = await resolveFolder(files[0]);
        if (!ready()) return;
        if (!result.ok) throw Error(result.error);
        onPicked(result.path);
      } catch (error) {
        if (ready()) H.toast(error.message);
      }
    });
  }

  H.workspace.pickProject = function () {
    let projects = [];
    H.openDialog({
      title:'Choose project', submit:'Continue',
      fields:'<ui-input><input class="input" type="search" aria-label="Search saved projects" placeholder="Search saved projects…" autocomplete="off"></ui-input>'+
        '<ui-listbox class="ws-fp-list ws-project-picker-list" aria-label="Saved projects"></ui-listbox>'+
        '<p class="faint" role="status">Loading projects…</p><ui-button><button type="button" class="btn sm" data-other-folder>Open another folder…</button></ui-button>',
      init(dialog) {
        const search=dialog.querySelector('input'), list=dialog.querySelector('ui-listbox');
        const status=dialog.querySelector('[role=status]'), submit=dialog.querySelector('[type=submit]');
        const other=dialog.querySelector('[data-other-folder]');
        submit.disabled=true;
        other.onclick = () => {
          dialog.addEventListener('close',()=>H.workspace.newProject(),{once:true});
          dialog.close();
        };
        function render() {
          const query=search.value.trim().toLowerCase();
          const matches=projects.filter(path=>path.toLowerCase().includes(query));
          list.api.clear();
          submit.disabled=true;
          list.replaceChildren(...matches.map(path=>{
            const item=el('ui-listbox-item','ws-fp-row');
            item.setAttribute('value',path);
            item.setAttribute('label',folder(path)+' '+path);
            item.title=path;
            const name=el('span','ws-fp-name',folder(path));
            name.append(el('small',null,path));
            item.append(name);
            return item;
          }));
          status.textContent=matches.length ? '' : projects.length ? 'No matching projects' : 'No saved projects';
        }
        list.addEventListener('valuechange',event=>{ submit.disabled=!event.detail.value; });
        Promise.all([loadOrganization(),customElements.whenDefined('ui-listbox')]).then(()=>{
          if (!dialog.open) return;
          const archived = new Set(organization.filter(row=>row.archived).map(row=>row.folder));
          projects = [...new Set([...organization.filter(row=>row.pinned).map(row=>row.folder),
            ...H.workspace.projects().filter(row=>!row.archived).map(row=>row.projectRoot || row.cwd),
            ...organization.map(row=>row.folder)])].filter(path=>path && !archived.has(path));
          search.addEventListener('input',render);
          render();
        }).catch(()=>{ if (dialog.open) status.textContent='Could not load saved projects'; });
      },
      onSubmit(_form,dialog) {
        const path=dialog.querySelector('ui-listbox').value;
        if (!projects.includes(path)) return 'Choose a project folder.';
        dialog.addEventListener('close',()=>H.workspace.newProject(path),{once:true});
        return true;
      }
    });
  };

  H.workspace.newProject = function (cwd = '', projectRoot, { browse: browseOnOpen = false, firstMessage } = {}) {
    if (browseOnOpen) {
      const button = document.querySelector('dialog[open]:not([inert]) [data-browse-folder]');
      if (button) { button.click(); return; }
    }
    let busy = false, pickedFolder, comparing = false;
    const archived = new Set(organization.filter(p => p.archived).map(p => p.folder));
    const pinned = organization.filter(p => p.pinned && !p.archived).map(p => p.folder);
    const dirs = [...new Set([...pinned, ...wsp.list.filter(s => !archived.has(s.projectRoot || s.cwd)).flatMap(s => s.projectRoot ? [s.projectRoot, s.cwd] : [s.cwd])])];
    const browse = window.heliosDesktop?.chooseProjectFolder;
    const folderPath = value => value===cwd || value===pickedFolder ? value : value.trim();
    const importWorkspace = !cwd && window.heliosDesktop?.importProjectWorkspace;
    const mac = /Mac|iP/.test(navigator.platform);
    const folderHint = browse ? 'Choose a folder on your Mac, select a Git checkout, or clone a repository.'
      : 'Browse folders or enter the project folder’s absolute path on the Mac running this Brain. A Git repository is optional.';
    H.openDialog({ title: cwd ? 'New session' : 'New project',
      text: cwd ? 'Helios works in this folder and asks before it changes anything, unless you pick another mode.' : folderHint, submit: 'Create',
      fields: `<div class="ws-project-folder-field"><label class="field"><span>Folder</span><input class="input" name="cwd" list="ws-dirs" autocomplete="off" spellcheck="false" placeholder="An absolute path" value="${esc(cwd)}">` +
        `<datalist id="ws-dirs">${dirs.map(d => `<option value="${esc(d)}">`).join('')}</datalist></label>` +
        '<button type="button" class="btn" data-browse-folder>Browse folder</button></div>' +
        (!cwd ? H.workspace.checkoutField : '') +
        (!cwd ? '<div class="ws-project-source-actions"><button type="button" class="btn sm" data-open-clone>Clone repository</button>' +
          (importWorkspace ? '<button type="button" class="btn sm" data-import-workspace>Import VS Code workspace</button>' : '') + '</div>' : '') +
        '<details data-companion-folders><summary>Additional repositories</summary>' +
        '<label class="field"><span>Repository folders</span><textarea class="input" name="dirs" rows="2" maxlength="32768" spellcheck="false" placeholder="One absolute folder path per line"></textarea></label>' +
        (browse ? '<button class="btn sm" type="button" data-browse-companion>Browse for a repository</button>' : '') +
        '<div class="ws-discovered-repos" hidden><p class="hint" role="status"></p><ul></ul>' +
        '<button type="button" class="btn sm">Add discovered repositories</button></div>' +
        '<p class="hint" data-companion-hint></p></details>' +
        checkoutField('Checkout') +
        '<div data-session-worktree hidden><label class="field"><span>Starting branch</span>' +
        '<select class="input" name="worktreeStart"><option value="HEAD">Current checkout</option></select></label>' +
        '<p class="hint" data-worktree-base-status role="status" hidden></p></div>' +
        '<label class="field" data-session-worktree data-single-worktree hidden><span>Worktree folder name</span><input class="input" name="worktreeName" maxlength="100" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Background starts can name the sibling worktree automatically.</span></label>' +
        '<label class="field" data-session-worktree data-single-worktree hidden><span>Worktree branch</span><input class="input" name="worktreeBranch" maxlength="120" placeholder="helios/my-change" autocomplete="off" spellcheck="false">' +
        '<span class="hint">Leave blank for detached HEAD.</span></label>' +
        '<div data-session-worktree hidden>' + carryEditsField + '</div>' +
        (window.heliosDesktop?.terminalSessionChanged ? '<label class="ws-carry-edits" data-session-worktree hidden><input type="checkbox" name="waitForWorktreeSetup"> Wait for setup before the first turn</label>' : '') +
        `<label class="field"><span>Model</span><select class="input" name="backend">${modelOptions()}` +
        `<optgroup label="${OWN}">${TOOLS.filter(t => !H.MODELS.some(m => m[0] === t)).map(t => `<option>${t}</option>`).join('')}</optgroup></select>` +
        `<span class="hint" data-own hidden>Edits and commands in this folder run without asking.</span></label>` +
        versionField + effortField +
        '<div data-compare-control hidden><button class="btn sm" type="button" data-compare-toggle aria-expanded="false">Compare models</button>' +
        '<div data-compare-panel hidden><p class="hint">Run the same prompt with up to eight models. Each gets its own worktree of the main repository.</p>' +
        '<div class="ws-stash-list" data-compare-rows></div><button class="btn sm" type="button" data-add-comparison>Add model</button></div></div>' +
        `<label class="field" data-mode><span>Mode</span><select class="input" name="mode">${MODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}</select></label>` +
        firstMessageField + '<div data-started-project role="status" hidden></div><div class="ws-stash-list" data-comparison-results aria-live="polite" hidden></div>',
      init(d) {
        const form = d.querySelector('form'), {cwd:input,backend,model,effort,checkout,worktreeStart,worktreeName,worktreeBranch,carryEdits,firstMessage:message} = form.elements;
        message.value = firstMessage ?? '';
        const setModelVersion = modelVersion(d,() => backend.value);
        const updateEffort = sessionEffort(form);
        const setBranchPrefix = bindWorktreeBranch(worktreeName,worktreeBranch);
        const background = el('button','btn','Start in background');
        background.type = 'button';
        background.title = H.chatKeys.modifierLabel;
        background.setAttribute('aria-keyshortcuts',mac?'Meta+Enter':'Control+Enter');
        const submit = form.querySelector('[type=submit]');
        submit.before(background);
        const compareControl = d.querySelector('[data-compare-control]'), compareToggle = d.querySelector('[data-compare-toggle]');
        const comparePanel = d.querySelector('[data-compare-panel]'), rows = d.querySelector('[data-compare-rows]'), addModel = d.querySelector('[data-add-comparison]');
        function addComparisonModel() {
          if (rows.childElementCount>=7) return;
          const row = el('div','ws-stash-entry');
          row.innerHTML = '<label class="field"><span>Additional model</span><select class="input" data-compare-backend>'+modelOptions()+'</select></label>' +
            '<label class="field"><span>Model version</span><input class="input" data-compare-version maxlength="80" autocomplete="off" spellcheck="false" placeholder="Use global model"></label><datalist></datalist>';
          const select = row.querySelector('select'), version = row.querySelector('input');
          const used = new Set([backend.value,...[...rows.querySelectorAll('select')].map(other=>other.value)]);
          select.value = [...select.options].find(option=>option.value!=='Auto'&&!used.has(option.value))?.value || backend.value;
          const displayVersion = modelVersion(d,()=>select.value,version);
          displayVersion();
          select.onchange = () => displayVersion();
          const remove = el('button','btn sm','Remove model');
          remove.type = 'button';
          remove.onclick = () => {
            row.remove();
            if (!rows.childElementCount) comparing = false;
            updateComparison();
          };
          row.append(remove);
          rows.append(row);
          updateComparison();
          select.focus();
        }
        addModel.onclick = addComparisonModel;
        compareToggle.onclick = () => {
          comparing = !comparing;
          if (comparing && !rows.childElementCount) addComparisonModel();
          updateComparison();
        };
        function updateComparison() {
          const isolated = checkout.value==='worktree', active = comparing && isolated;
          const extraFolders = form.elements.dirs, extraDetails = extraFolders.closest('[data-companion-folders]');
          extraDetails.hidden = extraFolders.disabled = active || own(backend.value);
          extraDetails.querySelector('[data-companion-hint]').textContent = isolated
            ? 'Each listed repository gets its own worktree and is covered by checkpoints. Terminal opens in the main checkout.'
            : 'Git Changes can review each repository. Terminal and checkpoints use the main folder.';
          compareControl.hidden = !isolated;
          comparePanel.hidden = !active;
          compareToggle.textContent = active ? 'Use one model' : 'Compare models';
          compareToggle.setAttribute('aria-expanded',String(active));
          addModel.disabled = rows.childElementCount>=7;
          for (const field of d.querySelectorAll('[data-single-worktree]')) field.hidden = !isolated || active;
          background.hidden = active;
          submit.textContent = active ? 'Start comparison' : 'Create';
        }
        const updateStart = () => { background.disabled = busy || !message.value.trim(); };
        message.addEventListener('input',updateStart);
        updateStart();
        let chosen = false, applied, repositoryProject, repositoriesEdited = false;
        const extraFolders = form.elements.dirs;
        const discoveries = d.querySelector('.ws-discovered-repos');
        const discoveryStatus = discoveries.querySelector('[role=status]');
        const discoveryList = discoveries.querySelector('ul');
        const addDiscoveries = discoveries.querySelector('button');
        let discoveryRoot, discoveryTimer, scanVersion = 0, found = [], discoveryTruncated = false, available = [];
        function paintDiscoveries() {
          const existing = repositoryPaths(extraFolders.value);
          available = found.filter(path => !existing.includes(path));
          const canAdd = Math.max(0, 32 - existing.length);
          discoveryStatus.textContent = discoveryTruncated ? 'Showing the repositories found within the scan limit.' : 'Git repositories found in this folder';
          discoveryList.replaceChildren(...available.map(path => el('li','',path)));
          discoveries.hidden = !available.length;
          addDiscoveries.disabled = !canAdd;
          addDiscoveries.textContent = canAdd && available.length > canAdd
            ? 'Add first '+canAdd+' discovered repositories' : 'Add discovered repositories';
          if (!canAdd) discoveryStatus.textContent = 'Remove a repository to add another. A chat supports 32 additional folders.';
        }
        function discoverRepositories() {
          const folder = folderPath(input.value);
          if (folder===discoveryRoot) return;
          discoveryRoot = folder;
          const version = ++scanVersion;
          clearTimeout(discoveryTimer);
          found = [];
          discoveryTruncated = false;
          paintDiscoveries();
          if (!folder.startsWith('/')) return;
          discoveryTimer = setTimeout(async () => {
            try {
              const result = await H.call('POST','/api/harness/projects/discover-repositories',{folder});
              if (version!==scanVersion || !d.open || d.inert) return;
              found = result.repositories;
              discoveryTruncated = result.truncated;
              paintDiscoveries();
              if (available.length) extraFolders.closest('[data-companion-folders]').open = true;
            } catch {}
          }, 180);
        }
        d.addEventListener('close', () => clearTimeout(discoveryTimer));
        extraFolders.addEventListener('input', () => { repositoriesEdited = true; paintDiscoveries(); });
        addDiscoveries.onclick = () => {
          const paths = repositoryPaths(extraFolders.value);
          for (const path of available) {
            if (paths.length >= 32 || [...paths,path].join('\n').length > extraFolders.maxLength) break;
            paths.push(path);
          }
          extraFolders.value = paths.join('\n');
          repositoriesEdited = true;
          paintDiscoveries();
          extraFolders.focus();
        };
        let checkoutEdited = false;
        const worktreeOption = checkout.querySelector('[value="worktree"]');
        const baseStatus = d.querySelector('[data-worktree-base-status]');
        let baseFolder, baseRequested = false, baseVersion = 0, baseTimer;
        const explainBase = text => { baseStatus.textContent = text; baseStatus.hidden = !text; };
        function updateCarryEdits() {
          carryEdits.disabled = worktreeStart.value!=='HEAD' || worktreeStart.options[0].disabled;
          carryEdits.closest('[data-session-worktree]').hidden = checkout.value!=='worktree' || carryEdits.disabled;
        }
        worktreeStart.onchange = updateCarryEdits;
        d.addEventListener('close',()=>clearTimeout(baseTimer));
        function readWorktreeBases() {
          const folder = folderPath(input.value);
          if (folder!==baseFolder) {
            baseFolder = folder;
            ++baseVersion;
            clearTimeout(baseTimer);
            baseRequested = false;
            worktreeStart.replaceChildren(new Option('Current checkout','HEAD'));
            explainBase('');
          }
          if (checkout.value!=='worktree' || !folder.startsWith('/') || baseRequested) return;
          baseRequested = true;
          const version = baseVersion;
          explainBase('Reading branches…');
          baseTimer = setTimeout(async()=>{
            try {
              const result = await H.call('POST','/api/harness/projects/worktree-bases',{folder});
              if (version!==baseVersion || !d.open || d.inert) return;
              const current = worktreeStart.options[0];
              if (result?.branch) current.textContent = 'Current checkout ('+result.branch+')';
              current.disabled = !result?.hasHead;
              for (const [prefix,label] of [['refs/heads/','Local branches'],['refs/remotes/','Remote-tracking branches']]) {
                const options = (result?.bases || []).filter(ref=>ref.startsWith(prefix));
                if (!options.length) continue;
                const group = el('optgroup');
                group.label = label;
                group.append(...options.map(ref=>new Option(ref.slice(prefix.length),ref)));
                worktreeStart.appendChild(group);
              }
              explainBase(!result ? 'Open a Git checkout to choose a starting branch.' : result.hasHead ? '' :
                result.bases.length ? 'Choose a branch with a commit.' : 'Create a commit before opening a worktree.');
              updateCarryEdits();
            } catch (error) {
              if (version===baseVersion && d.open && !d.inert) explainBase(error.message);
            }
          },150);
        }
        function updateCheckout() {
          worktreeOption.disabled = own(backend.value);
          if (worktreeOption.disabled) checkout.value = 'folder';
          for (const field of d.querySelectorAll('[data-session-worktree]')) field.hidden = checkout.value !== 'worktree';
          readWorktreeBases();
          updateCarryEdits();
          updateComparison();
        }
        function updateModel(wanted) {
          d.querySelector('[data-own]').hidden = !own(backend.value);
          d.querySelector('[data-mode]').hidden = own(backend.value);
          updateEffort(wanted);
          updateCheckout();
        }
        function applyDefaults(skipModel = false) {
          const entered = folderPath(input.value);
          const project = projectFolder(entered);
          const savedRepositories = organization.find(p => p.folder===project)?.repositories || [];
          if (project!==repositoryProject) { repositoryProject = project; repositoriesEdited = false; }
          if (!repositoriesEdited) {
            form.elements.dirs.value = savedRepositories.join('\n');
            if (savedRepositories.length) d.querySelector('[data-companion-folders]').open = true;
          }
          discoverRepositories();
          paintDiscoveries();
          const saved = projectDefaults(entered);
          if (skipModel || saved===applied) return;
          applied = saved;
          backend.value = saved?.backend || 'Auto';
          setModelVersion(saved?.model);
          setBranchPrefix(saved?.branchPrefix);
          if (!checkoutEdited) checkout.value = entered===cwd && projectRoot ? 'folder' : saved?.checkout || 'folder';
          updateModel(saved?.effort);
        }
        setModelVersion(); updateModel();
        if (form.elements.mode) form.elements.mode.value = H.prefs.localPermissions();
        applyDefaults();
        input.oninput = () => { applyDefaults(); updateCheckout(); };
        const browseButton = d.querySelector('[data-browse-folder]');
        const importButton = d.querySelector('[data-import-workspace]');
        const cloneButton = d.querySelector('[data-open-clone]');
        if (cloneButton) cloneButton.onclick = () => {
          d.addEventListener('close',H.workspace.cloneProject,{once:true});
          d.close();
        };
        const error = d.querySelector('.dlg-error');
        const browseCompanion = d.querySelector('[data-browse-companion]');
        if (browseCompanion) browseCompanion.onclick = async () => {
          const dirs = form.elements.dirs;
          if (busy || dirs.disabled || browseCompanion.disabled) return;
          browseCompanion.disabled = submit.disabled = true;
          try {
            const result = await browse();
            if (!d.open || d.inert) return;
            if (!result?.ok) throw Error(result?.error || 'Could not choose a folder.');
            if (result.path && !dirs.disabled) {
              dirs.value = [dirs.value,result.path].filter(Boolean).join('\n');
              repositoriesEdited = true;
              paintDiscoveries();
              dirs.focus();
            }
          } catch (err) {
            if (d.open && !d.inert) { error.textContent = err.message; error.hidden = false; }
          } finally { browseCompanion.disabled = submit.disabled = false; }
        };
        const start = () => {
          const feedback = launch(form,d,true,() => {
            worktreeName.value = worktreeBranch.value = '';
            setBranchPrefix(applied?.branchPrefix,true);
            updateStart();
            message.focus();
          });
          error.textContent = feedback;
          error.hidden = false;
        };
        background.onclick = start;
        message.addEventListener('keydown',e => {
          if (e.defaultPrevented || e.isComposing || e.key!=='Enter' || e.shiftKey || e.altKey ||
              !(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return;
          e.preventDefault();
          if (e.repeat || busy || !message.value.trim()) return;
          if (comparing && checkout.value==='worktree') submit.click();
          else start();
        });
        const applyFolder = path => {
          if (!d.open || !d.isConnected || busy) return;
          pickedFolder = input.value = path;
          syncCheckout?.();
          applyDefaults();
          updateCheckout();
          error.hidden = true;
          input.focus();
        };
        const syncCheckout = H.workspace.bindCheckoutField(d, input, applyFolder);
        projectFolderDrop(input.closest('.ws-project-folder-field'), applyFolder, () => d.open && d.isConnected && !busy);
        async function pickFromMac(pick, apply, fallback) {
          if (submit.disabled || busy) return;
          const controls = [browseButton, importButton, browseCompanion, submit].filter(Boolean);
          controls.forEach(control => { control.disabled = true; });
          try {
            const result = await pick();
            if (!d.open || d.inert || !d.isConnected) return;
            if (!result?.ok) throw new Error(result?.error || fallback);
            apply(result);
          } catch (err) {
            if (d.open && !d.inert && d.isConnected) {
              error.textContent = err.message || fallback;
              error.hidden = false;
            }
          } finally { controls.forEach(control => { control.disabled = false; }); }
        }
        if (browseButton) browseButton.onclick = () => {
          if (!browse) { H.workspace.pickFolder(applyFolder); return; }
          void pickFromMac(browse, ({path}) => { if (path) applyFolder(path); }, 'Could not choose a folder.');
        };
        if (importButton) importButton.onclick = () => void pickFromMac(importWorkspace, ({folders}) => {
          if (!folders?.length) return;
          const [folder, ...additional] = folders;
          applyFolder(folder);
          repositoriesEdited = true;
          extraFolders.value = additional.join('\n');
          paintDiscoveries();
          if (additional.length) {
            comparing = false;
            if (own(backend.value)) {
              chosen = true;
              backend.value = 'Auto';
              setModelVersion();
            }
            updateModel(effort.value);
            extraFolders.closest('[data-companion-folders]').open = true;
          }
        }, 'Could not import the workspace.');
        backend.onchange = () => { chosen = true; setModelVersion(); updateModel(effort.value); };
        model.oninput = () => { chosen = true; };
        effort.onchange = () => { chosen = true; };
        loadOrganization().then(() => { if (d.open && !busy) applyDefaults(chosen); }).catch(() => {});
        checkout.onchange = () => { checkoutEdited = true; updateCheckout(); };
        if (browseOnOpen) browseButton?.click();
      },
      onSubmit: (form,d) => comparing && form.elements.checkout.value==='worktree' ? launchComparison(form,d) : launch(form,d)
    });
    function lockLaunch(form) {
      busy = true;
      const controls = [...form.querySelectorAll('input, textarea, select, button:not([data-cancel])')].filter(control=>!control.disabled);
      controls.forEach(control=>{control.disabled=true;});
      return () => {
        busy = false;
        controls.forEach(control=>{control.disabled=false;});
      };
    }
    function openProjectChat(id) {
      H.addViews('chats', { [id]: H.workspace.view });
      if (H.current.section==='chats') H.workspace.open({kind:'project',id},'tab');
      else H.navigate('chats',id);
    }
    function baseFor(form) {
      const {worktreeStart,carryEdits} = form.elements, start = worktreeStart.value;
      if (!start || worktreeStart.selectedOptions[0]?.disabled) return null;
      return start!=='HEAD' ? {start} : carryEdits.checked ? {carryEdits:true} : {};
    }
    function projectFolder(folder) {
      return (folder===cwd && projectRoot) || wsp.list.find(s=>s.cwd===folder)?.projectRoot || folder;
    }
    function projectDefaults(folder) {
      return organization.find(p=>p.folder===projectFolder(folder))?.defaults;
    }
    function launchComparison(form,d) {
      if (busy) return 'Starting comparison…';
      const {cwd:folderInput,firstMessage,backend,effort,mode} = form.elements;
      const folder = folderPath(folderInput.value), text = firstMessage.value.trim(), worktree = baseFor(form);
      if (!folder) return 'Choose a folder.';
      if (!text) return 'Enter a first message.';
      if (!worktree) return 'Choose a starting branch with a commit.';
      const branchPrefix = projectDefaults(folder)?.branchPrefix;
      if (branchPrefix) worktree.branchPrefix = branchPrefix;
      const model = selectedModel(form);
      const choices = [{backend:backend.value,...(model ? {model} : {}),...(effort.value ? {effort:effort.value} : {})}];
      for (const select of d.querySelectorAll('[data-compare-backend]')) {
        const version = select.closest('.ws-stash-entry').querySelector('[data-compare-version]');
        const model = version.disabled ? '' : version.value.trim();
        choices.push({backend:select.value,...(model ? {model} : {})});
      }
      if (new Set(choices.map(({backend,model})=>JSON.stringify([backend,model||'']))).size!==choices.length) return 'Choose a different model or version for each chat.';
      const input = {cwd:folder,mode:mode.value,firstMessage:text,worktree,models:choices,
        ...(form.elements.waitForWorktreeSetup?.checked ? {waitForWorktreeSetup:true} : {})};
      submitComparison(form,d,input);
      return 'Starting comparison…';
    }
    function submitComparison(form,d,input,previous) {
      if (busy) return;
      const release = lockLaunch(form), err = d.querySelector('.dlg-error');
      const request = previous ? {...input, revision:previous.revision, models:input.models.filter((_,i)=>!previous.rows[i].id)} : input;
      H.call('POST','/api/harness/projects/compare-models',request).then(({results,revision})=>{
        if (!Array.isArray(results) || results.length!==request.models.length || typeof revision!=='string') {
          throw Error('The comparison results are incomplete. Check Chats before retrying.');
        }
        const refreshed = refresh();
        const open = async id => { await refreshed; openProjectChat(id); };
        const started = results.filter(row=>row.id);
        if (!d.open || d.inert) {
          H.toast('Started '+started.length+' of '+results.length+' project chats');
          return;
        }
        if (!previous && started.length) {
          form.elements.firstMessage.value = '';
        }
        err.hidden = true;
        const target = d.querySelector('[data-comparison-results]');
        let pos = 0;
        const rows = previous ? previous.rows.map(row=>row.id ? row : results[pos++]) : results;
        target.replaceChildren();
        for (const row of rows) {
          const label = row.model ? row.backend+' ('+row.model+')' : row.backend;
          const item = el('div','ws-stash-entry');
          if (row.id) {
            const view = el('button','btn sm','Open '+label+' chat');
            view.type = 'button';
            view.onclick = () => { d.addEventListener('close',()=>open(row.id),{once:true}); d.close(); };
            item.append(view);
          } else item.append(el('p','field error',label+' could not start. '+row.error));
          target.append(item);
        }
        if (rows.some(row=>!row.id)) {
          const retry = el('button','btn sm','Retry failed starts');
          retry.type = 'button';
          retry.onclick = () => {
            err.hidden = true;
            submitComparison(form,d,input,{rows,revision});
          };
          target.append(retry);
        }
        target.hidden = false;
      }).catch(error=>{
        err.textContent = error.message;
        err.hidden = false;
        if (!d.open || d.inert) H.toast(error.message);
      }).finally(()=>{
        release();
        if (d.open && !d.inert) form.elements.firstMessage.focus();
      });
    }
    function launch(form,d,background=false,ready) {
      const v = n => form.elements[n].value, err = d.querySelector('.dlg-error');
      if (busy || form.querySelector('[type=submit]').disabled) return 'Starting session…';
      const folder = folderPath(v('cwd'));
      if (!folder) return 'Choose a folder.';
      const draft = v('firstMessage'), first = draft.trim();
      if (background && !first) return 'Enter a first message.';
      const isolated = v('checkout') === 'worktree', backend = v('backend');
      const input = { cwd: folder, backend, mode: v('mode'), ...(background ? {firstMessage:first} : {}) };
      const dirs = own(backend) ? [] : repositoryPaths(v('dirs')).filter(path=>path!==folder);
      if (!validRepositoryPaths(dirs)) return 'Enter up to 32 absolute repository folder paths, one per line.';
      if (!isolated && dirs.length) input.dirs = dirs;
      const model = selectedModel(form);
      if (model) input.model = model;
      if (v('effort')) input.effort = v('effort');
      if (isolated) {
        if (own(backend)) return 'Choose an existing folder already granted to this model.';
        const base = baseFor(form);
        if (!base) return 'Choose a starting branch with a commit.';
        const entered = v('worktreeName').trim();
        const name = entered || (background ? 'session-'+crypto.randomUUID().slice(0,8) : '');
        if (!name) return 'Enter a worktree folder name.';
        const prefix = projectDefaults(folder)?.branchPrefix;
        const branch = v('worktreeBranch').trim() || (!entered && prefix ? prefixedWorktreeBranch(prefix,name) : '');
        input.worktree = { name, ...(branch ? {branch} : {}), ...base, ...(dirs.length ? {repositories:dirs} : {}) };
        if (form.elements.waitForWorktreeSetup?.checked) input.waitForWorktreeSetup = true;
      }
      const release = lockLaunch(form);
      let started = false;
      H.call('POST',BASE,input).then(({id}) => {
        const refreshed = refresh();
        const open = async () => {
          await refreshed;
          openProjectChat(id);
        };
        if (!background) {
          if (draft) firstMessageDrafts.set(id,draft);
          d.close();
          void open();
          return;
        }
        if (!d.open || d.inert) {
          H.toast('Project chat started',{action:{label:'Open chat',run:open}});
          return;
        }
        started = true;
        form.elements.firstMessage.value = '';
        err.hidden = true;
        const status = d.querySelector('[data-started-project]'), show = el('button','btn sm','Open started chat');
        show.type = 'button';
        show.onclick = () => { d.addEventListener('close',open,{once:true}); d.close(); };
        status.replaceChildren(el('span','faint','Project chat started. '),show);
        status.hidden = false;
      }, error => {
        err.textContent = error.message;
        err.hidden = false;
        if (background && (!d.open || d.inert)) H.toast(error.message);
      }).finally(() => {
        release();
        if (started) ready();
      });
      return isolated ? 'Creating worktree and session…' : 'Starting session…';
    }
  };

  /* entries: the messages to search, relative to the log. Plain chats reuse this through H.workspace.chatFind. */
  function projectFind(node, log, entries = ':scope > .ws-turn > :is(.entry.me,[data-ws-reply])', label = 'Find in project chat') {
    const bar = findBar(label,'Find in this chat');
    log.before(bar);
    const input = bar.querySelector('input'), status = bar.querySelector('[role=status]');
    const [previous, next, close] = bar.querySelectorAll('button');
    let results = [], index = -1, activeRange, activeEntry, returnFocus, frame;
    let content = new WeakMap();

    function clearHighlight() {
      if (activeRange) findHighlights?.delete(activeRange);
      activeEntry?.classList.remove('ws-find-current','ws-find-fallback');
      activeRange = activeEntry = undefined;
    }
    function selectMatch(scroll) {
      clearHighlight();
      const hit = results[index];
      if (hit) {
        const first = hit.parts.find(p => p.end > hit.offset);
        const last = hit.parts.find(p => p.end >= hit.end);
        if (first && last) {
          const range = document.createRange();
          range.setStart(first.node, hit.offset - first.start);
          range.setEnd(last.node, hit.end - last.start);
          activeRange = range;
          activeEntry = hit.entry;
          activeEntry.classList.add('ws-find-current');
          if (findHighlights) findHighlights.add(range);
          else activeEntry.classList.add('ws-find-fallback');
          if (scroll) {
            const bounds = range.getBoundingClientRect(), viewport = log.getBoundingClientRect();
            log.scrollTop += bounds.top - viewport.top - Math.max(12, (viewport.height - bounds.height) / 3);
          }
        }
      }
      const label = hit ? (index + 1) + ' of ' + results.length : input.value.trim() ? 'No matches' : '';
      if (status.textContent !== label) status.textContent = label;
      previous.disabled = next.disabled = !results.length;
    }
    function messageText(entry) {
      const saved = content.get(entry);
      if (saved) return saved;
      const source = entry.matches('.me') ? entry.firstElementChild : entry;
      let text = '', block;
      const parts = [];
      if (source) {
        const walk = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
        for (let leaf = walk.nextNode(); leaf; leaf = walk.nextNode()) {
          if (!leaf.length) continue;
          const owner = leaf.parentElement.closest('p,li,pre,blockquote,h1,h2,h3,h4,th,td') || source;
          if (block && owner !== block) text += '\n';
          block = owner;
          const start = text.length;
          text += leaf.data;
          parts.push({ node:leaf,start,end:text.length });
        }
      }
      const value = { text, parts };
      content.set(entry,value);
      return value;
    }
    function find(scroll = false) {
      const old = scroll ? null : results[index], phrase = input.value.trim();
      results = [];
      if (phrase) {
        const pattern = findPattern(phrase);
        for (const entry of log.querySelectorAll(entries)) {
          const { text, parts } = messageText(entry);
          for (const match of text.matchAll(pattern)) results.push({entry,parts,offset:match.index,end:match.index+match[0].length});
        }
      }
      const retained = old ? results.findIndex(hit => hit.entry === old.entry && hit.offset === old.offset) : -1;
      index = results.length ? Math.max(0,retained) : -1;
      selectMatch(scroll);
    }
    const observer = new MutationObserver(records => {
      for (const {target} of records) {
        const entry = (target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement)?.closest('.entry.me,[data-ws-reply]');
        if (entry) content.delete(entry);
      }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; find(); });
    });
    function open() {
      if (bar.hidden) {
        returnFocus = document.activeElement;
        bar.hidden = false;
        observer.observe(log,{childList:true,characterData:true,subtree:true});
        find();
      }
      input.focus();
      input.select();
    }
    function hide(restore = true) {
      bar.hidden = true;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      clearHighlight();
      results = [];
      index = -1;
      content = new WeakMap();
      if (restore) {
        if (returnFocus?.isConnected && node.closest('.ws-win')?.contains(returnFocus)) returnFocus.focus({preventScroll:true});
        else node.querySelector('.ws-dock .comp-input textarea')?.focus({preventScroll:true});
      }
    }
    function move(delta) {
      if (frame) { cancelAnimationFrame(frame); frame = 0; find(); }
      if (!results.length) return;
      index = (index + delta + results.length) % results.length;
      selectMatch(true);
    }
    function key(event) {
      const pane = node.closest('.ws-win.focus');
      if (event.defaultPrevented || event.isComposing || !node.isConnected || !pane ||
          document.activeElement !== document.body && !pane.contains(document.activeElement) ||
          document.querySelector('dialog[open]:not([inert])')) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        open();
      } else if (event.key === 'Escape' && !bar.hidden && node.closest('.ws-win')?.contains(event.target)) {
        event.preventDefault();
        hide();
      }
    }
    document.addEventListener('keydown',key);
    input.addEventListener('input',() => find(true));
    input.addEventListener('keydown',event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    });
    next.onclick = () => move(1);
    previous.onclick = () => move(-1);
    close.onclick = () => hide();
    return { open, destroy() { hide(false); document.removeEventListener('keydown',key); } };
  }

  H.workspace.refreshProjects = refresh;
  Object.assign(wsp, {
    versionField, modelVersion, selectedModel, modelCaps, noModelCaps, capsKey,
    requestModelCaps, suggestWorktreeBranch, refresh, cacheSession,
    firstMessageDrafts, projectFind
  });

  if (!H.live) return;
  /* the list follows the chats store: a session note appearing (or leaving) means the session list changed */
  H.on('data', ({ type }) => {
    if (type !== 'chats') return;
    const rows = H.data.list('chats').filter(c => c.type === 'harness');
    const ids = rows.map(c => c.id).sort().join(), have = wsp.list.map(s => s.id).sort().join();
    const byId = new Map(rows.map(row=>[row.id,row]));
    loadInitialOrganization();
    if (ids !== have || wsp.list.some(session => organizationChanged(session, byId.get(session.id)))) refresh();
  });
  H.on('start', () => {
    projectFolderDrop(document.querySelector('#side'), folder => H.workspace.newProject(folder),
      () => H.live && H.current.section==='chats' && !document.querySelector('dialog[open]'));
    document.querySelector('#tree').addEventListener('click', e => {
      if (e.target.closest('[data-add="ws-organize-projects"]')) {
        e.preventDefault(); e.stopPropagation(); organizeProjects(); return;
      }
      const add = e.target.closest('[data-add^="ws-project"]')?.dataset.add;   /* "ws-project", or "ws-project:<folder>" from a folder's New session */
      if (!add) return;
      e.preventDefault(); e.stopPropagation();
      H.workspace.newProject(add.slice('ws-project:'.length));
    }, true);
  });
})();
