/* Authorization for prototype action dispatch. A production executor must enforce this server-side too. */
(function () {
  'use strict';
  const H = window.Helios, KEY = 'helios.permissions.v1';
  const actions = {'read':'Read connected sources','draft':'Prepare drafts','local.write':'Organize local notes','send':'Send messages or applications','calendar.write':'Change calendar events','install':'Install tools or skills','purchase':'Buy products or subscriptions','money.move':'Move money or trade','delete':'Delete source records','publish':'Publish externally'};
  const builtins = new Set(['scout','ledger','sketch','builder','lister','recruiter','tailor','reader','scribe','herald','librarian','sync','triage']);
  // Finances are read-only: no agent spends or moves money, whatever is saved or approved.
  const MONEY = ['purchase','money.move'];
  let saved = {};
  const validId = id => typeof id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !['constructor','prototype','__proto__'].includes(id);
  function validate(value) {
    if (!value || value.version !== 1 || !value.limits || typeof value.limits !== 'object' || Array.isArray(value.limits)) return {};
    const clean = {};
    Object.entries(value.limits).forEach(([id, limits]) => {
      if (!validId(id) || !limits || typeof limits !== 'object' || Array.isArray(limits)) return;
      clean[id] = Object.fromEntries(Object.entries(limits).filter(([a,v]) => Object.hasOwn(actions,a) && ['allow','ask','deny'].includes(v)));
    });
    return clean;
  }
  try { saved = validate(JSON.parse(localStorage.getItem(KEY))); } catch (_) {}
  const known = id => H.data.list('agents').some(a => a.id === id);
  function decision(id, action) {
    if (!known(id) || !Object.hasOwn(actions, action)) return 'deny';
    // Live: the brain's policy.decision for this agent, sent with its record.
    if (H.live) { const a = H.data.list('agents').find(x => x.id === id); return (a && a.perms && a.perms[action]) || 'deny'; }
    if ((id === 'recruiter' && action === 'send') || MONEY.includes(action)) return 'deny';
    const override = saved[id] && saved[id][action];
    if (action === 'install') return override === 'deny' ? 'deny' : 'ask';
    return override || (builtins.has(id) && ['read','draft','local.write'].includes(action) ? 'allow' : 'ask');
  }
  const reason = (id, action, verdict) => id === 'recruiter' && action === 'send' ? 'Recruiter drafts applications and messages, but never sends them. Send them yourself in the source app.' : MONEY.includes(action) ? 'Finances are read-only. No agent can buy, pay, move money or trade. Do it yourself in your bank, broker or the store.' : verdict === 'deny' ? 'This action is forbidden by the agent’s permissions.' : 'Your explicit approval is required for this action.';
  const audit = [];
  function execute(id, action, options, run) {
    const verdict = decision(id, action), ok = verdict === 'allow' || (verdict === 'ask' && options && options.approved === true);
    audit.push({id:'policy-' + (audit.length + 1),agentId:id,action,decision:verdict,approved:!!(options && options.approved),ok,detail:options && options.detail || '',at:new Date().toISOString()});
    if (!ok) { H.toast(reason(id,action,verdict)); return {ok:false, decision:verdict}; }
    if (typeof run === 'function') run();
    return {ok:true, decision:verdict};
  }
  function request(id, action, detail, run) {
    const verdict = decision(id,action);
    if (verdict !== 'ask') return execute(id,action,{detail},run);
    H.openDialog({title:'Approve ' + (actions[action] || action).toLowerCase(),text: detail,fields:'<p>This approval applies only to this action. It does not change the agent’s permissions.</p>',submit:'Approve',onSubmit(){execute(id,action,{approved:true,detail},run);return true;}});
    return {ok:false,decision:'ask'};
  }
  function set(id, limits) {
    if (!known(id) || !validId(id) || !limits || typeof limits !== 'object' || Object.entries(limits).some(([a,v]) => !Object.hasOwn(actions,a) || !['allow','ask','deny'].includes(v))) throw new TypeError('Invalid agent permissions');
    if (H.live) { H.call('PATCH','/api/agents/'+id,{limits}).then(()=>H.toast('Saved permissions')).catch(e=>H.toast(e.message)); return; }
    saved[id] = {...limits};
    // Persist only effective values, so protected rules cannot be weakened through storage or editing.
    Object.keys(saved[id]).forEach(a => { saved[id][a] = decision(id,a); });
    try { localStorage.setItem(KEY,JSON.stringify({version:1,limits:saved})); } catch (_) { H.toast('Permissions saved for this session. Browser storage is unavailable.'); }
    H.emit('policy',{id});
  }
  H.policy = {actions,decision,execute,request,set,validate,audit:()=>audit.slice(),reason};
  const esc = H.h.esc;
  function permissionView(ctx) {
    const id = ctx.page.split(':')[1], agent = H.data.list('agents').find(a => a.id === id);
    if (!agent) return H.h.empty('This agent no longer exists.');
    const groups = [['allow','Autonomous'],['ask','Needs your approval'],['deny','Never']];
    const panels = groups.map(([verdict,label]) => H.h.panel(label,'', '<ul>' + Object.entries(actions).filter(([a])=>decision(id,a)===verdict).map(([,text])=>'<li>'+esc(text)+'</li>').join('') + '</ul>',{status:'none'})).join('');
    return H.h.pageHead(esc(agent.n) + ' permissions','These rules apply whenever this agent dispatches an action.',H.h.button('Edit limits',{attrs:'data-permission-edit="'+esc(id)+'"'})) + '<p class="permission-invariants">Every agent needs approval for installs. No agent buys, pays, moves money or trades. Recruiter never sends.</p><div class="permission-grid">'+panels+'</div>';
  }
  function edit(id) {
    const agent = H.data.list('agents').find(a=>a.id===id); if (!agent) return;
    H.openDialog({title:agent.n+' permissions',text:'Choose a limit for each action. Protected rules remain enforced.', fields:Object.entries(actions).map(([a,label])=>{
      const fixed = (id==='recruiter'&&a==='send') || MONEY.includes(a);
      return '<label class="field"><span>'+esc(label)+'</span><select class="input" name="'+a+'"'+(fixed?' disabled':'')+'>'+['allow','ask','deny'].filter(v=>!(a==='install'&&v==='allow')&&(!fixed||v==='deny')).map(v=>'<option value="'+v+'"'+(decision(id,a)===v?' selected':'')+'>'+({allow:'Autonomous',ask:'Ask me',deny:'Never'})[v]+'</option>').join('')+'</select></label>';
    }).join(''),submit:'Save permissions',onSubmit(form){set(id,Object.fromEntries(Object.keys(actions).map(a=>[a,form.elements.namedItem(a).value])));H.rerender();return true;}});
  }
  function settings() {
    H.openDialog({title:'Settings',text:'Agent permissions',fields:'<p>Installs always need your approval. Finances are read-only: no agent buys, pays, moves money or trades. Recruiter drafts but never sends applications or messages.</p><p>Review or edit each agent’s autonomous actions, approval requirements and forbidden actions in Agent city.</p><div class="rows">'+H.data.list('agents').map(a=>'<button type="button" class="row" data-permission-open="'+esc(a.id)+'">'+esc(a.n)+' permissions</button>').join('')+'</div>'+(H.live?'<h3 class="set-h">Phone</h3><p>Add your iPhone. It opens Helios over Tailscale and signs in with Face ID.</p><button type="button" class="btn sm" data-pair>Add phone</button><div class="set-pair" aria-live="polite"></div>':''),submit:'Done',onSubmit(){return true;}});
  }
  // Add phone: a native dialog (desktop, in Electron's main process) or a passkey step-up mints a one-time link, valid 10 minutes.
  document.addEventListener('click',async e=>{
    const b=e.target.closest('[data-pair]');if(!b)return;
    const out=b.parentElement.querySelector('.set-pair');b.disabled=true;out.textContent='';
    try{
      let r;
      if(window.heliosDesktop&&window.heliosDesktop.pair){r=await window.heliosDesktop.pair();if(!r.ok){if(!r.cancelled)throw new Error(r.error);return;}}
      else{const res=await fetch('/api/auth/pair',{method:'POST',credentials:'same-origin',headers:Object.assign({'content-type':'application/json','X-Helios-StepUp':await H.auth.stepUp()},H.auth.headers()),body:'{}'});r=await res.json().catch(()=>({}));if(!res.ok)throw new Error(r.error||'Helios answered '+res.status);}
      const until=new Date(r.expiresAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      out.innerHTML='<label class="set-link">Pairing link<input class="input" readonly value="'+esc(r.url)+'"></label><p class="set-hint">Open it on your iPhone with Tailscale on, before '+esc(until)+'. It works once.</p><button type="button" class="btn sm" data-pair-copy>Copy link</button>';
    }catch(err){out.textContent=err&&err.name==='NotAllowedError'?'The passkey check was cancelled. No link was made.':(err&&err.message)||'Couldn’t make a pairing link';}
    finally{b.disabled=false;}
  });
  document.addEventListener('click',e=>{const b=e.target.closest('[data-pair-copy]');if(!b)return;const v=b.parentElement.querySelector('.set-link input').value;navigator.clipboard.writeText(v).then(()=>H.toast('Copied pairing link'),()=>H.toast('Couldn’t copy. Select the link and copy it.'));});
  H.openSettings = settings;
  H.openPermissions = id => { if (!known(id)) return; H.addViews('agents',{['permissions:'+id]:{render:permissionView}});H.navigate('agents','permissions:'+id); };
  document.addEventListener('click',e=>{
    const editButton=e.target.closest('[data-permission-edit]');if(editButton) edit(editButton.dataset.permissionEdit);
    const open=e.target.closest('[data-permission-open]');if(open){const d=open.closest('dialog');if(d)d.close();H.openPermissions(open.dataset.permissionOpen);}
  });
  // Bulk sync and linking skills can install software: show the exact requested scope first.
  const approvedEvents = new WeakSet();
  document.addEventListener('click', e => {
    if(approvedEvents.has(e)||H.live)return; // live: the brain's install approval guards tool sync (Plugins)
    const b=e.target.closest('[data-th="sync"],[data-th="push"],[data-th="install"],[data-inst],[data-share],[data-tv="sync"]');
    if(!b)return;
    e.preventDefault();e.stopImmediatePropagation();
    const label=(b.textContent || b.getAttribute('aria-label') || 'Install tool configuration').trim();
    const row=b.closest('tr,section,.th-side');
    const detail=label + '. ' + (row ? row.textContent.replace(/\s+/g,' ').trim().slice(0,350) : 'Apply the selected skill or MCP configuration to the selected coding tools.');
    request('sync','install',detail,()=>{if(!b.isConnected)return;const replay=new MouseEvent('click',{bubbles:true,cancelable:true});approvedEvents.add(replay);b.dispatchEvent(replay);});
  },true);
  H.on('start',()=>{
    const base=H.compose;
    H.compose=function(prompt,context){
      const q=String(prompt||''), c=typeof context==='string'?context:JSON.stringify(context||{});
      if(/^\s*send\b/i.test(q) && /recruit|intern|application|fathom|brightline|northbeam/i.test(c+' '+q))return reason('recruiter','send','deny');
      if(/^\s*(transfer|pay|trade|move money|buy|purchase)\b/i.test(q))return reason('ledger','money.move','deny');
      if(/^\s*install\b/i.test(q))return 'This action needs your explicit approval. Open the tool or agent page to review the exact action and approve it there.';
      return base.apply(this,arguments);
    };
  });
  H.addViews('agents',{permissions:{render:permissionView}});
  H.on('start',()=>H.data.list('agents').forEach(a=>H.addViews('agents',{['permissions:'+a.id]:{render:permissionView}})));
})();
