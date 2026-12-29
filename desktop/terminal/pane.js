window.createTerminalPane = (content, preferences, select, reportError, transport) => {
  'use strict';
  const terminal = transport ?? window.heliosTerminal;
  const get = name => content.querySelector('[data-terminal="' + name + '"]');
  const output = get('output'), line = get('line'), run = get('run');
  const screen = get('screen'), rows = get('screen-rows'), cursor = get('cursor'), keys = get('keys');
  const historySpace = get('history-space'), historyRows = get('history-rows'), liveScreen = get('live-screen'), liveOutput = get('live-output');
  const title = get('pane-title');
  const mac = /Mac|iP/.test(navigator.platform);
  let interactive = false, current, lastSize = '', lastScreen = '', resizePending = false;
  let historyTop = null, historyPage = null, historyRequest = null, alignedScroll = 0;
  let match, matchRange;
  let mousePress, lastMotion;
  const colors = ['#101721','#f4828c','#a5d591','#e6c378','#91b9ff','#c2a4f3','#87d3d8','#c4cedd',
    '#748399','#ff9f99','#b5eda2','#ffdd9a','#b1caff','#e2bcff','#a4f3ed','#f2f6ff'];
  function color(n,fallback) {
    if (n < 0) return fallback;
    if (n < 16) return colors[n];
    if (n >= 256) return '#' + (n-256).toString(16).padStart(6,'0');
    if (n >= 232) { const gray=8+(n-232)*10; return `rgb(${gray},${gray},${gray})`; }
    const rgb=[Math.floor((n-16)/36),Math.floor(((n-16)%36)/6),(n-16)%6].map(v=>v?55+40*v:0);
    return 'rgb('+rgb.join(',')+')';
  }
  function drawRows(target, rows) {
    const lines=document.createDocumentFragment();
    for(const row of rows){
      const line=document.createElement('div');
      for(const [text,attributes] of row){
        const span=document.createElement('span');
        span.textContent=text;
        const fg=color(attributes.fg,'#f5f7fa'), bg=color(attributes.bg,'#0d1016');
        span.style.color=attributes.reverse?bg:fg;span.style.backgroundColor=attributes.reverse?fg:bg;
        if(attributes.bold)span.style.fontWeight='bold';
        if(attributes.underline)span.style.textDecoration='underline';
        line.append(span);
      }
      lines.append(line);
    }
    target.replaceChildren(lines);
  }
  const cellHeight = () => get('cell-size').getBoundingClientRect().height;
  function clearMatchRange() {
    if (!matchRange) return;
    const highlights=CSS.highlights.get('terminal-match');
    highlights?.delete(matchRange);
    if (highlights?.size===0) CSS.highlights.delete('terminal-match');
    matchRange=undefined;
  }
  function paintMatch() {
    clearMatchRange();
    if (!current?.focused) return;
    if (!match || !interactive) return;
    const live = current.screen?.history?.next ?? 0;
    const line = match.row>=live ? rows.children[match.row-live] :
      !historyRows.hidden && historyPage && historyRows.children[match.row-historyPage.first];
    if (!line) return;
    const range = document.createRange();
    let offset = 0, started = false;
    for (const span of line.children) {
      const text = span.firstChild;
      if (!text) continue;
      const end = offset+text.length;
      if (!started && match.start<end) {
        range.setStart(text,match.start-offset);
        started = true;
      }
      if (started && match.end<=end) {
        range.setEnd(text,match.end-offset);
        matchRange=range;
        const highlights=CSS.highlights.get('terminal-match');
        if (highlights) highlights.add(range);
        else CSS.highlights.set('terminal-match',new Highlight(range));
        return;
      }
      offset = end;
    }
  }
  function showMatch(value, reveal = false) {
    match = value;
    if (match && reveal) {
      if (selectedOutput()) window.getSelection().removeAllRanges();
      if (!interactive) setInteractive(true,false);
      const history = current?.screen?.history;
      historyTop = history && match.row<history.next ? match.row : null;
      alignHistory(current?.screen);
    }
    paintMatch();
  }
  function selectedOutput() {
    const selection = window.getSelection();
    if (!current || content.hidden || !selection?.rangeCount || selection.isCollapsed) return null;
    const { anchorNode, focusNode } = selection;
    const inside = node => interactive
      ? rows.contains(node) || !historyRows.hidden && historyRows.contains(node)
      : output.contains(node);
    return inside(anchorNode) && inside(focusNode) ? selection.toString() : null;
  }
  function resetHistory(top = null) {
    historyTop=top;
    historyPage=historyRequest=null;
    historyRows.replaceChildren();
  }
  function paintHistory() {
    const history=current?.screen?.history, height=cellHeight();
    const browsing=interactive&&history&&historyTop!==null&&height>0;
    liveOutput.hidden=!browsing;
    historyRows.hidden=!browsing;
    if(!browsing)return;
    if(historyPage)historyRows.style.top=(historyPage.first-history.first)*height+'px';
    const first=Math.max(history.first,Math.floor(historyTop));
    const end=Math.min(history.next,Math.ceil(first+screen.clientHeight/height)+1);
    if(first>=end||historyRequest||selectedOutput()||historyPage&&historyPage.first<=first&&historyPage.first+historyPage.rows.length>=end)return;
    const from=Math.max(history.first,first-4), binding=current;
    const request={};
    historyRequest=request;
    terminal.control('history',{from,count:64,generation:binding.generation},binding.tab,binding.handle).then(result=>{
      if(historyRequest!==request)return;
      historyRequest=null;
      if(!result.ok||!current?.screen?.history||current.tab!==binding.tab||current.handle!==binding.handle||current.generation!==binding.generation||selectedOutput())return;
      historyPage=result.page;
      historyRows.style.top=(historyPage.first-current.screen.history.first)*height+'px';
      drawRows(historyRows,historyPage.rows);
      paintMatch();
      // A page can be evicted before the next live update reaches this view.
      if(historyPage.first===from&&historyPage.rows.length)paintHistory();
    }).catch(()=>{if(historyRequest===request)historyRequest=null;});
  }
  function alignHistory(value) {
    const height=cellHeight(), history=value?.history;
    const count=history?history.next-history.first:0;
    screen.dataset.alternate=String(!!value?.alternate);
    screen.dataset.mouseMode=String(value?.mouseMode ?? 0);
    historySpace.style.height=count*height+'px';
    liveScreen.style.minHeight=screen.clientHeight+'px';
    if(history)historyTop=count&&historyTop!==null ? Math.max(history.first,Math.min(historyTop,history.next-1)) : null;
    screen.scrollTop=height*(history&&historyTop!==null ? historyTop-history.first : count);
    alignedScroll=screen.scrollTop;
    paintHistory();
  }
  function draw(value) {
    if (!interactive) return;
    const next=value?JSON.stringify(value.lines):'';
    if (lastScreen!==next && !selectedOutput()) {
      lastScreen=next;
      drawRows(rows,value?.lines ?? []);
    }
    alignHistory(value);
    paintMatch();
    cursor.hidden=!value?.cursor;
    if (value?.cursor) cursor.style.transform=`translate(${value.cursor.column}ch, ${value.cursor.row*1.5}em)`;
  }
  function size() {
    if((!interactive&&!current?.split)||resizePending)return;
    resizePending=true;
    requestAnimationFrame(()=>{
      resizePending=false;
      const cell=get('cell-size').getBoundingClientRect();
      if((!interactive&&!current?.split)||!cell.width||!cell.height)return;
      const viewport=interactive?screen:output, padding=interactive?0:16;
      const columns=Math.max(20,Math.min(160,Math.floor((viewport.clientWidth-padding)/cell.width)));
      const rows=Math.max(4,Math.min(55,Math.floor((viewport.clientHeight-padding)/cell.height)));
      const key=columns+' '+rows;
      if(lastSize===key)return;
      lastSize=key;
      const target=current?.tab;
      control('resize',{columns,rows}).then(ok=>{if(!ok&&current?.tab===target&&lastSize===key)lastSize='';});
    });
  }
  function setInteractive(enabled, focus = true) {
    interactive=enabled;
    output.hidden=get('command').hidden=enabled;
    screen.hidden=!enabled;
    if(enabled)draw(current?.screen);
    size();
    if(!enabled)liveOutput.hidden=true;
    if(focus && current?.focused) focusInput();
  }

  function focusInput() {
    if (interactive) keys.focus({preventScroll:true});
    else if (current?.status === 'Shell running') line.focus({preventScroll:true});
    else title.focus({preventScroll:true});
  }
  function remember() {
    if (current) preferences.set(current.tab,{interactive,draft:line.value,scroll:output.scrollTop,historyTop,
      generation:current.generation,alternate:current.screen?.alternate});
  }
  function render(state) {
    if (!state) {
      current=undefined;
      resetHistory();
      clearMatchRange();
      return;
    }
    // Keep a scroll whose event hasn't fired yet. A changed height can move scrollTop by itself, so skip that.
    if(liveScreen.style.minHeight===screen.clientHeight+'px')trackHistoryScroll();
    const switched = state.tab !== current?.tab;
    const saved = preferences.get(state.tab);
    const previous = current;
    const enteringAlternate = state.screen?.alternate && !(switched ? saved?.alternate : previous?.screen?.alternate);
    if ((switched || previous.generation!==state.generation) && selectedOutput()) window.getSelection().removeAllRanges();
    current=state;
    if (switched || previous.handle!==state.handle || previous.generation!==state.generation ||
        previous.screen?.mouseMode!==state.screen?.mouseMode || previous.screen?.mouseEncoding!==state.screen?.mouseEncoding ||
        !state.focused) mousePress=lastMotion=undefined;
    if(switched||previous.generation!==state.generation)resetHistory(switched&&saved?.generation===state.generation?saved.historyTop:null);
    else if(state.handle!==previous.handle)historyRequest=null;
    content.dataset.focused=String(state.focused);
    title.textContent=state.name;
    title.setAttribute('aria-pressed',String(state.focused));
    if (switched) {
      lastSize='';lastScreen='';keys.value='';line.value=saved?.draft ?? '';
      setInteractive(saved?.interactive ?? true,false);
    }
    const near = output.scrollHeight-output.scrollTop-output.clientHeight<45;
    if (output.textContent!==state.text && !selectedOutput()) {
      output.textContent=state.text;
      if(near)output.scrollTop=output.scrollHeight;
    }
    if(switched)output.scrollTop=saved?.scroll ?? output.scrollHeight;
    run.disabled=line.disabled=!state.focused||state.status!=='Shell running';
    screen.setAttribute('aria-label',state.readOnly?'Action output':'Interactive shell');
    keys.readOnly=state.readOnly||!state.focused;
    keys.tabIndex=state.focused?0:-1;
    if(enteringAlternate&&!interactive)setInteractive(true,state.focused&&!switched);
    draw(state.screen);
  }
  async function control(action,value) {
    const binding=current;
    if(!binding)return false;
    try {
      const result=await terminal.control(action,value,binding.tab,binding.handle);
      if(!result.ok)throw Error(result.error);
      if(action!=='resize'&&current?.tab===binding.tab&&current.handle===binding.handle&&current.focused)reportError();
      return true;
    } catch(e) {
      if(action!=='resize'&&current?.tab===binding.tab&&current.handle===binding.handle&&current.focused)reportError(e.message);
      return false;
    }
  }
  function goLive() {
    if(historyTop===null)return;
    historyTop=null;
    if(interactive)alignHistory(current?.screen);
  }
  liveOutput.onclick = () => {goLive();if(current?.focused)focusInput();};
  content.addEventListener('click',event=>{
    if (window.getSelection()?.toString() || event.target === liveOutput) return;
    if (current && !current.focused) select(current.tab);
    else if (screen.contains(event.target) || event.target === title) focusInput();
  });
  function trackHistoryScroll() {
    const history=current?.screen?.history, height=cellHeight();
    if(!interactive||!history||!height||Math.abs(screen.scrollTop-alignedScroll)<1)return;
    const position=screen.scrollTop/height;
    historyTop=position >= history.next-history.first-.05 ? null : history.first+position;
    alignedScroll=screen.scrollTop;
    paintHistory();
  }
  screen.addEventListener('scroll',trackHistoryScroll);
  function mouseMode() {
    if (interactive && current?.focused && current.status==='Shell running' && historyTop===null) return current.screen?.mouseMode;
  }
  function reportMouse(event, button, {release=false,motion=false,clamp=false}={}) {
    const state=current.screen, cell=get('cell-size').getBoundingClientRect(), area=liveScreen.getBoundingClientRect();
    if (!cell.width || !cell.height) return false;
    let x=Math.floor((event.clientX-area.left)/cell.width)+1, y=Math.floor((event.clientY-area.top)/cell.height)+1;
    if (clamp) {
      x=Math.max(1,Math.min(state.columns,x));
      y=Math.max(1,Math.min(state.height,y));
    } else if (x<1 || y<1 || x>state.columns || y>state.height) return false;
    const modifiers=state.mouseMode===9 ? 0 : 4*Number(event.shiftKey)+8*Number(event.altKey)+16*Number(event.ctrlKey);
    const sgr=state.mouseEncoding===1006, code=(release&&!sgr ? 3 : button)+modifiers+32*Number(motion);
    const position=[code,x,y].join(';');
    if (motion && lastMotion===position) return true;
    lastMotion=motion ? position : undefined;
    if (sgr) void control('keys',`\x1b[<${position}${release?'m':'M'}`);
    else {
      const action=state.mouseEncoding===1005 ? 'keys' : 'mouse-legacy';
      void control(action,'\x1b[M'+String.fromCharCode(code+32,x+32,y+32));
    }
    return true;
  }
  screen.addEventListener('pointerdown',event=>{
    const mode=mouseMode();
    if (!mode || event.shiftKey || event.pointerType!=='mouse' || event.button<0 || event.button>2 || mousePress) return;
    if (!reportMouse(event,event.button)) return;
    event.preventDefault();
    focusInput();
    if (mode===9) return;
    mousePress={id:event.pointerId,button:event.button};
    if (event.isTrusted) screen.setPointerCapture(event.pointerId);
  });
  screen.addEventListener('pointermove',event=>{
    const mode=mouseMode();
    if (event.pointerType!=='mouse' || event.shiftKey || !mode || (event.buttons && !mousePress)) return;
    if (mode===1003 || (mode===1002 && mousePress)) reportMouse(event,mousePress?.button ?? 3,{motion:true});
  });
  const releaseMouse=event=>{
    if (mousePress?.id!==event.pointerId) return;
    if (mouseMode()) reportMouse(event,mousePress.button,{release:true,clamp:true});
    mousePress=undefined;
  };
  screen.addEventListener('pointerup',releaseMouse);
  screen.addEventListener('pointercancel',releaseMouse);
  screen.addEventListener('lostpointercapture',releaseMouse);
  screen.addEventListener('contextmenu',event=>{if (mouseMode() && !event.shiftKey) event.preventDefault();});
  screen.addEventListener('wheel',event=>{
    if (!mouseMode() || event.shiftKey) return;
    const vertical=Math.abs(event.deltaY)>=Math.abs(event.deltaX), delta=vertical ? event.deltaY : event.deltaX;
    if (delta && reportMouse(event,(vertical ? 64 : 66)+Number(delta>0))) event.preventDefault();
  },{passive:false});
  const resizer=new ResizeObserver(()=>{if(interactive)alignHistory(current?.screen);size();});
  resizer.observe(screen);
  resizer.observe(output);
  // A burst of output can expand scrollback without resizing the viewport.
  resizer.observe(historySpace);
  get('command').onsubmit = async event => {
    event.preventDefault();
    if(!current?.focused)return;
    const value = line.value, tab=current?.tab, handle=current?.handle;
    if (!await control('line',value) || current?.handle !== handle) return;
    if (current.tab === tab && line.value === value) line.value = '';
    const saved = preferences.get(tab);
    if (current.tab !== tab && saved?.draft === value) saved.draft = '';
  };
  keys.addEventListener('keydown', event => {
    if(event.isComposing||!current?.focused)return;
    const history=current?.screen?.history;
    const pageKey = event.key==='PageUp' ? 5 : event.key==='PageDown' ? 6 : 0;
    if(event.shiftKey&&!event.altKey&&history&&history.next>history.first&&!current.screen.alternate){
      const page=pageKey&&!event.metaKey&&!event.ctrlKey;
      const jump=(mac ? event.metaKey&&!event.ctrlKey : event.ctrlKey&&!event.metaKey)&&['Home','End'].includes(event.key);
      const height=cellHeight();
      if(height&&(page||jump)){
        event.preventDefault();event.stopPropagation();
        const direction=event.key==='PageUp' ? -1 : 1;
        const next=jump ? (event.key==='Home'?history.first:history.next) :
          (historyTop ?? history.next)+direction*screen.clientHeight/height;
        historyTop=next>=history.next-.05 ? null : Math.max(history.first,next);
        alignHistory(current.screen);
        return;
      }
    }
    if(event.metaKey || current.readOnly)return;
    let chars;
    const arrows={ArrowUp:'A',ArrowDown:'B',ArrowRight:'C',ArrowLeft:'D',Home:'H',End:'F'};
    const fixed={Enter:'\r',Backspace:'\x7f',Tab:event.shiftKey?'\x1b[Z':'\t',Escape:'\x1b',
      Insert:'\x1b[2~',Delete:'\x1b[3~',
      F1:'\x1bOP',F2:'\x1bOQ',F3:'\x1bOR',F4:'\x1bOS',F5:'\x1b[15~',F6:'\x1b[17~',
      F7:'\x1b[18~',F8:'\x1b[19~',F9:'\x1b[20~',F10:'\x1b[21~',F11:'\x1b[23~',F12:'\x1b[24~'};
    if(event.ctrlKey&&event.shiftKey&&event.key==='Escape'){
      event.preventDefault();event.stopPropagation();control('hide');return;
    }
    const modifier=1+Number(event.shiftKey)+2*Number(event.altKey)+4*Number(event.ctrlKey);
    if(pageKey) chars='\x1b['+pageKey+(modifier>1?';'+modifier:'')+'~';
    else if(Object.hasOwn(arrows,event.key)){
      chars='\x1b'+(modifier>1?'[1;'+modifier:current?.screen?.applicationCursor?'O':'[')+arrows[event.key];
    } else if(Object.hasOwn(fixed,event.key)) chars=fixed[event.key];
    else if(event.ctrlKey&&/^[a-z]$/i.test(event.key))chars=String.fromCharCode(event.key.toUpperCase().charCodeAt(0)-64);
    else if(event.altKey&&/^[ -~]$/.test(event.key))chars='\x1b'+event.key;
    if(chars){
      event.preventDefault();event.stopPropagation();
      if(current?.status==='Shell running'){goLive();control('keys',chars);}
    }
  });
  const type = () => {
    const value=keys.value;keys.value='';
    if(value&&current?.focused&&current.status==='Shell running'){goLive();control('keys',value);}
  };
  keys.addEventListener('input',event=>{if(!event.isComposing)type();});
  keys.addEventListener('compositionend',type);
  keys.addEventListener('paste',event=>{
    event.preventDefault();
    if(!current?.focused||current.status!=='Shell running')return;
    const text=event.clipboardData?.getData('text/plain').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,'');
    if(text){goLive();control('keys',current.screen?.bracketedPaste?'\x1b[200~'+text+'\x1b[201~':text);}
  });

  return {
    render, remember, focusInput, showMatch,
    destroy:()=>{clearMatchRange();resizer.disconnect();current=undefined;},
    tab:()=>current?.tab,
    isInteractive:()=>interactive,
    toggle:()=>setInteractive(!interactive),
    hasLineSelection:()=>line.selectionStart!==line.selectionEnd,
    selection:()=>{
      const text=selectedOutput();
      return text?.trim() ? {tab:current.tab,handle:current.handle,generation:current.generation,text} : null;
    },
    refreshSelection:()=>{if(current)render(current);},
  };
};
