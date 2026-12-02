(() => {
  'use strict';
  const H = window.Helios;
  let panelNumber = 0;

  H.mountRemoteTerminal = (slot, project, onHide) => {
    const base = '/api/harness/sessions/'+project+'/terminal';
    slot.removeAttribute('role');
    slot.classList.add('ws-remote-terminal');
    slot.innerHTML = '<div class="ws-remote-toolbar"><span data-path></span><span role="status" data-status></span>' +
      (window.heliosRemotePreview ? '<label class="ws-remote-preview-option"><input type="checkbox" data-preview> Enable preview</label>' : '') +
      '<button type="button" class="btn sm" data-start>Start shell</button><button type="button" class="btn sm" data-interrupt>Interrupt</button>' +
      '<button type="button" class="btn sm" data-stop>Stop shell</button></div>' +
      '<div class="ws-remote-tabs"><div role="tablist" aria-label="Remote shells"></div>' +
      '<button type="button" class="btn sm" data-add aria-label="New shell tab">+</button>' +
      '<button type="button" class="btn sm" data-close aria-label="Close shell tab">×</button></div>' +
      '<p class="ws-remote-error" role="alert" hidden></p>';
    const get = selector => slot.querySelector(selector);
    const list = get('[role=tablist]'), start = get('[data-start]'), interrupt = get('[data-interrupt]'), stop = get('[data-stop]');
    const preview = get('[data-preview]');
    const add = get('[data-add]'), close = get('[data-close]'), error = get('[role=alert]'), status = get('[data-status]');
    const element = document.querySelector('#helios-terminal-pane').content.firstElementChild.cloneNode(true);
    element.id = 'remote-shell-panel-'+(++panelNumber);
    element.setAttribute('role','tabpanel');
    for (const child of element.querySelectorAll('[id]')) child.id = element.id+'-'+child.id;
    element.querySelector('label').htmlFor = element.querySelector('[data-terminal=line]').id;
    slot.append(element);

    const tabs = [], preferences = new Map();
    let selected, serial = 0, disposed = false;
    const report = message => { error.hidden = !message; error.textContent = message || ''; };
    function request(tab, action, value) {
      const binding = tab?.remote;
      if (!binding) return Promise.resolve({ok:false,error:'Start a shell first'});
      const send = tab.queue.then(()=>tab.remote===binding
        ? H.call('POST',base+'/'+binding,{action,value}) : {ok:false,error:'The shell closed'});
      tab.queue = send.catch(()=>{});
      return send;
    }
    const pane = window.createTerminalPane(element,preferences,()=>{},report,{
      control:(action,value,tab,handle)=>{
        if (action==='hide') { onHide(); return {ok:true}; }
        return request(tabs.find(item=>item.id===tab && item.remote===handle),action,value);
      }
    });
    function render() {
      if (disposed || !selected) return;
      const running = !!selected.remote && selected.status==='Shell running';
      get('[data-path]').textContent = selected.path || 'Remote project';
      status.textContent = selected.status;
      start.disabled = selected.starting || !!selected.remote;
      if (preview) { preview.checked=!!selected.preview; preview.disabled=start.disabled; }
      interrupt.disabled = stop.disabled = !running;
      add.disabled = tabs.length>=4;
      close.disabled = tabs.length<=1;
      element.setAttribute('aria-labelledby',selected.button.id);
      for (const tab of tabs) {
        tab.button.setAttribute('aria-selected',String(tab===selected));
        tab.button.tabIndex=tab===selected ? 0 : -1;
      }
      pane.render({tab:selected.id,name:selected.name,handle:selected.remote,generation:selected.generation,focused:true,
        status:selected.status,screen:selected.screen,readOnly:!running,text:''});
    }
    function select(tab, focus = false) {
      if (selected!==tab) { pane.remember(); selected=tab; report(); render(); }
      if (focus) tab.button.focus();
    }
    function newTab() {
      const index = ++serial, id = 'shell-'+index, name = 'Shell '+index;
      const button = document.createElement('button');
      button.type='button'; button.id=element.id+'-'+id; button.textContent=name;
      button.setAttribute('role','tab'); button.setAttribute('aria-controls',element.id);
      const tab = {id,name,button,queue:Promise.resolve(),generation:0,status:'Ready'};
      button.onclick=()=>select(tab);
      list.append(button); tabs.push(tab); select(tab,true);
    }
    function disconnect(id) {
      if (!id) return;
      void fetch(base+'/'+id,{method:'POST',credentials:'same-origin',keepalive:true,
        headers:{...H.auth.headers(),'content-type':'application/json'},body:'{"action":"close"}'}).catch(()=>{});
    }
    function stopTab(tab) {
      disconnect(tab.remote);
      tab.remote=null; tab.status='Shell stopped'; tab.screen=null; tab.generation++;
      clearTimeout(tab.timer);
    }
    async function poll(tab, remote, after = -1) {
      let delay = 150;
      try {
        const response = await fetch(base+'/'+remote+'?after='+after,{credentials:'same-origin',cache:'no-store',
          headers:H.auth.headers(),signal:AbortSignal.timeout(5000)});
        if (disposed || tab.remote!==remote) return;
        if (response.status===404 || response.status===401) {
          stopTab(tab); tab.status='Terminal closed';
          if (selected===tab) render();
          return;
        }
        if (!response.ok) throw Error('The remote terminal is unavailable');
        const next = await response.json();
        if (disposed || tab.remote!==remote) return;
        if (next.status) {
          const ready = tab.status==='Shell starting…' && next.status==='Shell running';
          after=next.revision; tab.screen=next.screen; tab.status=next.status;
          if (selected===tab) { render(); if (ready) pane.focusInput(); }
        }
        if (next.status && !['Shell starting…','Shell running'].includes(next.status)) {
          disconnect(remote); tab.remote=null;
          if (selected===tab) render();
          return;
        }
        if (selected!==tab) delay=1000;
      } catch {
        if (disposed || tab.remote!==remote) return;
        tab.status='Reconnecting…'; delay=1000; after=-1;
        if (selected===tab) render();
      }
      tab.timer=setTimeout(()=>{ void poll(tab,remote,after); },delay);
    }
    start.onclick = async () => {
      const tab = selected;
      if (tab.starting) return;
      report(); tab.starting=true; tab.status='Waiting for passkey…'; render();
      try {
        const step=await H.auth.stepUp();
        if (disposed || !tabs.includes(tab)) return;
        const opened=await H.call('POST',base,tab.preview ? {preview:true} : {}, {'X-Helios-StepUp':step});
        if (disposed || !tabs.includes(tab)) { disconnect(opened.id); return; }
        tab.remote=opened.id; tab.path=opened.path; tab.status='Shell starting…'; tab.screen=null;
        tab.generation++; tab.queue=Promise.resolve();
        if (selected===tab) render();
        void poll(tab,opened.id);
      } catch (e) {
        tab.status='Ready';
        if (selected===tab) report(e.name==='NotAllowedError' ? 'Terminal start cancelled' : e.message);
      } finally { tab.starting=false; render(); }
    };
    if (preview) preview.onchange=()=>{selected.preview=preview.checked;};
    interrupt.onclick = () => { void request(selected,'keys','\x03').catch(e=>report(e.message)); };
    stop.onclick = () => { stopTab(selected); render(); };
    add.onclick = newTab;
    close.onclick = () => {
      if (tabs.length<=1) return;
      const index=tabs.indexOf(selected);
      stopTab(selected); preferences.delete(selected.id); selected.button.remove(); tabs.splice(index,1);
      selected=null; select(tabs[Math.min(index,tabs.length-1)],true);
    };
    list.onkeydown = e => {
      const index = tabs.indexOf(selected);
      const next = {ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
      if (next===undefined) return;
      e.preventDefault(); select(tabs[next],true);
    };
    const destroy = () => {
      if (disposed) return;
      disposed=true; tabs.forEach(stopTab); pane.destroy();
      window.removeEventListener('pagehide',destroy);
    };
    window.addEventListener('pagehide',destroy);
    newTab(); start.focus();
    return destroy;
  };
})();
