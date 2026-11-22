import { ipcMain, session, WebContentsView } from 'electron';
import { randomUUID } from 'node:crypto';
import { nativeBounds } from './native-view.mjs';
import { pickPreviewElement } from './preview-picker.mjs';

const denied = () => ({ok:false,error:'Forbidden'});
const loopback = new Set(['127.0.0.1','localhost','[::1]']);
function previewAddress(input) {
  if (typeof input !== 'string' || !input || input.length > 2048) return null;
  try {
    const url = new URL(input.trim());
    return ['http:','https:'].includes(url.protocol) && loopback.has(url.hostname) && url.port &&
      url.port !== '4100' && url.port !== process.env.HELIOS_PORT && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function registerProjectPreview({getWindow,isMainPage,folder}) {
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
  isolated.webRequest.onBeforeRequest((request,done)=>done({cancel:!accepts(request.url,true)}));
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

  function close(entry) {
    if (!entry || active !== entry) return;
    cancelPick(entry);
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
    entry.owner.webContents.send('helios:preview-state',entry.handle,state);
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
      active = entry = {owner,id,view,wc,handle:randomUUID(),origin:url.origin,socketOrigin:socket+url.host,address:url.href};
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
      wc.on('did-start-loading',()=>{cancelPick(entry); publish(entry,'loading');});
      wc.on('did-navigate-in-page',()=>cancelPick(entry));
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
    entry.visible = visible;
    if (!visible) cancelPick(entry);
    if (visible) entry.view.setBounds(box);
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
      return {ok:true};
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
