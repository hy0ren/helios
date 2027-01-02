import { BrowserWindow, globalShortcut, ipcMain, screen, Menu, Tray, nativeImage } from 'electron';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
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
export function createCompanion({ app, owned, getMain, external, test = false, restartActions = [], invisible }) {
  let quitting = false;
  app.on('before-quit',()=>{quitting=true;});
  let window, view = 'orb', selection = {}, target = null, contextError = '', shortcut = false, tray, transcribing = false, capturing = false;
  let opening, ready = false, dictateOnLoad = false;
  const defaults = { enabled: true, position: 'top', size: 'medium' };
  const preferencesPath = join(app.getPath('userData'), 'companion-preferences.json');
  let preferences = { ...defaults };
  try {
    const saved = JSON.parse(readFileSync(preferencesPath, 'utf8'));
    if (typeof saved.enabled === 'boolean') preferences.enabled = saved.enabled;
    if (['top', 'top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(saved.position)) preferences.position = saved.position;
    if (['small', 'medium', 'large'].includes(saved.size)) preferences.size = saved.size;
  } catch {}
  function configure(patch) {
    preferences = { ...preferences, ...patch };
    if (preferencesPath) {
      try { const tmp = preferencesPath + '.tmp'; writeFileSync(tmp, JSON.stringify(preferences), { mode: 0o600 }); renameSync(tmp, preferencesPath); }
      catch (error) { console.error('Could not save companion preferences:', error.message); }
    }
    if (!preferences.enabled) hide();
    else if (preferences.enabled && view === 'hidden' && !invisible?.on) collapse();
    else position();
    trayMenu();
  }
  // While Helios is hidden from screen sharing: no resting orb, and keys that show, move and ask without a click.
  let offset = {x:0,y:0}, through = false, missingKeys = [];
  if(invisible?.on || !preferences.enabled)view='hidden';
  const expanded = () => view === 'expanded';
  const trusted = event => owned.has(BrowserWindow.fromWebContents(event.sender)) && event.senderFrame === event.sender.mainFrame &&
    (event.senderFrame.url.split('#')[0] === ORIGIN+'/' || event.senderFrame.url === ROOT+'index.html');
  const onlyCompanion = event => trusted(event) && event.sender === window?.webContents && event.senderFrame.url === ROOT+'index.html';
  const state = () => ({preferences: {...preferences}, selection, target: target ? {app:target.app,title:target.title} : null, expanded:expanded(), shortcut, contextError, invisible:!!invisible?.on, through, missingKeys});
  const isHttpUrl = u => { try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') && !!x.hostname; } catch { return false; } };
  function position() {
    if (!window || window.isDestroyed()) return;
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const orbSize = {small: 40, medium: 48, large: 60}[preferences.size];
    const width = expanded() ? Math.min(440, area.width) : Math.min(orbSize, area.width), height = expanded() ? Math.min(460,area.height) : Math.min(orbSize, area.height);
    const move = expanded() ? offset : {x:0,y:0}, within=(value,min,max)=>Math.round(Math.max(min,Math.min(max,value)));
    const x = preferences.position.endsWith('left') ? area.x + 4 : preferences.position.endsWith('right') ? area.x + area.width - width - 4 : area.x + (area.width-width)/2;
    const y = preferences.position.startsWith('bottom') ? area.y + area.height - height - 4 : area.y + 4;
    window.setBounds({x:within(x+move.x,area.x,area.x+area.width-width),y:within(y+move.y,area.y,area.y+area.height-height),width,height});
  }
  function emit(dictate = false, ask = false) {
    if(window.isDestroyed())return;
    if(ready)window.webContents.send('helios:open',{...state(),dictate,ask});
    else dictateOnLoad=dictate;
  }
  async function open(dictate = false, fromMain = false, {quiet = false, ask = false} = {}) {
    if (opening) return; const intent = {}; opening = intent;
    try {
      // Read the target before Helios takes focus; no screen pixels are captured here.
      if (!expanded()) {
        let nextTarget = null, error = '';
        if(fromMain || !test && [...owned].some(w=>w!==window&&!w.isDestroyed()&&w.isFocused()))nextTarget={kind:'helios',app:'Helios',title:'Current page'};
        else try { nextTarget = test ? null : await foreground(); } catch(e) { error=e.message; }
        if(opening!==intent||window.isDestroyed())return;
        target=nextTarget;contextError=error;
      } else if(ask&&!test) {
        // Already open over another app: ask about what's in front now, not what was there when Helios opened.
        const next=await foreground().catch(()=>null);
        if(opening!==intent||window.isDestroyed())return;
        if(next&&next.ownerPid!==process.pid){target=next;contextError='';}
      }
      if(window.isDestroyed())return;
      view='expanded';position();if(quiet)window.showInactive();else{passThrough(false);window.show();window.focus();}emit(dictate,ask);
    } finally { if(opening===intent)opening=null; }
  }
  function passThrough(value) { through=value;if(!window.isDestroyed())window.setIgnoreMouseEvents(value); }
  function collapse() { if(invisible?.on || !preferences.enabled)return hide();passThrough(false);opening=null;view='orb';position();window.showInactive();emit(); }
  function peek() { return expanded() ? hide() : open(false,false,{quiet:true}); }
  function nudge(x, y) {
    if(!expanded())return;
    const {x:left,y:top,width,height}=window.getBounds(), area=screen.getDisplayNearestPoint({x:left,y:top}).workArea;
    const nextLeft=Math.max(area.x,Math.min(area.x+area.width-width,left+x)), nextTop=Math.max(area.y,Math.min(area.y+area.height-height,top+y));
    window.setPosition(nextLeft,nextTop);
    offset={x:offset.x+nextLeft-left,y:offset.y+nextTop-top};
  }
  function hide() { passThrough(false);opening=null;view='hidden';emit();window.hide(); }
  function showMain() { let main = getMain(); if (!main || main.isDestroyed()) return; if(main.isMinimized())main.restore();main.show();main.focus(); }
  // A panel can take typing without making Helios the active app, so the window underneath keeps its focus.
  window = new BrowserWindow({...(process.platform==='darwin'?{type:'panel'}:{}),width:64,height:64,frame:false,transparent:true,resizable:false,show:false,alwaysOnTop:true,skipTaskbar:true,hasShadow:false,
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
    if(action==='invisible')return invisible?.toggle();
    if(action==='through'){passThrough(true);return emit();}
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
      const page=await main.webContents.executeJavaScript(`(() => document.querySelector('#main-scroll .sec-map') ? null : ({app:'Helios',title:document.querySelector('.page-head h1')?.textContent || 'Current page',text:(document.getElementById('main-scroll')?.innerText || '').slice(0,60000)}))()`);
      if(!page)throw Error('Helios doesn’t share the Map with models.');   // private titles
      return page;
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
  const keys = [['H','Show or hide',()=>peek()],['Return','Ask about the screen',()=>open(false,false,{ask:true})],['P','Click through',()=>{if(expanded()){passThrough(!through);emit();}}],
    ['Left','Move left',()=>nudge(-80,0)],['Right','Move right',()=>nudge(80,0)],['Up','Move up',()=>nudge(0,-80)],['Down','Move down',()=>nudge(0,80)]];
  const CHORD='Control+Alt+Command+';
  function holdKeys() {
    if(test)return;
    for(const [key] of keys)globalShortcut.unregister(CHORD+key);
    missingKeys=invisible?.on ? keys.filter(([key,,run])=>!globalShortcut.register(CHORD+key,run)).map(([,name])=>name) : [];
  }
  invisible?.onChange(on=>{
    holdKeys();trayMenu();
    if(on){if(!expanded())hide();else emit();}
    else {offset={x:0,y:0};passThrough(false);if(expanded()){position();emit();}else collapse();}
  });
  const trayMenu = () => tray?.setContextMenu(Menu.buildFromTemplate([{label:'Ask Helios',click:()=>open()},
    {label:'Floating companion',submenu:[
      {label:'Show companion',type:'checkbox',checked:preferences.enabled,click:item=>configure({enabled:item.checked})},
      {label:'Position',submenu:[['top','Top centre'],['top-left','Top left'],['top-right','Top right'],['bottom-left','Bottom left'],['bottom-right','Bottom right']].map(([value,label])=>({label,type:'radio',checked:preferences.position===value,click:()=>configure({position:value})}))},
      {label:'Size',submenu:[['small','Small'],['medium','Medium'],['large','Large']].map(([value,label])=>({label,type:'radio',checked:preferences.size===value,click:()=>configure({size:value})}))}
    ]},...(invisible?.on?[]:[{label:'Show orb',click:collapse},{label:'Hide orb',click:hide}]),{label:'Open Helios',click:showMain},
    {type:'separator'},{label:'Hide from screen sharing',type:'checkbox',checked:!!invisible?.on,click:item=>invisible?.set(item.checked)},{type:'separator'},...restartActions,{type:'separator'},{label:'Quit Helios',click:()=>app.quit()}]));
  if(!test) {
    globalShortcut.register(CHORD+'I',()=>invisible?.toggle());holdKeys();
    shortcut=globalShortcut.register('Command+Alt+Space',activateVoice);
    // A menu-bar escape hatch keeps a hidden orb and a shortcut conflict recoverable.
    const icon=nativeImage.createFromPath(fileURLToPath(new URL('../app/brand/helios-tray.png',import.meta.url)));
    icon.setTemplateImage(true);
    tray=new Tray(icon);tray.setToolTip('Helios');
    trayMenu();
  }
  screen.on('display-metrics-changed',position);screen.on('display-removed',position);
  app.on('will-quit',()=>{globalShortcut.unregisterAll();tray?.destroy();});
  return {window,open,collapse,hide,activateVoice,expanded,peek,nudge,invisible,...(test ? {configure,state} : {})};
}
