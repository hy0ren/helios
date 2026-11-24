import { clipboard, ipcMain, session, WebContentsView } from 'electron';
import { randomUUID } from 'node:crypto';
import { nativeBounds } from './native-view.mjs';
import { pickPreviewElement } from './preview-picker.mjs';

const denied = () => ({ok:false,error:'Forbidden'});
const loopback = new Set(['127.0.0.1','localhost','[::1]']);
const viewports = {phone:{width:390,height:844},tablet:{width:768,height:1024},desktop:{width:1280,height:800}};
const diagnosticLimit=150, consoleLevels=new Set(['debug','info','warning','error']);
const diagnosticFeed=()=>({messages:[],version:0,discarded:0});
function addDiagnostic(feed,message) {
  if (feed.messages.length===diagnosticLimit) { feed.messages.shift(); feed.discarded++; }
  feed.messages.push(message);
  feed.version++;
}
function readDiagnostic(feed,version) {
  if (!feed || !Number.isSafeInteger(version)) return denied();
  const next=feed.version;
  return {ok:true,version:next,...(version!==next ? {messages:feed.messages,discarded:feed.discarded} : {})};
}
function clearDiagnostic(feed) {
  feed.messages.length=0;
  feed.discarded=0;
  feed.version++;
}
function previewAddress(input) {
  if (typeof input !== 'string' || !input || input.length > 2048) return null;
  try {
    const url = new URL(input.trim());
    return ['http:','https:'].includes(url.protocol) && loopback.has(url.hostname) && url.port &&
      url.port !== '4100' && url.port !== process.env.HELIOS_PORT && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function registerProjectPreview({getWindow,isMainPage,folder,copyImage=image=>clipboard.writeImage(image)}) {
  const isolated = session.fromPartition('helios-project-preview',{cache:false});
  const owners = new WeakMap();
  let active, opening = false;
  function accepts(value, socket = false) {
    if (!active) return false;
    try {
      const url = new URL(value);
      if (url.username || url.password) return false;
      const http = url.protocol === 'http:' || url.protocol === 'https:';
      return (http && url.origin === active.origin) || (socket && url.origin === active.socketOrigin);
    } catch { return false; }
  }
  isolated.webRequest.onBeforeRequest((request,done)=>{
    const cancel=!accepts(request.url,true);
    if (!cancel && active && request.webContentsId===active.wc.id && accepts(request.url)) {
      const pending=active.pendingNetwork;
      if (pending.size>=256) pending.delete(pending.keys().next().value);
      pending.set(request.id,{start:performance.now(),path:new URL(request.url).pathname.slice(0,300),
        method:/^[A-Z]{1,16}$/.test(request.method) ? request.method : 'Other'});
    }
    done({cancel});
  });
  function recordNetwork(request,failed=false) {
    const entry=active;
    if (!entry || request.webContentsId!==entry.wc.id || !accepts(request.url)) return;
    const tracked=entry.pendingNetwork.get(request.id);
    if (!tracked) return;
    entry.pendingNetwork.delete(request.id);
    const status=Number.isInteger(request.statusCode) && request.statusCode>=100 && request.statusCode<=599 ? request.statusCode : null;
    addDiagnostic(entry.network,{path:tracked.path,method:tracked.method,status,duration:Math.round(performance.now()-tracked.start),failed:failed||status===null});
  }
  isolated.webRequest.onBeforeRedirect(request=>recordNetwork(request));
  isolated.webRequest.onCompleted(request=>recordNetwork(request));
  isolated.webRequest.onErrorOccurred(request=>recordNetwork(request,true));
  isolated.setPermissionRequestHandler((_wc,_name,done)=>done(false));
  isolated.setPermissionCheckHandler(()=>false);
  isolated.setDevicePermissionHandler(()=>false);
  isolated.setDisplayMediaRequestHandler((_request,done)=>done({}));
  isolated.on('will-download',event=>event.preventDefault());
  for (const name of ['select-hid-device','select-usb-device']) {
    isolated.on(name,(event,_device,done)=>{event.preventDefault(); done();});
  }
  isolated.on('select-serial-port',(event,_ports,_wc,done)=>{event.preventDefault(); done('');});
  const direct = isolated.setProxy({mode:'direct'});
  const pickerScript = `(${pickPreviewElement})()`;
  const inPickerWorld = (entry,code) => entry.wc.executeJavaScriptInIsolatedWorld(731,[{code}]);
  function cancelPick(entry) {
    if (!entry?.cancelPick) return;
    entry.cancelPick(null);
    if (!entry.wc.isDestroyed()) void inPickerWorld(entry,'globalThis.cancelHeliosPick?.()').catch(()=>{});
  }
  function finishFind(entry,result) {
    if (!entry.findRequest) return;
    clearTimeout(entry.findRequest.timer);
    entry.findRequest.resolve(result);
    entry.findRequest=null;
  }
  function clearFind(entry) {
    finishFind(entry,{ok:false,canceled:true});
    if (entry.findQuery && !entry.wc.isDestroyed()) entry.wc.stopFindInPage('clearSelection');
    entry.findQuery=null;
  }

  function close(entry) {
    if (!entry || active !== entry) return;
    cancelPick(entry);
    clearFind(entry);
    active = null;
    if (!entry.owner.isDestroyed()) entry.owner.contentView.removeChildView(entry.view);
    if (!entry.wc.isDestroyed()) entry.wc.close();
  }
  function observe(owner) {
    if (owners.has(owner)) return;
    owners.set(owner,0);
    owner.webContents.on('did-start-loading',()=>{
      owners.set(owner,owners.get(owner)+1);
      if (active?.owner === owner) close(active);
    });
    owner.once('closed',()=>{if (active?.owner === owner) close(active);});
  }
  function publish(entry, state) {
    if (active !== entry || entry.owner.isDestroyed()) return;
    if (state!=='ready') clearFind(entry);
    const url = entry.wc.getURL();
    const navigation = state==='closed' ? null : {
      address:state==='ready' && url.length<=2048 && accepts(url) ? url : null,
      back:historyTarget(entry,-1), forward:historyTarget(entry,1),
    };
    entry.owner.webContents.send('helios:preview-state',entry.handle,state,navigation);
  }
  function historyTarget(entry,offset) {
    const history=entry.wc.navigationHistory;
    return history.canGoToOffset(offset) && accepts(history.getEntryAtIndex(history.getActiveIndex()+offset)?.url);
  }
  function place(entry,box) {
    const viewport=viewports[entry.viewport];
    const scale=viewport ? Math.min(1,box.width/viewport.width,box.height/viewport.height) : 1;
    const width=viewport ? Math.round(viewport.width*scale) : box.width;
    const height=viewport ? Math.round(viewport.height*scale) : box.height;
    const bounds={x:box.x+Math.floor((box.width-width)/2),y:box.y+Math.floor((box.height-height)/2),width,height};
    const key=[entry.viewport,bounds.x,bounds.y,width,height,scale].join(':');
    if (entry.layoutKey===key) return;
    entry.layoutKey=key;
    entry.revision++;
    entry.view.setBounds(bounds);
    if (viewport) entry.wc.enableDeviceEmulation({screenPosition:'desktop',deviceScaleFactor:1,viewSize:viewport,scale});
    else if (entry.emulated) entry.wc.disableDeviceEmulation();
    entry.emulated=!!viewport;
  }
  const bound = (event,handle) => isMainPage(event) && active?.handle === handle ? active : null;

  ipcMain.handle('helios:preview-show',async (event,id,input)=>{
    if (!isMainPage(event) || opening) return denied();
    const url = previewAddress(input);
    if (!url) return {ok:false,error:'Enter an HTTP or HTTPS address for a local dev server, including its port.'};
    const owner = getWindow();
    observe(owner);
    const version = owners.get(owner);
    const current = () => !owner.isDestroyed() && owner === getWindow() && owners.get(owner) === version && isMainPage(event);
    opening = true;
    let entry;
    try {
      await folder(id);
      if (!current()) return denied();
      if (active?.id === id && active.owner === owner && active.origin === url.origin) {
        return {ok:true,handle:active.handle,address:url.href};
      }
      if (active) {
        publish(active,'closed');
        close(active);
      }
      await direct;
      await isolated.closeAllConnections();
      await isolated.clearStorageData();
      if (!current()) return denied();
      const view = new WebContentsView({webPreferences:{session:isolated,sandbox:true,contextIsolation:true,
        nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:false,disableDialogs:true}});
      const wc = view.webContents;
      const socket = url.protocol === 'https:' ? 'wss://' : 'ws://';
      active = entry = {owner,id,view,wc,handle:randomUUID(),origin:url.origin,socketOrigin:socket+url.host,address:url.href,revision:0,viewport:'fit',
        console:diagnosticFeed(),network:diagnosticFeed(),pendingNetwork:new Map()};
      wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
      const guard = event => { if (!accepts(event.url)) event.preventDefault(); };
      for (const name of ['will-navigate','will-frame-navigate']) wc.on(name,guard);
      wc.on('will-redirect',event=>{
        if (accepts(event.url)) return;
        event.preventDefault();
        if (event.isMainFrame) publish(entry,'error');
      });
      wc.on('will-attach-webview',event=>event.preventDefault());
      wc.on('select-bluetooth-device',(event,_devices,done)=>{event.preventDefault(); done('');});
      wc.setWindowOpenHandler(()=>({action:'deny'}));
      wc.on('before-input-event',(event,input)=>{
        const modifier=process.platform==='darwin' ? input.meta&&!input.control : input.control&&!input.meta;
        if (active!==entry || !entry.visible || entry.cancelPick || input.type!=='keyDown' || input.key.toLowerCase()!=='f' || !modifier || input.alt || input.shift) return;
        event.preventDefault();
        owner.webContents.focus();
        owner.webContents.send('helios:preview-open-find',entry.handle);
      });
      wc.on('found-in-page',(_event,result)=>{
        const pending=entry.findRequest;
        if (active!==entry || !pending || pending.id!==result.requestId) return;
        if (result.matches>=0) pending.matches=result.matches;
        if (result.activeMatchOrdinal>=0) pending.ordinal=result.activeMatchOrdinal;
        if (result.finalUpdate) finishFind(entry,{ok:true,matches:pending.matches,ordinal:pending.ordinal});
      });
      wc.on('console-message',({frame,level,message,sourceId,lineNumber})=>{
        if (active!==entry || !accepts(frame?.url) || !consoleLevels.has(level) || typeof message!=='string') return;
        const text=message.slice(0,1000).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'');
        const source=accepts(sourceId) ? new URL(sourceId).pathname.slice(0,250) : '';
        addDiagnostic(entry.console,{level,text:message.length>1000 ? text+'…' : text,source,line:lineNumber>0 ? lineNumber : 0});
      });
      wc.on('did-start-loading',()=>{entry.revision++; cancelPick(entry); publish(entry,'loading');});
      wc.on('did-navigate-in-page',(_event,_url,main)=>{
        if (!main) return;
        entry.revision++;
        cancelPick(entry);
        clearFind(entry);
        if (accepts(wc.getURL())) publish(entry,'ready');
      });
      wc.on('did-finish-load',()=>{if (accepts(wc.getURL())) publish(entry,'ready');});
      wc.on('did-fail-load',(_event,code,_description,_url,main)=>{
        if (main && code !== -3) publish(entry,'error');
      });
      wc.on('render-process-gone',()=>publish(entry,'error'));
      view.setVisible(false);
      wc.setAudioMuted(true);
      owner.contentView.addChildView(view);
      return {ok:true,handle:entry.handle,address:url.href};
    } catch {
      close(entry);
      return {ok:false,error:'Could not open the project preview'};
    } finally { opening = false; }
  });
  ipcMain.on('helios:preview-layout',(event,handle,rect)=>{
    const entry = bound(event,handle);
    if (!entry) return;
    if (rect === null) { close(entry); return; }
    const box = nativeBounds(entry.owner,rect);
    const visible = !!box && box.width >= 120 && box.height >= 80;
    if (entry.visible && !visible) entry.revision++;
    entry.visible = visible;
    if (!visible) cancelPick(entry);
    entry.box = visible ? box : null;
    if (visible) place(entry,box);
    entry.view.setVisible(visible);
    entry.wc.setAudioMuted(!visible);
    if (!visible && entry.wc.isFocused()) entry.owner.webContents.focus();
  });
  ipcMain.handle('helios:preview-load',async (event,handle,input)=>{
    const entry = bound(event,handle);
    if (!entry) return denied();
    const page = entry.wc.getURL();
    const address = input === undefined ? (!entry.failed && accepts(page) ? page : entry.address) : input;
    if (typeof address !== 'string' || !accepts(address)) return denied();
    entry.address = address;
    entry.failed = false;
    try {
      await entry.wc.loadURL(address);
      return {ok:true,...(active===entry && accepts(entry.wc.getURL()) ? {origin:entry.origin} : {})};
    } catch {
      entry.failed = true;
      publish(entry,'error');
      return {ok:false,error:'Could not load the project preview'};
    }
  });
  ipcMain.handle('helios:preview-address',(event,handle)=>{
    const entry = bound(event,handle);
    if (!entry || !accepts(entry.wc.getURL())) return denied();
    const url = new URL(entry.wc.getURL());
    return {ok:true,address:url.origin+url.pathname};
  });
  ipcMain.handle('helios:preview-viewport',(event,handle,mode)=>{
    const entry=bound(event,handle);
    if (!entry || typeof mode!=='string' || (mode!=='fit' && !Object.hasOwn(viewports,mode))) return denied();
    if (mode!==entry.viewport) cancelPick(entry);
    entry.viewport=mode;
    if (entry.box) place(entry,entry.box);
    return {ok:true};
  });
  ipcMain.handle('helios:preview-console',(event,handle,version)=>{
    return readDiagnostic(bound(event,handle)?.console,version);
  });
  ipcMain.handle('helios:preview-network',(event,handle,version)=>{
    return readDiagnostic(bound(event,handle)?.network,version);
  });
  ipcMain.handle('helios:preview-find',(event,handle,query,direction)=>{
    const entry=bound(event,handle);
    if (!entry?.visible || entry.wc.isLoadingMainFrame() || !accepts(entry.wc.getURL()) ||
        typeof query!=='string' || !query.trim() || query.length>200 || ![-1,0,1].includes(direction)) return denied();
    finishFind(entry,{ok:false,canceled:true});
    const fresh=direction===0 || query!==entry.findQuery;
    const id=entry.wc.findInPage(query,{forward:direction!==-1,findNext:fresh});
    entry.findQuery=query;
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{clearFind(entry);},5000);
      entry.findRequest={id,resolve,timer,matches:0,ordinal:0};
    });
  });
  ipcMain.on('helios:preview-stop-find',(event,handle)=>{
    const entry=bound(event,handle);
    if (entry) clearFind(entry);
  });
  ipcMain.handle('helios:preview-clear-console',(event,handle)=>{
    const entry=bound(event,handle);
    if (!entry) return denied();
    clearDiagnostic(entry.console);
    return {ok:true};
  });
  ipcMain.handle('helios:preview-clear-network',(event,handle)=>{
    const entry=bound(event,handle);
    if (!entry) return denied();
    entry.pendingNetwork.clear();
    clearDiagnostic(entry.network);
    return {ok:true};
  });
  ipcMain.handle('helios:preview-screenshot',async (event,handle,target='clipboard')=>{
    const entry=bound(event,handle);
    const ready = () => entry?.visible && !entry.cancelPick && !entry.wc.isLoadingMainFrame() && accepts(entry.wc.getURL());
    if (!['clipboard','draft'].includes(target) || !ready() || entry.copyingImage) return denied();
    const revision=entry.revision;
    entry.copyingImage=true;
    try {
      const image=await entry.wc.capturePage(undefined,{stayHidden:true});
      if (!bound(event,handle) || entry.revision!==revision || !ready() || image.isEmpty()) return denied();
      if (target==='draft') {
        const {width,height}=image.getSize();
        const shot=Math.max(width,height)>1280 ? image.resize(width>=height ? {width:1280} : {height:1280}) : image;
        const bytes=shot.toJPEG(82);
        if (!bytes.length || bytes.length>576_000) return {ok:false,error:'The screenshot is too large to attach'};
        return {ok:true,image:bytes.toString('base64')};
      }
      copyImage(image);
      return {ok:true};
    } catch { return {ok:false,error:'Could not capture the preview screenshot'}; }
    finally { entry.copyingImage=false; }
  });
  ipcMain.handle('helios:preview-navigate',(event,handle,offset)=>{
    const entry=bound(event,handle);
    if (!entry || (offset!==-1 && offset!==1) || entry.wc.isLoadingMainFrame() || !historyTarget(entry,offset)) return denied();
    cancelPick(entry);
    entry.failed=false;
    entry.wc.navigationHistory.goToOffset(offset);
    return {ok:true};
  });
  ipcMain.handle('helios:preview-cancel-pick',(event,handle)=>cancelPick(bound(event,handle)));
  ipcMain.handle('helios:preview-pick',async (event,handle)=>{
    const entry = bound(event,handle);
    if (!entry?.visible || entry.cancelPick || entry.wc.isLoadingMainFrame() || !accepts(entry.wc.getURL())) return denied();
    const address = new URL(entry.wc.getURL());
    const canceled = new Promise(resolve=>{entry.cancelPick=resolve;});
    try {
      entry.wc.focus();
      const selector = await Promise.race([inPickerWorld(entry,pickerScript),canceled]);
      if (!selector || !entry.visible || !bound(event,handle) || entry.wc.getURL()!==address.href) return {ok:false,canceled:true};
      if (typeof selector!=='string' || selector.length>400 || !/^[A-Za-z0-9_#:() >-]+$/.test(selector)) return denied();
      return {ok:true,address:address.origin+address.pathname,selector};
    } catch { return {ok:false,canceled:true}; }
    finally { entry.cancelPick=null; }
  });
}
