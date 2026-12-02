import { BrowserWindow, globalShortcut, ipcMain, screen, Menu, Tray, nativeImage } from 'electron';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { foreground, capture } from './context.mjs';
import { transcribe } from './dictation.mjs';
const ORIGIN = 'helios://app', ROOT = ORIGIN + '/__companion/';
export const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const assets = new Map([
  ['index.html', ['./companion/index.html','text/html']], ['style.css',['./companion/style.css','text/css']],
  ['ui.js',['./companion/ui.js','text/javascript']], ['audio.js',['./companion/audio.js','text/javascript']],
  ['orb.js',['../app/shell/20-orb.js','text/javascript']], ['composer-keys.js',['../app/shell/29-composer-keys.js','text/javascript']], ['themes.css',['../app/shell/06-themes.css','text/css']]
]);
export async function companionAsset(req) {
  const path = new URL(req.url).pathname;
  if (!path.startsWith('/__companion/')) return null;
  const asset = assets.get(path.slice('/__companion/'.length));
  if (!asset || req.method !== 'GET') return new Response('Not found',{status:404});
  return new Response(await readFile(new URL(asset[0], import.meta.url)),{headers:{'content-type':asset[1]+'; charset=utf-8',
    'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src helios://app; img-src 'self'; media-src blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'cache-control':'no-store'}});
}
export function createCompanion({ app, owned, getMain, external, test = false, restartActions = [] }) {
  let quitting = false;
  app.on('before-quit',()=>{quitting=true;});
  let window, view = 'orb', selection = {}, target = null, contextError = '', shortcut = false, tray, transcribing = false, capturing = false;
  let opening, ready = false, dictateOnLoad = false;
  const expanded = () => view === 'expanded';
  const trusted = event => owned.has(BrowserWindow.fromWebContents(event.sender)) && event.senderFrame === event.sender.mainFrame &&
    (event.senderFrame.url.split('#')[0] === ORIGIN+'/' || event.senderFrame.url === ROOT+'index.html');
  const onlyCompanion = event => trusted(event) && event.sender === window?.webContents && event.senderFrame.url === ROOT+'index.html';
  const state = () => ({selection, target: target ? {app:target.app,title:target.title} : null, expanded:expanded(), shortcut, contextError});
  const isHttpUrl = u => { try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') && !!x.hostname; } catch { return false; } };
  function position() {
    if (!window || window.isDestroyed()) return;
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    // Top centre, hanging just under the menu bar and notch like an island.
    const width = expanded() ? Math.min(440, area.width) : 48, height = expanded() ? Math.min(460,area.height) : 48;
    window.setBounds({x:Math.round(area.x+(area.width-width)/2),y:area.y+4,width,height});
  }
  function emit(dictate = false) {
    if(window.isDestroyed())return;
    if(ready)window.webContents.send('helios:open',{...state(),dictate});
    else dictateOnLoad=dictate;
  }
  async function open(dictate = false, fromMain = false) {
    if (opening) return; const intent = {}; opening = intent;
    try {
      // Read the target before Helios takes focus; no screen pixels are captured here.
      if (!expanded()) {
        let nextTarget = null, error = '';
        if(fromMain || !test && [...owned].some(w=>w!==window&&!w.isDestroyed()&&w.isFocused()))nextTarget={kind:'helios',app:'Helios',title:'Current page'};
        else try { nextTarget = test ? null : await foreground(); } catch(e) { error=e.message; }
        if(opening!==intent||window.isDestroyed())return;
        target=nextTarget;contextError=error;
      }
      if(window.isDestroyed())return;
      view='expanded';position();window.show();window.focus();emit(dictate);
    } finally { if(opening===intent)opening=null; }
  }
  function collapse() { opening=null;view='orb';position();window.showInactive();emit(); }
  function hide() { opening=null;view='hidden';emit();window.hide(); }
  function showMain() { let main = getMain(); if (!main || main.isDestroyed()) return; if(main.isMinimized())main.restore();main.show();main.focus(); }
  window = new BrowserWindow({width:64,height:64,frame:false,transparent:true,resizable:false,show:false,alwaysOnTop:true,skipTaskbar:true,hasShadow:false,
    webPreferences:{preload,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
  owned.add(window);
  window.on('closed',()=>{owned.delete(window);screen.removeListener('display-metrics-changed',position);screen.removeListener('display-removed',position);});
  window.on('close',event=>{if(!quitting){event.preventDefault();collapse();}});
  window.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true});
  window.webContents.setWindowOpenHandler(({url})=>{if(isHttpUrl(url))external(url);return{action:'deny'};});
  for(const name of ['will-navigate','will-redirect','will-frame-navigate']) window.webContents.on(name,e=>{if(e.url!==ROOT+'index.html')e.preventDefault();});
  window.webContents.on('did-start-loading',()=>{ready=false;});
  window.webContents.on('did-finish-load',()=>{
    ready=true;position();if(view==='orb')window.showInactive();
    const dictate=dictateOnLoad;dictateOnLoad=false;emit(dictate);
  });
  window.loadURL(ROOT+'index.html');
  ipcMain.handle('helios:companion',(event,action)=>{
    if(!trusted(event))throw Error('Forbidden');
    if(action==='open')return open(false,event.sender!==window.webContents);
    if(action==='state')return state();
    if(!onlyCompanion(event))throw Error('Forbidden');
    if(action==='collapse')return collapse();
    if(action==='hide')return hide();
    if(action==='app')return showMain();
    throw Error('Unknown action');
  });
  ipcMain.handle('helios:selection',(event,value)=>{
    if(!trusted(event))throw Error('Forbidden');
    if(!value || typeof value!=='object' || Object.keys(value).some(k=>!['chatId','projectRef','title'].includes(k)) ||
      (value.chatId!==undefined && !/^chat-[0-9a-f-]{36}$/.test(value.chatId)) ||
      (value.projectRef!==undefined && (typeof value.projectRef!=='string' || !/^Projects\/[^\\]+\.md$/.test(value.projectRef) || value.projectRef.split('/').some(x=>x==='.'||x==='..'))) ||
      (value.title!==undefined && (typeof value.title!=='string'||value.title.length>200)))throw Error('Invalid selection');
    selection={...value};
  });
  ipcMain.handle('helios:capture',async event=>{
    if(!onlyCompanion(event)||!expanded())throw Error('Forbidden');
    if(target?.kind==='helios') {
      const main=getMain();if(!main||main.isDestroyed()||!main.webContents.getURL().startsWith(ORIGIN+'/'))throw Error('Open a Helios page first.');
      return main.webContents.executeJavaScript(`(() => ({app:'Helios',title:document.querySelector('.page-head h1')?.textContent || 'Current page',text:(document.getElementById('main-scroll')?.innerText || '').slice(0,60000)}))()`);
    }
    if(!target?.windowId)throw Error(contextError || 'Open Helios from the app you want to ask about, then use screen context.');
    if(capturing)throw Error('Already reading this window');capturing=true;
    try{return await capture(target.windowId,target.ownerPid);}finally{capturing=false;}
  });
  ipcMain.handle('helios:dictation',async(event,audio)=>{
    if(!onlyCompanion(event)||!expanded())throw Error('Forbidden');
    if(transcribing)throw Error('Dictation is already processing');transcribing=true;
    try{return await transcribe(audio);}finally{transcribing=false;}
  });
  // Key repeat while the shortcut is held must not read as a second press that stops listening.
  let lastVoice = 0;
  const activateVoice = () => { const now=Date.now(), held=now-lastVoice<300; lastVoice=now; if(!held) return open(true); };
  if(!test) {
    shortcut=globalShortcut.register('Command+Alt+Space',activateVoice);
    // A menu-bar escape hatch keeps a hidden orb and a shortcut conflict recoverable.
    const icon=nativeImage.createFromPath(fileURLToPath(new URL('../app/brand/helios-tray.png',import.meta.url)));
    icon.setTemplateImage(true);
    tray=new Tray(icon);tray.setToolTip('Helios');
    tray.setContextMenu(Menu.buildFromTemplate([{label:'Ask Helios',click:()=>open()},{label:'Show orb',click:collapse},{label:'Hide orb',click:hide},{label:'Open Helios',click:showMain},{type:'separator'},...restartActions,{type:'separator'},{label:'Quit Helios',click:()=>app.quit()}]));
  }
  screen.on('display-metrics-changed',position);screen.on('display-removed',position);
  app.on('will-quit',()=>{globalShortcut.unregister('Command+Alt+Space');tray?.destroy();});
  return {window,open,collapse,hide,activateVoice,expanded};
}
