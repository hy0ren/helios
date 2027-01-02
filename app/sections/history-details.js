(function () {
  'use strict';
  const H=window.Helios, h=H.h, esc=h.esc;
  const decisionPath=id=>'#/command/timeline?decision='+encodeURIComponent(id);
  const endpoint=id=>'/api/harness/sessions/'+encodeURIComponent(id);
  const time=at=>new Date(at).toLocaleString([],{year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  const value=(scope,name)=>scope.querySelector(`[name="${name}"]`)?.value??'';
  const select=(name,label,choices)=>`<ui-select class="history-field" name="${name}" default-value="${esc(choices[0][0])}">
    <ui-select-label>${esc(label)}</ui-select-label>
    <ui-select-trigger><button type="button" class="input" aria-label="${esc(label)}"><ui-select-value></ui-select-value>${h.icon('chevron-down','s12')}</button></ui-select-trigger>
    <ui-select-content class="history-select" hidden>${choices.map(([val,text])=>`<ui-select-item value="${esc(val)}">${esc(text)}</ui-select-item>`).join('')}</ui-select-content>
  </ui-select>`;
  function replaceSelect(slot,name,label,choices) {
    const key=JSON.stringify(choices);
    if(slot.dataset.choices===key) return;
    slot.dataset.choices=key;
    const previous=value(slot,name);
    slot.innerHTML=select(name,label,choices);
    if(previous&&choices.some(([id])=>id===previous)) slot.firstElementChild.value=previous;
  }
  function decisionDetail(d,all) {
    const status=d.status==='confirmed'?'Confirmed decision':'Inferred preference';
    const sources=d.links.map(link=>{
      const type={mission:'Mission',project:'Project',chat:'Conversation',evidence:'Evidence'}[link.type];
      const href={mission:'#/command/missions?mission=',project:'#/projects/',chat:'#/chats/'}[link.type];
      const content=href?`<a href="${href+encodeURIComponent(link.ref)}">${esc(link.ref)}</a>`:esc(link.ref);
      return `<li>${type} · ${content}</li>`;
    });
    const revision=(id,label)=>{
      const entry=all.find(other=>other.id===id);
      return entry ? `<p>${label} <a href="${decisionPath(id)}">${esc(entry.text)}</a></p>` : '';
    };
    return `<article class="history-decision"><h2>${esc(d.text)}</h2>
      <p>${status} · <time datetime="${esc(d.at)}">${esc(time(d.at))}</time></p>
      <p class="history-rationale">${esc(d.reason)}</p>
      ${revision(d.supersedes,'Revises')}${revision(d.supersededBy,'Replaced by')}
      ${sources.length?`<ul aria-label="Decision sources">${sources.join('')}</ul>`:''}
      ${d.mission||d.supersededBy?'':'<button class="btn sm" type="button" data-history="revise-decision">Revise decision</button>'}</article>`;
  }
  function checkpointPreview(preview) {
    return (preview.repositories??[preview]).map(repository=>{
      const staged=new Set(repository.stagedPaths);
      return `<section><h3>${esc(repository.path)}</h3>
        <p>Saved commit ${esc(repository.commit.slice(0,12))} · Current commit ${esc((repository.currentCommit??repository.commit).slice(0,12))}</p>
        ${repository.paths.length ? `<ul>${repository.paths.map(path=>`<li>${esc(path)}${staged.has(path)?' · staged after restore':''}</li>`).join('')}</ul>`
          : '<p>The working files match this checkpoint.</p>'}</section>`;
    }).join('');
  }
  function mountDetails(root,signal) {
    const decision=root.querySelector('[data-decision-detail]'), picker=root.querySelector('[data-checkpoint-picker]');
    const status=root.querySelector('[data-checkpoint-status]'), rows=root.querySelector('[data-checkpoint-rows]');
    let modal, decisions=[], checkpoints=[], checkpointRequest=0;
    const active=()=>decisions.find(d=>d.id===H.query.decision);
    signal.addEventListener('abort',()=>modal?.remove(),{once:true});
    function dialog(title,fields,submit,save) {
      if(modal||signal.aborted) return;
      const back=document.activeElement, node=modal=document.createElement('ui-dialog');
      node.className='history-dialog';
      node.innerHTML=`<ui-dialog-backdrop hidden></ui-dialog-backdrop><ui-dialog-content hidden>
        <ui-dialog-title as-child><h2>${esc(title)}</h2></ui-dialog-title>
        <form><div class="history-dialog-fields">${fields}</div><p role="alert" hidden></p>
          <div class="history-dialog-actions">
            <ui-dialog-close><button type="button" class="btn btn-ghost">${save?'Cancel':'Close'}</button></ui-dialog-close>
            ${save?`<ui-button><button type="submit" class="btn btn-primary">${esc(submit)}</button></ui-button>`:''}
          </div>
        </form></ui-dialog-content>`;
      const form=node.querySelector('form'), error=node.querySelector('[role="alert"]');
      const close=form.querySelector('ui-dialog-close button'), confirm=form.querySelector('[type="submit"]');
      let pending=false, confirmed;
      node.addEventListener('openchange',event=>{ if(!event.detail.value&&pending) event.preventDefault(); });
      node.addEventListener('openchangecomplete',event=>{
        if(event.detail.value) return;
        modal=null;
        node.remove();
        if(back?.isConnected) back.focus({preventScroll:true});
        if(confirmed) confirmed();
      });
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(!save||pending) return;
        pending=close.disabled=confirm.disabled=true;
        error.hidden=true;
        try { confirmed=await save(form); }
        catch(e) {
          error.textContent=e.name==='NotAllowedError'?'Confirmation cancelled.':e.message;
          error.hidden=false;
          return;
        } finally { pending=close.disabled=confirm.disabled=false; }
        if(!signal.aborted&&confirmed!==false) node.open=false;
      });
      document.body.append(node);
      customElements.whenDefined('ui-dialog-content').then(()=>{ if(modal===node&&!signal.aborted) node.open=true; });
    }
    function editDecision(original) {
      const values=type=>(original?.links??[]).filter(l=>l.type===type).map(l=>l.ref).join('\n');
      const field=(label,name,max,content,required=false)=>`<ui-field class="history-field"><ui-field-label for="history-field-${name}">${label}</ui-field-label>
        <ui-textarea><textarea id="history-field-${name}" class="input" name="${name}" rows="2" maxlength="${max}" ${required?'required':''}>${esc(content)}</textarea></ui-textarea></ui-field>`;
      const confirmed=['confirmed','Confirmed decision'], inferred=['inferred','Inferred preference'];
      dialog(original?'Revise decision':'Record decision',
        field('Decision','text',2000,original?.text??'',true)+field('Reason','reason',4000,original?.reason??'',true)+
        select('status','Confirmation',original?.status==='inferred'?[inferred,confirmed]:[confirmed,inferred])+
        `<details><summary>Link sources</summary><p>Enter one ID or evidence reference per line. Find IDs at the end of a source’s address.</p>
          ${field('Mission IDs','mission',2000,values('mission'))}${field('Project IDs','project',2000,values('project'))}
          ${field('Conversation IDs','chat',2000,values('chat'))}${field('Evidence references','evidence',3000,values('evidence'))}</details>`,
        'Save decision',async form=>{
          const links=['mission','project','chat','evidence'].flatMap(type=>value(form,type).split('\n').map(s=>s.trim())
            .filter(Boolean).map(ref=>({type,ref})));
          const saved=await H.call('POST','/api/decisions',{links,status:value(form,'status'),text:value(form,'text'),
            reason:value(form,'reason'),...(original?{supersedes:original.id}:{})},undefined,signal);
          return ()=>{ location.hash=decisionPath(saved.id); };
        });
    }
    async function readDecision() {
      decision.hidden=false;
      decision.textContent='Loading decision…';
      try {
        ({decisions}=await H.call('GET','/api/decisions',undefined,undefined,signal));
        if(signal.aborted) return;
        const record=active();
        if(record) decision.innerHTML=decisionDetail(record,decisions);
        else decision.textContent='This decision is unavailable.';
      } catch(error) { if(!signal.aborted) decision.textContent=error.message; }
    }
    async function loadCheckpoints(id) {
      const request=++checkpointRequest;
      checkpoints=[];
      rows.replaceChildren();
      status.textContent=id?'Loading saved checkpoints…':'Choose a project conversation.';
      if(!id) return;
      try {
        const saved=await H.call('GET',endpoint(id)+'/checkpoints',undefined,undefined,signal);
        if(request!==checkpointRequest||signal.aborted) return;
        checkpoints=saved;
        status.textContent=saved.length?`${saved.length} saved checkpoint${saved.length===1?'':'s'}.`:
          'No saved checkpoints. Look for older files in Git history or a backup.';
        rows.innerHTML=saved.map(entry=>`<article class="history-checkpoint">
          <div><strong>${esc(entry.label)}</strong><span>${esc(time(entry.createdAt))} · ${esc(entry.commit.slice(0,12))}</span></div>
          <button class="btn sm" type="button" data-checkpoint="${esc(entry.id)}" aria-label="Preview ${esc(entry.label)}">Preview</button>
        </article>`).join('');
      } catch(error) { if(request===checkpointRequest&&!signal.aborted) status.textContent=error.message; }
    }
    async function previewCheckpoint(control) {
      const id=value(picker,'session'), saved=checkpoints.find(c=>c.id===control.dataset.checkpoint);
      if(!id||!saved) return;
      const request=checkpointRequest, git=endpoint(id)+'/git';
      control.disabled=true;
      try {
        const preview=await H.call('POST',git+'/preview-restore',{checkpoint:saved.id},undefined,signal);
        if(signal.aborted||request!==checkpointRequest) return;
        control.disabled=false;
        dialog('Checkpoint · '+saved.label,`<p>Review the saved and current project states. A restore saves the current edits in a recovery checkpoint before changing files.</p>
          ${checkpointPreview(preview)}<a href="#/chats/${encodeURIComponent(id)}">Open project conversation</a>`,
          'Confirm restore',preview.paths.length?async()=>{
            const input={checkpoint:saved.id,revision:preview.revision};
            let result;
            if(window.heliosDesktop?.restoreCheckpoint) {
              result=await window.heliosDesktop.restoreCheckpoint(id,input);
              if(result.cancelled) return false;
              if(!result.ok) throw Error(result.error);
            } else {
              const step=await H.auth.stepUp();
              if(signal.aborted) return false;
              result=await H.call('POST',git+'/submit-restore',input,{'X-Helios-StepUp':step},signal);
            }
            return ()=>{ H.toast('Restored checkpoint. Recovery checkpoint “'+result.recovery.label+'” saved.'); loadCheckpoints(id); };
          }:null);
      } catch(error) { if(!signal.aborted) status.textContent=error.message; }
      finally { control.disabled=false; }
    }
    if(H.query.decision) readDecision();
    return {editDecision,active,previewCheckpoint,sessions(sources) {
      const previous=value(picker,'session');
      const select=picker.firstElementChild;
      replaceSelect(picker,'session','Project conversation',[['','Choose a conversation'],...sources.map(s=>[s.id,s.title])]);
      if(select!==picker.firstElementChild) {
        picker.firstElementChild.addEventListener('valuechange',event=>loadCheckpoints(event.detail.value));
      }
      if(previous&&!sources.some(s=>s.id===previous)) loadCheckpoints('');
    }};
  }
  H.timeMachine={replaceSelect,mountDetails,time,value};
})();
