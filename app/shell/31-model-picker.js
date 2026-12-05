(function () {
  'use strict';
  const H = window.Helios;
  const defaults = {
    choices:{claude:'sonnet',codex:'',antigravity:'',general:'local-general',coder:'local-coder'},
    claude:['opus','sonnet','haiku'],codex:[],antigravity:[],
    local:[{id:'local-general',name:'Helios General',role:'general',loaded:true}]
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

  const esc = H.h.esc, ic = H.icon;
  let lastClose = {anchor:null,at:0};
  function openPicker(anchor,current,set,thinking,setThinking,extra,win,focusEffort) {
    if (lastClose.anchor===anchor && performance.now()-lastClose.at<400) return;
    if (active?.open) { active.cancel(); if (active?.open) return; }
    const scoped = typeof win?.apply==='function';
    const project = scoped && !win.chat;
    const flag = key=>win?.flag ? !!win.flag(key) : H.prefs.flag(key);
    const drafts = new Map(), tentative = new Map(), wanted = thinking || H.prefs.effort();
    const draftFor = row => {
      const id = row.provider+'\n'+row.model;
      if (!drafts.has(id)) drafts.set(id,{flags:{}});
      return drafts.get(id);
    };
    let catalog = defaults, registry = {}, loading = H.live, busy = false, rows = [], shown = [], hi = 0, within = '', sequence = 0, view, selected, pendingCaps = false;
    const host = anchor.closest('.composer') || anchor.closest('.minichat,.ws-win,.cx,.page,#panel-wrap')?.querySelector('.composer');
    const box = document.createElement('div');
    box.className = 'mp' + (host ? '' : ' mp-float');
    box.setAttribute('role','group'); box.setAttribute('aria-label','Model and intelligence');
    box.innerHTML =
      '<div class="mp-head"><button type="button" class="mp-back" aria-label="All providers" hidden>'+ic('chevron-left','s16')+'</button><strong class="mp-title">Provider</strong><kbd>esc</kbd></div>'+
      '<div class="mp-search">'+ic('search','s16')+'<input class="mp-q" type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="mp-list" aria-label="Search models" aria-keyshortcuts="Control+Shift+ArrowUp Control+Shift+ArrowDown Meta+Shift+ArrowUp Meta+Shift+ArrowDown" placeholder="Search models…" spellcheck="false" autocomplete="off" maxlength="80"></div>'+
      '<div class="mp-list" id="mp-list" role="listbox" aria-label="Providers"></div>'+
      '<div class="mp-tune" hidden><div class="mp-range"><div class="mp-range-head"><label for="mp-effort">Intelligence</label><output class="mp-level" for="mp-effort"></output></div>'+
      '<input class="mp-slider" id="mp-effort" type="range" min="0" step="1"><div class="mp-endpoints" aria-hidden="true"><span></span><span></span></div></div>'+
      '<div class="mp-flags" role="group" aria-label="Model options"></div></div>'+
      '<div class="mp-footer"><div class="mp-summary"><span class="mp-choice"></span><span class="mp-status" role="status"></span>'+
      '<button type="button" class="mp-add" hidden>'+ic('plus','s12')+'Add local model</button></div>'+
      '<button type="button" class="mp-apply btn sm" disabled>Use model</button></div>';
    const $ = sel=>box.querySelector(sel);
    const q = $('.mp-q'), list = $('.mp-list'), slider = $('.mp-slider'), level = $('.mp-level'), flags = $('.mp-flags'),
      status = $('.mp-status'), add = $('.mp-add'), apply = $('.mp-apply');
    const named = id=>id.charAt(0).toUpperCase()+id.slice(1);
    const choice = key=>String(catalog.choices?.[key] || '');
    const modelLabel = (key,id)=>registry[key]?.models?.find(item=>item.id===id)?.label ||
      (key==='claude' && ['opus','sonnet','haiku'].includes(id) ? named(id) : id);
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
          const inherited = project && choice(key) ? modelLabel(key,choice(key)) : '';
          if (scoped || key!=='claude' || !choice(key)) push({provider:name,model:'',name,inherited,
            note:inherited ? 'Global default: '+inherited : scoped ? 'Provider default' : 'Default',about});
          for (const item of registry[key]?.models || []) { const label = item.label || item.id; push({provider:name,model:item.id,name:key==='claude' && !/^claude/i.test(label) ? 'Claude '+label : label}); }
          for (const id of catalog[key] || []) push({provider:name,model:id,name:key==='claude' ? 'Claude '+named(id) : id});
          const saved = selectedModel(name,key); if (saved) push({provider:name,model:saved,name:saved});
        } else if (key==='general' || key==='coder') {
          const items = (catalog.local || []).filter(item=>item.role===key);
          for (const item of items) push({provider:name,model:item.id,name:item.name,note:item.state==='downloading' ? 'Downloading' : item.state==='failed' ? 'Failed' : item.loaded ? (key==='coder' ? 'Coder' : 'General') : 'Not loaded',
            disabled:item.state==='downloading' || item.state==='failed'});
          if (!items.length) push({provider:name,model:'',name,note:key==='coder' ? 'Runs on Local general' : 'No model yet'});
        } else push({provider:name,model:'',name,about});
      }
      for (const item of extra || []) if (item.label && !H.MODELS.some(m=>m[0]===item.label)) push({provider:item.label,model:'',name:item.label,note:'Coding tool'});
      return out;
    }
    function providers() {
      const out = [];
      for (const row of rows) {
        let group = out.find(g=>g.provider===row.provider);
        if (!group) out.push(group = {provider:row.provider,name:row.provider,items:[]});
        group.items.push(row);
      }
      for (const group of out) {
        const pick = group.items.find(row=>row.active) || group.items[0];
        Object.assign(group,{drill:!!keys[group.provider],model:pick.model,current:group.provider===current,disabled:!/^Local /.test(group.provider) && group.items.every(row=>row.disabled),
          note:group.items.length>1 ? (pick.name===group.provider ? pick.note : pick.name.replace(group.provider+' ','')) : pick.name===group.provider ? pick.note : pick.name});
      }
      return out;
    }
    const sameModel = (a,b)=>!!a && !!b && a.provider===b.provider && a.model===b.model && !a.items;
    function open(provider, keepSearch = false) {
      if (busy) return;
      const from = within || current;
      within = provider;
      if (!keepSearch) q.value = '';
      $('.mp-back').hidden = !provider;
      $('.mp-title').textContent = provider ? provider+' models' : 'Provider';
      list.setAttribute('aria-label',provider ? provider+' models' : 'Providers');
      q.placeholder = provider ? 'Search '+provider+' models…' : 'Search providers or models…';
      selected = provider ? tentative.get(provider) || rows.find(row=>row.provider===provider && !row.disabled && (row.current || row.active))
        || rows.find(row=>row.provider===provider && !row.disabled) : null;
      render(provider ? row=>sameModel(row,selected) : row=>row.provider===from);
      tune();
    }
    function render(want) {
      const text = q.value.trim(), needle = text.toLowerCase();
      shown = needle ? rows.filter(row=>(!within || row.provider===within) && [row.name,row.provider,row.model,row.note].join(' ').toLowerCase().includes(needle))
        : within ? rows.filter(row=>row.provider===within) : providers();
      if (want) hi = Math.max(shown.findIndex(want),0);
      if (validModel(text) && (/[\d.:-]/.test(text) || !shown.length)) for (const name of ['Claude','Codex','Antigravity'].filter(name=>!within || name===within))
        if (!rows.some(row=>row.provider===name && row.model===text)) shown.push({provider:name,model:text,name:text,note:'Custom with '+name});
      list.replaceChildren(...shown.map((row,i)=>{
        const el = document.createElement('div');
        el.className = 'mp-row'; el.id = 'mp-o'+i; el.dataset.i = i;
        el.setAttribute('role','option'); el.setAttribute('aria-selected',String(i===hi));
        el.setAttribute('aria-label',[row.name,row.note,row.name.startsWith(row.provider) ? '' : row.provider].filter(Boolean).join(', '));
        if (row.disabled) el.setAttribute('aria-disabled','true');
        const checked = row.items ? (selected ? !row.drill && sameModel(row.items[0],selected) : row.current) : sameModel(row,selected);
        el.innerHTML = '<span class="mp-logo">'+(H.modelLogo?.(row.provider) || '')+'</span><span class="mp-name">'+esc(row.name)+'</span>'+
          (row.note ? '<span class="mp-note">'+esc(row.note)+'</span>' : '')+(checked ? '<span class="mp-on">'+ic('check','s12')+'</span>' : '')+
          (row.drill ? '<span class="mp-more">'+ic('chevron-right','s16')+'</span>' : '');
        if (row.drill) el.setAttribute('aria-haspopup','listbox');
        return el;
      }));
      if (!shown.length) {
        const empty = document.createElement('p');
        empty.className = 'mp-empty';
        empty.textContent = loading ? 'Loading models…' : 'No models match.';
        list.append(empty);
      }
      move(0);
    }
    function move(step) {
      if (!shown.length) { q.removeAttribute('aria-activedescendant'); return; }
      let i = Math.min(Math.max(hi,0),shown.length-1);
      if (step) for (let n=0; n<shown.length; n++) { i = (i+step+shown.length)%shown.length; if (!shown[i].disabled) break; }
      else if (shown[i].disabled) { const ok = shown.findIndex(row=>!row.disabled); if (ok>=0) i = ok; }
      hi = i;
      list.querySelectorAll('.mp-row').forEach(el=>el.setAttribute('aria-selected',String(+el.dataset.i===hi)));
      const el = list.querySelector('#mp-o'+hi);
      q.setAttribute('aria-activedescendant','mp-o'+hi);
      el?.scrollIntoView({block:'nearest',container:'nearest'});
    }
    const modelFor = row=>row.model || (scoped ? choice(keys[row.provider]) : '');
    const capsFor = row=>H.live && cloud.has(keys[row.provider]) && validModel(modelFor(row)) ?
      H.loadExactModelCaps(row.provider,modelFor(row)) : Promise.resolve(null);
    function viewFor(row,caps) {
      if (project && !keys[row.provider] && row.provider!=='Auto' && row.provider!=='Free') return {levels:[],toggles:[],shown:''};
      const draft = draftFor(row);
      return H.effortView(row.provider,draft.effort || wanted,{
        flag:k=>Object.hasOwn(draft.flags,k) ? draft.flags[k] : flag(k), capabilities:caps
      });
    }
    async function tune() {
      const row = selected, number = ++sequence;
      const model = row && modelFor(row);
      const exact = row && H.exactModelCaps(row.provider,model);
      pendingCaps = !!(row && H.live && cloud.has(keys[row.provider]) && validModel(model) && !exact);
      view = !row || pendingCaps ? {levels:[],toggles:[],shown:''} : viewFor(row,exact);
      $('.mp-choice').textContent = row?.inherited ? row.provider+' / '+row.inherited+' (global default)' :
        row ? (row.model && !row.name.startsWith(row.provider) ? row.provider+' / '+row.name : row.name) : '';
      add.hidden = !H.live || !H.addLocalModel || !/^Local /.test(within);
      status.textContent = pendingCaps ? 'Checking model options…' : '';
      paintTune();
      if (!pendingCaps) return;
      const caps = await capsFor(row);
      if (number!==sequence || active!==handle) return;
      pendingCaps = false;
      status.textContent = caps ? '' : 'Model options unavailable';
      if (caps) view = viewFor(row,caps);
      paintTune();
    }
    function paintLevel() {
      const at = Math.max(0,view.levels.indexOf(view.shown));
      slider.max = Math.max(0,view.levels.length-1);
      slider.value = at;
      slider.disabled = view.levels.length<2;
      slider.setAttribute('aria-valuetext',view.levels[at] || '');
      slider.style.setProperty('--mp-progress',100*at/Math.max(1,view.levels.length-1)+'%');
      level.textContent = view.levels[at] || '';
    }
    function paintTune() {
      apply.disabled = !selected || loading || pendingCaps || busy;
      $('.mp-footer').hidden = !selected && add.hidden;
      $('.mp-tune').hidden = !view.levels.length && !view.toggles.length;
      $('.mp-range').hidden = !view.levels.length;
      paintLevel();
      const endpoints = $('.mp-endpoints');
      endpoints.hidden = view.levels.length<2;
      endpoints.firstElementChild.textContent = view.levels[0] || '';
      endpoints.lastElementChild.textContent = view.levels.at(-1) || '';
      flags.replaceChildren(...view.toggles.map(toggle=>{
        const label = document.createElement('label'), input = document.createElement('input');
        input.type = 'checkbox'; input.checked = toggle.on; input.name = toggle.key;
        input.setAttribute('aria-label',toggle.label);
        input.onchange = ()=>{ draftFor(selected).flags[toggle.key] = input.checked; };
        label.className = 'mp-flag'; label.append(input,toggle.label);
        if (toggle.note) { const note = document.createElement('small'); note.textContent = toggle.note; label.append(note); }
        return label;
      }));
    }
    function changeLevel(at) {
      const name = view?.levels[at];
      if (name) { draftFor(selected).effort = view.shown = name; paintLevel(); }
    }
    slider.oninput = ()=>changeLevel(Number(slider.value));
    function pick(row) {
      if (!row || row.disabled || loading || busy) return;
      if (row.drill) { open(row.provider); q.focus(); return; }
      selected = row.items ? row.items[0] : row;
      tentative.set(selected.provider,selected);
      render(candidate=>sameModel(candidate,row) || (row.items && candidate.provider===row.provider));
      return tune();
    }
    async function commit() {
      const row = selected;
      if (!row || apply.disabled) return;
      busy = apply.disabled = true; status.textContent = '';
      const name = row.provider, key = keys[name], local = key==='general' || key==='coder';
      try {
        const draft = draftFor(row);
        const effort = view.levels.length ? (row.model && cloud.has(key) ? view.shown || view.levels[0] : draft.effort || wanted) : undefined;
        const chosen = Object.fromEntries(view.toggles.filter(t=>Object.hasOwn(draft.flags,t.key)).map(t=>[t.key,draft.flags[t.key]]));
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
      busy = false; apply.disabled = false;
    }
    function close(cancelled) {
      if (!handle.open || (cancelled && busy)) return;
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
      if (e.defaultPrevented || e.isComposing) return;
      const inInput = e.target===q;
      if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (!loading && !busy && !e.altKey && e.shiftKey && (e.metaKey || e.ctrlKey) && (e.key==='ArrowDown' || e.key==='ArrowUp')) {
        const names = providers().filter(row=>row.drill && !row.disabled).map(row=>row.provider);
        if (!names.length) return;
        const step = e.key==='ArrowDown' ? 1 : -1;
        const at = names.indexOf(within || shown[hi]?.provider || current);
        e.preventDefault(); e.stopPropagation();
        const next = at<0 ? (step>0 ? 0 : names.length-1) : (at+step+names.length)%names.length;
        open(names[next],true);
        q.focus();
        return;
      }
      if (inInput && !q.value && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !busy && !loading) {
        if (within && (e.key==='ArrowLeft' || e.key==='Backspace')) { e.preventDefault(); open(''); return; }
        if (e.key==='ArrowRight') {
          const row = shown[hi];
          if (!row || row.disabled) return;
          e.preventDefault();
          if (row.drill) pick(row);
          else {
            const picking = pick(row), model = selected;
            void picking?.then(()=>{
              if (handle.open && sameModel(model,selected) && document.activeElement===q && !slider.disabled) slider.focus();
            });
          }
          return;
        }
      }
      if (inInput && (e.key==='ArrowDown' || e.key==='ArrowUp') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); move(e.key==='ArrowDown' ? 1 : -1); }
      else if (inInput && e.key==='Enter') {
        e.preventDefault();
        const row = shown[hi];
        if (row && !row.drill && (sameModel(row,selected) || sameModel(row.items?.[0],selected))) commit();
        else pick(row);
      }
    });
    q.addEventListener('input',()=>{ hi = 0; render(); });
    list.addEventListener('mousedown',e=>e.preventDefault());   /* rows never take focus: typing and arrows stay in the search */
    list.addEventListener('click',e=>{ const el = e.target.closest('.mp-row'); if (el) pick(shown[+el.dataset.i]); });
    apply.onclick = commit;
    add.onclick = ()=>{ if (!busy) { close(); H.addLocalModel(); } };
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
      if (!rows.some(row=>row.current)) { const first = rows.find(row=>row.provider===current); if (first) first.current = true; }
      open(focusEffort && keys[current] ? current : '');
      if (focusEffort && !keys[current]) pick(shown.find(row=>row.provider===current));
      if (focusEffort && selected) {
        const selection = selected;
        capsFor(selection).then(()=>{ if (handle.open && selection===selected && document.activeElement===q && !slider.disabled) slider.focus(); });
      }
    };
    if (H.live) {
      $('.mp-footer').hidden = true;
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
