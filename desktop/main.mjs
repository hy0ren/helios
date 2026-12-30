// Thin Electron window onto the brain. Plain ESM (not main.ts): Electron's bundled Node does not strip types.
// The window talks to the brain over its owner-only Unix socket (helios://app is proxied there by the main
// process), so the OS vouches for Daniel's macOS user and no passkey is needed in the desktop app.
import { app, BrowserWindow, protocol, session, shell, nativeImage, Menu, dialog, ipcMain } from 'electron';
import { execFile } from 'node:child_process';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { lstatSync } from 'node:fs';
import { access, lstat, realpath, stat, constants } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { updateActions } from './update-actions.mjs';
import { createCompanion, companionAsset, preload } from './companion.mjs';
import { registerApprovals } from './approve.mjs';
import { installMenu } from './menu.mjs';
import { createInvisible } from './invisible.mjs';
import { brain as requestBrain, createRestartActions, restartBrain } from './restart.mjs';
import { projectTerminalShortcut, registerProjectTerminals } from './project-terminal.mjs';
import { registerProjectPreview } from './project-preview.mjs';
import { createRemoteBrains } from './remote-brains.mjs';
import { STARTUP_URL, isStartupAsset, startupAsset } from './startup.mjs';
import { readWorkspaceFolders } from './workspace-import.mjs';

const APP_ICON = fileURLToPath(new URL('../app/brand/helios-app-icon.png', import.meta.url));
app.setName('Helios');
const SOCKET = process.env.HELIOS_SOCKET || `${homedir()}/Library/Application Support/Helios/brain.sock`;
const ORIGIN = 'helios://app', BASE = ORIGIN + '/';
const exec = promisify(execFile);
protocol.registerSchemesAsPrivileged([{ scheme: 'helios', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const RETRY_MS = Number(process.env.HELIOS_RETRY_MS) || 2000;
const TEST = process.env.HELIOS_TEST_NO_EXTERNAL === '1' && !!process.env.HELIOS_SOCKET; // test hook only in test runs
if (TEST) { globalThis.__heliosExternal = []; globalThis.__heliosProjectLaunches = []; }
if (process.env.ELECTRON_USER_DATA) app.setPath('userData', process.env.ELECTRON_USER_DATA);

const isHttpUrl = (u) => { try { const x = new URL(u); return (x.protocol === 'http:' || x.protocol === 'https:') && !!x.hostname; } catch { return false; } };
const external = (u) => {
  if (!isHttpUrl(u)) return;
  if (!TEST) return void shell.openExternal(u).catch(() => {});
  const l = globalThis.__heliosExternal; l.push(u); if (l.length > 50) l.shift();
};
const GEO = new Set(['geolocation', 'geolocation-approximate']);
const ALLOWED = new Set(['clipboard-sanitized-write']); // UI only copies (navigator.clipboard.writeText); WebAuthn needs no grant

let win, companion, invisible;
let refreshMenu = () => {};
const owned = new Set();
// Node's URL treats helios: as non-special (origin 'null'), so compare scheme and host instead of .origin.
const isBrain = (u) => { try { const x = new URL(u); return x.protocol === 'helios:' && x.host === 'app'; } catch { return false; } };
const isMainUrl = (u) => typeof u === 'string' && u.split('#')[0] === BASE;
const isMainPage = (event) => !!win && !win.isDestroyed() && event.sender === win.webContents
  && event.senderFrame === event.sender.mainFrame && isMainUrl(event.senderFrame?.url);
const isStartupPage = event => !!win && !win.isDestroyed() && event.sender === win.webContents
  && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === STARTUP_URL;

const HOP = new Set(['set-cookie', 'connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']);
// Only talk to a socket that is Daniel's, in a folder only Daniel can enter: otherwise another user could stand up
// a fake brain at that path while the real one is down.
function ownSocket() {
  try {
    const uid = process.getuid(), sock = lstatSync(SOCKET), dir = lstatSync(dirname(SOCKET));
    return sock.isSocket() && sock.uid === uid && dir.isDirectory() && dir.uid === uid && (dir.mode & 0o077) === 0;
  } catch { return false; }
}

// Forward one helios://app request to the brain's socket and stream the answer back (SSE included).
function toBrain(req, timeoutMs) {
  const u = new URL(req.url);
  if (!isBrain(req.url)) return Promise.resolve(new Response('Not found', { status: 404 }));
  if (!ownSocket()) return Promise.resolve(new Response('Helios brain is not running', { status: 502 }));
  // Chromium supplies initiatorOrigin; custom-scheme Origin headers can be null or absent.
  // The session guard also confines writes to our main frame; headers/referrers never grant trust.
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.initiatorOrigin !== ORIGIN) return Promise.resolve(new Response('Forbidden', { status: 403 }));
  return (req.body ? req.arrayBuffer() : Promise.resolve(null)).then((body) => new Promise((ok) => {
    const headers = Object.fromEntries(req.headers);
    delete headers.cookie; // the socket needs no session
    for (const k of Object.keys(headers)) if (k.startsWith('x-helios-')) delete headers[k]; // reserved for the main process (Phase 5 approvals)
    const r = request({ socketPath: SOCKET, path: u.pathname + u.search, method: req.method, headers: { ...headers, host: 'localhost' } }, (res) => {
      const h = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined && !HOP.has(k)) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      const nobody = req.method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
      ok(new Response(nobody ? null : Readable.toWeb(res), { status: res.statusCode, headers: h }));
    });
    if (timeoutMs) r.setTimeout(timeoutMs, () => r.destroy(new Error('timeout')));
    r.on('error', () => ok(new Response('Helios brain is not running', { status: 502 })));
    r.end(body ? Buffer.from(body) : undefined);
  }));
}

async function projectFolder(id) {
  if (typeof id !== 'string' || !/^chat-[a-f0-9-]{36}$/.test(id)) throw Error('Invalid project session');
  const response = await toBrain(new Request(BASE + 'api/harness/sessions/' + id + '/folder'), 2000);
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(response.status >= 500 ? 'The Helios Brain is unavailable' : 'This project folder is unavailable');
  }
  const {path, project = path, settled, settlement, worktreeCreatedAt, worktreeSetup, worktreeSetupAttempt, worktreeSetupAt, worktreeSetupManaged} = await response.json();
  if (typeof path !== 'string' || !isAbsolute(path) || await realpath(path).catch(()=>null) !== path || !(await stat(path).catch(()=>null))?.isDirectory()) {
    throw Error('This project folder is unavailable');
  }
  return {path, project:typeof project === 'string' && isAbsolute(project) ? project : path, settled:settled===true,
    worktreeCreatedAt:Number.isSafeInteger(worktreeCreatedAt) && worktreeCreatedAt>=0 ? worktreeCreatedAt : undefined,
    setupManaged:worktreeSetupManaged===true,
    setup:(worktreeSetup==='pending'||worktreeSetup==='failed') && typeof worktreeSetupAttempt==='string' &&
      /^[0-9a-f-]{36}$/.test(worktreeSetupAttempt) && Number.isSafeInteger(worktreeSetupAt) && worktreeSetupAt>=0 ?
      {state:worktreeSetup,attempt:worktreeSetupAttempt,at:worktreeSetupAt} : undefined,
    settlement:typeof settlement?.id==='string' && /^[0-9a-f-]{36}$/.test(settlement.id) &&
      Number.isSafeInteger(settlement.at) && settlement.at>=0 ? {id:settlement.id,at:settlement.at} : undefined};
}

async function reportWorktreeSetup(id, attempt, outcome) {
  if (!ownSocket()) throw Error('Helios brain is unavailable');
  const {status,json} = await requestBrain(SOCKET,'POST','/api/harness/sessions/'+id+'/worktree-setup',
    {outcome,attempt},{'x-helios-worktree-setup':'native'});
  if (status!==200) throw Error(json.error ?? 'Could not report worktree setup');
  return json;
}
async function confirmBackgroundActions(window, project) {
  if (TEST) return globalThis.__heliosBackgroundActionsDialog===0;
  const {response}=await dialog.showMessageBox(window,{
    type:'question',buttons:['Enable Background Actions','Cancel'],defaultId:1,cancelId:1,noLink:true,
    message:'Run automatic worktree actions in the Brain?',
    detail:project+'\n\nThe Brain will run saved setup and cleanup commands in their worktrees while the app is closed. Commands have local worktree access. Recent command output is saved on this Mac and appears in Terminal.'
  });
  return response===0;
}

async function projectDirectory(selected) {
  try {
    if (typeof selected !== 'string' || !isAbsolute(selected)) throw Error('Invalid folder');
    const path = await realpath(selected);
    const isDirectory = (await stat(path)).isDirectory();
    if (!isDirectory) return {ok:false,error:'Choose a project folder.'};
    if (/[\r\n]/.test(path)) return {ok:false,error:'Choose a folder without a line break in its name'};
    return {ok:true,path};
  } catch {
    return {ok:false,error:'Could not open the selected folder'};
  }
}

async function validateProjectFolder(event, selected) {
  if (!isMainPage(event)) return {ok:false,error:'Forbidden'};
  const result = await projectDirectory(selected);
  return isMainPage(event) ? result : {ok:false,error:'Forbidden'};
}

let pendingProjectFolder, folderRequest = 0;
app.on('open-file', (event, selected) => {
  event.preventDefault();
  const request = ++folderRequest;
  void projectDirectory(selected).then(result => {
    if (!result.ok || request !== folderRequest) return;
    pendingProjectFolder = result.path;
    if (!win || win.isDestroyed()) return;
    showMain();
    if (isMainUrl(win.webContents.getURL())) win.webContents.send('helios:project-folder-pending');
  });
});

let choosingProjectFolder = false;
async function chooseProjectFolder(event, workspace = false) {
  if (!isMainPage(event)) return {ok:false,error:'Forbidden'};
  if (choosingProjectFolder) return {ok:false,error:'The folder picker is already open'};
  choosingProjectFolder = true;
  try {
    const result = await dialog.showOpenDialog(win, workspace
      ? {title:'Import VS Code workspace',properties:['openFile'],filters:[{name:'VS Code workspace',extensions:['code-workspace']}]}
      : {title:'Choose a project folder',properties:['openDirectory']});
    if (!isMainPage(event)) return {ok:false,error:'Forbidden'};
    if (result.canceled) return {ok:true};
    if (!workspace) return await validateProjectFolder(event,result.filePaths[0]);
    const imported = await readWorkspaceFolders(result.filePaths[0])
      .then(folders => ({ok:true,folders}), error => ({ok:false,error:error.message}));
    return isMainPage(event) ? imported : {ok:false,error:'Forbidden'};
  } catch {
    return {ok:false,error:workspace ? 'Could not open the workspace picker' : 'Could not open the selected folder'};
  } finally { choosingProjectFolder = false; }
}

const projectEditors = {
  antigravity: {label:'Antigravity', bundle:'com.google.antigravity', app:'Antigravity.app', bin:'agy', args:[]},
  vscode: {label:'VS Code', bundle:'com.microsoft.VSCode', app:'Visual Studio Code.app', bin:'code', args:[]},
  cursor: {label:'Cursor', bundle:'com.todesktop.230313mzl4w4u92', app:'Cursor.app', bin:'cursor', args:['--classic']},
};

async function openProject(event, id, target, file, line, repository) {
  if (!isMainPage(event)) return { ok:false, error:'Forbidden' };
  const editor = typeof target==='string' && Object.hasOwn(projectEditors,target) ? projectEditors[target] : null;
  if (process.platform !== 'darwin' || !editor && !['terminal','finder'].includes(target) ||
    file!==undefined && (target==='terminal' || typeof file!=='string' || file.length>2048 || /[\u0000-\u001f\u007f-\u009f\ufffd]/u.test(file) ||
      file.split('/').some(part=>!part || part==='.' || part==='..')) ||
    line!==undefined && (!editor || file===undefined || !Number.isSafeInteger(line) || line<1 || line>1_000_000) ||
    repository!==undefined && (file===undefined || typeof repository!=='string' || !isAbsolute(repository) || repository.length>4096 ||
      /[\u0000-\u001f\u007f-\u009f\ufffd]/u.test(repository))) {
    return {ok:false,error:'Invalid project launcher request'};
  }
  let path;
  try {
    ({path} = await projectFolder(id));
    if (file!==undefined) {
      const query = new URLSearchParams({kind:'file',path:file});
      if (repository!==undefined) query.set('repository',repository);
      const checked = await toBrain(new Request(BASE+'api/harness/sessions/'+id+'/files?'+query),5000);
      await checked.body?.cancel();
      if (!checked.ok || (await projectFolder(id)).path!==path) throw Error('This project file is unavailable');
      path = join(repository??path,file);
      const [canonical,info] = await Promise.all([realpath(path).catch(()=>null),lstat(path).catch(()=>null)]);
      if (canonical!==path || !info?.isFile() || info.nlink!==1) throw Error('This project file is unavailable');
    }
  }
  catch (error) { return {ok:false,error:error.message}; }
  if (!isMainPage(event)) return { ok:false, error:'Forbidden' };
  // The editors' goto parsers treat colons as position separators.
  if (line!==undefined && (path.includes(':') || path!==path.trimEnd())) return {ok:false,error:'This filename cannot be opened at a specific line'};
  const args = line===undefined ? [] : [...editor.args,'--goto',path+':'+line+':1'];
  try {
    if (TEST) {
      const launches = globalThis.__heliosProjectLaunches;
      launches.push({target,path,...(line===undefined?{}:{line,args})});
      if (launches.length > 50) launches.shift();
    } else if (editor && line!==undefined) {
      let bin;
      for (const directory of ['/Applications',join(homedir(),'Applications')]) {
        const candidate = join(directory,editor.app,'Contents','Resources','app','bin',editor.bin);
        if (await access(candidate,constants.X_OK).then(()=>true,()=>false)) { bin = candidate; break; }
      }
      if (!bin) return {ok:false,error:'Could not find '+editor.label+' in Applications'};
      if (!isMainPage(event)) return {ok:false,error:'Forbidden'};
      const {HOME,USER,LOGNAME,TMPDIR,LANG,LC_CTYPE} = process.env;
      const env = Object.fromEntries(Object.entries({HOME,USER,LOGNAME,TMPDIR,LANG,LC_CTYPE,PATH:'/usr/bin:/bin:/usr/sbin:/sbin'}).filter(([,v])=>v!==undefined));
      await exec(bin,args,{timeout:10_000,maxBuffer:64*1024,env});
    } else if (editor) {
      await exec('/usr/bin/open',['-b',editor.bundle,path],{timeout:5000});
    } else if (target === 'terminal') {
      await exec('/usr/bin/open', ['-b', 'com.apple.Terminal', path], { timeout: 5000 });
    } else if (file!==undefined) {
      shell.showItemInFolder(path);
    } else if (await shell.openPath(path)) {
      return { ok:false, error:'Could not open the project in Finder' };
    }
    return { ok:true };
  } catch { return { ok:false, error:'Could not open '+(file===undefined?'the project':'this file')+' in '+(editor?.label || (target==='terminal'?'Terminal':'Finder')) }; }
}

function showDock() {
  if (process.platform !== 'darwin' || !app.dock) return;
  // A test run can never become the active app, so Daniel's typing elsewhere can't land in its windows.
  if (TEST) return app.setActivationPolicy('prohibited');
  // Hidden from screen sharing: no Dock icon either. The menu bar icon still opens Helios.
  if (invisible?.on) return app.setActivationPolicy('accessory');
  app.setActivationPolicy('regular');
  void app.dock.show().then(() => app.dock.setIcon(nativeImage.createFromPath(APP_ICON)))
    .catch(error => console.error('helios: could not show Dock icon', error));
}

function showMain() {
  if (!win || win.isDestroyed()) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, backgroundColor: '#0D1016', show: false,
    icon: APP_ICON,
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 }, // titlebar is 40px; lights are 12px
    webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const managed = win;
  let loading = false, timer;
  async function load() {
    if (loading || managed.isDestroyed()) return;
    loading = true; clearTimeout(timer);
    try {
      const response = await toBrain(new Request(BASE), 1500);
      await response.body?.cancel();
      if (response.status >= 500) throw new Error(String(response.status));
      if (!managed.isDestroyed()) await managed.loadURL(BASE);
    } catch {
      if (managed.isDestroyed()) return;
      if (managed.webContents.getURL() !== STARTUP_URL) await managed.loadURL(STARTUP_URL).catch(() => {});
      if (!managed.isDestroyed()) timer = setTimeout(load, RETRY_MS);
    } finally { loading = false; }
  }
  owned.add(managed);
  managed.on('closed', () => owned.delete(managed));
  managed.on('show', showDock);
  managed.once('ready-to-show', () => managed.show());
  managed.on('closed', () => clearTimeout(timer));
  const wc = managed.webContents;
  wc.on('did-finish-load', () => refreshMenu());
  wc.on('did-start-loading', () => refreshMenu());
  managed.on('always-on-top-changed', () => refreshMenu());
  managed.on('closed', () => refreshMenu());
  wc.on('before-input-event',(event,input)=>{
    if (wc.getURL().startsWith(BASE+'#/chats/')) projectTerminalShortcut(event,input,wc);
  });
  const guard = e => {
    if (wc.getURL()===STARTUP_URL && e.url!==STARTUP_URL) { e.preventDefault(); return; }
    if (isMainUrl(e.url)) return;
    const url = URL.parse(e.url);
    // Library articles run in the scriptless reader iframe behind the Brain's Kiwix CSP.
    if (e.isMainFrame === false && e.frame?.parent === wc.mainFrame &&
        url?.protocol === 'helios:' && url.host === 'app' && !url.username && !url.password &&
        url.pathname.startsWith('/kiwix/content/')) return;
    e.preventDefault();
  };
  for (const ev of ['will-navigate', 'will-redirect', 'will-frame-navigate']) wc.on(ev, guard);
  wc.setWindowOpenHandler(({ url }) => { if (isMainUrl(wc.getURL()) && isHttpUrl(url)) external(url); return { action: 'deny' }; });
  // Brain went away mid-session (failed main-frame load): fall back to the waiting page and retry.
  wc.on('did-fail-load', (_e, _c, _d, u, main) => { if (main && isBrain(u)) load(); });
  load();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (app.isReady()) showMain(); });
  app.whenReady().then(() => {
    const restartActions = createRestartActions({ app, dialog,
      restartBrain: () => restartBrain({ socket: SOCKET, ownSocket }),
      reload: async () => {
        if (!win || win.isDestroyed()) return;
        if (isBrain(win.webContents.getURL())) win.webContents.reload();
        else await win.loadURL(BASE);
      },
    });
    if (process.platform === 'darwin' && app.dock) app.dock.setIcon(nativeImage.createFromPath(APP_ICON));
    // This app owns the default session's single onBeforeRequest listener. Keep future interception here.
    session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
      const reading = details.method === 'GET' || details.method === 'HEAD';
      if (details.frame?.url.split('#')[0]===STARTUP_URL) {
        const reconnecting = details.resourceType==='mainFrame' && details.url===BASE;
        return cb({cancel:!reading || !isStartupAsset(details.url) && !reconnecting});
      }
      if (!isBrain(details.url) || reading) return cb({});
      const wc = [...owned].find(w => !w.isDestroyed() && w.webContents.id === details.webContentsId)?.webContents;
      const trusted = wc && details.webContentsId === wc.id && details.frame === wc.mainFrame &&
        (isMainUrl(details.frame.url) || details.frame.url===BASE+'__companion/index.html') && details.initiatorOrigin === ORIGIN;
      cb({ cancel: !trusted });
    });
    protocol.handle('helios', async req => (isBrain(req.url) && (await startupAsset(req) || await companionAsset(req))) || toBrain(req));
    updateActions({app,dialog,ipcMain,isMainPage,ownSocket,socket:SOCKET});
    ipcMain.handle('helios:open-project', openProject);
    ipcMain.handle('helios:choose-project-folder', event => chooseProjectFolder(event));
    ipcMain.handle('helios:import-workspace', event => chooseProjectFolder(event, true));
    ipcMain.handle('helios:resolve-dropped-project-folder', validateProjectFolder);
    ipcMain.handle('helios:take-project-folder', event => {
      if (!isMainPage(event)) return;
      const folder = pendingProjectFolder;
      pendingProjectFolder = undefined;
      return folder;
    });
    const remoteWindows=new WeakMap();
    const remoteOwner=event=>{
      const context=remoteWindows.get(event.sender);
      return context && !context.owner.isDestroyed() && event.senderFrame===event.sender.mainFrame &&
        event.senderFrame?.url.split('#')[0]===context.origin+'/' ? context : null;
    };
    const openRemoteBrain = createRemoteBrains({BrowserWindow,session,icon:APP_ICON,preload,
      onWindow:(owner,origin)=>remoteWindows.set(owner.webContents,{owner,origin}),
      external:TEST ? external : url => shell.openExternal(url),
      testOrigin:TEST ? process.env.HELIOS_TEST_REMOTE_ORIGIN : undefined});
    ipcMain.handle('helios:open-remote-brain',(event,address,inBrowser) => isMainPage(event) || isStartupPage(event)
      ? openRemoteBrain(address,inBrowser) : {ok:false,error:'Forbidden'});
    ipcMain.on('helios:menu-shortcuts',(event,values)=>{
      if (isMainPage(event)) refreshMenu.setShortcuts?.(values);
    });
    registerProjectTerminals({app,getWindow:()=>win,isMainPage,folder:projectFolder,reportWorktreeSetup,confirmBackgroundActions,
      copyText:TEST ? text=>{globalThis.__heliosTerminalClipboard=text;} : undefined});
    registerProjectPreview({getWindow:()=>win,isMainPage,remoteOwner,folder:projectFolder,copyImage:TEST ? image=>{
      globalThis.__heliosPreviewCapture = {...image.getSize(),png:image.toPNG().subarray(0,8).toString('hex')};
    } : undefined});
    invisible = createInvisible({ app, windows: () => BrowserWindow.getAllWindows(), file: join(app.getPath('userData'), 'invisible.json'), dock: showDock });
    invisible.onChange(() => refreshMenu());
    createWindow();
    // Only the main window's own page may ask; the companion never approves.
    registerApprovals({ socket: SOCKET, ownSocket, test: TEST, trusted: isMainPage });
    if (!TEST || process.env.HELIOS_TEST_COMPANION === '1') {
      companion = createCompanion({ app, owned, getMain: () => { if (!win || win.isDestroyed()) createWindow(); return win; }, external, test: TEST, restartActions, invisible });
      if (TEST) globalThis.__heliosCompanion = companion;
    }
    refreshMenu = installMenu({ Menu, getMain: () => win, showMain, getCompanion: () => companion, restartActions, invisible });
    // The all-workspace companion can transform the process into a menu-bar-only app.
    showDock();
    // Only Helios's main-window and companion documents may use audio input; only the main window may read location (weather).
    const main = (wc, url) => typeof url === 'string' && !!win && !win.isDestroyed() && wc === win.webContents && url.split('#')[0] === BASE;
    const mic = (wc, url) => main(wc, url) || (typeof url === 'string' &&
      companion && !companion.window.isDestroyed() && wc === companion.window.webContents && url === ORIGIN + '/__companion/index.html');
    const geo = (perm, wc, d) => GEO.has(perm) && d.isMainFrame && main(wc, d.requestingUrl);
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(
      (ALLOWED.has(perm) && isBrain(d.requestingUrl)) || geo(perm, wc, d) ||
      (perm === 'media' && d.isMainFrame && mic(wc, d.requestingUrl) && d.mediaTypes?.length === 1 && d.mediaTypes[0] === 'audio')));
    session.defaultSession.setPermissionCheckHandler((wc, perm, origin, d) =>
      (ALLOWED.has(perm) && isBrain(origin)) || geo(perm, wc, d) || (perm === 'media' && d.mediaType === 'audio' && mic(wc, d.requestingUrl) && d.isMainFrame));
    app.on('activate', () => { if (!win || win.isDestroyed()) createWindow(); else win.show(); });
  });
  app.on('window-all-closed', () => app.quit());
}
