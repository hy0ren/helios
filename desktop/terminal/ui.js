(() => {
  'use strict';
  const terminal = window.heliosTerminal, get = id => document.getElementById(id);
  const tabs = get('tabs'), tabNew = get('tab-new'), tabClose = get('tab-close'), preferences = new Map();
  const tabMoveStatus = get('tab-move-status'), tabDragType = 'application/x-helios-terminal-tab';
  const tabRename = get('tab-rename'), nameDialog = get('tab-name-dialog'), tabName = get('tab-name');
  const nameSave = get('tab-name-save'), nameError = get('tab-name-error');
  const splitRight = get('split-right'), splitDown = get('split-down'), unsplit = get('unsplit');
  const attach = get('attach-output');
  const copyOutput = get('copy-output'), copyStatus = get('copy-output-status');
  const keepHistory = get('keep-history'), historyError = get('history-error');
  const start = get('start'), interrupt = get('interrupt'), stop = get('stop'), mode = get('view-mode'), error = get('error');
  const layout = get('tab-content'), primary = get('primary-pane'), secondary = primary.cloneNode(true);
  const divider = get('split-divider'), ratios = {right:50,down:50};
  secondary.id = 'secondary-pane';
  secondary.hidden = true;
  for (const field of secondary.querySelectorAll('[id]')) field.id += '-secondary';
  secondary.querySelector('label').htmlFor = 'line-secondary';
  layout.append(secondary);
  const panes = [primary,secondary].map(element => window.createTerminalPane(element,preferences,select,reportError));
  const updateActions = window.createProjectActions(get, terminal.control, tab => get('tab-'+tab)?.focus());
  let current, renameBinding, splitDrag, tabDrag, dropTarget, attaching=false;
  const focused = () => panes.find(pane=>pane.tab()===current?.tab);
  const find = window.createTerminalFind(get,focused,terminal.control);
  function setRatio(direction, value) {
    const first=Math.max(25,Math.min(75,Math.round(value)));
    ratios[direction]=first;
    layout.style.setProperty('--first-pane',first+'fr');
    layout.style.setProperty('--second-pane',(100-first)+'fr');
    divider.setAttribute('aria-valuenow',String(first));
  }
  function resizeSplit(direction,value) {
    const previous=ratios[direction];
    setRatio(direction,value);
    if(ratios[direction]!==previous)void control('split-ratio',{direction,ratio:ratios[direction]});
  }
  function reportError(message) {
    error.textContent=message ?? '';
    error.hidden=!message;
  }
  const readSelection=()=>panes.map(pane=>pane.selection()).find(Boolean);
  const updateSelection=()=>{attach.disabled=attaching||!readSelection();};
  function renderTabs(state) {
    const focusedTab = tabs.contains(document.activeElement) ? document.activeElement : null;
    const ids=new Set(state.tabs.map(tab=>tab.id));
    for(const id of preferences.keys())if(!ids.has(id))preferences.delete(id);
    for(const button of [...tabs.children])if(!ids.has(button.dataset.id))button.remove();
    for(const [index,tab] of state.tabs.entries()){
      let button=get('tab-'+tab.id);
      if(!button){
        button=document.createElement('button');
        button.type='button';
        button.id='tab-'+tab.id;
        button.dataset.id=tab.id;
        button.setAttribute('role','tab');
        button.setAttribute('aria-controls','tab-content');
        button.onclick=()=>control('tab-select',tab.id);
        tabs.append(button);
      }
      if (button.textContent!==tab.name) button.textContent=tab.name;
      button.title=tab.name+', '+tab.status;
      button.draggable=state.tabs.length>1;
      if (button.draggable) button.setAttribute('aria-keyshortcuts','Alt+Shift+ArrowLeft Alt+Shift+ArrowRight');
      else button.removeAttribute('aria-keyshortcuts');
      button.dataset.running=String(tab.status==='Shell running');
      button.setAttribute('aria-selected',String(state.tab===tab.id));
      button.tabIndex=state.tab===tab.id?0:-1;
      if (tabs.children[index]!==button) tabs.insertBefore(button,tabs.children[index]??null);
    }
    if (focusedTab?.parentElement===tabs && document.activeElement!==focusedTab) focusedTab.focus({preventScroll:true});
    layout.setAttribute('aria-labelledby','tab-'+state.tab);
    tabNew.disabled=!state.canAdd;
    tabClose.disabled=state.tabs.length<2;
    tabRename.disabled=false;
    splitRight.disabled=state.split?.direction==='right';
    splitDown.disabled=state.split?.direction==='down';
    unsplit.hidden=!state.split;
  }
  function syncMode() {
    const interactive=!!focused()?.isInteractive();
    mode.textContent=interactive?'Transcript view':'Terminal view';
  }
  function render(state) {
    if(!state)return;
    const switched=state.tab!==current?.tab;
    const becameReady=state.status==='Shell running' && (switched || state.handle!==current?.handle || current.status!=='Shell running');
    const direction=state.split?.direction;
    const rebound=state.handle!==current?.handle;
    const layoutChanged=rebound||direction!==current?.split?.direction;
    if(rebound) {
      Object.assign(ratios,state.splitRatios);
      endTabDrag();
      tabMoveStatus.textContent='';
    }
    const layoutActionFocused=[splitRight,splitDown,unsplit].includes(document.activeElement);
    const tabActionFocused=document.activeElement===tabNew||document.activeElement===tabClose;
    const shown=state.split?.panes ?? [state];
    panes.forEach((pane,index)=>{if(pane.tab()!==shown[index]?.tab)pane.remember();});
    current=state;
    if (nameDialog.open && !sameRenameTarget(renameBinding)) nameDialog.close();
    if(direction)layout.dataset.split=direction;
    else delete layout.dataset.split;
    secondary.hidden=!state.split;
    divider.hidden=!state.split;
    if(direction&&layoutChanged){
      divider.setAttribute('aria-orientation',direction==='right'?'vertical':'horizontal');
      setRatio(direction,ratios[direction]);
    }
    for(const title of layout.querySelectorAll('.pane-title'))title.hidden=!state.split;
    panes.forEach((pane,index)=>{
      const value=shown[index];
      pane.render(value&&{...value, handle:state.handle, focused:state.tab===value.tab, split:!!state.split,
        name:state.tabs.find(tab=>tab.id===value.tab)?.name});
    });
    renderTabs(state);
    updateActions(state);
    find.update(state,focused());
    if(switched){
      reportError();
      if(tabActionFocused)get('tab-'+state.tab)?.focus();
    }
    get('path').textContent=state.path;
    get('status').textContent=state.status;
    keepHistory.disabled=false;
    keepHistory.setAttribute('aria-pressed',String(state.keepHistory));
    historyError.textContent=state.historyError ?? '';
    historyError.hidden=!state.historyError;
    const running=state.status==='Shell running';
    get('status').dataset.state=running?'running':state.status==='Action failed'?'failed':'idle';
    start.disabled=state.readOnly||running||state.status==='Stopping shell…'||state.status==='Starting shell…';
    interrupt.disabled=stop.disabled=!running;
    copyOutput.disabled=!state.screen && !state.text;
    syncMode();
    updateSelection();
    if (becameReady && !document.querySelector('dialog[open]') && (document.activeElement===document.body || switched || document.activeElement===start)) focused()?.focusInput();
    if(layoutChanged&&layoutActionFocused){
      if(running)focused()?.focusInput();
      else if(!start.disabled)start.focus();
    }
  }
  async function control(action,value) {
    const binding=current;
    if(!binding)return false;
    try{
      const result=await terminal.control(action,value,binding.tab,binding.handle);
      if(!result.ok)throw Error(result.error);
      if(current?.tab===binding.tab&&current.handle===binding.handle){
        reportError();
        if(action==='start')focused()?.focusInput();
      }
      return true;
    }catch(e){
      if(current?.tab===binding.tab&&current.handle===binding.handle)reportError(e.message);
      return false;
    }
  }
  async function select(id) {
    if(await control('tab-select',id) && current?.tab===id)focused()?.focusInput();
  }
  terminal.onCycle(delta=>{
    if (!current || current.tabs.length<2 || document.querySelector('dialog[open]')) return;
    const {tabs,tab}=current, index=tabs.findIndex(item=>item.id===tab);
    if (index>=0) void select(tabs[(index+delta+tabs.length)%tabs.length].id);
  });
  async function moveTab(id,target,side) {
    const {tabs:items,handle} = current;
    const from = items.findIndex(tab=>tab.id===id), anchor = items.findIndex(tab=>tab.id===target);
    if (from<0 || anchor<0 || from===anchor) return;
    const edge = anchor+(side==='after' ? 1 : 0);
    const to = edge-(from<edge ? 1 : 0);
    if (to===from) return;
    if (await control('tab-move',{id,target,side}) && current?.handle===handle) {
      tabMoveStatus.textContent = items[from].name+' moved to position '+(to+1)+' of '+items.length;
    }
  }
  function markTabDrop(button,side) {
    if (dropTarget && dropTarget!==button) delete dropTarget.dataset.drop;
    dropTarget=button;
    if (button) button.dataset.drop=side;
  }
  function endTabDrag() {
    tabDrag=undefined;
    markTabDrop(null);
  }
  function tabDrop(event) {
    const button=event.target.closest('[role="tab"]');
    if (!button || tabDrag?.handle!==current?.handle || !tabDrag ||
        !event.dataTransfer?.types.includes(tabDragType) || button.dataset.id===tabDrag.id) return;
    const rect=button.getBoundingClientRect();
    const after=event.clientX>=(rect.left+rect.right)/2;
    return {button,side:after?'after':'before'};
  }
  tabs.addEventListener('dragstart',event=>{
    const button=event.target.closest('[role="tab"]');
    if (!button?.draggable || !current || !event.dataTransfer) return;
    tabDrag={id:button.dataset.id,handle:current.handle};
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData(tabDragType,'1');
  });
  tabs.addEventListener('dragend',endTabDrag);
  tabs.addEventListener('dragover',event=>{
    const target=tabDrop(event);
    if (!target) { markTabDrop(null); return; }
    event.preventDefault();
    event.dataTransfer.dropEffect='move';
    markTabDrop(target.button,target.side);
  });
  tabs.addEventListener('dragleave',event=>{
    if (dropTarget && !dropTarget.contains(event.relatedTarget)) markTabDrop(null);
  });
  tabs.addEventListener('drop',event=>{
    const target=tabDrop(event), id=tabDrag?.id;
    endTabDrag();
    if (!target) return;
    event.preventDefault();
    void moveTab(id,target.button.dataset.id,target.side);
  });
  const sameRenameTarget = target => target && target.tab===current?.tab && target.handle===current?.handle;
  function renameTab() {
    const tab = current?.tabs.find(item=>item.id===current.tab);
    if (!tab || nameDialog.open) return;
    renameBinding={tab:tab.id,handle:current.handle};
    tabName.value=tab.name;
    nameSave.disabled=false;
    nameError.hidden=true;
    nameDialog.showModal();
    tabName.select();
  }
  tabName.form.onsubmit=async event=>{
    event.preventDefault();
    const target=renameBinding;
    if (nameSave.disabled || !sameRenameTarget(target)) return;
    nameSave.disabled=true;
    nameError.hidden=true;
    try {
      const result=await terminal.control('tab-rename',tabName.value,target.tab,target.handle);
      if (renameBinding!==target || !nameDialog.open) return;
      if (!result.ok) throw Error(result.error);
      nameDialog.close();
    } catch (e) {
      if (renameBinding===target && nameDialog.open) {
        nameError.textContent=e.message;
        nameError.hidden=false;
      }
    } finally { if (renameBinding===target) nameSave.disabled=false; }
  };
  get('tab-name-cancel').onclick=()=>nameDialog.close();
  nameDialog.onclose=()=>{
    if (nameDialog.open) return;
    if (sameRenameTarget(renameBinding)) get('tab-'+renameBinding.tab)?.focus();
    renameBinding=undefined;
  };
  terminal.onOutput(render);
  terminal.state().then(state=>{if(!current)render(state);}).catch(()=>{});
  start.onclick=()=>control('start');
  interrupt.onclick=()=>control('interrupt');
  stop.onclick=()=>control('stop');
  keepHistory.onclick=()=>control('keep-history',!current?.keepHistory);
  mode.onclick=()=>{focused()?.toggle();syncMode();updateSelection();};
  let copyTimer;
  copyOutput.onclick=async()=>{
    if (!await control('copy-output',current.generation)) return;
    copyStatus.textContent='Terminal output copied';
    copyOutput.textContent='Copied';
    clearTimeout(copyTimer);
    copyTimer=setTimeout(()=>{copyOutput.textContent='Copy output';copyStatus.textContent='';},1300);
  };
  tabNew.onclick=()=>control('tab-new');
  tabRename.onclick=renameTab;
  tabClose.onclick=()=>control('tab-close');
  splitRight.onclick=()=>control('split','right');
  splitDown.onclick=()=>control('split','down');
  unsplit.onclick=()=>control('unsplit');
  document.addEventListener('selectionchange',()=>{
    if(!readSelection())for(const pane of panes)pane.refreshSelection();
    updateSelection();
  });
  attach.addEventListener('mousedown',event=>event.preventDefault());
  attach.onclick=async()=>{
    const selection=readSelection();
    if(!selection||attaching)return;
    attaching=true;
    updateSelection();
    try {
      const {tab,handle,generation,text}=selection;
      const result=await terminal.control('attach',{generation,text},tab,handle);
      if(!result.ok)throw Error(result.error);
      window.getSelection().removeAllRanges();
      reportError();
    } catch(error) { reportError(error.message); }
    finally { attaching=false;updateSelection(); }
  };
  divider.addEventListener('pointerdown',event=>{
    const direction=current?.split?.direction;
    if(event.button!==0||!event.isPrimary||!direction)return;
    splitDrag={id:event.pointerId,direction};
    divider.setPointerCapture(event.pointerId);
  });
  divider.addEventListener('pointermove',event=>{
    const direction=current?.split?.direction;
    if(!direction||splitDrag?.id!==event.pointerId||splitDrag.direction!==direction)return;
    const rect=layout.getBoundingClientRect(), horizontal=direction==='right';
    const size=horizontal?rect.width:rect.height, offset=horizontal?event.clientX-rect.left:event.clientY-rect.top;
    if(size>8)resizeSplit(direction,100*(offset-4)/(size-8));
  });
  divider.addEventListener('lostpointercapture',event=>{
    if(splitDrag?.id===event.pointerId)splitDrag=undefined;
  });
  divider.addEventListener('keydown',event=>{
    const direction=current?.split?.direction;
    if(!direction)return;
    const [before,after]=direction==='right'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];
    let value;
    if(event.key===before)value=ratios[direction]-5;
    else if(event.key===after)value=ratios[direction]+5;
    else if(event.key==='Home')value=25;
    else if(event.key==='End')value=75;
    else return;
    event.preventDefault();
    resizeSplit(direction,value);
  });
  tabs.addEventListener('keydown',async event=>{
    const items=current?.tabs;
    if(!items||!event.target.matches('[role="tab"]'))return;
    const index=items.findIndex(tab=>tab.id===event.target.dataset.id);
    if(index<0)return;
    if(event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && ['ArrowLeft','ArrowRight'].includes(event.key)){
      const right=event.key==='ArrowRight', target=items[index+(right ? 1 : -1)];
      event.preventDefault();
      if (target) void moveTab(items[index].id,target.id,right?'after':'before');
      return;
    }
    if(event.key==='F2' && items[index]?.id===current.tab){event.preventDefault();renameTab();return;}
    let next;
    if(event.key==='ArrowLeft')next=(index-1+items.length)%items.length;
    else if(event.key==='ArrowRight')next=(index+1)%items.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=items.length-1;
    else return;
    event.preventDefault();
    const {id}=items[next];
    if(await control('tab-select',id))get('tab-'+id)?.focus();
  });
  document.addEventListener('keydown',event=>{
    if(document.querySelector('dialog[open]'))return;
    if(event.target.closest?.('.terminal-pane[data-focused="false"]'))return;
    if(event.key==='Escape'){event.preventDefault();control('hide');}
    if(event.ctrlKey&&!event.metaKey&&event.key.toLowerCase()==='c'&&!window.getSelection()?.toString()&&!focused()?.hasLineSelection()){
      event.preventDefault();control('interrupt');
    }
  });
})();
