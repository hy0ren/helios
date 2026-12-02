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
  const custom = '__custom';
  let active;
  function option(list,value,label) {
    if (!Array.from(list.options).some(it=>it.value===value)) list.add(new Option(label,value));
  }
  function validModel(value) { return /^[A-Za-z0-9][\w.:-]{0,79}$/.test(value); }

  function openPicker(anchor,current,set,thinking,setThinking,extra,win,focusEffort) {
    if (active?.open) return;
    const project = typeof win?.apply==='function';
    const providerNames = [...new Set(H.MODELS.map(item=>item[0]).concat((extra || []).filter(item=>item.label).map(item=>item.label),current))];
    const drafts = new Map();
    let catalog = defaults, registry = {}, sequence = 0, view, loading = H.live, busy = false;
    const flag = key=>win?.flag ? !!win.flag(key) : H.prefs.flag(key);
    const draft = provider=>{
      if (!drafts.has(provider)) drafts.set(provider,{
        model:project ? (provider===current ? win.model || '' : '') : catalog.choices?.[keys[provider]] || '',
        wanted:thinking || H.prefs.effort(), flags:{}
      });
      return drafts.get(provider);
    };
    anchor.focus();
    active = H.openDialog({
      title:'Model and intelligence', submit:'Apply',
      fields:'<label class="field"><span>Provider</span><select class="input" name="provider"></select></label>'+
        '<label class="field" data-model-row><span>Model</span><select class="input" name="model" aria-label="Model"></select><small class="hint" data-model-hint></small></label>'+
        '<label class="field" data-custom-row hidden><span>Model ID</span><input class="input" name="custom" spellcheck="false" autocomplete="off" maxlength="80"></label>'+
        '<div class="model-picker-reasoning" hidden><label class="model-picker-scale"><span>Intelligence</span><output data-level></output>'+
        '<input type="range" name="intelligence" aria-label="Intelligence" min="0" step="1"><span class="model-picker-stops" aria-hidden="true"></span></label><p class="hint" data-description></p></div>'+
        '<div class="model-picker-flags" aria-label="Model options" role="group" hidden></div>'+
        '<div class="model-picker-footer"><span class="hint" data-load role="status"></span><button class="btn sm" data-local-add type="button" hidden>Add local model</button></div>',
      init(dialog) {
        dialog.classList.add('model-config-dialog');
        const provider=dialog.querySelector('[name=provider]'), model=dialog.querySelector('[name=model]');
        const customModel=dialog.querySelector('[name=custom]'), slider=dialog.querySelector('[name=intelligence]');
        const row=dialog.querySelector('[data-model-row]'), customRow=dialog.querySelector('[data-custom-row]');
        const reasoning=dialog.querySelector('.model-picker-reasoning'), flags=dialog.querySelector('.model-picker-flags');
        const load=dialog.querySelector('[data-load]'), add=dialog.querySelector('[data-local-add]');
        const hint=dialog.querySelector('[data-model-hint]'), submit=dialog.querySelector('[type=submit]');
        for (const name of providerNames) option(provider,name,name);
        provider.value=current;
        function updateLevel() {
          const level=view.levels[Number(slider.value)];
          dialog.querySelector('[data-level]').textContent=level || '';
          const detail=H.EFFORTS.find(item=>item[0]===level)?.[1] || '';
          dialog.querySelector('[data-description]').textContent=detail;
          slider.setAttribute('aria-valuetext',level || '');
        }
        async function capabilities() {
          const number=++sequence, name=provider.value, key=keys[name], selected=draft(name);
          const exact=selected.model || (project ? catalog.choices?.[key] : '');
          const supports=!project || !!key || name==='Auto' || name==='Free';
          const query=H.live && cloud.has(key) && validModel(exact);
          if (query) {
            submit.disabled=true;
            reasoning.hidden=flags.hidden=true;
            load.textContent='Checking model capabilities…';
          }
          let caps;
          if (query) caps=await H.call('GET','/api/models/capabilities?'+new URLSearchParams({provider:key,model:exact})).catch(()=>null);
          if (sequence!==number || !dialog.open) return;
          const context={flag:k=>Object.hasOwn(selected.flags,k) ? selected.flags[k] : flag(k),...(caps ? {capabilities:caps} : {})};
          view=supports ? H.effortView(name,selected.wanted,context) : {levels:[],toggles:[],shown:''};
          reasoning.hidden=!view.levels.length;
          slider.max=String(Math.max(view.levels.length-1,0));
          slider.value=String(Math.max(view.levels.indexOf(view.shown),0));
          slider.disabled=view.levels.length<2;
          dialog.querySelector('.model-picker-stops').replaceChildren(...view.levels.map(level=>{
            const tick=document.createElement('span'); tick.textContent=level; return tick;
          }));
          updateLevel();
          flags.replaceChildren(...view.toggles.map(toggle=>{
            const label=document.createElement('label'), input=document.createElement('input'), text=document.createElement('span');
            input.type='checkbox'; input.checked=toggle.on; input.name=toggle.key; input.setAttribute('aria-label',toggle.label); text.textContent=toggle.label;
            input.addEventListener('change',()=>{selected.flags[toggle.key]=input.checked;});
            label.append(input,text);
            if (toggle.note) {
              const note=document.createElement('small'); note.textContent=toggle.note; label.append(note);
            }
            return label;
          }));
          flags.hidden=!view.toggles.length;
          load.textContent=loading ? 'Loading models…' : '';
          submit.disabled=loading || busy;
          if (focusEffort && !reasoning.hidden && !slider.disabled) { focusEffort=false; slider.focus(); }
        }
        function renderModels() {
          const name=provider.value, key=keys[name], selected=draft(name), isCloud=cloud.has(key), local=key==='general'||key==='coder';
          row.hidden=!isCloud && !local;
          customRow.hidden=true;
          model.replaceChildren();
          if (isCloud) {
            if (project || key!=='claude') option(model,'',project ? 'Use global default' : 'Provider default');
            for (const item of (registry[key]?.models || [])) option(model,item.id,item.label || item.id);
            for (const id of catalog[key] || []) option(model,id,key==='claude' ? id.charAt(0).toUpperCase()+id.slice(1) : id);
            if (selected.model) option(model,selected.model,selected.model);
            option(model,custom,'Custom model…');
            model.value=selected.model;
            hint.textContent=project ? 'Applies to this project chat.' : 'Changes the shared default for this provider.';
          } else if (local) {
            for (const item of (catalog.local || []).filter(model=>model.role===key)) {
              option(model,item.id,item.name+(item.loaded ? '' : ' (not loaded)'));
              if (item.state==='downloading' || item.state==='failed') model.options[model.options.length-1].disabled=true;
            }
            if (!model.options.length) option(model,'','No local models available');
            if (!selected.model) selected.model=catalog.choices?.[key] || model.options[0].value;
            model.value=String(selected.model || '');
            hint.textContent='Changes the shared local model for this role.';
          }
          add.hidden=!local || !H.live || !H.addLocalModel;
          void capabilities();
        }
        dialog.picker = {provider,model,customModel,slider,submit,renderModels,load};
        provider.addEventListener('change',renderModels);
        model.addEventListener('change',()=>{
          customRow.hidden=model.value!==custom;
          if (!customRow.hidden) { customModel.value=draft(provider.value).model; customModel.focus(); }
          else { draft(provider.value).model=model.value; void capabilities(); }
        });
        customModel.addEventListener('input',()=>{
          draft(provider.value).model=customModel.value.trim();
          void capabilities();
        });
        slider.addEventListener('input',()=>{draft(provider.value).wanted=view.levels[Number(slider.value)]; updateLevel();});
        add.onclick=()=>{dialog.close(); H.addLocalModel();};
        provider.focus();
        if (H.live) {
          provider.disabled=submit.disabled=true;
          row.hidden=true;
          load.textContent='Loading models…';
          Promise.all([H.call('GET','/api/model-choices').catch(()=>null),H.call('GET','/api/agent-models').catch(()=>null)]).then(([choices,models])=>{
            if (!dialog.open) return;
            catalog=choices || {choices:{},local:[]};
            registry=models || {};
            loading=false;
            provider.disabled=false;
            renderModels();
            provider.focus();
          });
        } else renderModels();
      },
      onSubmit(form,dialog) {
        if (busy || loading || dialog.picker.submit.disabled) return '';
        const {provider,model,customModel,submit}=dialog.picker, name=provider.value, key=keys[name], selected=draft(name);
        const local=key==='general'||key==='coder';
        if (model.value===custom && !validModel(customModel.value.trim())) return 'Enter a valid model ID.';
        const effort=view.levels.length ? selected.wanted : undefined;
        const flags=Object.fromEntries(view.toggles.filter(t=>Object.hasOwn(selected.flags,t.key)).map(t=>[t.key,selected.flags[t.key]]));
        busy=submit.disabled=true;
        const apply=async()=>{
          if (H.live && key && (!project || local) && selected.model!==String(catalog.choices?.[key] || '') && (selected.model || !local)) {
            await H.call('PATCH','/api/model-choices',{[key]:selected.model});
            await H.refreshModelCaps?.();
          }
          if (project) return win.apply({provider:name,model:selected.model || '',effort,flags});
          if (name!==current) set(name);
          if (effort && effort!==thinking) setThinking(effort);
          for (const [key,on] of Object.entries(flags)) H.prefs.set(key,on ? '1' : '');
          return true;
        };
        void apply().then(ok=>{if (ok!==false && dialog.open) dialog.close();},error=>{
          if (!dialog.open) return;
          const status=dialog.querySelector('.dlg-error'); status.textContent=error.message; status.hidden=false;
        }).finally(()=>{busy=submit.disabled=false;});
        return '';
      }
    });
  }
  H.modelMenu = openPicker;
  H.effortMenu = (anchor,current,effort,set,setProvider=()=>{})=>openPicker(anchor,current,setProvider,effort,set,undefined,undefined,true);
})();
