import { clipboard, ipcMain, session, WebContentsView } from 'electron';
import { randomUUID } from 'node:crypto';
import { nativeBounds } from './native-view.mjs';
import { pickPreviewElement } from './preview-picker.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const denied = () => ({ok:false,error:'Forbidden'});
const loopback = new Set(['127.0.0.1','localhost','[::1]']);
const viewports = {phone:{width:390,height:844},tablet:{width:768,height:1024},desktop:{width:1280,height:800}};
const previewLimit = 12;
const projectId = /^chat-[a-f0-9-]{36}$/, sessionHeader = /^[A-Za-z0-9_-]{43}$/;
async function remotePreviewJSON(remote,path,header,signal,limit) {
  const response=await remote.owner.webContents.session.fetch(remote.origin+path,{
    credentials:'include',cache:'no-store',redirect:'error',signal,headers:{'X-Helios-Session':header}
  });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel();
    throw Error('The remote Brain preview is unavailable');
  }
  const chunks=[];
  let size=0;
  for await (const chunk of response.body) {
    if ((size+=chunk.byteLength)>limit) throw Error('The preview response is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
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

export function registerProjectPreview({getWindow,isMainPage,remoteOwner=()=>null,folder,copyImage=image=>clipboard.writeImage(image)}) {
  const owners = new WeakMap();
  const entries = new Map(), slots = [];
  let visibleEntry;
  const live = entry => entries.get(entry.handle) === entry;
  function accepts(entry, value, socket = false) {
    if (!entry) return false;
    try {
      const url = new URL(value);
      if (url.username || url.password) return false;
      const http = url.protocol === 'http:' || url.protocol === 'https:';
      return (http && url.origin === entry.origin) || (socket && url.origin === entry.socketOrigin);
    } catch { return false; }
  }
  function recordNetwork(entry,request,failed=false) {
    if (!entry || request.webContentsId!==entry.wc.id || !accepts(entry,request.url)) return;
    const tracked=entry.pendingNetwork.get(request.id);
    if (!tracked) return;
    entry.pendingNetwork.delete(request.id);
    const status=Number.isInteger(request.statusCode) && request.statusCode>=100 && request.statusCode<=599 ? request.statusCode : null;
    addDiagnostic(entry.network,{path:tracked.path,method:tracked.method,status,duration:Math.round(performance.now()-tracked.start),failed:failed||status===null});
  }
  function makeSlot(remote) {
    // Each tab gets a private partition. Reuse empty slots so closed tabs don't accumulate sessions.
    const isolated = session.fromPartition('helios-project-preview-'+slots.length,{cache:false});
    const config=remote ? {mode:'fixed_servers',proxyRules:'127.0.0.1:1',proxyBypassRules:'<-loopback>'} : {mode:'direct'};
    const slot = {isolated, remote, direct:isolated.setProxy(config).then(()=>true,()=>false), busy:false, entry:null};
    if (remote) isolated.protocol.handle('http',async request=>{
      const entry=slot.entry;
      if (!entry?.remote || !accepts(entry,request.url) || !['GET','HEAD'].includes(request.method)) return new Response(null,{status:403});
      const url=new URL(request.url), query=new URLSearchParams({path:url.pathname+url.search,head:request.method==='HEAD'?'1':'0'});
      try {
        const path='/api/harness/sessions/'+entry.id+'/preview/'+entry.remote.terminal+'/'+url.port+'?'+query;
        const signal=AbortSignal.any([request.signal,entry.remote.cancellation.signal,AbortSignal.timeout(12_000)]);
        const {status,headers,content}=await remotePreviewJSON(entry.remote.context,path,entry.remote.header,signal,12*1024*1024);
        if (typeof content!=='string' || !Number.isInteger(status) || status<200 || status>599) throw Error();
        const safe = new Headers({'cache-control':'no-store','x-content-type-options':'nosniff'});
        for (const key of ['content-type','content-encoding','location']) {
          const value=headers?.[key];
          if (typeof value==='string' && (key!=='location' || value.startsWith('/') && !value.startsWith('//') && !value.includes('\\'))) safe.set(key,value);
        }
        const body=request.method==='HEAD' || [204,205,304].includes(status) ? null : Buffer.from(content,'base64');
        return new Response(body,{status,headers:safe});
      } catch {
        return new Response('The remote project server is unavailable',{status:502,headers:{'content-type':'text/plain'}});
      }
    });
    slots.push(slot);
    isolated.webRequest.onBeforeRequest((request,done)=>{
      const entry = slot.entry;
      const cancel = !accepts(entry,request.url,true) || request.webContentsId > 0 && request.webContentsId !== entry.wc.id;
      if (!cancel && request.webContentsId === entry.wc.id && accepts(entry,request.url)) {
        const pending=entry.pendingNetwork;
        if (pending.size>=256) pending.delete(pending.keys().next().value);
        pending.set(request.id,{start:performance.now(),path:new URL(request.url).pathname.slice(0,300),
          method:/^[A-Z]{1,16}$/.test(request.method) ? request.method : 'Other'});
      }
      done({cancel});
    });
    isolated.webRequest.onBeforeRedirect(request=>recordNetwork(slot.entry,request));
    isolated.webRequest.onCompleted(request=>recordNetwork(slot.entry,request));
    isolated.webRequest.onErrorOccurred(request=>recordNetwork(slot.entry,request,true));
    isolated.setPermissionRequestHandler((_wc,_name,done)=>done(false));
    isolated.setPermissionCheckHandler(()=>false);
    isolated.setDevicePermissionHandler(()=>false);
    isolated.setDisplayMediaRequestHandler((_request,done)=>done({}));
    isolated.on('will-download',event=>event.preventDefault());
    for (const name of ['select-hid-device','select-usb-device']) {
      isolated.on(name,(event,_device,done)=>{event.preventDefault(); done();});
    }
    isolated.on('select-serial-port',(event,_ports,_wc,done)=>{event.preventDefault(); done('');});
    return slot;
  }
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
    if (!entry || !live(entry)) return;
    hide(entry);
    cancelPick(entry);
    clearFind(entry);
    entry.remote?.cancellation.abort();
    entries.delete(entry.handle);
    entry.slot.entry = null;
    if (!entry.owner.isDestroyed()) entry.owner.contentView.removeChildView(entry.view);
    if (!entry.wc.isDestroyed()) entry.wc.close();
  }
  function observe(owner) {
    if (owners.has(owner)) return;
    owners.set(owner,0);
    owner.webContents.on('did-start-loading',()=>{
      owners.set(owner,owners.get(owner)+1);
      for (const entry of entries.values()) if (entry.owner === owner) close(entry);
    });
    owner.once('closed',()=>{for (const entry of entries.values()) if (entry.owner === owner) close(entry);});
  }
  function publish(entry, state) {
    if (!live(entry) || entry.owner.isDestroyed()) return;
    if (state==='closed') {
      entry.owner.webContents.send('helios:preview-state',entry.handle,state,null);
      return;
    }
    if (state!=='ready') clearFind(entry);
    const url = entry.wc.getURL();
    const navigation = {
      address:state==='ready' && url.length<=2048 && accepts(entry,url) ? url : null,
      back:historyTarget(entry,-1), forward:historyTarget(entry,1),
    };
    entry.owner.webContents.send('helios:preview-state',entry.handle,state,navigation);
  }
  function historyTarget(entry,offset) {
    const history=entry.wc.navigationHistory;
    return history.canGoToOffset(offset) && accepts(entry,history.getEntryAtIndex(history.getActiveIndex()+offset)?.url);
  }
  function hide(entry) {
    if (!entry.visible) return;
    if (visibleEntry === entry) visibleEntry = undefined;
    entry.visible = false;
    entry.remote?.watch?.abort();
    entry.box = null;
    entry.revision++;
    cancelPick(entry);
    clearFind(entry);
    if (entry.owner.isDestroyed() || entry.wc.isDestroyed()) return;
    entry.view.setVisible(false);
    entry.wc.setAudioMuted(true);
    if (entry.wc.isFocused()) entry.owner.webContents.focus();
  }
  function watchRemote(entry) {
    const remote=entry.remote;
    if (!remote || !Number.isSafeInteger(remote.revision) || !entry.visible || !entry.loaded ||
      remote.watch && !remote.watch.signal.aborted) return;
    const controller=new AbortController();
    remote.watch=controller;
    const {signal}=controller;
    const path='/api/harness/sessions/'+entry.id+'/preview-revision/'+remote.terminal+'/'+new URL(entry.origin).port;
    void (async()=>{
      while (!signal.aborted) {
        try { await delay(1200,undefined,{signal,ref:false}); } catch { break; }
        try {
          const {revision}=await remotePreviewJSON(remote.context,path,remote.header,
            AbortSignal.any([signal,AbortSignal.timeout(5000)]),1024);
          if (signal.aborted || !live(entry) || entry.wc.isDestroyed() || entry.wc.isLoadingMainFrame()) continue;
          if (!Number.isSafeInteger(revision) || revision<=remote.revision || !accepts(entry,entry.wc.getURL())) continue;
          remote.revision=revision;
          entry.wc.reloadIgnoringCache();
        } catch { /* The server may be restarting. */ }
      }
    })();
  }
  function place(entry,box) {
    const viewport=viewports[entry.viewport];
    const emulate=viewport && entry.loaded;
    const scale=viewport ? Math.min(1,box.width/viewport.width,box.height/viewport.height) : 1;
    const width=viewport ? Math.round(viewport.width*scale) : box.width;
    const height=viewport ? Math.round(viewport.height*scale) : box.height;
    const bounds={x:box.x+Math.floor((box.width-width)/2),y:box.y+Math.floor((box.height-height)/2),width,height};
    const key=[entry.viewport,bounds.x,bounds.y,width,height,scale,!!emulate].join(':');
    if (entry.layoutKey===key) return;
    entry.layoutKey=key;
    entry.revision++;
    entry.view.setBounds(bounds);
    if (emulate) entry.wc.enableDeviceEmulation({screenPosition:'desktop',deviceScaleFactor:1,viewSize:viewport,scale});
    else if (entry.emulated) entry.wc.disableDeviceEmulation();
    entry.emulated=!!emulate;
  }
  const bound = (event,handle) => {
    const owner=isMainPage(event) ? getWindow() : remoteOwner(event)?.owner;
    const entry = entries.get(handle);
    return owner && entry?.owner===owner ? entry : null;
  };

  async function getRemoteServers(context,id,header) {
    if (!context || typeof id!=='string' || !projectId.test(id) || typeof header!=='string' || !sessionHeader.test(header)) throw Error('Forbidden');
    const result=await remotePreviewJSON(context,'/api/harness/sessions/'+id+'/preview-servers',header,AbortSignal.timeout(5000),128*1024);
    return Array.isArray(result.servers) ? result.servers.filter(s=>s && typeof s.id==='string' && /^[a-f0-9-]{36}$/.test(s.id) &&
      Number.isInteger(s.port) && s.port>0 && s.port<=65535).slice(0,48) : [];
  }
  ipcMain.handle('helios:remote-preview-servers',async (event,id,header)=>{
    try {
      const servers=await getRemoteServers(remoteOwner(event),id,header);
      return {ok:true,servers:servers.map(s=>({address:'http://127.0.0.1:'+s.port+'/',shell:'Remote terminal'}))};
    } catch { return {ok:false,error:'Could not check remote project servers'}; }
  });

  ipcMain.handle('helios:preview-show',async (event,id,input,previousHandle,header)=>{
    const context=isMainPage(event) ? null : remoteOwner(event);
    const owner=context?.owner || (isMainPage(event) ? getWindow() : null);
    if (!owner) return denied();
    const url = previewAddress(input);
    if (!url) return {ok:false,error:'Enter an HTTP or HTTPS address for a local dev server, including its port.'};
    if (context && (url.protocol!=='http:' || url.hostname==='[::1]')) return {ok:false,error:'Use the HTTP address listed under Project servers.'};
    if (context) url.hostname='127.0.0.1';
    observe(owner);
    const version = owners.get(owner);
    const current = () => !owner.isDestroyed() && owners.get(owner)===version && (context ? remoteOwner(event)===context : owner===getWindow() && isMainPage(event));
    const previous = previousHandle === undefined ? null : bound(event,previousHandle);
    if (previousHandle !== undefined && (!previous || previous.id !== id || previous.slot.busy)) return denied();
    if (!previous && slots.filter(s=>s.entry||s.busy).length>=previewLimit) return {ok:false,error:'Close a preview tab before opening another.'};
    const remote=!!context;
    const slot = previous?.slot || slots.find(s=>s.remote===remote&&!s.entry&&!s.busy) ||
      (slots.filter(s=>s.remote===remote).length<previewLimit && entries.size<previewLimit ? makeSlot(remote) : null);
    if (!slot) return {ok:false,error:'Close a preview tab before opening another.'};
    slot.busy = true;
    const {isolated,direct} = slot;
    let entry;
    try {
      let binding;
      if (context) {
        const matches=(await getRemoteServers(context,id,header)).filter(s=>s.port===Number(url.port));
        if (matches.length!==1) return {ok:false,error:matches.length ? 'More than one remote shell uses that port.' : 'Start the server in a preview-enabled remote shell first.'};
        binding={context,terminal:matches[0].id,revision:matches[0].revision,header,cancellation:new AbortController()};
      } else await folder(id);
      if (!current() || previous && !live(previous)) return denied();
      if (previous?.origin === url.origin && (!binding || previous.remote?.terminal===binding.terminal && previous.remote.header===header)) return {ok:true,handle:previous.handle,address:url.href};
      if (previous) {
        publish(previous,'closed');
        close(previous);
      }
      if (!await direct) throw Error('Preview session unavailable');
      await isolated.closeAllConnections();
      await isolated.clearStorageData();
      if (!current()) return denied();
      const view = new WebContentsView({webPreferences:{session:isolated,sandbox:true,contextIsolation:true,
        nodeIntegration:false,webSecurity:true,webviewTag:false,devTools:false,disableDialogs:true}});
      const wc = view.webContents;
      const socket = url.protocol === 'https:' ? 'wss://' : 'ws://';
      slot.entry = entry = {owner,id,slot,view,wc,handle:randomUUID(),origin:url.origin,socketOrigin:remote ? null : socket+url.host,address:url.href,revision:0,viewport:'fit',remote:binding,
        console:diagnosticFeed(),network:diagnosticFeed(),pendingNetwork:new Map()};
      entries.set(entry.handle,entry);
      wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
      const guard = event => { if (!accepts(entry,event.url)) event.preventDefault(); };
      for (const name of ['will-navigate','will-frame-navigate']) wc.on(name,guard);
      wc.on('will-redirect',event=>{
        if (accepts(entry,event.url)) return;
        event.preventDefault();
        if (event.isMainFrame) publish(entry,'error');
      });
      wc.on('will-attach-webview',event=>event.preventDefault());
      wc.on('select-bluetooth-device',(event,_devices,done)=>{event.preventDefault(); done('');});
      wc.setWindowOpenHandler(()=>({action:'deny'}));
      wc.on('before-input-event',(event,input)=>{
        const modifier=process.platform==='darwin' ? input.meta&&!input.control : input.control&&!input.meta;
        if (!entry.visible || entry.cancelPick || input.type!=='keyDown' || input.key.toLowerCase()!=='f' || !modifier || input.alt || input.shift) return;
        event.preventDefault();
        owner.webContents.focus();
        owner.webContents.send('helios:preview-open-find',entry.handle);
      });
      wc.on('found-in-page',(_event,result)=>{
        const pending=entry.findRequest;
        if (!live(entry) || !pending || pending.id!==result.requestId) return;
        if (result.matches>=0) pending.matches=result.matches;
        if (result.activeMatchOrdinal>=0) pending.ordinal=result.activeMatchOrdinal;
        if (result.finalUpdate) finishFind(entry,{ok:true,matches:pending.matches,ordinal:pending.ordinal});
      });
      wc.on('console-message',({frame,level,message,sourceId,lineNumber})=>{
        if (!live(entry) || !accepts(entry,frame?.url) || !consoleLevels.has(level) || typeof message!=='string') return;
        const text=message.slice(0,1000).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'');
        const source=accepts(entry,sourceId) ? new URL(sourceId).pathname.slice(0,250) : '';
        addDiagnostic(entry.console,{level,text:message.length>1000 ? text+'…' : text,source,line:lineNumber>0 ? lineNumber : 0});
      });
      wc.on('did-start-loading',()=>{entry.revision++; cancelPick(entry); publish(entry,'loading');});
      wc.on('did-navigate-in-page',(_event,_url,main)=>{
        if (!main) return;
        entry.revision++;
        cancelPick(entry);
        clearFind(entry);
        if (accepts(entry,wc.getURL())) publish(entry,'ready');
      });
      wc.on('did-finish-load',()=>{
        if (!accepts(entry,wc.getURL())) return;
        entry.loaded = true;
        if (entry.box) place(entry,entry.box);
        publish(entry,'ready');
        watchRemote(entry);
      });
      wc.on('did-fail-load',(_event,code,_description,_url,main)=>{
        if (main && code !== -3) publish(entry,'error');
      });
      wc.on('render-process-gone',()=>publish(entry,'error'));
      wc.once('destroyed',()=>{publish(entry,'closed'); close(entry);});
      view.setVisible(false);
      wc.setAudioMuted(true);
      owner.contentView.addChildView(view);
      return {ok:true,handle:entry.handle,address:url.href};
    } catch {
      close(entry);
      return {ok:false,error:'Could not open the project preview'};
    } finally { slot.busy = false; }
  });
  ipcMain.on('helios:preview-layout',(event,handle,rect)=>{
    const entry = bound(event,handle);
    if (!entry) return;
    if (rect === null) { close(entry); return; }
    const box = nativeBounds(entry.owner,rect);
    if (!box || box.width<120 || box.height<80) { hide(entry); return; }
    if (visibleEntry && visibleEntry !== entry) hide(visibleEntry);
    visibleEntry = entry;
    entry.visible = true;
    entry.box = box;
    place(entry,box);
    entry.view.setVisible(true);
    entry.wc.setAudioMuted(false);
    watchRemote(entry);
  });
  ipcMain.handle('helios:preview-load',async (event,handle,input)=>{
    const entry = bound(event,handle);
    if (!entry) return denied();
    const page = entry.wc.getURL();
    const address = input === undefined ? (!entry.failed && accepts(entry,page) ? page : entry.address) : input;
    if (typeof address !== 'string' || !accepts(entry,address)) return denied();
    entry.address = address;
    entry.failed = false;
    try {
      await entry.wc.loadURL(address);
      return {ok:true,...(live(entry) && accepts(entry,entry.wc.getURL()) ? {origin:entry.origin} : {})};
    } catch {
      entry.failed = true;
      publish(entry,'error');
      return {ok:false,error:'Could not load the project preview'};
    }
  });
  ipcMain.handle('helios:preview-address',(event,handle)=>{
    const entry = bound(event,handle);
    if (!entry || !accepts(entry,entry.wc.getURL())) return denied();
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
    if (!entry?.visible || entry.wc.isLoadingMainFrame() || !accepts(entry,entry.wc.getURL()) ||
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
    const ready = () => entry?.visible && !entry.cancelPick && !entry.wc.isLoadingMainFrame() && accepts(entry,entry.wc.getURL());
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
        const address=new URL(entry.wc.getURL());
        return {ok:true,image:bytes.toString('base64'),address:address.origin+address.pathname};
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
    if (!entry?.visible || entry.cancelPick || entry.wc.isLoadingMainFrame() || !accepts(entry,entry.wc.getURL())) return denied();
    const address = new URL(entry.wc.getURL());
    const canceled = new Promise(resolve=>{entry.cancelPick=resolve;});
    try {
      entry.wc.focus();
      const selector = await Promise.race([inPickerWorld(entry,pickerScript).catch(()=>null),canceled]);
      if (!selector || !entry.visible || !bound(event,handle) || entry.wc.getURL()!==address.href) return {ok:false,canceled:true};
      if (typeof selector!=='string' || selector.length>400 || !/^[A-Za-z0-9_#:() >-]+$/.test(selector)) return denied();
      return {ok:true,address:address.origin+address.pathname,selector};
    } catch { return {ok:false,canceled:true}; }
    finally { entry.cancelPick=null; }
  });
}
