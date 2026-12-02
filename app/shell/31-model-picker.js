(function () {
  'use strict';
  const H = window.Helios;
  const defaults = {
    choices:{claude:'sonnet',codex:'',antigravity:'',general:'local-general',coder:'local-coder'},
    claude:['opus','sonnet','haiku'],codex:[],antigravity:[],
    local:[{id:'local-general',name:'Helios General',role:'general',loaded:true},{id:'local-coder',name:'Helios Coder',role:'coder',loaded:true}]
  };
  const keys = {Claude:'claude',Codex:'codex',Antigravity:'antigravity','Local general':'general','Local coder':'coder'};
  const cloud = new Set(['claude','codex','antigravity']);
  const exactCaps = new Map();
  let active;
  function validModel(value) { return typeof value==='string' && /^[A-Za-z0-9][\w.:-]{0,79}$/.test(value); }
  H.acceptsChatModel = (provider,model) => cloud.has(keys[provider]) && validModel(model);
  H.exactModelCaps = (provider,model) => exactCaps.get(provider+'\n'+model)?.value;
  H.loadExactModelCaps = (provider,model) => {
    if (!H.live || !H.acceptsChatModel(provider,model)) return Promise.resolve(null);
    const key=provider+'\n'+model;
    const cached=exactCaps.get(key);
    if (cached && cached.expires>Date.now()) return cached.pending;
    const entry={expires:Date.now()+300_000};
    entry.pending=H.call('GET','/api/models/capabilities?'+new URLSearchParams({provider:keys[provider],model}))
      .then(result=>(entry.value=result),()=>{
        if (exactCaps.get(key)===entry) exactCaps.delete(key);
        return null;
      });
    exactCaps.delete(key);
    if (exactCaps.size>=24) exactCaps.delete(exactCaps.keys().next().value);
    exactCaps.set(key,entry);
    return entry.pending;
  };

  /* The picker opens inside the chat box it belongs to, above the text: search, a flat list of models, then intelligence.
     Arrows move, left and right set intelligence, Enter uses the highlighted model, Esc leaves it as it was. */
  const esc = H.h.esc, ic = H.icon;
  const FEATURES = {
    thinking:['cpu','Reasons before answering','arc'], fast:['bolt','Fast mode','gold'], ultra:['star','Ultra','gold'],
    mac:['home','Stays on this Mac','go'], code:['terminal','Made for code',''], free:['globe','Free providers','']
  };
  let lastClose = {anchor:null,at:0};
  function openPicker(anchor,current,set,thinking,setThinking,extra,win,focusEffort) {
    if (lastClose.anchor===anchor && performance.now()-lastClose.at<400) return;
    if (active?.open) active.cancel();
    const scoped = typeof win?.apply==='function';
    const project = scoped && !win.chat;
    const flag = key=>win?.flag ? !!win.flag(key) : H.prefs.flag(key);
    const flagDraft = {};
    let catalog = defaults, registry = {}, loading = H.live, busy = false, rows = [], shown = [], hi = 0, within = '', wanted = thinking || H.prefs.effort(), sequence = 0, view;
    const host = anchor.closest('.composer') || anchor.closest('.minichat,.ws-win,.cx,.page,#panel-wrap')?.querySelector('.composer');
    const box = document.createElement('div');
    box.className = 'mp' + (host ? '' : ' mp-float');
    box.setAttribute('role','group'); box.setAttribute('aria-label','Model and intelligence');
    box.innerHTML =
      '<div class="mp-search"><button type="button" class="mp-back" aria-label="All providers" hidden>'+ic('chevron-left','s16')+'</button>'+ic('search','s16 mp-glass')+'<input class="mp-q" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="mp-list" aria-label="Search models" placeholder="Search models…" spellcheck="false" autocomplete="off" maxlength="80"><kbd>esc</kbd></div>'+
      '<div class="mp-list" id="mp-list" role="listbox" aria-label="Models"></div>'+
      '<div class="mp-tune"><span class="mp-tune-label">Intelligence</span><div class="mp-bars" role="radiogroup" aria-label="Intelligence"></div><span class="mp-level"></span><div class="mp-flags" role="group" aria-label="Model options"></div>'+
      '<span class="mp-status" role="status"></span><button type="button" class="mp-add" hidden>'+ic('plus','s12')+'Add local model</button>'+
      '<span class="mp-keys" aria-hidden="true"><kbd>↑↓</kbd> move <kbd>←→</kbd> intelligence <kbd>↵</kbd> use</span></div>';
    const $ = sel=>box.querySelector(sel);
    const q = $('.mp-q'), list = $('.mp-list'), bars = $('.mp-bars'), level = $('.mp-level'), flags = $('.mp-flags'), status = $('.mp-status'), add = $('.mp-add');
    const named = id=>id.charAt(0).toUpperCase()+id.slice(1);
    const choice = key=>String(catalog.choices?.[key] || '');
    const selectedModel = (name,key)=>scoped && cloud.has(key) ? (name===current ? win.model || '' : null) : choice(key);
    function build() {
      const out = [], seen = new Set(), push = row=>{
        const id = row.provider+'\n'+row.model; if (seen.has(id)) return; seen.add(id);
        row.active = row.model===(selectedModel(row.provider,keys[row.provider]) ?? '') || !keys[row.provider];
        row.current = row.provider===current && row.active;
        out.push(row);
      };
      for (const [name,about] of H.MODELS) {
        const key = keys[name];
        if (cloud.has(key) && !scoped && !catalog.choices) push({provider:name,model:'',name,about});   /* no saved choices to change: the provider alone */
        else if (cloud.has(key)) {
          if (scoped || key!=='claude' || !choice(key)) push({provider:name,model:'',name,note:scoped ? 'Chat default' : 'Default',about});
          for (const item of registry[key]?.models || []) { const label = item.label || item.id; push({provider:name,model:item.id,name:key==='claude' && !/^claude/i.test(label) ? 'Claude '+label : label}); }
          for (const id of catalog[key] || []) push({provider:name,model:id,name:key==='claude' ? 'Claude '+named(id) : id});
          const saved = selectedModel(name,key); if (saved) push({provider:name,model:saved,name:saved});
        } else if (key==='general' || key==='coder') {
          const items = (catalog.local || []).filter(item=>item.role===key);
          for (const item of items) push({provider:name,model:item.id,name:item.name,note:item.state==='downloading' ? 'Downloading' : item.state==='failed' ? 'Failed' : item.loaded ? (key==='coder' ? 'Coder' : 'General') : 'Not loaded',
            disabled:item.state==='downloading' || item.state==='failed'});
          if (!items.length) push({provider:name,model:'',name,note:'No model yet'});
        } else push({provider:name,model:'',name,about});
      }
      for (const item of extra || []) if (item.label && !H.MODELS.some(m=>m[0]===item.label)) push({provider:item.label,model:'',name:item.label,note:'Coding tool'});
      return out;
    }
    function features(row) {
      const key = keys[row.provider], v = H.effortView(row.provider,wanted,{flag:()=>false}), out = [];
      if (v.levels.length>1 || v.toggles.some(t=>t.key==='thinking')) out.push('thinking');
      if (v.toggles.some(t=>t.key==='fast')) out.push('fast');
      if (v.toggles.some(t=>t.key==='ultra')) out.push('ultra');
      if (key==='coder' || key==='codex') out.push('code');
      if (key==='general' || key==='coder') out.push('mac');
      if (row.provider==='Free') out.push('free');
      return out;
    }
    /* One row per provider; a provider with several models opens them. */
    function providers() {
      const out = [];
      for (const row of rows) {
        let group = out.find(g=>g.provider===row.provider);
        if (!group) out.push(group = {provider:row.provider,name:row.provider,items:[]});
        group.items.push(row);
      }
      for (const group of out) {
        const pick = group.items.find(row=>row.active) || group.items[0];
        Object.assign(group,{model:pick.model,current:group.provider===current,disabled:group.items.every(row=>row.disabled),
          note:group.items.length>1 ? (pick.name===group.provider ? pick.note : pick.name.replace(group.provider+' ','')) : pick.name===group.provider ? pick.note : pick.name});
      }
      return out;
    }
    function open(provider) {
      const from = within || current;
      within = provider; q.value = '';
      box.classList.toggle('mp-in',!!provider);
      $('.mp-back').hidden = !provider;
      q.placeholder = provider ? 'Search '+provider+' models…' : 'Search models…';
      render(provider ? row=>row.current || row.active : row=>row.provider===from);
    }
    function render(want) {
      const text = q.value.trim(), needle = text.toLowerCase();
      shown = needle ? rows.filter(row=>(!within || row.provider===within) && [row.name,row.provider,row.model,row.note].join(' ').toLowerCase().includes(needle))
        : within ? rows.filter(row=>row.provider===within) : providers();
      if (want) hi = Math.max(shown.findIndex(want),0);
      if (validModel(text) && (/[\d.:-]/.test(text) || !shown.length) && !rows.some(row=>row.model===text)) for (const name of ['Claude','Codex','Antigravity'].filter(name=>!within || name===within))
        shown.push({provider:name,model:text,name:text,note:'Custom with '+name});
      list.replaceChildren(...shown.map((row,i)=>{
        const el = document.createElement('div');
        el.className = 'mp-row'; el.id = 'mp-o'+i; el.dataset.i = i;
        el.setAttribute('role','option'); el.setAttribute('aria-selected',String(i===hi));
        el.setAttribute('aria-label',[row.name,row.note,row.name.startsWith(row.provider) ? '' : row.provider].filter(Boolean).join(', '));
        if (row.disabled) el.setAttribute('aria-disabled','true');
        el.innerHTML = '<span class="mp-logo">'+(H.modelLogo?.(row.provider) || '')+'</span><span class="mp-name">'+esc(row.name)+'</span>'+
          (row.note ? '<span class="mp-note">'+esc(row.note)+'</span>' : '')+(row.current ? '<span class="mp-on">'+ic('check','s12')+'</span>' : '')+
          '<span class="mp-feats">'+features(row).map(f=>'<span class="mp-feat '+FEATURES[f][2]+'" data-tip="'+FEATURES[f][1]+'">'+ic(FEATURES[f][0],'s12')+'</span>').join('')+'</span>'+
          (row.items?.length>1 ? '<span class="mp-more">'+ic('chevron-right','s16')+'</span>' : '');
        if (row.items?.length>1) el.setAttribute('aria-haspopup','listbox');
        return el;
      }));
      if (!shown.length) list.innerHTML = '<p class="mp-empty">'+(loading ? 'Loading models…' : 'No models match. Type a full model ID to use it.')+'</p>';
      move(0);
    }
    function move(step,pointer) {
      if (!shown.length) { q.removeAttribute('aria-activedescendant'); tune(); return; }
      let i = Math.min(Math.max(hi,0),shown.length-1);
      if (step) for (let n=0; n<shown.length; n++) { i = (i+step+shown.length)%shown.length; if (!shown[i].disabled) break; }
      else if (shown[i].disabled) { const ok = shown.findIndex(row=>!row.disabled); if (ok>=0) i = ok; }
      hi = i;
      list.querySelectorAll('.mp-row').forEach(el=>el.setAttribute('aria-selected',String(+el.dataset.i===hi)));
      const el = list.querySelector('#mp-o'+hi);
      q.setAttribute('aria-activedescendant','mp-o'+hi);
      if (!pointer) el?.scrollIntoView({block:'nearest'});   /* the mouse already sees its row: scrolling would slide another under it */
      tune();
    }
    const capsFor = row=>H.live && cloud.has(keys[row.provider]) && validModel(row.model || (scoped ? choice(keys[row.provider]) : '')) ?
      H.loadExactModelCaps(row.provider,row.model || choice(keys[row.provider])) : Promise.resolve(null);
    const viewFor = (row,caps)=>!project || keys[row.provider] || row.provider==='Auto' || row.provider==='Free' ?
      H.effortView(row.provider,wanted,{flag:k=>Object.hasOwn(flagDraft,k) ? flagDraft[k] : flag(k),...(caps ? {capabilities:caps} : {})}) : {levels:[],toggles:[],shown:''};
    async function tune() {
      const row = shown[hi], number = ++sequence;
      if (!row) { view = {levels:[],toggles:[],shown:''}; paintTune(); return; }
      const exact = H.exactModelCaps(row.provider,row.model || choice(keys[row.provider]));
      view = viewFor(row,exact);
      paintTune();
      const caps = exact ? null : await capsFor(row);
      if (caps && number===sequence && active===handle) { view = viewFor(row,caps); paintTune(); }
    }
    function paintTune() {
      $('.mp-tune-label').hidden = bars.hidden = level.hidden = !view.levels.length;
      const at = view.levels.indexOf(view.shown);
      bars.replaceChildren(...view.levels.map((name,i)=>{
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mp-bar'; b.style.setProperty('--h',(6+i*12/Math.max(view.levels.length-1,1))+'px');
        b.setAttribute('role','radio'); b.setAttribute('aria-label',name); b.setAttribute('aria-checked',String(i===at)); b.tabIndex = i===at ? 0 : -1;
        b.classList.toggle('lit',i<=at);
        b.onclick = ()=>{ wanted = name; tune(); q.focus(); };
        return b;
      }));
      level.textContent = view.shown || '';
      flags.replaceChildren(...view.toggles.map(toggle=>{
        const label = document.createElement('label'), input = document.createElement('input');
        input.type = 'checkbox'; input.checked = toggle.on; input.name = toggle.key;
        input.onchange = ()=>{ flagDraft[toggle.key] = input.checked; q.focus(); };
        label.className = 'mp-flag'; label.append(input,toggle.label);
        if (toggle.note) { const note = document.createElement('small'); note.textContent = toggle.note; label.append(note); label.dataset.tip = toggle.note; }
        return label;
      }));
    }
    function stepLevel(step) {
      if (!view?.levels.length) return;
      const at = Math.max(view.levels.indexOf(view.shown),0), next = view.levels[Math.min(Math.max(at+step,0),view.levels.length-1)];
      if (next) { wanted = next; tune(); }
    }
    async function commit(row) {
      if (row?.items) { if (row.items.length>1) return open(row.provider); row = row.items[0]; }
      if (!row || row.disabled || loading || busy) return;
      busy = true; status.textContent = '';
      const name = row.provider, key = keys[name], local = key==='general' || key==='coder';
      try {
        const v = viewFor(row,await capsFor(row));
        const effort = v.levels.length ? wanted : undefined;
        const chosen = Object.fromEntries(v.toggles.filter(t=>Object.hasOwn(flagDraft,t.key)).map(t=>[t.key,flagDraft[t.key]]));
        let ok = true;
        if (H.live && key && (!scoped || local) && row.model!==choice(key) && (row.model || !local)) {
          await H.call('PATCH','/api/model-choices',{[key]:row.model});
          await H.refreshModelCaps?.();
        }
        if (scoped) ok = await win.apply({provider:name,model:row.model || '',effort,flags:chosen});
        else {
          if (name!==current) set(name);
          if (effort && effort!==thinking) setThinking(effort);
          for (const [k,on] of Object.entries(chosen)) H.prefs.set(k,on ? '1' : '');
        }
        if (ok!==false) close();
      } catch (error) { status.textContent = error.message; }
      busy = false;
    }
    function close(cancelled) {
      if (!handle.open) return;
      handle.open = false; active = null;
      document.removeEventListener('pointerdown',outside,true);
      anchor.setAttribute('aria-expanded','false');
      box.remove();
      if (cancelled || box.contains(document.activeElement) || document.activeElement===document.body)
        (host?.querySelector('textarea') || anchor).focus({preventScroll:true});
    }
    function outside(e) {
      if (box.contains(e.target)) return;
      if (anchor.contains(e.target)) lastClose = {anchor,at:performance.now()};
      close(true);
    }
    box.addEventListener('keydown',e=>{
      const inInput = e.target===q;
      if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      else if (e.key==='Backspace' && inInput && within && !q.value) { e.preventDefault(); open(''); }
      else if (e.key==='ArrowDown' || e.key==='ArrowUp') { e.preventDefault(); move(e.key==='ArrowDown' ? 1 : -1); }
      else if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key) && (!inInput || !q.value)) { e.preventDefault(); stepLevel({ArrowLeft:-1,ArrowRight:1,Home:-9,End:9}[e.key]); if (!inInput) bars.querySelector('[aria-checked=true]')?.focus(); }
      else if (e.key==='Enter' && !e.target.closest('.mp-add')) { e.preventDefault(); commit(shown[hi]); }
    });
    q.addEventListener('input',()=>{ hi = 0; render(); });
    list.addEventListener('pointermove',e=>{ const el = e.target.closest('.mp-row'); if (el && +el.dataset.i!==hi && el.getAttribute('aria-disabled')!=='true') { hi = +el.dataset.i; move(0,true); } });
    list.addEventListener('mousedown',e=>e.preventDefault());   /* rows never take focus: typing and arrows stay in the search */
    list.addEventListener('click',e=>{ const el = e.target.closest('.mp-row'); if (el) commit(shown[+el.dataset.i]); });
    add.onclick = ()=>{ close(); H.addLocalModel(); };
    $('.mp-back').onclick = ()=>{ open(''); q.focus(); };
    const handle = active = {open:true,cancel:()=>close(true)};
    if (host) { const input = host.querySelector(':scope>.comp-input'); input ? input.before(box) : host.prepend(box); }
    else {
      const r = anchor.getBoundingClientRect();
      box.style.left = Math.max(8,Math.min(r.left,innerWidth-Math.min(560,innerWidth-16)-8))+'px';
      box.style.bottom = (innerHeight-r.top+6)+'px';
      document.body.append(box);
    }
    anchor.setAttribute('aria-expanded','true');
    document.addEventListener('pointerdown',outside,true);
    q.focus({preventScroll:true});
    const start = ()=>{
      rows = build();
      add.hidden = !H.live || !H.addLocalModel;
      if (!rows.some(row=>row.current)) { const first = rows.find(row=>row.provider===current); if (first) first.current = true; }
      open(focusEffort && rows.filter(row=>row.provider===current).length>1 ? current : '');   /* /effort opens at the model in use */
      if (focusEffort) bars.querySelector('[aria-checked=true]')?.focus();
    };
    if (H.live) {
      status.textContent = 'Loading models…';
      render();
      Promise.all([H.call('GET','/api/model-choices').catch(()=>null),H.call('GET','/api/agent-models').catch(()=>null)]).then(([choices,models])=>{
        if (!handle.open) return;
        catalog = choices || {local:[]}; registry = models || {}; loading = false; status.textContent = '';
        start();
      });
    } else start();
  }
  H.modelMenu = openPicker;
  H.effortMenu = (anchor,current,effort,set,setProvider=()=>{})=>openPicker(anchor,current,setProvider,effort,set,undefined,undefined,true);
})();
