/* GitHub items under the projects already registered in Chats. */
(function () {
  'use strict';
  const H = window.Helios;
  if (!H?.workspace || !H.live) return;
  const viewsKey = 'helios.githubInboxViews';
  const defaults = {repository:'',kind:'pulls',state:'open',query:'',involvement:'',order:'updated-desc'};
  const involvementOptions = [
    ['','Everyone'],['assigned','Assigned to me'],['authored','Opened by me'],['mentioned','Mentions me'],['involved','Involves me'],
    ['requested','My review requests'],['reviewed','Reviewed by me'],
  ];
  const orders = [['updated-desc','Recently updated'],['updated-asc','Least recently updated'],['created-desc','Newest first'],['created-asc','Oldest first']];
  const pullOnly = value => value==='requested'||value==='reviewed';
  let lastFilters = defaults;
  const validFilters = value => value && typeof value.repository === 'string' && value.repository.length <= 140 &&
    ['pulls','issues'].includes(value.kind) && ['open','closed','all'].includes(value.state) &&
    typeof value.query === 'string' && value.query.length <= 120 &&
    involvementOptions.some(([key])=>key===value.involvement) && (value.kind==='pulls'||!pullOnly(value.involvement)) &&
    orders.some(([key])=>key===value.order);
  function views() {
    try {
      const data = JSON.parse(localStorage.getItem(viewsKey));
      if (!Array.isArray(data)) return [];
      return data.flatMap(view=>{
        const filters = {...defaults,...view?.filters};
        return typeof view?.name==='string'&&view.name.length<=60&&validFilters(filters) ? [{name:view.name,filters}] : [];
      }).slice(0,20);
    } catch { return []; }
  }
  const node = (tag,text,cls) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  const button = (label,action) => {
    const el = node('button',label,'btn sm');
    el.type = 'button';
    el.onclick = action;
    return el;
  };
  const projectApi = project => '/api/harness/sessions/'+encodeURIComponent(project.id)+'/pull/';
  function issueTarget(value) {
    const url = URL.parse(value);
    if (url?.origin !== 'https://github.com' || url.username || url.password) return;
    const match = /^\/([a-z0-9][a-z0-9-]{0,38})\/([\w.-]{1,100})\/issues\/([1-9][0-9]{0,9})\/?$/i.exec(url.pathname);
    if (match && !['.','..'].includes(match[2])) return {repository:(match[1]+'/'+match[2]).toLowerCase(),number:Number(match[3])};
  }
  H.workspace.openGithubIssue = (id,link,after) => {
    const target = issueTarget(link);
    if (!target) return false;
    const open = () => openIssue({id,repository:target.repository},target);
    if (after) after.addEventListener('close',open,{once:true});
    else open();
    return true;
  };
  function workOnIssue(project,item,issue,issueDialog,inbox) {
    const name='issue-'+item.number;
    H.openDialog({
      title:'Work on this issue',submit:'Create project chat',
      fields:'<label class="field"><span>Checkout</span><select class="input" name="checkout">' +
        '<option value="current">Use current checkout</option><option value="worktree">Create worktree</option></select></label>' +
        '<div data-issue-worktree hidden>'+
        H.dialogField('Worktree folder name','name',name,'The worktree starts at the current commit.',name) +
        H.dialogField('New branch name','branch','helios/'+name,'Leave blank for detached HEAD.')+'</div>',
      init(dialog) {
        H.workspace.suggestWorktreeBranch(dialog,project.id);
        const fields=dialog.querySelector('[data-issue-worktree]');
        const checkout=dialog.querySelector('select');
        checkout.onchange=()=>{ fields.hidden=checkout.value!=='worktree'; };
      },
      onSubmit(form,dialog) {
        const submit=form.querySelector('[type=submit]');
        if (submit.disabled) return 'Creating project chat…';
        const fields=form.elements, isolated=fields.checkout.value==='worktree';
        const folder=fields.name.value.trim(), branch=fields.branch.value.trim();
        if (isolated&&!folder) return 'Enter a worktree folder name.';
        submit.disabled=true;
        const input={link:issue.url,...(isolated?{worktree:{name:folder,...(branch?{branch}:{})}}:{})};
        H.call('POST',projectApi(project)+'issue-session',input).then(async ({session,draft})=>{
          if (!dialog.open || dialog.inert) { H.toast('Project chat created'); return; }
          // Each dialog restores its opener's focus when it closes. Finish that before focusing the new chat.
          for (const closing of [dialog,issueDialog,inbox]) {
            if (!closing?.open) continue;
            await new Promise(resolve=>{
              closing.addEventListener('close',resolve,{once:true});
              closing.close();
            });
          }
          H.workspace.openGithubIssueDraft(session,draft);
        },error=>{
          if (!dialog.open) return;
          const message=dialog.querySelector('.dlg-error');
          message.textContent=error.message;
          message.hidden=false;
          submit.disabled=false;
        });
        return 'Creating project chat…';
      },
    });
  }
  function openIssue(project,item,inbox) {
    H.openDialog({
      title:'GitHub issue',submit:'Close',
      fields:'<div class="ws-github-issue"><p role="status">Loading issue…</p></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const container = dialog.querySelector('.ws-github-issue'), status = container.firstChild;
        const params = new URLSearchParams({repository:project.repository,number:item.number});
        const url = 'https://github.com/'+project.repository+'/issues/'+item.number;
        const external = node('a','Open on GitHub','btn sm');
        external.href = url;
        external.target = '_blank';
        external.rel = 'noopener noreferrer';
        H.call('GET',projectApi(project)+'issue?'+params).then(issue=>{
          if (!dialog.open) return;
          const body = node('div',null,'ws-pull-body');
          H.markdown(body,issue.body || 'No description',true);
          const discuss = button('Discuss in project chat',()=>{
            dialog.close();
            inbox?.close();
            H.workspace.discussGithubIssue(project.id,'#'+item.number+' '+issue.title,issue.url);
          });
          const work = button('Work on this issue',()=>workOnIssue(project,item,issue,dialog,inbox));
          const linkStatus = node('p',null,'faint');
          linkStatus.setAttribute('role','status');
          const chat = H.workspace.projects().find(session=>session.id===project.id);
          const linkLabel = () => issue.linked ? 'Unlink from project chat' : 'Link to project chat';
          const link = button(linkLabel(),async()=>{
            link.disabled = true;
            try {
              const summary = await H.workspace.setGithubIssueLink(project.id,issue.url,issue.linked);
              issue.linked = !!summary.githubIssues?.some(row=>row.url===issue.url);
              link.textContent = linkLabel();
              linkStatus.textContent = issue.linked ? 'Issue linked' : 'Issue unlinked';
            } catch (error) { linkStatus.textContent = error.message; }
            finally { link.disabled = false; }
          });
          container.replaceChildren(node('h3','#'+item.number+' '+issue.title),
            node('p',[project.repository,issue.state,issue.author,issue.comments+' comments'].filter(Boolean).join(' · '),'faint'),
            body,external,' ',work,' ',discuss,' ',link,
            ...(chat?[node('p','Project chat · '+chat.title,'faint')]:[]),linkStatus);
          if (!issue.comments) return;
          const discussion = node('div',null,'ws-github-discussion'), feedback = node('p',null,'faint');
          feedback.setAttribute('role','status');
          const next = button('Load more comments',loadComments);
          let page = 1;
          container.append(node('h4','Discussion'),discussion,feedback,next);
          async function loadComments() {
            next.disabled = true;
            feedback.textContent = 'Loading comments…';
            try {
              params.set('page',page);
              const result = await H.call('GET',projectApi(project)+'issue?'+params);
              if (!dialog.open) return;
              for (const comment of result.discussion) {
                const content = node('div',null,'ws-pull-body'), date = new Date(comment.date);
                H.markdown(content,comment.body,true);
                discussion.append(node('p',[comment.author,Number.isFinite(+date) ? date.toLocaleDateString() : ''].filter(Boolean).join(' · '),'faint'),content);
              }
              feedback.textContent = discussion.childElementCount ? '' : 'No comments to display.';
              next.textContent = 'Load more comments';
              next.hidden = !result.more || ++page > 99;
            } catch (error) {
              if (dialog.open) { feedback.textContent = error.message; next.textContent = 'Retry comments'; }
            } finally { next.disabled = false; }
          }
          void loadComments();
        },error=>{ if (dialog.open) { status.textContent = error.message; container.append(external); } });
      },
      onSubmit:()=>true
    });
  }
  function openInbox() {
    H.openDialog({
      title:'GitHub inbox',submit:'Close',
      fields:'<div class="ws-github-inbox"><div class="ws-github-filters">' +
        '<label class="field"><span>Repository</span><select class="input" data-repository><option value="">All projects</option></select></label>' +
        '<label class="field"><span>Items</span><select class="input" data-kind><option value="pulls">Pull requests</option><option value="issues">Issues</option></select></label>' +
        '<label class="field"><span>State</span><select class="input" data-state><option value="open">Open</option><option value="closed">Closed</option><option value="all">All states</option></select></label></div>' +
        '<div class="ws-github-triage"><label class="field"><span>Involvement</span><select class="input" data-involvement></select></label>' +
        '<label class="field"><span>Sort</span><select class="input" data-sort></select></label></div>' +
        '<div class="ws-github-search"><label class="field"><span>Search GitHub</span><input class="input" type="search" maxlength="120" autocomplete="off"></label>' +
        '<button class="btn sm" type="button" data-search>Search</button><button class="btn sm" type="button" data-refresh>Refresh</button></div>' +
        '<details><summary>Saved views</summary><label class="field"><span>View</span><select class="input" data-views aria-label="Saved view"></select></label>' +
        '<div class="ws-github-search"><label class="field"><span>View name</span><input class="input" data-view-name maxlength="60" autocomplete="off"></label>' +
        '<button class="btn sm" type="button" data-save-view>Save current view</button><button class="btn sm" type="button" data-delete-view>Delete view</button></div></details>' +
        '<p role="status" class="faint"></p><div class="ws-github-results"></div></div>',
      init(dialog) {
        dialog.querySelector('[data-cancel]').hidden = true;
        const root = dialog.querySelector('.ws-github-inbox');
        const field = selector => root.querySelector(selector);
        const repository = field('[data-repository]'), kind = field('[data-kind]'), state = field('[data-state]'), search = field('input[type=search]');
        const involvement = field('[data-involvement]'), order = field('[data-sort]');
        const status = field('[role=status]'), target = field('.ws-github-results');
        const saved = field('[data-views]'), name = field('[data-view-name]'), remove = field('[data-delete-view]');
        const searchButton = field('[data-search]'), saveView = field('[data-save-view]');
        let projects = [], catalogRequest = 0, request = 0, available = false, stored = views();
        order.replaceChildren(...orders.map(([key,label])=>new Option(label,key)));
        const filters = () => ({repository:repository.value,kind:kind.value,state:state.value,query:search.value.trim(),involvement:involvement.value,order:order.value});
        function showInvolvement(value) {
          involvement.replaceChildren(...involvementOptions.filter(([key])=>kind.value==='pulls'||!pullOnly(key))
            .map(([key,label])=>new Option(label,key)));
          involvement.value = kind.value==='issues'&&pullOnly(value) ? '' : value;
        }
        function setFilters(filter) {
          repository.value = filter.repository;
          if (repository.selectedIndex < 0) repository.value = '';
          kind.value = filter.kind; state.value = filter.state; search.value = filter.query;
          order.value = filter.order;
          showInvolvement(filter.involvement);
        }
        function showViews(selected = '') {
          saved.replaceChildren(new Option('Choose a saved view',''),...stored.map(view=>new Option(view.name,view.name)));
          saved.value = selected;
          remove.disabled = !saved.value;
        }
        function store(next,selected) {
          try { localStorage.setItem(viewsKey,JSON.stringify(next)); }
          catch { status.textContent = 'Could not save views on this device.'; return; }
          stored = next;
          showViews(selected);
        }
        function showResults() {
          const current = ++request, filter = filters();
          if (!available) return;
          lastFilters = filter;
          target.replaceChildren();
          const scope = projects.filter(project=>!filter.repository||filter.repository===project.repository);
          status.textContent = scope.length ? '' : 'No GitHub repositories in your active projects.';
          const currentView = () => dialog.open && request === current;
          const pending = scope.map(project=>{
            const group = node('section',null,'ws-github-group'), rows = node('ul'), feedback = node('p','Loading…','faint');
            const next = button('Load more',()=>load(page));
            const seen = new Set();
            let page = 1;
            next.hidden = true;
            group.append(node('h3',project.repository),rows,feedback,next);
            target.append(group);
            async function load(number) {
              if (!currentView()) return;
              next.disabled = true;
              feedback.textContent = 'Loading…';
              try {
                const params = new URLSearchParams({...filter,repository:project.repository,page:number});
                const result = await H.call('GET',projectApi(project)+'inbox?'+params);
                if (!currentView()) return;
                for (const item of result.items) {
                  if (seen.has(item.number)) continue;
                  seen.add(item.number);
                  const li = node('li'), open = button('#'+item.number+' '+item.title,()=>{
                    if (filter.kind === 'issues') openIssue(project,item,dialog);
                    else {
                      dialog.close();
                      H.workspace.reviewGithubPull(project.id,item.url);
                    }
                  });
                  const date = new Date(item.updated);
                  li.append(open,node('small',[item.state,item.author,Number.isFinite(+date) ? date.toLocaleDateString() : ''].filter(Boolean).join(' · '),'faint'));
                  rows.append(li);
                }
                page = number + 1;
                next.textContent = 'Load more';
                next.hidden = !result.more || page > 99;
                feedback.textContent = result.incomplete ? 'GitHub returned partial search results.' :
                  seen.size ? '' : result.more ? 'No matching items on this page.' : 'No matching items.';
              } catch (error) {
                if (!currentView()) return;
                feedback.textContent = error.message;
                next.textContent = 'Retry';
                next.hidden = false;
              } finally { next.disabled = false; }
            }
            return () => load(1);
          });
          const queue = pending.values();
          for (let i = 0; i < Math.min(pending.length,4); i++) void (async()=>{
            for (const load of queue) { if (!currentView()) return; await load(); }
          })();
        }
        async function refresh(filter) {
          const current = ++catalogRequest;
          request++;
          available = false;
          const controls = [repository,kind,state,involvement,order,search,searchButton,saved,name,saveView];
          controls.forEach(control=>{ control.disabled = true; });
          remove.disabled = true;
          target.replaceChildren();
          status.textContent = 'Finding GitHub repositories…';
          try {
            const result = await H.call('GET','/api/harness/projects/github');
            if (!dialog.open || catalogRequest !== current) return;
            projects = result.projects;
            repository.replaceChildren(new Option('All projects',''),...projects.map(project=>new Option(project.repository,project.repository)));
            setFilters(filter);
            available = true;
            controls.forEach(control=>{ control.disabled = false; });
            remove.disabled = !saved.value;
            showResults();
          } catch (error) { if (dialog.open && catalogRequest === current) status.textContent = error.message; }
        }
        repository.onchange = state.onchange = involvement.onchange = order.onchange = showResults;
        kind.onchange = () => { showInvolvement(involvement.value); showResults(); };
        searchButton.onclick = showResults;
        search.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); showResults(); } };
        field('[data-refresh]').onclick = () => refresh(available ? filters() : lastFilters);
        saved.onchange = () => {
          remove.disabled = !saved.value;
          const view = stored.find(view=>view.name===saved.value);
          if (view) { name.value = view.name; setFilters(view.filters); showResults(); }
        };
        saveView.onclick = () => {
          const label = name.value.trim();
          if (!label) { name.focus(); return; }
          if (stored.length === 20 && !stored.some(view=>view.name===label)) { status.textContent = 'Delete a view before saving another.'; return; }
          store([...stored.filter(view=>view.name!==label),{name:label,filters:filters()}],label);
        };
        remove.onclick = () => { store(stored.filter(view=>view.name!==saved.value),''); name.value = ''; };
        showViews();
        refresh(lastFilters);
      },
      onSubmit:()=>true
    });
  }
  H.on('start',()=>{
    document.querySelector('#tree').addEventListener('click',event=>{
      if (!event.target.closest('[data-add="ws-github-inbox"]')) return;
      event.preventDefault();
      event.stopPropagation();
      openInbox();
    },true);
  });
})();
