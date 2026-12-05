window.createTerminalFind = (get, output, control, scope) => {
  'use strict';
  const panel=get('terminal-find'), field=get('terminal-find-query'), status=get('terminal-find-status');
  const open=get('terminal-find-open'), prev=get('terminal-find-prev'), next=get('terminal-find-next');
  const abort = new AbortController(), mac = /Mac|iP/.test(navigator.platform);
  let state, pane, key, timer, version=0, matches=[], index=-1, capped=false;
  function label(text) {
    status.textContent=text;
    prev.disabled=next.disabled=matches.length<2;
  }
  function clear(text = '') {
    pane?.showMatch();
    matches=[]; index=-1; capped=false;
    label(text);
  }
  function pick(position, reveal) {
    index=position;
    pane?.showMatch(matches[index],reveal);
    label((index+1)+' of '+matches.length+(capped?'+':''));
  }
  function schedule() {
    if (timer || panel.hidden || !field.value.trim() || !state?.screen) return;
    timer=setTimeout(search,120);
  }
  async function search() {
    timer=undefined;
    const binding=state, at=key, query=field.value, request=++version;
    if (!binding?.screen || panel.hidden || !query.trim()) return;
    const result=await control('find',{query,generation:binding.generation},binding.tab,binding.handle).catch(()=>null);
    if (panel.hidden || at!==key || query!==field.value || request!==version) return;
    if (!result?.ok) { clear('Search unavailable'); return; }
    const previous=matches[index];
    matches=result.matches; capped=result.capped;
    if (!matches.length) { clear('No matches'); return; }
    const kept=previous ? matches.findIndex(m=>m.row===previous.row&&m.start===previous.start&&m.end===previous.end) : -1;
    pick(kept<0?matches.length-1:kept,kept<0);
  }
  function reset() {
    clearTimeout(timer); timer=undefined; version++;
    clear();
    schedule();
  }
  function move(offset) {
    if (matches.length) pick((index+offset+matches.length)%matches.length,true);
  }
  function show() {
    if (open.disabled) return;
    panel.hidden=false; open.setAttribute('aria-expanded','true');
    field.focus(); field.select();
    schedule();
  }
  function close() {
    panel.hidden=true; open.setAttribute('aria-expanded','false');
    reset();
    output()?.focusInput();
  }
  open.onclick=()=>panel.hidden?show():close();
  get('terminal-find-close').onclick=close;
  field.oninput=reset;
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  (scope || document).addEventListener('keydown',event=>{
    if (document.querySelector('dialog[open]') || event.isComposing || event.defaultPrevented) return;
    const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase()==='f' && !open.disabled) {
      event.preventDefault(); event.stopPropagation(); show();
    } else if (!panel.hidden && panel.contains(event.target)) {
      if (event.key==='Escape') {
        event.preventDefault(); event.stopPropagation(); close();
      } else if (event.target===field && event.key==='Enter') {
        event.preventDefault(); move(event.shiftKey?-1:1);
      }
    }
  },{capture:true,signal:abort.signal});
  function update(value,active) {
    const id=[value.handle,value.tab,value.generation,!!value.screen?.alternate].join(':');
    state=value; open.disabled=!state.screen;
    if (id!==key) {
      pane?.showMatch();
      pane=active; key=id;
      reset();
    } else {
      pane=active;
      schedule();
    }
  }
  return {update,destroy(){abort.abort();panel.hidden=true;reset();}};
};
