#!/usr/bin/env node
/* Electron window against a real brain on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs [--packaged] */
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, writeFile, rm, stat, symlink, link } from 'node:fs/promises';
import { createServer, connect } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { writeGitHistory } from '../app/tests/fixtures/git-history.mjs';
import { uploadPdfFixture } from '../app/tests/fixtures/upload-pdf.mjs';
import { STARTUP_URL } from './startup.mjs';

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, '..'), require = createRequire(import.meta.url);
let _electron;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ _electron } = await import(pathToFileURL(c).href)); if (_electron) break; } catch {}
}
assert(_electron, 'Playwright _electron required');

const args = process.argv.slice(2);
const packaged = args.length === 1 && args[0] === '--packaged';
assert(args.length === 0 || packaged, 'Usage: node desktop/test.mjs [--packaged]');
if (!packaged) {
  const built = spawnSync('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
}
const work = await mkdtemp(join(tmpdir(), 'helios-desktop-'));
let cleanupFixture;
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const personPath = join(vault, 'Helios/People/Desktop Avery.md');
await mkdir(dirname(personPath), { recursive: true });
await writeFile(personPath, `---
id: desktop-avery
type: person
sensitivity: local
source: {kind: user, ref: fixture}
name: Desktop Avery
handles: []
groups: [Fixture friends]
circle: Friendship
cadence: 30
bring: [["Ask about the fixture", false]]
log: []
updates: []
created: "2026-10-01T09:00:00Z"
updated: "2026-10-01T09:00:00Z"
---
Private fixture notes.
`);
const sparePort = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const port = await sparePort();
const origin = 'helios://app', socket = join(work, 'b.sock'); // short path: macOS caps socket paths at 104 bytes
let brain, app, replacement, remoteBrain, remoteOrigin;
let foreignHits = 0, unavailableHits = 0;
const foreignServer = createHttpServer((req, res) => {
  if (req.url==='/unavailable') { unavailableHits++; res.destroy(); return; }
  foreignHits++;
  res.setHeader('content-type', 'text/html');
  res.end('<!doctype html><title>Foreign fixture</title>');
});
foreignServer.on('upgrade',(_req,socket)=>{foreignHits++; socket.destroy();});
await new Promise(ok => foreignServer.listen(0, '127.0.0.1', ok));
const foreignURL = `http://127.0.0.1:${foreignServer.address().port}/`;
const previewRequests = [];
const previewSockets = new Set();
const previewServer = createHttpServer((req, res) => {
  previewRequests.push(req.url);
  if (req.url.startsWith('/network-ok?')) { res.writeHead(200).end('ok'); return; }
  if (req.url==='/network-redirect') { res.writeHead(302,{Location:'/network-ok?fixture-query=private'}).end(); return; }
  if (req.url==='/network-unavailable') { res.writeHead(503).end('unavailable'); return; }
  if (req.url==='/network-aborted') { res.destroy(); return; }
  if (req.url === '/redirect') { res.writeHead(302,{Location:foreignURL+'blocked-preview'}).end(); return; }
  if (req.url === '/asset.js') { res.writeHead(200,{'Content-Type':'text/javascript'}).end('window.fixtureLoaded = true'); return; }
  res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Project preview fixture</title><script src="/asset.js"></script><button id="preview-control" onclick="window.clicked = true">Fixture button</button><a id="preview-link" href="/details">Details</a><p>find-me</p><p>find-me</p>');
});
previewServer.on('upgrade',(req,socket)=>{
  previewSockets.add(socket);
  socket.once('close',()=>previewSockets.delete(socket));
  const accept = createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
});
await new Promise(ok => previewServer.listen(0,'127.0.0.1',ok));
const previewURL = `http://127.0.0.1:${previewServer.address().port}/`;
const at = (u) => { const x = new URL(String(u)); return x.protocol + '//' + x.host; }; // helios: is non-special, so URL.origin is 'null'
const fixtureBin = join(work,'bin'), probeFixture = join(work,'online.mjs');
await mkdir(fixtureBin);
await writeFile(probeFixture, `const fetchNetwork = globalThis.fetch;
globalThis.fetch = (address, options) => {
  if (address === 'https://www.apple.com/library/test/success.html') return Promise.resolve(new Response(null));
  if (String(address) === 'http://127.0.0.1:4110/content/test/Reader')
    return Promise.resolve(new Response('<h1>Library reader fixture</h1><a href="/content/test/Redirect">Next article</a>',
      {headers:{'content-type':'text/html'}}));
  if (String(address) === 'http://127.0.0.1:4110/content/test/Redirect')
    return Promise.resolve(new Response(null,{status:302,headers:{location:'/content/test/Next'}}));
  if (String(address) === 'http://127.0.0.1:4110/content/test/Next')
    return Promise.resolve(new Response('<h1>Next library article</h1>',{headers:{'content-type':'text/html'}}));
  return fetchNetwork(address, options);
};
`);
await writeFile(join(fixtureBin,'codex'), `#!${process.execPath}
const {readFileSync} = require('node:fs');
const args = process.argv.slice(2), image = args.indexOf('--image');
if (image < 0) process.exit(1);
const bytes = readFileSync(args[image+1]);
if (bytes.subarray(0,3).toString('hex') !== 'ffd8ff' || bytes.length > 576000 ||
    !readFileSync(0,'utf8').includes('Inspect the attached preview screenshot.')) process.exit(1);
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({final:'Fixture Codex received the preview JPEG'})}}));
console.log(JSON.stringify({type:'turn.completed'}));
`,{mode:0o700});
const startBrain = () => {
  brain = spawn(process.execPath, ['--import',probeFixture,join(repo, 'brain/src/main.ts')], { env: { ...process.env, PATH:fixtureBin+':'+process.env.PATH, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_SOCKET: socket, HELIOS_TEST_AGENT_CLI: join(repo, 'app/tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, bad) => { brain.stdout.on('data', d => /listening/.test(d) && ok()); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
};
const userData = join(home,'Library','Application Support','Helios');
const startDesktop = (terminalShell = '') => _electron.launch({
  executablePath: packaged ? join(home, 'Applications/Helios.app/Contents/MacOS/Helios') : createRequire(join(here, 'package.json'))('electron'),
  args: packaged ? [] : [join(here, 'main.mjs')],
  env: { ...process.env, HOME: home, HELIOS_TERMINAL_SHELL: terminalShell, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: socket, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_TEST_REMOTE_ORIGIN: remoteOrigin || '', HELIOS_RETRY_MS: '500', ELECTRON_USER_DATA: userData },
});
try {
  if (packaged) {
    const built = spawnSync(process.execPath, [join(here, 'build-app.mjs')], { env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 120000 });
    assert.equal(built.status, 0, built.error?.message || built.stderr);
    const bundle = join(home,'Applications/Helios.app');
    execFileSync('/usr/libexec/PlistBuddy',['-c',`Set :CFBundleIdentifier com.helios.desktop.test.${process.pid}`,join(bundle,'Contents/Info.plist')]);
    execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',bundle],{stdio:'pipe'});
  }
  const remotePort=await sparePort();
  remoteOrigin='http://localhost:'+remotePort;
  // Brain is down: the window shows the local "Starting Helios…" page.
  app = await startDesktop();
  assert.equal(await app.evaluate(({app}) => app.isPackaged), packaged);
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByText('Starting Helios').waitFor();
  assert.equal(page.url(),STARTUP_URL,'startup loads from the desktop bundle');
  const startupAddress=page.getByRole('textbox',{name:'Tailnet address or pairing link'});
  await startupAddress.waitFor();
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.heliosDesktop).sort()),['onRemoteMenu','openRemoteBrain']);
  const startupRequests=await page.evaluate(async()=>Promise.all(['GET','POST'].map(async method=>{
    try { return (await fetch('/api/people',{method})).status; } catch { return 'blocked'; }
  })));
  assert.deepEqual(startupRequests,['blocked','blocked']);
  await app.evaluate(({Menu})=>Menu.getApplicationMenu().getMenuItemById('remote-brains').click());
  await page.waitForFunction(()=>document.activeElement?.matches('[name="address"]'));
  const startupProject=join(work,'-startup project');
  await mkdir(startupProject);
  const openFolder=path=>app.evaluate(({app},value)=>{
    let handled = false;
    app.emit('open-file',{preventDefault(){handled=true;}},value);
    return handled;
  },path);
  if (packaged) {
    const opened = spawnSync(process.execPath,[join(repo,'cli/src/main.ts'),'open','--','-startup project'],{
      cwd:work,env:{...process.env,HOME:home,HELIOS_SOCKET:socket,ELECTRON_USER_DATA:userData,HELIOS_TEST_NO_EXTERNAL:'1'},encoding:'utf8',timeout:15000
    });
    assert.equal(opened.status,0,opened.error?.message || opened.stderr);
  } else assert.equal(await openFolder(startupProject),true);

  // Brain comes up: the window moves to it.
  await startBrain();
  await page.waitForURL(u => u.href.split('#')[0] === origin+'/', {waitUntil:'domcontentloaded'});
  // The socket vouches for Daniel's macOS user: no passkey screen, and data loads.
  await page.locator('#app').waitFor();
  assert.equal(await page.locator('.signin').count(), 0, 'desktop app must not ask for a passkey');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people')).status), 200);
  assert.equal(at(page.url()), origin);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  assert.equal(await page.evaluate(() => typeof process), 'undefined');
  assert.equal(await page.evaluate(() => import('/ui-sdk/web/switch.js').then(() => !!customElements.get('ui-switch'), e => e.message)), true, 'ui-sdk modules load over helios://');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  // Location (weather) is granted to the main window's own top frame only.
  const geoState = (name) => navigator.permissions.query({ name }).then(s => s.state, () => 'denied');
  assert.equal(await page.evaluate(geoState, 'geolocation'), 'granted');

  // Native menu actions cross the preload bridge once and use the existing app controls.
  await page.waitForFunction(() => Helios.current.section && !Helios.booting);
  const startupSetup=page.getByRole('dialog',{name:'New session',exact:true});
  await startupSetup.waitFor();
  assert.equal(await startupSetup.getByLabel('Folder',{exact:true}).inputValue(),await realpath(startupProject));
  assert.deepEqual(await page.evaluate(()=>Helios.call('GET','/api/harness/sessions')),[]);
  await startupSetup.getByRole('button',{name:'Cancel',exact:true}).click();
  await startupSetup.waitFor({state:'detached'});
  assert.deepEqual(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label)), ['Helios', 'File', 'Edit', 'View', 'Window']);
  assert.deepEqual(await app.evaluate(({ Menu }) => ['restart-brain', 'restart-helios'].map(id => Menu.getApplicationMenu().getMenuItemById(id).label)), ['Restart brain', 'Restart Helios']);
  assert.equal(await page.evaluate(async () => (await fetch('/api/restart', { method: 'POST', headers: { 'x-helios-control': 'restart' } })).status), 403, 'a renderer cannot forge the native restart marker');
  const chatCount = await page.evaluate(() => Helios.panel.tabs.list().length);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-chat').click());
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 1, chatCount);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+t' : 'Control+t');
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 2, chatCount);
  assert.equal(await page.evaluate(() => Helios.panel.tabs.list().length), chatCount + 2, 'the native shortcut opens exactly one tab');
  {
    await page.evaluate(()=>Helios.navigate('chats','start'));
    const active=page.locator('.ws-win.focus');
    const draft=active.getByRole('textbox',{name:'Message',exact:true});
    await draft.fill('Unsent native tab draft');
    await active.getByRole('button',{name:'Close window',exact:true}).click();
    assert.equal(await draft.inputValue(),'');
    const shortcut=await app.evaluate(({Menu})=>Menu.getApplicationMenu().getMenuItemById('reopen-closed-tab').accelerator);
    assert.ok(shortcut.split('+').includes('Shift')&&shortcut.endsWith('+T'));
    await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+t':'Control+Shift+t');
    await page.waitForFunction(()=>document.querySelector('.ws-win.focus textarea')?.value==='Unsent native tab draft');
    assert.equal(await page.locator('.ws-tab-item').count(),2);
    await draft.fill('');
    await active.getByRole('button',{name:'Close window',exact:true}).click();
    await page.evaluate(()=>Helios.navigate('command','overview'));
    await page.waitForFunction(()=>Helios.current.section==='command');
  }
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+u' : 'Control+Shift+u');
  const conversationSwitcher = page.getByRole('dialog',{name:'Switch conversation'});
  await conversationSwitcher.waitFor();
  await conversationSwitcher.getByRole('combobox').press('Escape');
  await conversationSwitcher.waitFor({state:'detached'});
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('go-trash').click());
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'trash');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('settings').click());
  await page.waitForFunction(() => Helios.current.section === 'settings' && Helios.current.page === 'general');
  await page.evaluate(() => Helios.navigate('settings', 'keyboard'));
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const remapTab = page.getByRole('button',{name:'Change New chat tab shortcut'});
  const tabShortcut = page.getByRole('dialog',{name:'New chat tab shortcut'});
  await remapTab.click();
  await page.keyboard.press(modifier+'+Alt+7');
  assert.match(await tabShortcut.getByRole('textbox').inputValue(),/7$/);
  await tabShortcut.getByRole('button',{name:'Save shortcut'}).click();
  await app.evaluate(async ({Menu}) => {
    for (let i=0; i<40; i++) {
      if (Menu.getApplicationMenu().getMenuItemById('new-chat-tab').accelerator?.endsWith('+7')) return;
      await new Promise(resolve => setTimeout(resolve,25));
    }
    throw Error('Native menu did not receive the changed shortcut');
  });
  await page.evaluate(() => Helios.navigate('command','overview'));
  await page.waitForFunction(() => Helios.current.section==='command');
  await page.locator('dialog.settings-dlg[open]').waitFor({state:'detached'});
  await page.keyboard.press(modifier+'+t');
  assert.equal(await page.evaluate(() => Helios.panel.tabs.list().length), chatCount+2);
  await page.keyboard.press(modifier+'+Alt+7');
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n+3,chatCount);
  await page.evaluate(() => Helios.openSettings('keyboard'));
  await remapTab.click();
  await tabShortcut.getByRole('button',{name:'Reset to default'}).click();
  await tabShortcut.getByRole('button',{name:'Save shortcut'}).click();
  await tabShortcut.waitFor({state:'detached'});
  await page.evaluate(() => Helios.closeSettings());
  await page.waitForFunction(() => Helios.current.section!=='settings');
  await page.locator('dialog.settings-dlg[open]').waitFor({state:'detached'});
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-project').click());
  const projectDialog = page.getByRole('dialog',{name:'Add project'});
  await projectDialog.getByRole('button',{name:'Cancel'}).click();
  await projectDialog.waitFor({state:'detached'});

  // Native project launchers take a session ID and resolve the registered folder in the Brain.
  const projectFolder = join(work, '-project with spaces ');
  await mkdir(projectFolder);
  const projectDir = await realpath(projectFolder);
  const fixtureGit = (...args) => execFileSync('/usr/bin/git', args, {cwd:projectDir,env:{...process.env,HOME:home,GIT_CONFIG_NOSYSTEM:'1'},stdio:'pipe'});
  fixtureGit('init','-q');
  fixtureGit('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-q','--allow-empty','-m','Fixture');
  const createProject = cwd => page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend:'Local coder', mode:'plan' }), cwd);
  const initFolder = await realpath(await mkdtemp(join(work,'initialize-git-')));
  const {id:initId} = await createProject(initFolder);
  const initGit = () => page.evaluate(id=>window.heliosDesktop.initializeGit(id,{}),initId);
  assert.deepEqual(await initGit(),{ok:false,cancelled:true});
  await assert.rejects(readFile(join(initFolder,'.git/HEAD')),{code:'ENOENT'});
  await app.evaluate(() => { globalThis.__heliosGitInitDialog=0; });
  assert.deepEqual(await initGit(),{ok:true,path:initFolder,branch:'main'});
  assert.equal(await readFile(join(initFolder,'.git/HEAD'),'utf8'),'ref: refs/heads/main\n');
  await app.evaluate(({ dialog,BrowserWindow },folder)=>{
    globalThis.__originalFolderDialog=dialog.showOpenDialog;
    globalThis.__folderDialogCalls=[];
    dialog.showOpenDialog=async(owner,options)=>{
      const calls=globalThis.__folderDialogCalls;
      calls.push({owner:owner instanceof BrowserWindow && owner.webContents.getURL().startsWith('helios://app/'),properties:options.properties});
      return calls.length===2 ? {canceled:false,filePaths:[folder]} : {canceled:true,filePaths:[]};
    };
  },projectFolder);
  const sessionCount = await page.evaluate(async()=> (await Helios.call('GET','/api/harness/sessions')).length);
  await page.evaluate(() => { Helios.panel.close(); Helios.navigate('projects','p-overview'); });
  await page.getByRole('button',{name:'Open code folder',exact:true}).click();
  const folderDialog=page.getByRole('dialog',{name:'New project',exact:true});
  const openFolderShortcut=process.platform==='darwin'?'Meta+o':'Control+o';
  await folderDialog.waitFor({timeout:5000});
  await page.keyboard.press(openFolderShortcut);
  const browseFolder=folderDialog.getByRole('button',{name:'Browse folder',exact:true}), folderInput=folderDialog.getByLabel('Folder',{exact:true});
  await browseFolder.waitFor({timeout:5000});
  const waitForNativePicker=count=>app.evaluate(async (_electron,count)=>{
    for (let i=0;i<80;i++) {
      if (globalThis.__folderDialogCalls.length>=count) return;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
    throw Error('The native folder picker did not open');
  },count);
  await waitForNativePicker(1);
  assert.equal(await folderInput.inputValue(),'','cancelling the native picker leaves the setup open');
  await browseFolder.click();
  await page.waitForFunction(path=>document.querySelector('dialog[open] [name="cwd"]')?.value===path,projectDir);
  await page.keyboard.press(openFolderShortcut);
  await waitForNativePicker(3);
  assert.equal(await folderDialog.count(),1,'the shortcut reuses project setup');
  assert.equal(await folderInput.inputValue(),projectDir,'cancelling preserves the chosen folder');
  assert.equal(await page.evaluate(async()=> (await Helios.call('GET','/api/harness/sessions')).length),sessionCount);
  assert.deepEqual(await app.evaluate(({dialog})=>{
    dialog.showOpenDialog=globalThis.__originalFolderDialog;
    return globalThis.__folderDialogCalls;
  }),Array.from({length:3},()=>({owner:true,properties:['openDirectory']})));
  const workspaceFile=join(work,'fixture.code-workspace');
  await writeFile(workspaceFile, `{
    // Resolution starts at the workspace file.
    "folders": [
      {"path": ${JSON.stringify(projectDir)}},
      {"path": ${JSON.stringify(initFolder)}},
    ],
    "settings": {"fixture": "https://example.test/"},
  }`);
  await app.evaluate(({dialog},file)=>{
    dialog.showOpenDialog=async (_owner, options)=>{
      if (options.properties[0]!=='openFile' || options.filters[0]?.extensions[0]!=='code-workspace') {
        throw Error('Expected the native VS Code workspace picker');
      }
      return {canceled:false,filePaths:[file]};
    };
  },workspaceFile);
  const importWorkspace=folderDialog.getByRole('button',{name:'Import VS Code workspace'});
  await importWorkspace.click({timeout:5000});
  await folderDialog.getByLabel('Repository folders').waitFor({state:'visible'});
  assert.equal(await folderDialog.getByLabel('Repository folders').inputValue(),initFolder);
  assert.equal(await folderInput.inputValue(),projectDir);
  assert.equal(await page.evaluate(async()=> (await Helios.call('GET','/api/harness/sessions')).length),sessionCount);
  await app.evaluate(({dialog})=>{ dialog.showOpenDialog=globalThis.__originalFolderDialog; });
  await folderDialog.getByLabel('Repository folders').fill('');
  await folderDialog.locator('[name="backend"]').selectOption('Local general');
  await folderDialog.locator('[name="mode"]').selectOption('plan');
  const createdProject=page.waitForResponse(r=>r.url().endsWith('/api/harness/sessions')&&r.request().method()==='POST');
  await folderDialog.getByRole('button',{name:'Create',exact:true}).click();
  const projectResponse=await createdProject;
  assert.equal(projectResponse.status(),201,await projectResponse.text());
  const {id:projectId}=await projectResponse.json();
  await folderDialog.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.section==='chats' && Helios.current.page===id,projectId);
  const dropClient = await page.context().newCDPSession(page);
  const dropOn = async (target, files) => {
    const bounds = await target.boundingBox();
    assert.ok(bounds,'drop target is visible');
    const point = {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,data:{items:[],files,dragOperationsMask:1}};
    for (const type of ['dragEnter','dragOver','drop']) await dropClient.send('Input.dispatchDragEvent',{type,...point});
  };
  const projectDock = page.locator('.ws-win.focus .ws-dock');
  const binaryFile = join(projectDir,'sample.bin');
  await writeFile(binaryFile,Buffer.from([0,255,3]));
  await projectDock.locator('input[type="file"]:not([accept])').setInputFiles(binaryFile);
  await projectDock.getByRole('button',{name:'Open Project uploads for sample.bin',exact:true}).waitFor();
  await projectDock.getByRole('button',{name:'Remove upload sample.bin',exact:true}).click();
  const directBinary = await page.evaluate(async id=>{
    const url='/api/harness/sessions/'+id+'/attachments';
    const [file]=await Helios.call('GET',url);
    const bytes=Array.from(new Uint8Array(await (await fetch(url+'/'+file.id)).arrayBuffer()));
    await Helios.call('POST',url+'/'+file.id+'/remove');
    return {name:file.name,bytes};
  },projectId);
  assert.deepEqual(directBinary,{name:'sample.bin',bytes:[0,255,3]});
  await dropOn(projectDock,[projectFolder]);
  const folderChip = projectDock.locator('.ws-link-chip').filter({hasText:'Folder path'});
  await folderChip.waitFor({timeout:5000});
  assert.equal(await folderChip.getAttribute('title'),projectDir);
  await folderChip.getByRole('button',{name:/^Remove -project with spaces/}).click();
  await rm(binaryFile);
  const uploaded = await page.evaluate(async id=>{
    const url='/api/harness/sessions/'+id+'/attachments';
    const response=await fetch(url,{method:'POST',headers:{'content-type':'application/octet-stream','x-attachment-name':'example.bin'},body:new Uint8Array([0,9,255])});
    if(!response.ok)throw Error(await response.text());
    const saved=await response.json();
    const resource=url+'/'+saved.id;
    const get=await fetch(resource);
    const bytes=Array.from(new Uint8Array(await get.arrayBuffer()));
    const removal=await fetch(resource+'/remove',{method:'POST'});
    return {name:saved.name,bytes,download:get.status,removal:removal.status};
  },projectId);
  assert.deepEqual(uploaded,{name:'example.bin',bytes:[0,9,255],download:200,removal:200});
  if(process.platform==='darwin'){
    const thumbnail = await page.evaluate(async ({id,bytes})=>{
      const url='/api/harness/sessions/'+id+'/attachments';
      const uploaded=await fetch(url,{method:'POST',headers:{'content-type':'application/octet-stream','x-attachment-name':'example.pdf'},body:new Uint8Array(bytes)});
      if(!uploaded.ok)throw Error(await uploaded.text());
      const {id:key}=await uploaded.json();
      const resource=url+'/'+key;
      const preview=await fetch(resource+'/preview');
      const image=await preview.arrayBuffer();
      const pages=Number(preview.headers.get('x-pdf-pages'));
      let laterPage, invalidQuery;
      if(pages>1){
        const later=await fetch(resource+'/preview?page=2');
        const pixels=new DataView(await later.arrayBuffer());
        laterPage=later.ok && pixels.getUint32(20)>pixels.getUint32(16);
        invalidQuery=(await fetch(resource+'/preview?page=1&page=2')).status;
      }
      await fetch(resource+'/remove',{method:'POST'});
      return {status:preview.status,type:preview.headers.get('content-type'),header:[...new Uint8Array(image,0,8)],pages,laterPage,invalidQuery};
    },{id:projectId,bytes:[...uploadPdfFixture()]});
    assert.deepEqual({status:thumbnail.status,type:thumbnail.type,header:thumbnail.header},{status:200,type:'image/png',header:[137,80,78,71,13,10,26,10]});
    if(process.env.HELIOS_PDF_RENDERER)assert.equal(thumbnail.pages,2);
    if(thumbnail.pages>1){
      assert.equal(thumbnail.laterPage,true);
      assert.equal(thumbnail.invalidQuery,400);
    }
  }
  const sidebar = page.locator('#side');
  await dropOn(sidebar,[join(projectDir,'.git','HEAD')]);
  await page.getByText('Choose a project folder.',{exact:true}).waitFor({timeout:5000});
  await dropOn(sidebar,[projectFolder]);
  const droppedProject = page.getByRole('dialog',{name:'New session',exact:true});
  await droppedProject.waitFor({timeout:5000});
  assert.equal(await droppedProject.getByLabel('Folder',{exact:true}).inputValue(),projectDir);
  assert.equal(await openFolder(startupProject),true);
  await dropOn(droppedProject.locator('.ws-project-folder-field'),[work]);
  await page.waitForFunction(path=>document.querySelector('dialog[open] [name="cwd"]')?.value===path,await realpath(work));
  await droppedProject.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.waitForFunction(path=>document.querySelector('dialog[open] [name="cwd"]')?.value===path,await realpath(startupProject));
  await startupSetup.getByRole('button',{name:'Cancel',exact:true}).click();
  await startupSetup.waitFor({state:'detached'});
  assert.equal(await page.evaluate(async()=> (await Helios.call('GET','/api/harness/sessions')).length),sessionCount+1);
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.resolveDroppedProjectFolder(new File(['fixture'],'fake-folder'))),
    {ok:false,error:'Choose a folder from Finder.'});
  console.log('desktop project folder drop prefills setup without creating a session');
  await dropClient.detach();
  const originalBranch = fixtureGit('branch','--show-current').toString().trim();
  fixtureGit('branch','native-switch-fixture');
  const ref = 'refs/heads/native-switch-fixture';
  const branchPreview = await page.evaluate(({id,ref})=>Helios.call('POST','/api/harness/sessions/'+id+'/git/preview-switch-branch',{ref}),{id:projectId,ref});
  const branchInput = {ref,revision:branchPreview.revision};
  const forgedSwitch = await page.evaluate(async ({id,input})=>(await fetch('/api/harness/sessions/'+id+'/git/submit-switch-branch',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},body:JSON.stringify(input)
  })).status,{id:projectId,input:branchInput});
  assert.equal(forgedSwitch,403);
  const nativeSwitch = () => page.evaluate(({id,input})=>window.heliosDesktop.switchGitBranch(id,input),{id:projectId,input:branchInput});
  assert.deepEqual(await nativeSwitch(),{ok:false,cancelled:true});
  assert.equal(fixtureGit('branch','--show-current').toString().trim(),originalBranch);
  await app.evaluate(() => { globalThis.__heliosBranchDialog=0; });
  const switched = await nativeSwitch();
  assert.equal(switched.ok,true,switched.error);
  assert.equal(fixtureGit('branch','--show-current').toString().trim(),'native-switch-fixture');
  fixtureGit('switch','-q',originalBranch);
  const createRef='refs/heads/native-created-fixture';
  const originalHead=fixtureGit('rev-parse','HEAD').toString().trim();
  await writeFile(join(projectDir,'native-dirty.txt'),'Native dirty fixture\n');
  const createPreview=await page.evaluate(({id,ref})=>Helios.call('POST','/api/harness/sessions/'+id+'/git/preview-switch-branch',{ref,create:true}),{id:projectId,ref:createRef});
  const createInput={ref:createRef,create:true,revision:createPreview.revision};
  const nativeCreate=()=>page.evaluate(({id,input})=>window.heliosDesktop.switchGitBranch(id,input),{id:projectId,input:createInput});
  await app.evaluate(() => { globalThis.__heliosBranchDialog=1; });
  assert.deepEqual(await nativeCreate(),{ok:false,cancelled:true});
  assert.equal(fixtureGit('branch','--show-current').toString().trim(),originalBranch);
  assert.equal(fixtureGit('branch','--list','native-created-fixture').toString().trim(),'');
  await app.evaluate(() => { globalThis.__heliosBranchDialog=0; });
  const createdBranch=await nativeCreate();
  assert.equal(createdBranch.ok,true,createdBranch.error);
  assert.equal(fixtureGit('branch','--show-current').toString().trim(),'native-created-fixture');
  assert.equal(fixtureGit('rev-parse','HEAD').toString().trim(),originalHead);
  assert.equal(await readFile(join(projectDir,'native-dirty.txt'),'utf8'),'Native dirty fixture\n');
  fixtureGit('switch','-q',originalBranch);
  const removedCheckout = await page.evaluate(id=>Helios.call('POST','/api/harness/sessions/'+id+'/git/worktree',{
    name:'remove-worktree-fixture',start:'HEAD',branch:'remove-worktree-fixture'
  }),projectId);
  const forgedRemoval = await page.evaluate(async ({id,path})=>(await fetch('/api/harness/sessions/'+id+'/git/submit-remove-worktree',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify({checkout:path,revision:'0'.repeat(64)})
  })).status,{id:projectId,path:removedCheckout.path});
  assert.equal(forgedRemoval,403);
  const nativeRemoval = () => page.evaluate(({id,path})=>window.heliosDesktop.removeWorktree(id,path),{id:projectId,path:removedCheckout.path});
  assert.deepEqual(await nativeRemoval(),{ok:false,cancelled:true});
  assert.equal(await realpath(removedCheckout.path),removedCheckout.path);
  await app.evaluate(() => { globalThis.__heliosWorktreeDialog=0; });
  assert.deepEqual(await nativeRemoval(),{ok:true,path:removedCheckout.path});
  await assert.rejects(realpath(removedCheckout.path),{code:'ENOENT'});
  assert.equal(fixtureGit('rev-parse','remove-worktree-fixture').toString(),fixtureGit('rev-parse','HEAD').toString());
  fixtureGit('config','user.name','Helios Fixture');
  fixtureGit('config','user.email','helios@example.test');
  await writeFile(join(projectDir,'native-commit-fixture.txt'),'staged in the native test\n');
  fixtureGit('add','--','native-commit-fixture.txt');
  const beforeNativeCommit = fixtureGit('rev-parse','HEAD').toString().trim();
  const commitInput = await page.evaluate(async id=>{
    const message='Native fixture commit';
    const preview=await Helios.call('POST','/api/harness/sessions/'+id+'/git/preview-commit',{message});
    return {message,revision:preview.revision};
  },projectId);
  const forgedCommit = await page.evaluate(async ({id,input})=>(await fetch('/api/harness/sessions/'+id+'/git/submit-commit',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},body:JSON.stringify(input)
  })).status,{id:projectId,input:commitInput});
  assert.equal(forgedCommit,403);
  const forgedPush=await page.evaluate(async id=>(await fetch('/api/harness/sessions/'+id+'/git/submit-push',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify({repository:'fixture/sample',revision:'0'.repeat(64)})
  })).status,projectId);
  assert.equal(forgedPush,403);
  const publishInput={name:'publication-fixture',private:true,revision:'0'.repeat(64)};
  const forgedPublish=await page.evaluate(async ({id,input})=>(await fetch('/api/harness/sessions/'+id+'/git/submit-publish',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},body:JSON.stringify(input)
  })).status,{id:projectId,input:publishInput});
  assert.equal(forgedPublish,403);
  const disabledPublish=await page.evaluate(({id,input})=>window.heliosDesktop.publishRepository(id,input),{id:projectId,input:publishInput});
  assert.deepEqual(disabledPublish,{ok:false,error:'GitHub publishing is unavailable'});
  assert.equal(await page.evaluate(async parent=>(await fetch('/api/harness/projects/submit-clone',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify({repository:'fixture/sample',parent,revision:'0'.repeat(64)})
  })).status,projectDir),403);
  const forgedRestore=await page.evaluate(async id=>(await fetch('/api/harness/sessions/'+id+'/git/submit-restore',{
    method:'POST',headers:{'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify({checkpoint:'0'.repeat(36),revision:'0'.repeat(64)})
  })).status,projectId);
  assert.equal(forgedRestore,403);
  const nativeCommit = () => page.evaluate(({id,input})=>window.heliosDesktop.createCommit(id,input),{id:projectId,input:commitInput});
  assert.deepEqual(await nativeCommit(),{ok:false,cancelled:true});
  assert.equal(fixtureGit('rev-parse','HEAD').toString().trim(),beforeNativeCommit);
  await app.evaluate(() => { globalThis.__heliosCommitDialog=0; });
  const confirmedCommit = await nativeCommit();
  assert.equal(confirmedCommit.ok,true);
  assert.equal(confirmedCommit.commit,fixtureGit('rev-parse','HEAD').toString().trim());
  assert.equal(await page.evaluate(() => typeof window.heliosDesktop.openProject), 'function');
  await page.evaluate(() => Helios.navigate('chats','start'));
  await page.locator('#main-scroll .ws-root').waitFor();
  await page.evaluate(id => {
    Helios.addViews('chats', { [id]:Helios.workspace.view });
    Helios.workspace.open({kind:'project',id},'focus');
  }, projectId);
  await page.locator('.ws-win.focus .ws-folder', { hasText:'-project with spaces' }).waitFor();
  const previewToggle = page.getByRole('button',{name:'Preview',exact:true});
  await previewToggle.click();
  const previewPanel = page.getByRole('region',{name:'Project preview',exact:true});
  const address = previewPanel.getByRole('textbox',{name:'Preview address'});
  await address.fill(previewURL+'details?preview-fixture=private#section');
  await address.press('Enter');
  const previewEval = (code) => app.evaluate(async ({webContents},{url,code}) => {
    const preview = webContents.getAllWebContents().find(wc=>wc.getURL()===url);
    return preview ? preview.executeJavaScript(code) : undefined;
  },{url:previewURL,code});
  await previewPanel.getByText('Preview ready',{exact:true}).waitFor();
  const savedPreviewServers = () => page.evaluate(() => JSON.parse(localStorage.getItem('helios.project-preview.servers')));
  await page.waitForFunction(() => localStorage.getItem('helios.project-preview.servers'));
  assert.deepEqual(await savedPreviewServers(),[[projectDir,previewURL]],'only the server address is remembered');
  await previewPanel.getByRole('button',{name:'Close preview'}).click();
  await previewToggle.click();
  await address.press('Enter');
  await previewPanel.getByText('Preview ready',{exact:true}).waitFor();
  const back = previewPanel.getByRole('button',{name:'Preview back'}), forward = previewPanel.getByRole('button',{name:'Preview forward'});
  assert.equal(await back.isDisabled(),true);
  await previewEval("document.getElementById('preview-link').click()");
  const addressIs = value => page.waitForFunction(value=>
    document.querySelector('.ws-win.focus .ws-preview-tab-panel:not([hidden]) [aria-label="Preview address"]')?.value===value,value);
  await addressIs(previewURL+'details');
  await back.click();
  await addressIs(previewURL);
  await forward.click();
  await addressIs(previewURL+'details');
  await back.click();
  await addressIs(previewURL);
  await previewEval("history.pushState({}, '', '#section')");
  await addressIs(previewURL+'#section');
  await back.click();
  await addressIs(previewURL);
  const viewport = previewPanel.getByRole('combobox',{name:'Preview viewport'});
  const fitWidth = await previewEval('innerWidth');
  async function expectViewport(width,height,compact) {
    for (let attempt=0;attempt<40;attempt++) {
      const read = await previewEval("[innerWidth,innerHeight,matchMedia('(max-width: 600px)').matches]");
      if (read?.[0]===width && (height===null || read[1]===height) && read[2]===compact) return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.fail(`Expected ${width} × ${height ?? 'fit'} preview viewport`);
  }
  await viewport.selectOption('phone');
  await expectViewport(390,844,true);
  await viewport.selectOption('tablet');
  await expectViewport(768,1024,false);
  await viewport.selectOption('desktop');
  await expectViewport(1280,800,false);
  await viewport.selectOption('phone');
  await expectViewport(390,844,true);
  const copyShot = previewPanel.getByRole('button',{name:'Copy screenshot'});
  await copyShot.click();
  await page.getByText('Preview screenshot copied',{exact:true}).waitFor();
  const shot = await app.evaluate(()=>globalThis.__heliosPreviewCapture);
  assert.ok(shot.width>120 && shot.height>80 && shot.png==='89504e470d0a1a0a','captures the visible preview as a PNG');
  assert.ok(Math.abs(shot.width/shot.height-390/844)<0.03,'the screenshot keeps the selected aspect ratio');
  await previewPanel.getByRole('button',{name:'Attach screenshot'}).click();
  const shotDraft = page.locator('.ws-win.focus .ws-screenshot');
  const thumbnail = shotDraft.getByRole('img',{name:'Preview screenshot'});
  await thumbnail.waitFor();
  await page.waitForFunction(() => document.querySelector('.ws-win.focus .ws-screenshot img')?.naturalWidth>0);
  assert.match(await thumbnail.getAttribute('src'),/^data:image\/jpeg;base64,\/9j\//);
  assert.deepEqual(await app.evaluate(()=>globalThis.__heliosPreviewCapture),shot,'attaching does not write to the clipboard');
  await page.locator('.ws-win.focus .ws-dock textarea').press('Enter');
  await page.getByText('Choose Claude or Codex in a cloud-level project chat to send an image',{exact:true}).waitFor();
  await thumbnail.waitFor();
  await shotDraft.getByRole('button',{name:'Remove preview screenshot'}).click();
  await thumbnail.waitFor({state:'detached'});
  const selectShotModel = backend => page.evaluate(({id,backend}) => Helios.call('POST', `/api/harness/sessions/${id}/config`, {backend}), {id:projectId,backend});
  await selectShotModel('Codex');
  await previewPanel.getByRole('button',{name:'Attach screenshot'}).click();
  await thumbnail.waitFor();
  const projectLog = page.locator('.ws-win.focus .ws-proj-log');
  assert.equal(await projectLog.getByText('Image attached',{exact:true}).count(),0);
  await page.locator('.ws-win.focus .ws-dock textarea').press('Enter');
  await projectLog.getByText('Fixture Codex received the preview JPEG',{exact:true}).waitFor();
  await projectLog.getByText('Image attached',{exact:true}).waitFor();
  await thumbnail.waitFor({state:'detached'});
  await selectShotModel('Local coder');
  await viewport.selectOption('fit');
  await expectViewport(fitWidth,null,fitWidth<=600);
  const annotateRegion=previewPanel.getByRole('button',{name:'Annotate region',exact:true});
  const regionDialog=page.getByRole('dialog',{name:'Annotate preview region',exact:true});
  await annotateRegion.click({timeout:5000});
  await regionDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await regionDialog.waitFor({state:'detached'});
  assert.equal(await thumbnail.count(),0,'canceling a region keeps the draft unchanged');
  await annotateRegion.click();
  const cropper=regionDialog.locator('ui-image-cropper');
  await page.waitForFunction(()=>document.querySelector('ui-image-cropper')?.crop?.width>0);
  const selection=cropper.getByRole('slider',{name:'Crop selection'});
  const beforeCrop=await cropper.evaluate(picker=>picker.crop);
  await selection.press('ArrowLeft');
  const movedCrop=await cropper.evaluate(picker=>picker.crop);
  assert.ok(movedCrop.x<beforeCrop.x,'the crop can be moved with the keyboard');
  await cropper.locator('[position="se"]').scrollIntoViewIfNeeded();
  const handle = await cropper.locator('[position="se"]').boundingBox();
  assert.ok(handle);
  const x = handle.x+handle.width/2, y = handle.y+handle.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x-24,y-16,{steps:4});
  await page.mouse.up();
  const selectedCrop=await cropper.evaluate(picker=>picker.crop);
  assert.ok(selectedCrop.width<movedCrop.width && selectedCrop.height<movedCrop.height,'dragging a handle resizes the crop');
  const composer=page.locator('.ws-win.focus .ws-dock textarea');
  await regionDialog.getByRole('textbox',{name:'Note'}).fill('Adjust this part of the preview');
  await regionDialog.getByRole('button',{name:'Add to draft',exact:true}).click();
  await regionDialog.waitFor({state:'detached'});
  await thumbnail.waitFor();
  const cropSize=await thumbnail.evaluate(async image=>{ await image.decode(); return [image.naturalWidth,image.naturalHeight]; });
  assert.deepEqual(cropSize,[Math.round(selectedCrop.width),Math.round(selectedCrop.height)]);
  assert.match(await composer.inputValue(),/Region screenshot attached\nAdjust this part of the preview/);
  await shotDraft.getByRole('button',{name:'Remove preview screenshot'}).click();
  await composer.fill('');
  const uploadsPath='/api/harness/sessions/'+projectId+'/attachments';
  const countUploads=()=>page.evaluate(path=>Helios.call('GET',path).then(files=>files.length),uploadsPath);
  const uploadsBefore=await countUploads();
  const recordingReview=page.getByRole('dialog',{name:'Preview recording',exact:true});
  await previewPanel.getByRole('button',{name:'Record preview',exact:true}).click({timeout:5000});
  await previewPanel.getByText('Recording preview…',{exact:true}).waitFor();
  await previewEval("document.body.style.background='#174882';");
  await previewPanel.getByRole('button',{name:'Stop recording',exact:true}).click();
  await recordingReview.waitFor();
  const clipVideo=recordingReview.locator('video');
  await page.waitForFunction(()=>document.querySelector('dialog[open] video')?.videoWidth>0);
  assert.ok(await clipVideo.evaluate(video=>video.videoHeight>0 && video.currentSrc.startsWith('blob:')));
  assert.equal(await recordingReview.getByRole('link',{name:'Download recording'}).count(),1);
  assert.equal(await countUploads(),uploadsBefore,'recording and playback do not upload a clip');
  const clipUpload=page.waitForResponse(response=>response.request().method()==='POST'
    && new URL(response.url()).pathname===uploadsPath);
  await recordingReview.getByRole('button',{name:'Add to draft',exact:true}).click();
  const clipResponse=await clipUpload;
  assert.equal(clipResponse.status(),201);
  const uploadedClip=await clipResponse.json();
  assert.match(uploadedClip.name,/^preview-.*\.webm$/);
  assert.deepEqual(await page.evaluate(async path=>{
    const response=await fetch(path,{headers:Helios.auth.headers()});
    return [...new Uint8Array(await response.arrayBuffer()).slice(0,4)];
  },uploadsPath+'/'+uploadedClip.id),[0x1a,0x45,0xdf,0xa3]);
  await recordingReview.waitFor({state:'detached'});
  await page.locator('.ws-win.focus .ws-dock').getByRole('button',{name:/Remove upload preview-.*\.webm/}).click();
  assert.equal((await page.evaluate(()=>window.heliosDesktop.previewScreenshot('invalid-handle'))).ok,false);
  assert.equal((await page.evaluate(()=>window.heliosDesktop.previewAttach('invalid-handle'))).ok,false);
  await previewPanel.getByRole('button',{name:'Find in preview',exact:true}).click();
  const search=previewPanel.getByRole('searchbox',{name:'Find in preview'});
  await search.fill('find-me');
  await previewPanel.getByText('1 of 2',{exact:true}).waitFor();
  await search.press('Enter');
  await previewPanel.getByText('2 of 2',{exact:true}).waitFor();
  await search.press('Enter');
  await previewPanel.getByText('1 of 2',{exact:true}).waitFor();
  await search.press('Shift+Enter');
  await previewPanel.getByText('2 of 2',{exact:true}).waitFor();
  await search.fill('no such phrase');
  await previewPanel.getByText('No matches',{exact:true}).waitFor();
  await search.press('Escape');
  await search.waitFor({state:'hidden'});
  await app.evaluate(({webContents},{url,modifier})=>{
    const wc=webContents.getAllWebContents().find(item=>item.getURL()===url);
    wc.focus();
    wc.sendInputEvent({type:'keyDown',keyCode:'F',modifiers:[modifier]});
    wc.sendInputEvent({type:'keyUp',keyCode:'F',modifiers:[modifier]});
  },{url:previewURL,modifier:process.platform==='darwin'?'meta':'control'});
  await search.waitFor();
  await search.fill('find-me');
  await previewPanel.getByText('1 of 2',{exact:true}).waitFor();
  await previewEval("history.pushState({}, '', '#find-navigation')");
  await addressIs(previewURL+'#find-navigation');
  await search.waitFor({state:'hidden'});
  await back.click();
  await addressIs(previewURL);
  assert.equal((await page.evaluate(()=>window.heliosDesktop.previewFind('invalid-handle','find-me',0))).ok,false);
  const consoleButton = previewPanel.getByRole('button',{name:'Diagnostics',exact:true});
  await consoleButton.click();
  const previewConsole = previewPanel.getByRole('region',{name:'Preview console'});
  await previewEval("console.info('Preview info fixture'); console.error('<b>Preview error fixture</b>')");
  await previewConsole.getByText('<b>Preview error fixture</b>',{exact:true}).waitFor();
  assert.equal(await previewConsole.locator('[data-console-output] b').count(),0);
  await previewConsole.getByRole('combobox',{name:'Console levels'}).selectOption('problems');
  assert.equal(await previewConsole.getByText('Preview info fixture',{exact:true}).count(),0);
  await previewConsole.getByRole('button',{name:'Clear console'}).click();
  await previewConsole.getByText('No console messages',{exact:true}).waitFor();
  await previewEval("for(let i=0;i<166;i++) console.warn('preview-overflow-'+i)");
  await previewConsole.getByText('preview-overflow-165',{exact:true}).waitFor();
  assert.equal(await previewConsole.getByText('preview-overflow-0',{exact:true}).count(),0);
  await previewConsole.getByText(/earlier messages discarded/).waitFor();
  await previewConsole.getByRole('button',{name:'Network',exact:true}).click();
  const network=previewPanel.getByRole('region',{name:'Preview network'});
  await previewEval(`Promise.allSettled([fetch('/network-redirect'),fetch('/network-unavailable'),fetch('/network-aborted'),
    fetch(${JSON.stringify(foreignURL+'outside-preview-network')},{mode:'no-cors'})])`);
  const succeeded=network.locator('.ws-preview-console-line').filter({hasText:'/network-ok'});
  await succeeded.getByText('200',{exact:true}).waitFor();
  assert.match(await succeeded.innerText(),/GET.*\/network-ok.*\d+ ms/s);
  assert.doesNotMatch(await network.innerText(),/fixture-query|private|outside-preview-network/);
  await network.locator('.ws-preview-console-line').filter({hasText:'/network-redirect'}).getByText('302',{exact:true}).waitFor();
  await network.locator('.ws-preview-console-line').filter({hasText:'/network-unavailable'}).getByText('503',{exact:true}).waitFor();
  await network.locator('.ws-preview-console-line').filter({hasText:'/network-aborted'}).getByText('Failed',{exact:true}).waitFor();
  await network.getByRole('combobox',{name:'Network filter'}).selectOption('problems');
  assert.equal(await succeeded.count(),0);
  await network.getByRole('button',{name:'Clear network'}).click();
  await network.getByText('No network requests',{exact:true}).waitFor();
  await network.getByRole('button',{name:'Console',exact:true}).click();
  await previewConsole.getByText('preview-overflow-165',{exact:true}).waitFor();
  await consoleButton.click();
  await previewConsole.waitFor({state:'hidden'});
  assert(previewRequests.includes('/asset.js'),'same-origin script loads');
  assert.deepEqual(await previewEval("[window.fixtureLoaded,typeof window.heliosDesktop,typeof require]"),[true,'undefined','undefined']);
  assert.equal(await previewEval("navigator.permissions.query({name:'geolocation'}).then(status=>status.state)"),'denied');
  const foreignBefore = foreignHits;
  const socketTest = url => previewEval(`new Promise(resolve=>{
    const ws=new WebSocket(${JSON.stringify(url.replace(/^http/,'ws'))});
    ws.onopen=()=>resolve(true); ws.onerror=()=>resolve(false);
  })`);
  assert.equal(await socketTest(previewURL),true,'same-origin WebSocket opens');
  assert.equal(await socketTest(foreignURL),false,'foreign WebSocket is blocked');
  assert.equal(await previewEval(`fetch(${JSON.stringify(foreignURL+'blocked-preview')},{mode:'no-cors'}).then(()=>false,()=>true)`),true);
  assert.equal(await previewEval(`fetch('helios://app/api/people').then(()=>false,()=>true)`),true);
  assert.equal(await previewEval(`window.open(${JSON.stringify(foreignURL)}) === null`),true);
  assert.equal(foreignHits,foreignBefore,'preview cannot reach another loopback origin');
  await previewPanel.getByRole('button',{name:'Annotate',exact:true}).click();
  const previewNote = page.getByRole('dialog',{name:'Annotate preview'});
  await previewNote.getByRole('textbox',{name:'Note'}).fill('Check the preview header');
  await previewNote.getByRole('button',{name:'Add to draft'}).click();
  await previewNote.waitFor({state:'detached'});
  assert.match(await page.locator('.ws-win.focus .ws-dock textarea').inputValue(),/Check the preview header/);
  await page.locator('.ws-win.focus .ws-dock textarea').fill('');
  await previewPanel.getByRole('button',{name:'Pick element'}).click();
  await previewPanel.getByRole('button',{name:'Cancel pick'}).click();
  await previewPanel.getByRole('button',{name:'Pick element'}).waitFor();
  await previewPanel.getByRole('button',{name:'Pick element'}).click();
  await page.waitForFunction(()=>document.querySelector('[data-pick-element]')?.textContent==='Cancel pick');
  await app.evaluate(async ({webContents},url)=>{
    const wc=webContents.getAllWebContents().find(item=>item.getURL()===url);
    for (let i=0;i<40;i++) {
      if (await wc.executeJavaScriptInIsolatedWorld(731,[{code:"typeof globalThis.cancelHeliosPick==='function'"}])) break;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    await wc.executeJavaScript("document.getElementById('preview-control').click()");
    if (!await wc.executeJavaScriptInIsolatedWorld(731,[{code:"typeof globalThis.cancelHeliosPick==='function'"}])) {
      throw Error('A page-generated click completed the picker');
    }
    const [x,y]=await wc.executeJavaScript("(()=>{const r=document.getElementById('preview-control').getBoundingClientRect();return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];})()");
    wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x,y});
    wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x,y});
  },previewURL);
  await previewNote.getByRole('textbox',{name:'Note'}).fill('Adjust this control');
  await previewNote.getByRole('button',{name:'Add to draft'}).click();
  await previewNote.waitFor({state:'detached'});
  assert.match(await page.locator('.ws-win.focus .ws-dock textarea').inputValue(),/Element: button#preview-control\nAdjust this control/);
  assert.equal(await previewEval('window.clicked'),undefined,'picking does not activate the selected control');
  await page.locator('.ws-win.focus .ws-dock textarea').fill('');
  await address.fill(previewURL+'redirect');
  assert.equal(await address.inputValue(),previewURL+'redirect');
  await address.press('Enter');
  await previewPanel.getByText('Could not load the project preview',{exact:true}).waitFor({timeout:6000}).catch(async error=>{
    const status = await previewPanel.getByRole('status').textContent();
    throw new Error(`Expected preview navigation failure, got ${status}. Requests: ${previewRequests.join(', ')}`,{cause:error});
  });
  assert(previewRequests.includes('/redirect'));
  assert.equal(foreignHits,foreignBefore,'preview cannot redirect to another origin');
  await address.fill(foreignURL+'unavailable');
  await address.press('Enter');
  await page.waitForFunction(() => document.querySelector('.ws-project-preview button[type=submit]')?.disabled===false);
  await previewPanel.getByText('Could not load the project preview',{exact:true}).waitFor();
  assert(unavailableHits>0,'the second server was contacted');
  assert.deepEqual(await savedPreviewServers(),[[projectDir,previewURL]],'a failed server does not replace the saved address');
  await previewPanel.getByRole('button',{name:'Close preview'}).click();
  assert.equal(await previewPanel.count(),0);
  assert.equal(await previewEval('true'),undefined,'closing disposes the preview renderer');
  await previewToggle.click();
  await addressIs(previewURL);
  assert.equal(await previewEval('true'),undefined,'a remembered address never opens a preview by itself');
  const readyTab = previewPanel.getByRole('tabpanel').getByText('Preview ready',{exact:true});
  await address.press('Enter');
  await readyTab.waitFor();
  await previewEval("window.tabMarker = 'first tab'; history.pushState({}, '', '#first-tab')");
  await addressIs(previewURL+'#first-tab');
  const previewTabs = previewPanel.getByRole('tablist',{name:'Preview tabs'}).getByRole('tab');
  await previewPanel.getByRole('button',{name:'Record preview',exact:true}).click();
  await previewPanel.getByText('Recording preview…',{exact:true}).waitFor();
  await previewPanel.getByRole('button',{name:'New preview tab',exact:true}).click({timeout:3500});
  assert.equal(await previewTabs.count(),2);
  assert.equal(await recordingReview.count(),0,'switching tabs ends recording without opening a dialog');
  await previewTabs.first().click();
  await previewPanel.getByRole('button',{name:'Review recording',exact:true}).click();
  await recordingReview.getByRole('button',{name:'Discard recording',exact:true}).click();
  await recordingReview.waitFor({state:'detached'});
  assert.equal(await countUploads(),uploadsBefore+1,'discarding the parked recording creates no upload');
  await previewTabs.last().click();
  await address.fill(previewURL+'details');
  await address.press('Enter');
  await readyTab.waitFor();
  await viewport.selectOption('phone');
  await previewTabs.first().click();
  await addressIs(previewURL+'#first-tab');
  assert.equal(await viewport.inputValue(),'fit');
  assert.equal(await previewEval('true'),undefined);
  const tabEval = (url,code) => app.evaluate(({webContents},{url,code}) =>
    webContents.getAllWebContents().find(wc=>wc.getURL()===url)?.executeJavaScript(code),{url,code});
  assert.equal(await tabEval(previewURL+'#first-tab','window.tabMarker'),'first tab');
  assert.equal(await back.isEnabled(),true);
  await previewTabs.first().press('ArrowRight');
  await addressIs(previewURL+'details');
  assert.equal(await viewport.inputValue(),'phone');
  const orderedPreviewNames=await previewTabs.allTextContents();
  await previewTabs.last().press('Alt+Shift+ArrowLeft');
  assert.deepEqual(await previewTabs.allTextContents(),[orderedPreviewNames[1],orderedPreviewNames[0]]);
  assert.equal(await previewTabs.first().getAttribute('aria-selected'),'true');
  assert.equal(await previewTabs.first().evaluate(button=>document.activeElement===button),true);
  await addressIs(previewURL+'details');
  const previewTabBounds=await previewTabs.last().boundingBox();
  await previewTabs.first().dragTo(previewTabs.last(),{targetPosition:{x:previewTabBounds.width-2,y:previewTabBounds.height/2}});
  assert.deepEqual(await previewTabs.allTextContents(),orderedPreviewNames);
  await addressIs(previewURL+'details');
  assert.equal(await tabEval(previewURL+'#first-tab','window.tabMarker'),'first tab');
  await address.fill(foreignURL);
  await address.press('Enter');
  await readyTab.waitFor();
  const tabFetch = (from,to) => tabEval(from,`fetch(${JSON.stringify(to)},{mode:'no-cors'}).then(()=>true,()=>false)`);
  assert.equal(await tabFetch(previewURL+'#first-tab',previewURL+'network-ok?background=yes'),true);
  assert.equal(await tabFetch(previewURL+'#first-tab',foreignURL),false,'a parked tab stays locked to its own server');
  assert.equal(await tabFetch(foreignURL,previewURL),false,'the selected tab cannot access the parked tab’s server');
  await tabEval(foreignURL,"window.closedTabState = 'discard me'");
  await previewPanel.getByRole('button',{name:/^Close tab /}).last().click();
  assert.equal(await previewTabs.count(),1);
  await addressIs(previewURL+'#first-tab');
  assert.equal(await tabEval(previewURL+'#first-tab','window.tabMarker'),'first tab');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+t' : 'Control+Shift+t');
  await addressIs(foreignURL);
  await readyTab.waitFor();
  assert.equal(await previewTabs.count(),2);
  assert.equal(await tabEval(foreignURL,'window.closedTabState'),undefined,'reopening starts a fresh preview');
  assert.equal(await tabEval(foreignURL,'true'),true);
  await previewPanel.getByRole('button',{name:/^Close tab /}).last().click();
  await addressIs(previewURL+'#first-tab');
  assert.equal(await tabEval(previewURL+'#first-tab','window.tabMarker'),'first tab');
  await previewPanel.getByRole('button',{name:'Reload',exact:true}).click();
  await readyTab.waitFor();
  await page.waitForFunction(url=>JSON.parse(localStorage.getItem('helios.project-preview.servers')).some(([,address])=>address===url),previewURL);
  await previewPanel.getByRole('button',{name:/^Close tab /}).click();
  await previewPanel.waitFor({state:'detached'});
  await app.evaluate(({Menu})=>Menu.getApplicationMenu().getMenuItemById('reopen-preview-tab').click());
  await addressIs(previewURL+'#first-tab');
  await readyTab.waitFor();
  await previewPanel.getByRole('button',{name:'Close preview'}).click();
  const projectMenu = page.locator('.ws-win.focus [data-ws="menu"]');
  for (const [target, name] of [['terminal','Open in Terminal'],['finder','Open in Finder']]) {
    await projectMenu.click();
    const item = page.getByRole('menuitem', { name, exact:true });
    await item.click();
    await item.waitFor({ state:'detached' });
    assert.deepEqual(await app.evaluate(async (api,target) => {
      for (let i=0; i<100; i++) {
        const last = globalThis.__heliosProjectLaunches.at(-1);
        if (last?.target === target) return last;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }, target), { target, path:projectDir });
  }
  const protectedProject = await createProject(dirname(personPath));
  const parentProject = await createProject(work);
  for (const [id,target] of [[projectDir,'terminal'],[projectId,'unrecognized'],['chat-'+'a'.repeat(36),'finder'],[protectedProject.id,'terminal'],[parentProject.id,'finder']]) {
    const result = await page.evaluate(([id,target]) => window.heliosDesktop.openProject(id,target), [id,target]);
    assert.equal(result.ok,false);
  }
  const unauthorized = await app.evaluate(async ({BrowserWindow}, { preload, id, startupURL, appURL }) => {
    const other = new BrowserWindow({show:false,webPreferences:{preload,contextIsolation:true,nodeIntegration:false,sandbox:true}});
    try {
      await other.loadURL('data:text/html,<title>Other window</title>');
      const unrelatedBridge=await other.webContents.executeJavaScript('typeof window.heliosDesktop');
      await other.loadURL(startupURL);
      const remote=await other.webContents.executeJavaScript("window.heliosDesktop.openRemoteBrain('https://studio.tailnet.ts.net',true)");
      await other.loadURL(appURL);
      const project=await other.webContents.executeJavaScript(`Promise.all([
        window.heliosDesktop.openProject(${JSON.stringify(id)},'terminal'),
        window.heliosDesktop.openProjectFile(${JSON.stringify(id)},'vscode','README.md',1)
      ])`);
      return {unrelatedBridge,remote,project};
    } finally { other.destroy(); }
  }, { preload:join(here,'preload.cjs'),id:projectId,startupURL:STARTUP_URL,appURL:origin+'/' });
  const forbidden = {ok:false,error:'Forbidden'};
  assert.deepEqual(unauthorized, {unrelatedBridge:'undefined',remote:forbidden,project:[forbidden,forbidden]});
  assert.equal(await app.evaluate(() => globalThis.__heliosProjectLaunches.length),2);

  const sourceName = "- editor #1's file.txt", sourcePath = join(projectDir,sourceName);
  await writeFile(sourcePath,'heading\neditor launch marker\n');
  await writeFile(join(projectDir,'.env'),'FIXTURE=private\n');
  const outsideSource = join(work,'outside-editor.txt');
  await writeFile(outsideSource,'Outside the checkout\n');
  await symlink(outsideSource,join(projectDir,'editor-link.txt'));
  await link(outsideSource,join(projectDir,'editor-hardlink.txt'));
  await projectMenu.click();
  await page.getByRole('menuitem',{name:'Project files',exact:true}).click();
  const projectFilesDialog = page.getByRole('dialog',{name:'Project files',exact:true});
  await projectFilesDialog.getByRole('combobox',{name:'Search in'}).selectOption('content');
  await projectFilesDialog.getByRole('searchbox',{name:'Search project files'}).fill('editor launch marker');
  await projectFilesDialog.locator('.ws-file-result').filter({hasText:sourceName+':2'}).click();
  const launchCount = () => app.evaluate(() => globalThis.__heliosProjectLaunches.length);
  for (const [target,label,args] of [
    ['vscode','Open in VS Code',['--goto',sourcePath+':2:1']],
    ['cursor','Open in Cursor',['--classic','--goto',sourcePath+':2:1']],
    ['finder','Reveal in Finder'],
  ]) {
    const before = await launchCount();
    await projectFilesDialog.getByRole('button',{name:label,exact:true}).click();
    const launched = await app.evaluate(async (_api,before) => {
      for (let i=0;i<100;i++) {
        if (globalThis.__heliosProjectLaunches.length>before) return globalThis.__heliosProjectLaunches.at(-1);
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    },before);
    assert.deepEqual(launched,{target,path:sourcePath,...(args?{line:2,args}:{})});
  }
  await projectFilesDialog.getByRole('button',{name:'Edit file',exact:true}).click();
  const sourceEditor=projectFilesDialog.getByRole('textbox',{name:'File contents',exact:true});
  await sourceEditor.fill('heading\nnative editor marker\n');
  const saveProjectFile=projectFilesDialog.getByRole('button',{name:'Save file',exact:true});
  await saveProjectFile.click();
  await projectFilesDialog.getByText('Save cancelled',{exact:true}).waitFor();
  assert.equal(await readFile(sourcePath,'utf8'),'heading\neditor launch marker\n');
  await app.evaluate(()=>{globalThis.__heliosFileSaveDialog=0;});
  await saveProjectFile.click();
  await projectFilesDialog.getByText('Saved',{exact:true}).waitFor();
  assert.equal(await readFile(sourcePath,'utf8'),'heading\nnative editor marker\n');
  const companionFilesRoot=await realpath(await mkdtemp(join(work,'editor-companion-')));
  const companionSource=join(companionFilesRoot,'shared.txt');
  await writeFile(companionSource,'Shared source\n');
  const companionSession=await page.evaluate(({cwd,companion})=>Helios.call('POST','/api/harness/sessions',{
    cwd,dirs:[companion],backend:'Local coder',mode:'plan'
  }),{cwd:projectDir,companion:companionFilesRoot});
  const launchCompanion=id=>page.evaluate(({id,repository})=>window.heliosDesktop.openProjectFile(id,'vscode','shared.txt',1,repository),
    {id,repository:companionFilesRoot});
  assert.equal((await launchCompanion(projectId)).ok,false,'an unrelated session cannot launch a companion file');
  assert.equal((await launchCompanion(companionSession.id)).ok,true);
  assert.equal(await app.evaluate(()=>globalThis.__heliosProjectLaunches.at(-1).path),companionSource);
  const beforeDenied = await launchCount();
  for (const [path,line] of [['.env',1],['../outside-editor.txt',1],['editor-link.txt',1],['editor-hardlink.txt',1],[outsideSource,1],[sourceName,0]]) {
    const result = await page.evaluate(({id,path,line}) => window.heliosDesktop.openProjectFile(id,'vscode',path,line),{id:projectId,path,line});
    assert.equal(result.ok,false,path);
  }
  assert.equal(await launchCount(),beforeDenied);
  await projectFilesDialog.getByRole('button',{name:'Close',exact:true}).click();
  await projectFilesDialog.waitFor({state:'detached'});
  for (const [target,label] of [['vscode','Open checkout in VS Code'],['cursor','Open checkout in Cursor']]) {
    await projectMenu.click();
    const editorItem = page.getByRole('menuitem',{name:label,exact:true});
    await editorItem.click();
    await editorItem.waitFor({state:'detached'});
    assert.deepEqual(await app.evaluate(async (_api,target) => {
      for (let i=0;i<100;i++) {
        const last = globalThis.__heliosProjectLaunches.at(-1);
        if (last?.target===target) return last;
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    },target),{target,path:projectDir});
  }
  await rm(join(projectDir,'.env'));
  await rm(join(projectDir,'editor-link.txt'));
  await rm(join(projectDir,'editor-hardlink.txt'));
  await rm(sourcePath);

  const terminalEval = code => app.evaluate(async ({BrowserWindow,webContents},code) => {
    const isTerminal = wc=>wc?.getURL().endsWith('/terminal/index.html');
    const visible = BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children).map(view=>view.webContents).find(isTerminal);
    const terminal = visible ?? webContents.getAllWebContents().find(isTerminal);
    if (!terminal) return null;
    return terminal.executeJavaScript(
      "(async()=>{const testControl=async(action,value,binding)=>{const {tab,handle}=binding ?? await window.heliosTerminal.state();" +
      "return window.heliosTerminal.control(action,value,tab,handle);};return ("+code+");})()");
  },code);
  const waitTerminal = async code => {
    for(let attempt=0;attempt<160;attempt++){
      if(await terminalEval(code))return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.fail('Project terminal did not reach the expected state: ' + code);
  };
  const selectedTerminal = () => terminalEval("window.heliosTerminal.state().then(({tab,handle})=>({tab,handle}))");
  const terminalPanel = page.getByRole('region',{name:'Project terminal',exact:true});
  const showTerminal = async () => {
    await page.locator('.ws-win.focus .ws-folder').waitFor();
    await projectMenu.click();
    await page.getByRole('menuitem',{name:'Project terminal',exact:true}).click();
    await terminalPanel.waitFor();
    await page.waitForFunction(()=>document.querySelector('.ws-win.focus .ws-terminal-slot')?.textContent==='');
  };
  assert.equal(await page.evaluate(()=>typeof window.heliosTerminal),'undefined');
  const terminalToggle = page.locator('.ws-win.focus .ws-dock').getByRole('button',{name:'Terminal',exact:true});
  const pressTerminalShortcut = (terminalFocused,keyCode='`',modifier='control') => app.evaluate(({BrowserWindow},{terminalFocused,keyCode,modifier}) => {
    const owner = BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().startsWith('helios://app/'));
    const wc = terminalFocused ? owner.contentView.children.map(view=>view.webContents)
      .find(wc=>wc?.getURL().endsWith('/terminal/index.html')) : owner.webContents;
    wc.focus();
    for (const type of ['keyDown','keyUp']) wc.sendInputEvent({type,keyCode,modifiers:modifier.split('+')});
  }, {terminalFocused,keyCode,modifier});
  await pressTerminalShortcut(false);
  await terminalPanel.waitFor();
  assert.equal(await page.getByRole('dialog',{name:'Project terminal'}).count(),0);
  assert.equal(await terminalToggle.getAttribute('aria-expanded'),'true');
  const belowComposer = await terminalPanel.evaluate(panel =>
    panel.getBoundingClientRect().top >= panel.previousElementSibling.getBoundingClientRect().bottom-1);
  assert.ok(belowComposer, 'terminal is below the composer');
  await waitTerminal(`document.getElementById('path')?.textContent === ${JSON.stringify(projectDir)}`);
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && document.activeElement.id==='keys'");
  const initialTab = (await selectedTerminal()).tab;
  const searchFromMenu = () => app.evaluate(({Menu})=>{
    const item = Menu.getApplicationMenu().getMenuItemById('project-content-search');
    if (!item.accelerator?.includes('Shift') || !item.accelerator.endsWith('+F')) throw Error('Project content search accelerator is missing');
    item.click();
  });
  const searchDialog = page.getByRole('dialog',{name:'Project files',exact:true});
  await searchFromMenu();
  await searchDialog.getByRole('searchbox').and(page.locator(':focus')).waitFor();
  assert.equal(await searchDialog.getByRole('combobox',{name:'Search in'}).inputValue(),'content');
  await searchFromMenu();
  await searchDialog.waitFor({state:'detached'});
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  assert.equal((await selectedTerminal()).tab,initialTab);
  const terminalBounds = () => app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()
    .flatMap(win=>win.contentView.children)
    .find(view=>view.webContents?.getURL().endsWith('/terminal/index.html'))?.getBounds());
  const beforeSidebarResize=await terminalBounds();
  const sidebarDivider=page.getByRole('separator',{name:'Resize sidebar',exact:true});
  await sidebarDivider.press('ArrowRight');
  let afterSidebarResize;
  for(let i=0;i<120;i++) {
    afterSidebarResize=await terminalBounds();
    if(afterSidebarResize.x===beforeSidebarResize.x+16)break;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.equal(afterSidebarResize.x,beforeSidebarResize.x+16,'the native terminal follows sidebar resizing');
  assert.equal(afterSidebarResize.width,beforeSidebarResize.width-16);
  assert.equal((await selectedTerminal()).tab,initialTab);
  await sidebarDivider.press('ArrowLeft');
  await pressTerminalShortcut(true);
  await terminalPanel.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.activeElement.matches('.ws-win.focus .ws-dock textarea'));
  await pressTerminalShortcut(false);
  await terminalPanel.waitFor();
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && document.activeElement.id==='keys'");
  assert.equal((await selectedTerminal()).tab,initialTab,'the shortcut reopens the same running terminal');
  const grip = terminalPanel.getByRole('separator',{name:'Resize project terminal'});
  const initialDockHeight = (await terminalPanel.boundingBox()).height;
  await terminalPanel.getByRole('button',{name:'Maximize terminal'}).click();
  await page.locator('.ws-win.focus .ws-dock').waitFor({state:'hidden'});
  await grip.waitFor({state:'hidden'});
  assert.ok((await terminalPanel.boundingBox()).height > initialDockHeight, 'maximized terminal uses the project pane');
  await terminalPanel.getByRole('button',{name:'Restore terminal size'}).click();
  await grip.waitFor();
  await page.locator('.ws-win.focus .ws-dock').waitFor();
  assert.equal((await terminalPanel.boundingBox()).height,initialDockHeight);
  await grip.press('ArrowUp');
  assert.ok((await terminalPanel.boundingBox()).height > initialDockHeight, 'keyboard expands terminal dock');
  await grip.press('ArrowDown');
  await page.waitForFunction(height=>document.querySelector('.ws-win.focus .ws-terminal-dock')?.offsetHeight===height,Math.round(initialDockHeight));
  await waitTerminal("document.getElementById('status')?.textContent === 'Shell running'");
  assert.equal(await terminalEval("document.getElementById('screen').hidden"),false,'terminal opens directly into interactive input');
  const sendKeys = (text,suffix='') => terminalEval(`(()=>{
    const field=document.getElementById(${JSON.stringify('keys'+suffix)});
    field.value=${JSON.stringify(text)};
    field.dispatchEvent(new InputEvent('input',{bubbles:true}));
    field.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter',cancelable:true}));
  })()`);
  await sendKeys("if [[ -t 0 && -t 1 ]]; then printf '\\n%s%s\\n' helio s-pty; fi");
  await waitTerminal("document.getElementById('output').textContent.includes('\\nhelios-pty')");
  const fixtureServer = join(work,'project-server.cjs');
  await writeFile(fixtureServer,"require('node:http').createServer((_,res)=>res.end('Project server fixture')).listen(0,'127.0.0.1',function(){console.log('fixture-port='+this.address().port)});setTimeout(()=>process.exit(),30000).unref()");
  const shQuote = value => "'" + value.replaceAll("'","'\\''") + "'";
  await sendKeys(shQuote(process.execPath)+" "+shQuote(fixtureServer)+" & fixture_pid=$!");
  await waitTerminal("/fixture-port=\\d{4,5}/.test(document.getElementById('output').textContent)");
  const serverPort = await terminalEval("document.getElementById('output').textContent.match(/fixture-port=(\\d{4,5})/)[1]");
  await page.getByRole('button',{name:'Project servers',exact:true}).click({timeout:3500});
  const serversDialog = page.getByRole('dialog',{name:'Project servers',exact:true});
  const projectServer = serversDialog.getByRole('button',{name:'Open http://127.0.0.1:'+serverPort+'/',exact:true});
  await projectServer.waitFor();
  assert.equal(await serversDialog.getByRole('button',{name:'Open '+previewURL,exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(id=>window.heliosDesktop.projectServers(id),protectedProject.id),{ok:true,servers:[]});
  await projectServer.click();
  await previewPanel.getByText('Preview ready',{exact:true}).waitFor();
  assert.equal(await address.inputValue(),'http://127.0.0.1:'+serverPort+'/');
  await address.fill(previewURL);
  await address.press('Enter');
  await previewPanel.getByText('Preview ready',{exact:true}).waitFor();
  await page.waitForFunction(url=>JSON.parse(localStorage.getItem('helios.project-preview.servers')).some(([,address])=>address===url),previewURL);
  await previewPanel.getByRole('button',{name:'Close preview',exact:true}).click();
  await sendKeys('kill "$fixture_pid"; wait "$fixture_pid"; printf "\\n%s%s\\n" fixture- server-stopped');
  await waitTerminal("document.getElementById('output').textContent.includes('\\nfixture-server-stopped')");
  await page.getByRole('button',{name:'Project servers',exact:true}).click();
  await serversDialog.getByText('Start a dev server in a Helios project terminal, then refresh.',{exact:true}).waitFor();
  await serversDialog.getByRole('button',{name:'Close',exact:true}).click();
  await serversDialog.waitFor({state:'detached'});
  await writeFile(join(projectDir,'mouse-fixture.py'),`import os, re, select, sys, termios, tty
previous = termios.tcgetattr(0)
tty.setraw(0)
data = b''
try:
    os.write(1, b'\\x1b[?1002;1006h')
    while len(re.findall(rb'\\x1b\\[<\\d+;\\d+;\\d+[Mm]', data)) < 4 and select.select([0], [], [], 5)[0]:
        data += os.read(0, 256)
finally:
    os.write(1, b'\\x1b[?1002;1006l')
    termios.tcsetattr(0, termios.TCSANOW, previous)
print('mouse-fixture:' + data.hex())
`);
  await sendKeys('/usr/bin/python3 -I mouse-fixture.py');
  await waitTerminal("document.getElementById('screen').dataset.mouseMode==='1002'");
  await terminalEval("document.getElementById('live-output').click()");
  await terminalEval(`(()=>{
    const screen=document.getElementById('screen'), area=document.getElementById('live-screen').getBoundingClientRect();
    const cell=document.getElementById('cell-size').getBoundingClientRect();
    const pointer=(type,col,buttons,shiftKey=false)=>screen.dispatchEvent(new PointerEvent(type,{
      bubbles:true,cancelable:true,clientX:area.left+col*cell.width,clientY:area.top+1.5*cell.height,
      button:0,buttons,pointerType:'mouse',pointerId:1,shiftKey
    }));
    pointer('pointerdown',1.5,1,true);
    pointer('pointerup',1.5,0,true);
    pointer('pointerdown',1.5,1);
    pointer('pointermove',2.5,1);
    pointer('pointermove',2.5,1);
    pointer('pointerup',2.5,0);
    screen.dispatchEvent(new WheelEvent('wheel',{cancelable:true,clientX:area.left+1.5*cell.width,
      clientY:area.top+1.5*cell.height,deltaY:-30}));
  })()`);
  const mouseReport = Buffer.from('\x1b[<0;2;2M\x1b[<32;3;2M\x1b[<0;3;2m\x1b[<64;2;2M').toString('hex');
  const report = "/\\nmouse-fixture:([a-f0-9]*)\\r?\\n/.exec(document.getElementById('output').textContent)";
  await waitTerminal(report);
  assert.equal(await terminalEval(report+'[1]'),mouseReport);
  const dockBinding = await selectedTerminal();
  await page.evaluate(() => Helios.openDialog({title:'Terminal occlusion fixture',submit:'Done',fields:'',onSubmit:()=>true}));
  const occlusionDialog = page.getByRole('dialog',{name:'Terminal occlusion fixture'});
  await occlusionDialog.waitFor();
  await waitTerminal("testControl('line','').then(r=>r.error==='Forbidden')");
  await occlusionDialog.getByRole('button',{name:'Done',exact:true}).click();
  await occlusionDialog.waitFor({state:'detached'});
  await waitTerminal("testControl('line','').then(r=>r.ok)");
  assert.deepEqual(await selectedTerminal(),dockBinding);
  const command = "printf '\\nlocation:%s\\n' \"$PWD\"";
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(command)}).then(result=>result.ok)`),true);
  await waitTerminal(`document.getElementById('output')?.textContent.includes(${JSON.stringify('\nlocation:'+projectDir)})`);
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent==='No saved actions' && !document.getElementById('action-editor').elements.name.disabled");
  const actionButton = label => terminalEval("document.querySelector('#actions-list button[aria-label='+JSON.stringify(" + JSON.stringify(label) + ")+']').click()");
  const editAction = (name, command, stopOnSettle=false, runOnSettle=false, runOnWorktreeCreate=false) => terminalEval("(() => {" +
    "const form=document.getElementById('action-editor'); form.elements.name.value="+JSON.stringify(name)+";" +
    "form.elements.command.value="+JSON.stringify(command)+"; form.elements.stopOnSettle.checked="+stopOnSettle+
    "; form.elements.runOnSettle.checked="+runOnSettle+"; form.elements.runOnWorktreeCreate.checked="+runOnWorktreeCreate+"; form.requestSubmit();})()");
  assert.equal((await terminalEval("testControl('action-save',{name:'Invalid',command:'one\\x1btwo'})")).ok,false);
  await editAction('Draft fixture','/bin/false');
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Draft fixture')");
  await actionButton('Edit Draft fixture');
  const actionCommand = "printf '%s:%s\\n' 'action-fixture' \"$PWD\"; exit 7";
  await editAction('Run fixture',actionCommand,true);
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  assert.equal(await terminalEval("document.querySelectorAll('[role=tab]').length"),1,'saving does not run the command');
  const actionInfo = await terminalEval("testControl('actions-list').then(r=>r.actions[0])");
  assert.equal(actionInfo.command,actionCommand);
  assert.equal(actionInfo.stopOnSettle,true);
  await actionButton('Run Run fixture');
  await waitTerminal("!document.getElementById('actions').open && document.getElementById('status').textContent==='Shell exited (7)'");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'action-fixture:'+projectDir+'\n');
  assert.equal(await terminalEval("document.querySelector('[role=tab][aria-selected=true]').textContent"),'Run fixture');
  assert.equal((await terminalEval("testControl('tab-close')")).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && !document.getElementById('output').textContent.includes('action-fixture')");
  await terminalPanel.getByRole('button',{name:'Close',exact:true}).click();
  await terminalPanel.waitFor({state:'detached'});
  const hiddenTerminal = await selectedTerminal();
  assert.deepEqual(await terminalEval("testControl('line','unauthorized while hidden')"),{ok:false,error:'Forbidden'});
  assert.deepEqual(await terminalEval("testControl('action-run',"+JSON.stringify(actionInfo.id)+")"),{ok:false,error:'Forbidden'});
  await showTerminal();
  assert.deepEqual(await terminalEval("testControl('line','stale panel handle'," + JSON.stringify(hiddenTerminal) + ")"),{ok:false,error:'Forbidden'});
  await waitTerminal(`document.getElementById('output')?.textContent.includes(${JSON.stringify('\nlocation:'+projectDir)})`);
  const longCommand = "printf '\\n%s%s\\n' 'sleep-' 'fixture'; /bin/sleep 12";
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(longCommand)}).then(result=>result.ok)`),true);
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\nsleep-fixture')");
  await terminalEval("document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,ctrlKey:true,key:'c'}))");
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify("printf '\\n%s%s\\n' 'interrupt-' 'fixture'")}).then(result=>result.ok)`),true);
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\ninterrupt-fixture')");
  await page.reload();
  await page.waitForFunction(()=>window.Helios && !Helios.booting);
  assert.deepEqual(await terminalEval("testControl('line','hidden after reload')"),{ok:false,error:'Forbidden'});
  await showTerminal();
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\ninterrupt-fixture')");
  await waitTerminal("window.heliosTerminal.state().then(s=>s.screen.columns !== 110)");
  assert.equal(await terminalEval("getComputedStyle(document.getElementById('command')).display"),'none');
  assert.equal(await terminalEval("testControl('resize',{columns:73,rows:19}).then(r=>r.ok)"),true);
  assert.equal(await terminalEval("testControl('line','/bin/stty size').then(r=>r.ok)"),true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\n19 73')");
  const historyCommand = "for i in {1..240}; do printf '\\033[31mhistory-%03d\\033[0m\\n' \"$i\"; done";
  assert.equal((await terminalEval("testControl('line'," + JSON.stringify(historyCommand) + ")")).ok,true);
  await waitTerminal("document.getElementById('screen-rows').textContent.includes('history-240')");
  assert.deepEqual(await terminalEval("window.heliosTerminal.state().then(s=>testControl('copy-output',s.generation+1))"),{ok:false,error:'Forbidden'});
  await terminalEval("document.getElementById('copy-output').click()");
  await waitTerminal("document.getElementById('copy-output-status').textContent==='Terminal output copied'");
  const clipboardOutput=await app.evaluate(()=>globalThis.__heliosTerminalClipboard);
  assert.match(clipboardOutput,/\nhistory-001\n/);
  assert.match(clipboardOutput,/\nhistory-240\n/);
  assert.doesNotMatch(clipboardOutput,/\x1b/);
  await pressTerminalShortcut(true,'F','meta');
  await waitTerminal("document.activeElement.id==='terminal-find-query'");
  await terminalEval(`(()=>{const input=document.getElementById('terminal-find-query');input.value='HISTORY-23';input.dispatchEvent(new Event('input'));})()`);
  await waitTerminal("document.getElementById('terminal-find-status').textContent==='10 of 10'");
  await waitTerminal("Array.from(CSS.highlights.get('terminal-match')||[])[0]?.toString()==='history-23'");
  await terminalEval("document.getElementById('terminal-find-prev').click()");
  await waitTerminal("document.getElementById('terminal-find-status').textContent==='9 of 10'");
  await terminalEval(`(()=>{const input=document.getElementById('terminal-find-query');input.value='history-010';input.dispatchEvent(new Event('input'));})()`);
  await waitTerminal("!document.getElementById('live-output').hidden && Array.from(CSS.highlights.get('terminal-match')||[])[0]?.toString()==='history-010'");
  const repeatHistoryMatch = "printf '%s%s\\n' 'history-' '010'";
  assert.equal((await terminalEval(`testControl('line',${JSON.stringify(repeatHistoryMatch)})`)).ok,true);
  await waitTerminal("document.getElementById('terminal-find-status').textContent==='1 of 2'");
  await terminalEval("document.getElementById('terminal-find-next').click()");
  await waitTerminal("document.getElementById('terminal-find-status').textContent==='2 of 2' && document.getElementById('live-output').hidden");
  await terminalEval("document.getElementById('terminal-find-query').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}))");
  await waitTerminal("document.getElementById('terminal-find').hidden && document.activeElement.id==='keys' && !CSS.highlights.has('terminal-match')");
  await terminalEval("document.getElementById('screen').scrollTop=0");
  await waitTerminal("!document.getElementById('live-output').hidden && document.getElementById('history-rows').textContent.includes('history-010')");
  assert.equal(await terminalEval("Array.from(document.querySelectorAll('#history-rows span')).find(span=>span.textContent.includes('history-010')).style.color"),'rgb(244, 130, 140)');
  await terminalEval("document.getElementById('screen').scrollTop=100*document.getElementById('cell-size').getBoundingClientRect().height");
  await waitTerminal("document.getElementById('history-rows').textContent.includes('history-125')");
  const anchor = await terminalEval("document.getElementById('screen').scrollTop");
  assert.equal((await terminalEval("testControl('line','for i in {1..30}; do printf \"%s\\\\n\" \"following-$i\"; done')")).ok,true);
  await waitTerminal("document.getElementById('screen-rows').textContent.includes('following-30')");
  assert.equal(await terminalEval("document.getElementById('screen').scrollTop"),anchor);
  await terminalEval("document.getElementById('live-output').click()");
  await waitTerminal("document.getElementById('live-output').hidden");
  await terminalEval("document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{key:'PageUp',shiftKey:true,bubbles:true,cancelable:true}))");
  await waitTerminal("!document.getElementById('live-output').hidden");
  await terminalEval("document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}))");
  await waitTerminal("document.getElementById('screen').scrollTop===0 && document.getElementById('history-rows').textContent.includes('history-010')");
  await terminalEval("(() => {const selection=window.getSelection();const spans=[...document.querySelectorAll('#history-rows span')];" +
    "const first=spans.find(s=>s.textContent.includes('history-010')).firstChild;" +
    "const second=spans.find(s=>s.textContent.includes('history-011')).firstChild;" +
    "selection.setBaseAndExtent(first,0,second,second.length);})()");
  await waitTerminal("!document.getElementById('attach-output').disabled");
  const projectDraft = page.locator('.ws-win.focus .ws-dock textarea');
  const projectMessages = page.locator('.ws-win.focus .ws-log .entry.me');
  const priorMessages = await projectMessages.count();
  await terminalEval("document.getElementById('attach-output').click()");
  await terminalPanel.waitFor({state:'detached'});
  const excerptChip = page.getByRole('button',{name:'Terminal excerpt · Shell 1',exact:true});
  await excerptChip.click();
  const excerptPreview = page.locator('.ws-win.focus .ws-excerpt-preview');
  assert.match(await excerptPreview.textContent(),/history-010[ \t]*\n+history-011/);
  assert.equal(await projectMessages.count(),priorMessages,'attaching terminal output does not send a message');
  await page.getByRole('button',{name:'Remove terminal excerpt from Shell 1',exact:true}).click();
  await excerptChip.waitFor({state:'detached'});
  assert.equal(await projectDraft.evaluate(el=>document.activeElement===el),true);
  await showTerminal();
  await terminalEval("document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{key:'End',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}))");
  await waitTerminal("document.getElementById('live-output').hidden");
  await writeFile(join(projectDir,'paging-fixture.py'),`import os, select, termios, tty
previous = termios.tcgetattr(0)
tty.setraw(0)
data = b''
try:
    os.write(1, b'\\x1b[?1049h')
    while data.count(b'~') < 2 and select.select([0], [], [], 4)[0]:
        data += os.read(0, 256)
finally:
    os.write(1, b'\\x1b[?1049l')
    termios.tcsetattr(0, termios.TCSANOW, previous)
print('paging-fixture:' + data.hex())
`);
  await sendKeys('/usr/bin/python3 -I paging-fixture.py');
  await waitTerminal("document.getElementById('screen').dataset.alternate==='true'");
  await terminalEval("['PageUp','PageDown'].forEach(key=>document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey:true,bubbles:true,cancelable:true})))");
  const pageBytes=Buffer.from('\x1b[5;2~\x1b[6;2~').toString('hex');
  await waitTerminal(`document.getElementById('output').textContent.includes('paging-fixture:${pageBytes}')`);
  await terminalEval("document.getElementById('view-mode').click()");
  assert.equal(await terminalEval("testControl('line','/usr/bin/vim -Nu NONE -i NONE -n editor-fixture.txt').then(r=>r.ok)"),true);
  await waitTerminal("!document.getElementById('screen').hidden && document.getElementById('screen-rows').textContent.includes('editor-fixture.txt')");
  assert.equal(await terminalEval("document.getElementById('history-space').clientHeight"),0);
  assert.deepEqual(await terminalEval("window.heliosTerminal.state().then(s=>testControl('history',{generation:s.generation,from:0,count:64}))"),
    {ok:false,error:'Forbidden'});
  const editorInput = (key, text) => terminalEval(
    "(() => { const field = document.getElementById('keys');" +
    (text === undefined
      ? "field.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:" + JSON.stringify(key) + "}));"
      : "field.value=" + JSON.stringify(text) + "; field.dispatchEvent(new InputEvent('input',{bubbles:true}));") + "})()");
  await editorInput(null,'ieditor-check');
  await waitTerminal("document.getElementById('screen-rows').textContent.includes('editor-check')");
  await editorInput('Enter');
  const clipboard = 'é'.repeat(9_000) + 'paste-end';
  await terminalEval("(() => {" +
    "const clipboard = new DataTransfer(); clipboard.setData('text/plain'," + JSON.stringify(clipboard) + ");" +
    "document.getElementById('keys').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clipboard}));" +
    "})()");
  await waitTerminal("document.getElementById('screen-rows').textContent.includes('paste-end')");
  await editorInput('Escape');
  await editorInput(null,':wq');
  await waitTerminal("document.getElementById('screen-rows').textContent.includes(':wq')");
  await editorInput('Enter');
  await waitTerminal("document.getElementById('screen').dataset.alternate === 'false'");
  assert.equal(await readFile(join(projectDir,'editor-fixture.txt'),'utf8'),'editor-check\n'+clipboard+'\n');
  await terminalEval("document.getElementById('view-mode').click()");
  await terminalEval("document.getElementById('line').value='unsent draft'");
  await terminalEval("document.getElementById('view-mode').click()");
  await terminalEval("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  await terminalEval("document.getElementById('screen').scrollTop=0");
  await waitTerminal("!document.getElementById('live-output').hidden");
  const firstTab = await selectedTerminal();
  await terminalEval("document.getElementById('tab-new').click()");
  await waitTerminal("document.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Shell 2'");
  assert.equal(await terminalEval("document.getElementById('output').textContent.includes('interrupt-fixture')"),false);
  assert.equal(await terminalEval("document.getElementById('line').value"),'');
  assert.deepEqual(await terminalEval("testControl('line','stale tab input'," + JSON.stringify(firstTab) + ")"),{ok:false,error:'Forbidden'});
  await waitTerminal("document.getElementById('status')?.textContent === 'Shell running'");
  const background = "/bin/sh -c 'trap \"\" HUP TERM; printf \"\\nbackground-pid:%s\\n\" \"$$\"; exec /bin/sleep 30' &";
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(background)}).then(result=>result.ok)`),true);
  await waitTerminal("/\\nbackground-pid:\\d+/.test(document.getElementById('output')?.textContent)");
  const backgroundPid = await terminalEval("Number(/\\nbackground-pid:(\\d+)/.exec(document.getElementById('output').textContent)[1])");
  await terminalEval("document.querySelector('[role=tab][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Home'}))");
  await waitTerminal("document.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Shell 1'");
  await waitTerminal("!document.getElementById('live-output').hidden && document.getElementById('history-rows').textContent.includes('history-010')");
  assert.equal(await terminalEval("document.getElementById('screen').scrollTop"),0);
  await terminalEval("document.getElementById('view-mode').click()");
  assert.equal(await terminalEval("document.getElementById('line').value"),'unsent draft');
  assert.equal(await terminalEval("document.getElementById('output').textContent.includes('background-pid:')"),false);
  assert.match(await terminalEval("document.getElementById('output').textContent"),/interrupt-fixture/);
  await page.reload();
  await page.waitForFunction(()=>window.Helios && !Helios.booting);
  await showTerminal();
  await waitTerminal("document.querySelectorAll('[role=tab]').length === 2");
  await waitTerminal("document.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Shell 2' || " +
    "(Array.from(document.querySelectorAll('[role=tab]')).find(tab=>tab.textContent==='Shell 2').click(),false)");
  assert.match(await terminalEval("document.getElementById('output').textContent"),new RegExp('\\nbackground-pid:'+backgroundPid));
  assert.equal(await terminalEval("document.getElementById('status').textContent"),'Shell running');
  const secondTab = await selectedTerminal();
  await terminalEval("document.getElementById('tab-close').click()");
  await waitTerminal("document.querySelectorAll('[role=tab]').length === 1");
  assert.deepEqual(await terminalEval("testControl('line','closed tab input'," + JSON.stringify(secondTab) + ")"),{ok:false,error:'Forbidden'});
  const childState = () => spawnSync('/bin/ps',['-p',String(backgroundPid),'-o','state='],{encoding:'utf8'}).stdout.trim();
  let processState = childState();
  for(let attempt=0;attempt<60&&processState&&!processState.startsWith('Z');attempt++) {
    await new Promise(resolve=>setTimeout(resolve,40));
    processState=childState();
  }
  assert.ok(!processState || processState.startsWith('Z'), 'Closing a terminal tab ends its background jobs\n' +
    spawnSync('/bin/ps',['-axo','pid,ppid,pgid,state,etime,command'],{encoding:'utf8'}).stdout.split('\n')
      .filter(line=>line.trim().startsWith(backgroundPid+' ')||line.includes('terminal/pty.py')).join('\n'));
  assert.equal(await terminalEval("testControl('line',\"printf '\\\\n%s%s\\\\n' 'surviving-' 'shell'\").then(r=>r.ok)"),true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\nsurviving-shell')");
  const leftPane = await selectedTerminal();
  await terminalEval("document.getElementById('split-right').click()");
  await waitTerminal("document.getElementById('tab-content').dataset.split==='right' && document.getElementById('secondary-pane').dataset.focused==='true'");
  assert.match(await terminalEval("document.getElementById('output').textContent"),/surviving-shell/);
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && !document.getElementById('line-secondary').disabled");
  const rightPane = await selectedTerminal();
  assert.notEqual(rightPane.tab,leftPane.tab);
  await waitTerminal("window.heliosTerminal.state().then(s=>Math.abs(s.split.panes[0].screen.columns-s.split.panes[1].screen.columns)<4)");
  const equalWidths = await terminalEval("window.heliosTerminal.state().then(s=>s.split.panes.map(p=>p.screen.columns))");
  await terminalEval("document.getElementById('split-divider').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))");
  await waitTerminal("window.heliosTerminal.state().then(s=>s.split.panes[0].screen.columns>" + equalWidths[0] +
    "&&s.split.panes[1].screen.columns<" + equalWidths[1] + ")");
  assert.equal(await terminalEval("document.getElementById('split-divider').getAttribute('aria-valuenow')"),'55');
  const submitPane = (suffix,command) => terminalEval("(() => {" +
    "document.getElementById('line'+" + JSON.stringify(suffix) + ").value=" + JSON.stringify(command) + ";" +
    "document.getElementById('command'+" + JSON.stringify(suffix) + ").requestSubmit();})()");
  await submitPane('-secondary',"printf '\\n%s%s\\n' 'split-' 'right'");
  await waitTerminal("document.getElementById('output-secondary').textContent.includes('\\nsplit-right')");
  assert.deepEqual(await terminalEval("testControl('line','inactive pane input'," + JSON.stringify(leftPane) + ")"),{ok:false,error:'Forbidden'});
  await terminalEval("document.querySelector('#primary-pane .pane-title').click()");
  await waitTerminal("document.activeElement.id==='line'");
  await submitPane('',"/bin/sleep 0.25; printf '\\n%s%s\\n' 'split-' 'left'");
  await terminalEval("document.querySelector('#secondary-pane .pane-title').click()");
  await waitTerminal("document.activeElement.id==='keys-secondary'");
  await waitTerminal("document.getElementById('output').textContent.includes('\\nsplit-left')");
  assert.equal(await terminalEval("document.getElementById('output-secondary').textContent.includes('\\nsplit-left')"),false);
  assert.equal(await terminalEval("document.getElementById('output').textContent.includes('\\nsplit-right')"),false);
  const rightWidths = await terminalEval("window.heliosTerminal.state().then(s=>s.split.panes.map(p=>p.screen.columns))");
  await terminalEval("document.getElementById('split-down').click()");
  await waitTerminal("window.heliosTerminal.state().then(s=>s.split?.direction==='down'&&s.split.panes.every((p,i)=>p.screen.columns>" + JSON.stringify(rightWidths) + "[i]))");
  assert.equal(await terminalEval("document.getElementById('split-divider').getAttribute('aria-orientation')"),'horizontal');
  assert.equal(await terminalEval("document.getElementById('secondary-pane').getBoundingClientRect().top>=document.getElementById('primary-pane').getBoundingClientRect().bottom"),true);
  await page.reload();
  await page.waitForFunction(()=>window.Helios && !Helios.booting);
  await showTerminal();
  await waitTerminal("document.getElementById('tab-content').dataset.split==='down' && document.getElementById('output-secondary').textContent.includes('\\nsplit-right')");
  await terminalEval("document.querySelector('#primary-pane .pane-title').click()");
  await waitTerminal("document.activeElement.id==='line'");
  const restoredRight = {tab:rightPane.tab,handle:(await selectedTerminal()).handle};
  await terminalEval("document.getElementById('unsplit').click()");
  await waitTerminal("document.getElementById('secondary-pane').hidden");
  assert.deepEqual(await terminalEval("testControl('resize',{columns:40,rows:5}," + JSON.stringify(restoredRight) + ")"),{ok:false,error:'Forbidden'});
  assert.equal(await terminalEval("window.heliosTerminal.state().then(s=>s.tabs.find(t=>t.id===" + JSON.stringify(rightPane.tab) + ").status)"),'Shell running');
  assert.equal((await terminalEval("testControl('tab-select'," + JSON.stringify(rightPane.tab) + ")")).ok,true);
  assert.equal((await terminalEval("testControl('tab-close')")).ok,true);
  await waitTerminal("document.querySelectorAll('[role=tab]').length===1");
  await terminalEval("document.getElementById('stop').click()");
  await waitTerminal("document.getElementById('status')?.textContent === 'Shell stopped'");
  for(let total=2;total<=4;total++) {
    assert.equal((await terminalEval("testControl('tab-new')")).ok,true);
    await waitTerminal("document.querySelectorAll('[role=tab]').length === " + total);
  }
  assert.equal(await terminalEval("document.getElementById('tab-new').disabled"),true);
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  const beforeCycle=await terminalEval("window.heliosTerminal.state().then(s=>s.tab)");
  const nextCycle=await terminalEval("window.heliosTerminal.state().then(s=>s.tabs[(s.tabs.findIndex(t=>t.id===s.tab)+1)%s.tabs.length].id)");
  await pressTerminalShortcut(true,']','meta+shift');
  await waitTerminal(`window.heliosTerminal.state().then(s=>s.tab===${JSON.stringify(nextCycle)})`);
  await pressTerminalShortcut(true,'[','meta+shift');
  await waitTerminal(`window.heliosTerminal.state().then(s=>s.tab===${JSON.stringify(beforeCycle)})`);
  assert.equal((await terminalEval("testControl('tab-new')")).ok,false);
  assert.match((await terminalEval("testControl('action-run',"+JSON.stringify(actionInfo.id)+")")).error,/Close a terminal tab/);
  assert.equal((await terminalEval("testControl('stop')")).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell stopped'");
  const pendingStart = await terminalEval("window.heliosTerminal.state().then(({tab,handle})=>Promise.all([" +
    "window.heliosTerminal.control('start',null,tab,handle)," +
    "window.heliosTerminal.control('tab-close',null,tab,handle)]))");
  assert.deepEqual(pendingStart,[{ok:false,error:'Forbidden'},{ok:true}]);
  await waitTerminal("document.querySelectorAll('[role=tab]').length === 3");
  for(let total=2;total>=1;total--) {
    assert.equal((await terminalEval("testControl('tab-close')")).ok,true);
    await waitTerminal("document.querySelectorAll('[role=tab]').length === " + total);
  }
  assert.deepEqual(await terminalEval("window.heliosTerminal.state().then(s=>testControl('attach',{generation:s.generation+1,text:'stale excerpt'}))"),
    {ok:false,error:'Forbidden'});
  assert.equal((await terminalEval("window.heliosTerminal.state().then(s=>testControl('attach',{generation:s.generation,text:'é'.repeat(10_000)}))")).ok,false);
  await page.evaluate(()=> {
    const field=document.querySelector('.ws-win.focus .ws-dock textarea');
    field.value='Explain this output';
    field.dispatchEvent(new Event('input'));
  });
  await terminalEval("(() => {const node=document.getElementById('output').firstChild;" +
    "const start=node.textContent.indexOf('\\nlocation:')+1;const end=node.textContent.indexOf('\\n',start);" +
    "window.getSelection().setBaseAndExtent(node,start,node,end);})()");
  await waitTerminal("!document.getElementById('attach-output').disabled");
  await terminalEval("document.getElementById('attach-output').click()");
  await terminalPanel.waitFor({state:'detached'});
  await excerptChip.waitFor();
  assert.equal(await projectDraft.inputValue(),'Explain this output');
  assert.equal(await projectDraft.evaluate(el=>document.activeElement===el),true);
  assert.deepEqual(await terminalEval("window.heliosTerminal.state().then(s=>testControl('attach',{generation:s.generation,text:'closed panel'}))"),
    {ok:false,error:'Forbidden'});
  await page.evaluate(id=>{
    const call=Helios.call;
    Helios.call=(method,path,body)=>{
      if(method==='POST'&&path==='/api/harness/sessions/'+id+'/messages'){
        window.__testTerminalPrompt=body;
        Helios.call=call;
        return new Promise((_resolve,reject)=>{window.__rejectTerminalPrompt=reject;});
      }
      return call(method,path,body);
    };
  },projectId);
  await page.locator('.ws-win.focus .ws-dock').getByRole('button',{name:'Send',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.__testTerminalPrompt),
    {text:'Explain this output\n\nTerminal excerpt from Shell 1\n> location:'+projectDir.trimEnd()});
  await excerptChip.waitFor({state:'detached'});
  await projectDraft.fill('A follow-up I was typing');
  await page.evaluate(()=>window.__rejectTerminalPrompt(Error('Fixture send failed')));
  await excerptChip.waitFor();
  assert.equal(await projectDraft.inputValue(),'Explain this output\n\nA follow-up I was typing');

  // Exercise the actual renderer -> custom protocol -> owner-only socket write path.
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await page.locator('.pp-dossier', { hasText: 'Desktop Avery' }).waitFor();
  await page.locator('.pp-dossier [data-pp="goal"]').click();
  await page.locator('dialog.dlg select[name="cad"]').selectOption('14');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/people/desktop-avery') && r.request().method() === 'PATCH');
  await page.locator('dialog.dlg button[type="submit"]').click();
  const response = await saved;
  assert.equal(response.status(), 200, `real Electron cadence save: ${await response.text()}`);
  assert.match(await readFile(personPath, 'utf8'), /cadence: 14/);
  await page.locator('.pp-dossier', { hasText: 'Every 2 weeks' }).waitFor();
  const brought = page.waitForResponse(r => r.url().endsWith('/api/people/desktop-avery') && r.request().method() === 'PATCH');
  await page.locator('.pp-dossier .check', { hasText: 'Ask about the fixture' }).click();
  assert.equal((await brought).status(), 200);
  assert.match(await readFile(personPath, 'utf8'), /Ask about the fixture[\s\S]*true/);
  console.log('desktop local writes ok');

  // Approvals on the socket: the renderer can't approve (even forging the marker); main approves only after its native dialog.
  const started = await page.evaluate(async () => (await fetch('/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'scout', task: 'check the hosts file' }) })).status);
  assert.equal(started, 201);
  const pending = async () => page.evaluate(async () => (await (await fetch('/api/approvals')).json()));
  let asks = [];
  for (let i = 0; i < 100 && !asks.length; i++) { asks = await pending(); if (!asks.length) await new Promise(r => setTimeout(r, 100)); }
  assert.equal(asks.length, 1);
  const forged = await page.evaluate(async id => (await fetch(`/api/approvals/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: JSON.stringify({ decision: 'approve' }) })).status, asks[0].id);
  for(const action of ['review','reviewers','reply','creation','merge']){
    const forgedReview = await page.evaluate(async action => {
      const response = await fetch('/api/harness/sessions/chat-11111111-1111-4111-8111-111111111111/pull/submit-'+action, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: '{}',
      });
      return response.status;
    },action);
    assert.equal(forgedReview,403,'GitHub '+action+' submission needs native confirmation');
  }
  fixtureGit('remote', 'add', 'origin', 'https://github.com/fixture/sample.git');
  const reviewInput = {link:'https://github.com/fixture/sample/pull/42',revision:'a'.repeat(40)+'.'+'b'.repeat(40),
    event:'COMMENT',body:'Fixture review',notes:[]};
  await app.evaluate(() => { globalThis.__heliosReviewDialog = 1; });
  const nativeReview = () => page.evaluate(({id,input})=>window.heliosDesktop.submitReview(id,input), {id:projectId,input:reviewInput});
  assert.deepEqual(await nativeReview(), {ok:false,cancelled:true});
  await app.evaluate(() => { globalThis.__heliosReviewDialog = 0; });
  assert.deepEqual(await nativeReview(), {ok:false,error:'GitHub pull request review is unavailable'},
    'the native confirmation reaches the submission handler with the connector disabled in the fixture');
  assert.equal(forged, 403, 'the proxy strips x-helios-* from the renderer');
  await app.evaluate(() => { globalThis.__heliosApproveDialog = 1; });
  await page.evaluate(() => Helios.navigate('command', 'jobs'));
  await page.locator('[data-act="approve-live"]').waitFor();
  await page.evaluate(() => Helios.reviewSpokenApproval());
  assert.equal((await pending()).length, 1, 'spoken approval still needs the native confirmation');
  assert.deepEqual(await page.evaluate(id => window.heliosDesktop.approve(id, 'approve'), asks[0].id), { ok: false, cancelled: true });
  assert.equal((await pending()).length, 1, 'Cancel in the dialog approves nothing');
  await app.evaluate(() => { globalThis.__heliosApproveDialog = 0; });
  assert.deepEqual(await page.evaluate(id => window.heliosDesktop.approve(id, 'approve'), asks[0].id), { ok: true });
  for (let i = 0; i < 100 && !(await page.evaluate(async () => (await (await fetch('/api/jobs')).json()).some(j => j.st === 'done'))); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(await page.evaluate(async () => (await (await fetch('/api/jobs')).json()).some(j => j.st === 'done')), 'the approved job finishes');
  // Synthetic empty recordings exercise the real renderer and owner socket without accessing a microphone or speech service.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    window.AudioContext = class {
      async resume() {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createAnalyser() { return { fftSize: 512, getFloatTimeDomainData() {} }; }
    };
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      mimeType = 'audio/webm';
      state = 'inactive';
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.onstop?.(); }
    };
  });
  for (const inline of [false, true]) {
    await page.evaluate(context => context
      ? Helios.panel.ask('', { title: 'Calendar', context: 'Fixture context', section: 'calendar' })
      : Helios.panel.tabs.open('Raw voice fixture'), inline);
    const received = page.waitForResponse(r => r.url().includes('/api/voice/turn?'));
    await page.evaluate(async () => { await Helios.voice.start(); Helios.voice.finish(); });
    const response = await received;
    assert.match(response.request().headers()['content-type'], inline ? /^multipart\/form-data;.*boundary=/ : /^audio\/webm$/);
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => Helios.voice.state === 'standing-by');
  }
  // Add phone: the renderer can't mint a pairing link; main does after its native dialog (no tailnet here, so it says so).
  assert.equal(await page.evaluate(async () => (await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: '{}' })).status), 403);
  await app.evaluate(() => { globalThis.__heliosPairDialog = 1; });
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.pair()), { ok: false, cancelled: true });
  await app.evaluate(() => { globalThis.__heliosPairDialog = 0; });
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.pair()), { ok: false, error: 'Phone access needs Tailscale set up first' });
  // Health import token: the same rule. The renderer's forged approver header is stripped; main mints after its dialog.
  assert.equal(await page.evaluate(async () => (await fetch('/api/ingest-tokens', { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: '{"scope":"health"}' })).status), 403);
  await app.evaluate(() => { globalThis.__heliosTokenDialog = 1; });
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.ingestToken()), { ok: false, cancelled: true });
  await app.evaluate(() => { globalThis.__heliosTokenDialog = 0; });
  const minted = await page.evaluate(() => window.heliosDesktop.ingestToken());
  assert.equal(minted.ok, true); assert.equal(minted.scope, 'health'); assert.match(minted.token, /^[A-Za-z0-9_-]{20,}$/);
  // Removing a passkey: the renderer's forged header is stripped; main checks the id and that the passkey exists before its dialog.
  assert.equal(await page.evaluate(async () => (await fetch('/api/passkeys/' + 'a'.repeat(32), { method: 'DELETE', headers: { 'x-helios-approver': 'desktop' } })).status), 403);
  await assert.rejects(page.evaluate(() => window.heliosDesktop.removePasskey('../x')), /Invalid passkey/);
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.removePasskey('a'.repeat(32))), { ok: false, error: 'That passkey is already removed.' });
  console.log('desktop approvals ok');

  // A renderer-chosen Origin is not provenance. Browser-started requests have no initiating frame.
  assert.equal(await app.evaluate(() => process.versions.electron), '45.0.0');
  for (const claimed of [undefined, 'null', 'file://', 'https://foreign.invalid', origin]) {
    const status = await app.evaluate(async ({ net }, claimed) => {
      const headers = { 'content-type': 'application/json' };
      if (claimed !== undefined) headers.origin = claimed;
      try {
        const r = await net.fetch('helios://app/api/people/desktop-avery', {
          method: 'PATCH', headers, body: JSON.stringify({ cadence: 60 }),
        });
        return r.status;
      } catch (e) {
        if (String(e).includes('ERR_BLOCKED_BY_CLIENT')) return 'blocked';
        throw e;
      }
    }, claimed);
    assert.equal(status, 'blocked', `unbound request with claimed Origin ${claimed}`);
  }

  // Opaque sandboxed children have no app authority, even when about:blank inherits a request factory.
  const attached = page.waitForEvent('frameattached');
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'write-probe'; frame.sandbox = 'allow-scripts'; document.body.append(frame); });
  const child = await attached;
  assert.equal(await child.evaluate(() => window === window.top), false);
  assert.notEqual(await child.evaluate(geoState, 'geolocation'), 'granted', 'subframes never get location');
  assert.equal(await child.evaluate(async () => {
    try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json', origin: 'helios://app' }, body: '{"cadence":60}' })).status; }
    catch { return 'blocked'; }
  }), 'blocked');
  await page.locator('#write-probe').evaluate(el => el.remove());

  // The real source reader uses allow-same-origin without scripts. Its presence cannot block app writes.
  await page.waitForFunction(()=>Helios.chat?.readSource&&!Helios.booting);
  const readerPath = '/kiwix/content/test/Reader';
  await page.evaluate(path => Helios.chat.readSource(path,'Library reader fixture'),readerPath);
  const readerDialog = page.getByRole('dialog',{name:'Library source'});
  const readerFrame = page.locator('.chat-source-reader iframe');
  await readerFrame.contentFrame().getByRole('heading',{name:'Library reader fixture'}).waitFor();
  const reader = page.frames().find(frame=>frame.url()===origin+readerPath);
  assert.ok(reader);
  assert.equal(await readerFrame.getAttribute('sandbox'),'allow-same-origin');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people/desktop-avery', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":14}',
  })).status), 200, 'parent remains writable while source reader exists');
  assert.equal(await reader.evaluate(async () => {
    try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":60}' })).status; }
    catch { return 'blocked'; }
  }), 'blocked', 'read-only sandboxed source frame cannot write');
  await readerFrame.contentFrame().getByRole('link',{name:'Next article'}).click();
  await readerFrame.contentFrame().getByRole('heading',{name:'Next library article'}).waitFor();
  const foreignBeforeChild = foreignHits;
  await readerFrame.evaluate((el, url) => { el.src = url; }, foreignURL);
  await page.waitForTimeout(300);
  assert.notEqual(reader.url(),foreignURL,'foreign child navigation is blocked');
  assert.equal(foreignHits, foreignBeforeChild, 'foreign child navigation never reaches the foreign server');
  await readerFrame.evaluate(el=>{el.src='/api/people';});
  await page.waitForTimeout(300);
  assert.notEqual(reader.url(),origin+'/api/people','a source frame cannot navigate to the app API');
  await readerDialog.getByRole('button',{name:'Close'}).click();
  const mainURL = page.url();
  await page.evaluate(path => { location.href = path; },readerPath);
  await page.waitForTimeout(300);
  assert.equal(page.url(),mainURL,'the main frame cannot navigate to an article');

  // Untrusted top-level documents (opaque data, file, and foreign HTTP) also cannot write.
  const foreignFile = join(work, 'foreign.html');
  await writeFile(foreignFile, '<!doctype html><title>Foreign fixture</title>');
  for (const url of ['data:text/html,<title>Opaque fixture</title>', pathToFileURL(foreignFile).href, foreignURL]) {
    const result = await app.evaluate(async ({ BrowserWindow }, url) => {
      const probe = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      try {
        await probe.loadURL(url);
        return await probe.webContents.executeJavaScript(`(async () => {
          const geo = await new Promise(ok => navigator.geolocation.getCurrentPosition(() => ok('granted'), e => ok(e.code === 1 ? 'denied' : 'error ' + e.code), { timeout: 5000 }));
          if (geo !== 'denied') return 'geolocation ' + geo;
          try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json', origin: 'helios://app' }, body: '{"cadence":60}' })).status; }
          catch { return 'blocked'; }
        })()`);
      } finally { probe.destroy(); }
    }, url);
    assert.equal(result, 'blocked', `foreign document ${url}`);
  }
  assert.match(await readFile(personPath, 'utf8'), /cadence: 14/, 'rejected writes leave the vault unchanged');

  // Local editing never mints a privileged approval, even with forged reserved headers.
  for (const url of ['/api/mail/mail-' + 'a'.repeat(64) + '/send', '/api/proposals/fixture/approve']) {
    assert.equal(await page.evaluate(async url => (await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approval': 'forged', 'x-helios-session': 'forged' }, body: '{}',
    })).status, url), 403);
  }
  console.log('desktop write provenance security ok (Electron 45.0.0)');

  // Same-origin reload (11-source.js does this on 401) must still work.
  await page.evaluate(() => { window.__marker = 1; });
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => location.reload())]);
  assert.equal(await page.evaluate(() => window.__marker), undefined, 'reload must clear the marker');
  assert.equal(at(page.url()), origin);

  // location.href to a foreign origin is blocked; window.open(http/https) is handed to the (stubbed) default browser.
  await page.evaluate(() => { window.location.href = 'https://example.com/nav'; });
  await page.waitForTimeout(500);
  assert.equal(at(page.url()), origin, 'location.href to example.com must leave the window on the brain origin');
  await page.evaluate(() => window.open('https://example.com/open'));
  await page.evaluate(() => window.open('file:///etc/hosts'));
  await page.waitForTimeout(500);
  assert.equal(at(page.url()), origin);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  const opened = await app.evaluate(() => globalThis.__heliosExternal);
  assert(opened.includes('https://example.com/open'), 'window.open http(s) goes to the default browser: ' + opened);
  assert(!opened.some(u => u.startsWith('file:')), 'file: never opened');

  // Security prefs + native traffic lights.
  const prefs = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  assert.equal(prefs.contextIsolation, true); assert.equal(prefs.nodeIntegration, false); assert.equal(prefs.sandbox, true);
  // macOS shrinks a new window to fit a smaller display, such as a CI Mac's. A side with room keeps its full size.
  const { size, room, screenSize } = await app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows()[0], { workArea, bounds } = screen.getDisplayMatching(window.getBounds());
    return { size: window.getSize(), room: [workArea.width, workArea.height], screenSize: [bounds.width, bounds.height] };
  });
  [1440, 900].forEach((full, i) => assert(room[i] >= full ? size[i] === full : size[i] >= room[i] * 0.9 && size[i] <= screenSize[i],
    `window ${size.join('×')}, work area ${room.join('×')}, screen ${screenSize.join('×')}`));
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.lights')).visibility), 'hidden');
  // The native menu restarts a real brain and reloads the same page after reconnection.
  const beforeRestart = await page.evaluate(async () => (await (await fetch('/api/health')).json()).brainStartedAt);
  const previousURL = page.url();
  await page.evaluate(() => { window.__beforeNativeRestart = true; });
  await app.evaluate(async ({ Menu, dialog }) => {
    dialog.showErrorBox = (title, message) => { globalThis.__restartError = { title, message }; };
    const item = Menu.getApplicationMenu().getMenuItemById('restart-brain');
    await item.click(item);
  });
  await page.waitForFunction(() => !window.__beforeNativeRestart, undefined, { timeout: 60000 }).catch(async error => {
    console.error('Native restart state:', await app.evaluate(({ Menu, BrowserWindow }) => ({ error: globalThis.__restartError, label: Menu.getApplicationMenu().getMenuItemById('restart-brain').label, windows: BrowserWindow.getAllWindows().map(w => ({ id: w.id, url: w.webContents.getURL(), destroyed: w.isDestroyed() })) })));
    throw error;
  });
  await page.waitForFunction(() => window.Helios?.current?.section && !Helios.booting);
  assert.equal(page.url(), previousURL);
  assert.notEqual(await page.evaluate(async () => (await (await fetch('/api/health')).json()).brainStartedAt), beforeRestart);
  replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim());
  assert(Number.isInteger(replacement) && replacement > 1 && replacement !== brain.pid);
  assert.equal(brain.exitCode, 0);
  console.log('desktop ok, including native brain restart and reconnection');

  const linkedFolder = join(work,'linked checkout');
  fixtureGit('worktree','add','--detach',linkedFolder);
  const linkedDir = await realpath(linkedFolder);
  const { id:linkedId } = await createProject(linkedDir);
  const openTerminalFor = async (window,id) => {
    const result = await window.evaluate(id=>window.heliosDesktop.projectTerminal(id,{x:20,y:40,width:640,height:420}),id);
    assert.equal(result.ok,true,result.error);
  };
  await page.evaluate(() => Helios.navigate('chats','start'));
  await page.locator('#main-scroll .ws-root').waitFor();
  await page.evaluate(id => Helios.workspace.open({kind:'project',id},'tab'),projectId);
  const restartComposer = page.locator('.ws-win.focus .ws-dock');
  await restartComposer.locator('textarea').fill('Check this after restarting Helios');
  await restartComposer.locator('textarea').evaluate(async node => {
    const canvas = document.createElement('canvas');
    const png = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([png],'restart.png',{type:'image/png'}));
    node.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  const restartImage = restartComposer.getByRole('img',{name:'Attached image'});
  await restartImage.waitFor();
  const imageBeforeRestart = await restartImage.getAttribute('src');
  await openTerminalFor(page,projectId);
  await waitTerminal("!document.getElementById('keep-history').disabled");
  assert.equal(await terminalEval("document.getElementById('keep-history').getAttribute('aria-pressed')"),'false');
  await terminalEval("document.getElementById('keep-history').click()");
  await waitTerminal("document.getElementById('keep-history').getAttribute('aria-pressed')==='true'");
  assert.equal((await terminalEval("testControl('start')")).ok,true);
  const histCommand = "printf '\\033[31m%s%s\\033[0m\\n' 'restored-' 'output'; printf '\\033[?1049h%s%s\\033[?1049l' 'alternate-' 'only'";
  assert.equal((await terminalEval(`testControl('line',${JSON.stringify(histCommand)})`)).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('alternate-only')");
  const tabBeforeRename = await selectedTerminal();
  const shellBeforeRename = await terminalEval('window.heliosTerminal.state().then(s=>s.generation)');
  assert.equal((await terminalEval("testControl('tab-rename','  ')")).ok,false);
  assert.equal((await terminalEval("testControl('tab-rename','a\\u001bb')")).ok,false);
  await terminalEval("document.getElementById('tab-rename').click()");
  await waitTerminal("document.getElementById('tab-name-dialog').open && document.activeElement.id==='tab-name'");
  await terminalEval("(()=>{const name=document.getElementById('tab-name');name.value=' Dev server ';name.form.requestSubmit();})()");
  await waitTerminal("!document.getElementById('tab-name-dialog').open && document.querySelector('[role=tab][aria-selected=true]').textContent==='Dev server'");
  assert.deepEqual(await selectedTerminal(),tabBeforeRename,'renaming keeps the running tab and handle');
  assert.equal(await terminalEval('window.heliosTerminal.state().then(s=>s.generation)'),shellBeforeRename);
  assert.equal(await terminalEval("document.getElementById('status').textContent"),'Shell running');
  await terminalEval(`(()=>{const tab=document.querySelector('[role=tab][aria-selected=true]');tab.focus();tab.dispatchEvent(new KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}));})()`);
  await waitTerminal("document.getElementById('tab-name-dialog').open && document.getElementById('tab-name').value==='Dev server'");
  await terminalEval("document.getElementById('tab-name-cancel').click()");
  await waitTerminal("!document.getElementById('tab-name-dialog').open && document.activeElement.matches('[role=tab][aria-selected=true]')");
  assert.equal((await terminalEval("testControl('tab-new')")).ok,true);
  await waitTerminal("document.querySelectorAll('[role=tab]').length===2");
  assert.equal((await terminalEval("testControl('tab-select',document.querySelector('[role=tab]').dataset.id)")).ok,true);
  assert.equal((await terminalEval("testControl('split','right')")).ok,true);
  await waitTerminal("document.getElementById('tab-content').dataset.split==='right'");
  const resizeDivider = key => terminalEval(`document.getElementById('split-divider').dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}))`);
  await resizeDivider('End');
  await waitTerminal("window.heliosTerminal.state().then(s=>s.splitRatios?.right===75)");
  assert.equal((await terminalEval("testControl('split-ratio',{direction:'right',ratio:100})")).ok,false);
  assert.equal((await terminalEval("testControl('split','down')")).ok,true);
  await waitTerminal("document.getElementById('tab-content').dataset.split==='down'");
  await resizeDivider('Home');
  await waitTerminal("window.heliosTerminal.state().then(s=>s.splitRatios?.down===25)");
  assert.equal((await terminalEval("testControl('tab-select',document.querySelector('[role=tab]').dataset.id)")).ok,true);
  const terminalNames = () => terminalEval("Array.from(document.querySelectorAll('#tabs [role=tab]'),tab=>tab.textContent)");
  const tabOrder = await terminalNames();
  const peerName = tabOrder[1];
  assert.equal(tabOrder[0],'Dev server');
  const moveActiveRight = () => terminalEval(`(()=>{
    const tab=document.querySelector('#tabs [aria-selected=true]');
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',altKey:true,shiftKey:true,bubbles:true,cancelable:true}));
  })()`);
  await moveActiveRight();
  await waitTerminal("document.querySelector('#tabs [role=tab]:last-child')?.textContent==='Dev server'");
  assert.deepEqual(await terminalNames(),[peerName,'Dev server']);
  assert.equal(await terminalEval("document.activeElement.matches('#tabs [aria-selected=true]')"),true);
  assert.deepEqual(await selectedTerminal(),tabBeforeRename,'reordering keeps the active shell and handle');
  assert.equal(await terminalEval('window.heliosTerminal.state().then(s=>s.generation)'),shellBeforeRename);
  assert.equal((await terminalEval("testControl('tab-move',{id:'missing',target:document.querySelector('#tabs [role=tab]').dataset.id,side:'after'})")).ok,false);
  assert.equal(await terminalEval(`(()=>{
    const [source,target]=document.querySelectorAll('#tabs [role=tab]');
    const dataTransfer=new DataTransfer(),rect=target.getBoundingClientRect();
    source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer}));
    const options={bubbles:true,cancelable:true,dataTransfer,clientX:Math.floor(rect.right)-3};
    target.dispatchEvent(new DragEvent('dragover',options));
    const marker=target.dataset.tabDrop;
    target.dispatchEvent(new DragEvent('drop',options));
    source.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer}));
    return marker;
  })()`),'after');
  await waitTerminal("document.querySelector('#tabs [role=tab]:first-child')?.textContent==='Dev server'");
  assert.deepEqual(await selectedTerminal(),tabBeforeRename,'dragging an inactive shell does not select it');
  await moveActiveRight();
  await waitTerminal("document.querySelector('#tabs [role=tab]:last-child')?.textContent==='Dev server'");
  await app.close();
  app = await startDesktop();
  const reopened = await app.firstWindow();
  await reopened.waitForURL(u => at(u) === origin, {waitUntil:'domcontentloaded'});
  await reopened.waitForFunction(() => window.Helios?.current?.section && !Helios.booting);
  await reopened.evaluate(() => Helios.navigate('chats','start'));
  await reopened.locator('#main-scroll .ws-root').waitFor();
  await reopened.evaluate(id => Helios.workspace.open({kind:'project',id},'tab'),projectId);
  const recoveredComposer = reopened.locator('.ws-win.focus .ws-dock');
  assert.equal(await recoveredComposer.locator('textarea').inputValue(),'Check this after restarting Helios');
  const recoveredImage = recoveredComposer.getByRole('img',{name:'Attached image'});
  await recoveredImage.waitFor();
  assert.equal(await recoveredImage.getAttribute('src'),imageBeforeRestart);
  await recoveredComposer.getByRole('button',{name:'Remove attached image'}).click();
  await recoveredComposer.locator('textarea').fill('');
  for (const [id,dir,expected] of [[linkedId,linkedDir,''],[projectId,projectDir,previewURL]]) {
    await reopened.evaluate(id => Helios.workspace.open({kind:'project',id},'focus'),id);
    const focused = reopened.locator('.ws-win.focus');
    await focused.locator('.ws-folder', {hasText:dir.split('/').at(-1)}).waitFor();
    await focused.getByRole('button',{name:'Preview',exact:true}).click();
    assert.equal(await focused.getByRole('textbox',{name:'Preview address'}).inputValue(),expected);
    await focused.getByRole('button',{name:'Close preview'}).click();
  }
  await openTerminalFor(reopened,projectId);
  await waitTerminal("document.getElementById('output').textContent.includes('restored-output') && document.querySelectorAll('[role=tab]').length===2");
  await waitTerminal("document.querySelector('[role=tab][aria-selected=true]').textContent==='Dev server'");
  assert.deepEqual(await terminalNames(),[peerName,'Dev server'],'kept history restores tab order');
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  assert.equal(await terminalEval("document.getElementById('tab-content').dataset.split"),'down');
  assert.equal(await terminalEval("document.getElementById('split-divider').getAttribute('aria-valuenow')"),'25');
  await terminalEval("document.getElementById('split-right').click()");
  await waitTerminal("document.getElementById('tab-content').dataset.split==='right' && document.getElementById('split-divider').getAttribute('aria-valuenow')==='75'");
  await terminalEval("document.getElementById('unsplit').click()");
  await waitTerminal("document.getElementById('secondary-pane').hidden");
  assert.equal(await terminalEval("document.getElementById('output').textContent.includes('alternate-only')"),false);
  const hasSavedColor = "window.heliosTerminal.state().then(s=>testControl('history',{generation:s.generation,from:Math.max(0,s.screen.history.next-64),count:64})).then(r=>r.page.rows.flat().some(([text,style])=>text.includes('restored-output')&&style.fg===1))";
  assert.equal(await terminalEval(hasSavedColor),true,'saved scrollback retains ANSI color');
  await terminalEval("document.getElementById('keep-history').click()");
  await waitTerminal("document.getElementById('keep-history').getAttribute('aria-pressed')==='false'");
  await assert.rejects(readFile(join(userData,'terminal-history',projectId+'.json')), {code:'ENOENT'});
  console.log('desktop scrollback survives relaunch with styles and can be removed');

  await openTerminalFor(reopened,linkedId);
  await waitTerminal(`document.getElementById('path').textContent===${JSON.stringify(linkedDir)}`);
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  assert.doesNotMatch(await terminalEval("document.getElementById('output').textContent"),/restored-output|action-fixture:/,'a linked chat starts clean and does not run a saved action');
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  await actionButton('Run Run fixture');
  await waitTerminal("document.getElementById('status').textContent==='Shell exited (7)'");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'action-fixture:'+linkedDir+'\n');
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  await actionButton('Remove Run fixture');
  await waitTerminal("document.getElementById('actions-list').textContent==='No saved actions'");
  const importCommand = "printf '%s\\n' 'first imported line'\nprintf '%s:%s\\n' 'last imported line' \"$PWD\"";
  await writeFile(join(linkedDir,'t3.json'),JSON.stringify({scripts:[
    {name:'Imported fixture',command:importCommand,icon:'play',runOnWorktreeCreate:true},
    {name:'Other fixture',command:'print -r -- stoppable-running; read fixture_input',stopOnSettle:true},
    {name:'Invalid fixture',command:'\u001b bad'},
  ]}));
  await terminalEval("document.getElementById('action-import-open').click()");
  await waitTerminal("!document.getElementById('action-import').hidden && document.querySelectorAll('#action-import-candidates input').length===2");
  assert.equal(await terminalEval("document.querySelector('#action-import-candidates code').textContent"),importCommand);
  assert.equal(await terminalEval("document.getElementById('action-import-confirm').disabled"),true);
  await terminalEval("document.querySelector('#action-import-candidates input').click()");
  await terminalEval("document.getElementById('action-import-confirm').click()");
  await waitTerminal("document.getElementById('action-import').hidden && document.querySelector('#actions-list strong')?.textContent==='Imported fixture'");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'action-fixture:'+linkedDir+'\n','import leaves the terminal output alone');
  await actionButton('Run Imported fixture');
  await waitTerminal(`document.getElementById('status').textContent==='Shell exited' && document.getElementById('output').textContent.includes(${JSON.stringify('last imported line:'+linkedDir)})`);
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'first imported line\nlast imported line:'+linkedDir+'\n');
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Imported fixture'");
  await terminalEval("document.getElementById('action-import-open').click()");
  await waitTerminal("!document.getElementById('action-import').hidden && document.querySelector('#action-import-candidates strong')?.textContent==='Other fixture'");
  assert.equal(await terminalEval("document.querySelectorAll('#action-import-candidates input').length"),1);
  assert.match(await terminalEval("document.querySelector('#action-import-candidates label').textContent"),/Stops when chat settles/);
  await terminalEval("document.querySelector('#action-import-candidates input').click()");
  await terminalEval("document.getElementById('action-import-confirm').click()");
  await waitTerminal("document.getElementById('action-import').hidden && document.getElementById('actions-list').textContent.includes('Other fixture')");
  await actionButton('Edit Other fixture');
  assert.equal(await terminalEval("document.getElementById('action-editor').elements.stopOnSettle.checked"),true);
  await terminalEval("document.getElementById('actions-close').click()");
  console.log('desktop project actions persist across relaunch and run in the active linked checkout');

  // Settlement reaches the native terminal through the shared session list.
  const {id:settlementId}=await reopened.evaluate(cwd=>Helios.call('POST','/api/harness/sessions',{cwd,backend:'Local coder',mode:'plan'}),projectDir);
  await openTerminalFor(reopened,settlementId);
  const shellControl=(action,value=null)=>terminalEval(`testControl(${JSON.stringify(action)},${JSON.stringify(value)})`);
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  const busyTab=(await selectedTerminal()).tab;
  assert.equal((await shellControl('line','print -r -- fixture-ready; read fixture_input; print -r -- "received:$fixture_input"')).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\nfixture-ready\\n')");
  assert.equal((await shellControl('tab-new')).ok,true);
  await waitTerminal("document.querySelectorAll('[role=tab]').length===2 && document.getElementById('status').textContent==='Shell running'");
  const draftTab=(await selectedTerminal()).tab;
  assert.equal((await shellControl('keys','print -r -- unsent-fixture')).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('unsent-fixture')");
  assert.equal((await shellControl('tab-new')).ok,true);
  await waitTerminal("document.querySelectorAll('[role=tab]').length===3 && document.getElementById('status').textContent==='Shell running'");
  const idleTab=(await selectedTerminal()).tab;
  await waitTerminal("document.getElementById('output').textContent.includes('%')");
  await reopened.evaluate(id=>window.heliosDesktop.terminalSessionChanged(id),settlementId);
  await new Promise(resolve=>setTimeout(resolve,350));
  assert.equal(await terminalEval("document.getElementById('status').textContent"),'Shell running','a renderer notification cannot settle an active chat');
  await reopened.evaluate(id=>Helios.call('POST','/api/harness/sessions/'+id+'/organization',{settled:true}),settlementId);
  await waitTerminal("document.getElementById('status').textContent==='Shell exited'");
  const states=await terminalEval('window.heliosTerminal.state().then(state=>state.tabs)');
  assert.equal(states.find(tab=>tab.id===idleTab).status,'Shell exited');
  assert.equal(states.find(tab=>tab.id===busyTab).status,'Shell running');
  assert.equal(states.find(tab=>tab.id===draftTab).status,'Shell running');
  assert.equal((await shellControl('tab-select',busyTab)).ok,true);
  assert.equal((await shellControl('line','settlement-preserved-input')).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\nreceived:settlement-preserved-input\\n')");
  assert.equal((await shellControl('tab-select',draftTab)).ok,true);
  assert.equal((await shellControl('keys','\n')).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\nunsent-fixture\\n')");
  console.log('desktop chat settlement closes only idle interactive shells');

  const {id:actionSettlementId}=await reopened.evaluate(cwd=>Helios.call('POST','/api/harness/sessions',{cwd,backend:'Local coder',mode:'plan'}),linkedDir);
  await openTerminalFor(reopened,actionSettlementId);
  await waitTerminal("document.getElementById('status').textContent==='Shell running'");
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Other fixture')");
  await editAction('Keep running fixture','print -r -- keep-running; read fixture_input; print -r -- "action-received:$fixture_input"');
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Keep running fixture')");
  await actionButton('Run Keep running fixture');
  await waitTerminal("document.getElementById('output').textContent.includes('keep-running')");
  const keepRunningTab=(await selectedTerminal()).tab;
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Other fixture')");
  await actionButton('Run Other fixture');
  await waitTerminal("document.getElementById('output').textContent.includes('stoppable-running')");
  const stoppableTab=(await selectedTerminal()).tab;
  await reopened.evaluate(id=>Helios.call('POST','/api/harness/sessions/'+id+'/organization',{settled:true}),actionSettlementId);
  await waitTerminal("document.getElementById('status').textContent==='Shell stopped'");
  const actionStates=await terminalEval('window.heliosTerminal.state().then(state=>state.tabs)');
  assert.equal(actionStates.find(tab=>tab.id===stoppableTab).status,'Shell stopped');
  assert.equal(actionStates.find(tab=>tab.id===keepRunningTab).status,'Shell running');
  assert.equal((await shellControl('tab-select',keepRunningTab)).ok,true);
  assert.equal((await shellControl('line','still-running')).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('action-received:still-running')");
  console.log('desktop chat settlement stops opted-in actions and preserves other runs');

  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Other fixture')");
  await editAction('Cleanup fixture','printf "%s\\n" settled >> settlement-marker.txt',false,true);
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Cleanup fixture')");
  await terminalEval("document.getElementById('actions-close').click()");
  const {id:cleanupId}=await reopened.evaluate(cwd=>Helios.call('POST','/api/harness/sessions',{cwd,backend:'Local coder',mode:'plan'}),linkedDir);
  const cleanupFile=join(linkedDir,'settlement-marker.txt');
  const notifyCleanup=()=>reopened.evaluate(id=>window.heliosDesktop.terminalSessionChanged(id,true),cleanupId);
  await notifyCleanup();
  await new Promise(resolve=>setTimeout(resolve,200));
  await assert.rejects(readFile(cleanupFile),{code:'ENOENT'});
  const cleanupState=settled=>reopened.evaluate(({id,settled})=>Helios.call('POST','/api/harness/sessions/'+id+'/organization',{settled}),{id:cleanupId,settled});
  const cleanupOutput=()=>readFile(cleanupFile,'utf8').catch(error=>{if (error.code!=='ENOENT') throw error;});
  const waitCleanup=async expected=>{
    for(let attempt=0;attempt<120;attempt++){
      if (await cleanupOutput()===expected) return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(await cleanupOutput(),expected);
  };
  await cleanupState(true);
  await waitCleanup('settled\n');
  await Promise.all([notifyCleanup(),notifyCleanup()]);
  await new Promise(resolve=>setTimeout(resolve,200));
  assert.equal(await cleanupOutput(),'settled\n');
  await cleanupState(false);
  await cleanupState(true);
  await waitCleanup('settled\nsettled\n');
  assert.equal(await readFile(join(projectDir,'settlement-marker.txt'),'utf8').catch(error=>{
    if (error.code!=='ENOENT') throw error;
  }),undefined);
  console.log('desktop cleanup actions run once per verified checkout settlement with the terminal closed');

  await openTerminalFor(reopened,linkedId);
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Cleanup fixture')");
  await editAction('Setup fixture','printf "%s\\n" "$$" > setup-pid.txt; printf "%s\\n" setup-terminal-output; printf "%s\\n" "$T3CODE_PROJECT_ROOT" >> setup-marker.txt; read setup_input; printf "setup received: %s\\n" "$setup_input"; [[ "$setup_input" != fail-setup ]]',true,false,true);
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Setup fixture')");
  await terminalEval("document.getElementById('actions-close').click()");
  const makeSetupChat=(cwd,worktree)=>reopened.evaluate(({cwd,worktree})=>Helios.call('POST','/api/harness/sessions',{
    cwd,backend:'Local coder',mode:'plan',...(worktree?{worktree:{name:worktree,start:'HEAD'}}:{})
  }),{cwd,worktree});
  const {id:reusedId}=await makeSetupChat(linkedDir,false);
  const {id:setupId}=await makeSetupChat(projectDir,'auto-setup-fixture');
  const setupPath=join(await realpath(work),'auto-setup-fixture','setup-marker.txt');
  const setupOutput=()=>readFile(setupPath,'utf8').catch(error=>{if (error.code!=='ENOENT') throw error;});
  for(let attempt=0;attempt<120&&!await setupOutput();attempt++)await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(await setupOutput(),projectDir+'\n');
  await reopened.evaluate(ids=>{
    for (const id of ids) window.heliosDesktop.terminalSessionChanged(id,false,true);
  },[setupId,setupId,reusedId,projectId]);
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(await setupOutput(),projectDir+'\n');
  await assert.rejects(readFile(join(linkedDir,'setup-marker.txt')),{code:'ENOENT'});
  await assert.rejects(readFile(join(projectDir,'setup-marker.txt')),{code:'ENOENT'});
  const setupPid=Number(await readFile(join(dirname(setupPath),'setup-pid.txt'),'utf8'));
  assert.ok(Number.isSafeInteger(setupPid) && setupPid>1);
  const setupRunning=()=>{
    try { process.kill(setupPid,0); return true; }
    catch (error) { if (error.code==='ESRCH') return false; throw error; }
  };
  assert.equal(setupRunning(),true);
  await reopened.evaluate(id=>Helios.call('POST','/api/harness/sessions/'+id+'/organization',{settled:true}),setupId);
  for(let attempt=0;attempt<120&&setupRunning();attempt++)await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(setupRunning(),false,'settlement stops an opted-in setup action without an open terminal');
  await openTerminalFor(reopened,setupId);
  await waitTerminal("Array.from(document.querySelectorAll('[role=tab]')).some(tab=>tab.textContent==='Setup fixture')");
  const setupTab=await terminalEval("Array.from(document.querySelectorAll('[role=tab]')).find(tab=>tab.textContent==='Setup fixture').dataset.id");
  assert.equal((await shellControl('tab-select',setupTab)).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell stopped' && document.getElementById('output').textContent.includes('setup-terminal-output')");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'setup-terminal-output\n');
  assert.equal(await setupOutput(),projectDir+'\n','opening the terminal does not rerun setup');
  assert.equal(setupRunning(),false);
  const {id:liveSetupId}=await makeSetupChat(projectDir,'auto-setup-live');
  const liveSetupMarker=join(await realpath(work),'auto-setup-live','setup-marker.txt');
  for(let attempt=0;attempt<120;attempt++){
    const started=await readFile(liveSetupMarker,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;});
    if(started)break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(await readFile(liveSetupMarker,'utf8'),projectDir+'\n');
  await openTerminalFor(reopened,liveSetupId);
  await waitTerminal("Array.from(document.querySelectorAll('[role=tab]')).some(tab=>tab.textContent==='Setup fixture')");
  const liveSetupTab=await terminalEval("Array.from(document.querySelectorAll('[role=tab]')).find(tab=>tab.textContent==='Setup fixture').dataset.id");
  assert.equal((await shellControl('tab-select',liveSetupTab)).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && document.getElementById('output').textContent.includes('setup-terminal-output')");
  assert.equal((await shellControl('line','live-output-fixture')).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell exited' && document.getElementById('output').textContent.includes('setup received: live-output-fixture')");
  assert.equal(await readFile(liveSetupMarker,'utf8'),projectDir+'\n');
  const firstPrompt='First prompt waits for interactive setup';
  const {id:gatedId}=await reopened.evaluate(({cwd,firstMessage})=>Helios.call('POST','/api/harness/sessions',{
    cwd,backend:'Local coder',mode:'plan',worktree:{name:'auto-setup-gated',start:'HEAD'},
    waitForWorktreeSetup:true,firstMessage
  }),{cwd:projectDir,firstMessage:firstPrompt});
  const session=()=>reopened.evaluate(id=>Helios.call('GET','/api/harness/sessions/'+id),gatedId);
  const events=()=>reopened.evaluate(async id=>{
    const response=await fetch('/api/harness/sessions/'+id+'/events'), reader=response.body.getReader();
    const decoder=new TextDecoder(); let text='';
    while(!text.includes(': ok\n\n')){
      const chunk=await reader.read(); if(chunk.done)break; text+=decoder.decode(chunk.value,{stream:true});
    }
    await reader.cancel();
    return text.split('\n').filter(line=>line.startsWith('data: ')).map(line=>JSON.parse(line.slice(6)));
  },gatedId);
  const gatedMarker=join(await realpath(work),'auto-setup-gated','setup-marker.txt');
  for(let attempt=0;attempt<120;attempt++){
    if(await readFile(gatedMarker,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;}))break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(await readFile(gatedMarker,'utf8'),projectDir+'\n');
  const gatedPending=await session();
  assert.equal(gatedPending.worktreeSetup,'pending');
  assert.ok((await events()).some(event=>event.t==='user'&&event.v===firstPrompt));
  assert.ok((await events()).every(event=>event.t==='user'),'first prompt is held while setup runs');
  assert.equal(await reopened.evaluate(async ({id,attempt})=>(await fetch('/api/harness/sessions/'+id+'/worktree-setup',{
    method:'POST',headers:{'content-type':'application/json','x-helios-worktree-setup':'native'},
    body:JSON.stringify({outcome:'ready',attempt})
  })).status,{id:gatedId,attempt:gatedPending.worktreeSetupAttempt}),403,'renderer cannot forge a native setup result');
  assert.equal((await session()).worktreeSetup,'pending');
  await reopened.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),gatedId);
  const gatedPane=reopened.locator('.ws-win.focus');
  await gatedPane.getByText('Waiting for worktree setup before the first turn.',{exact:true}).waitFor();
  await openTerminalFor(reopened,gatedId);
  const setupTabs="Array.from(document.querySelectorAll('[role=tab]')).filter(tab=>tab.textContent==='Setup fixture')";
  const selectSetup=async count=>{
    await waitTerminal(setupTabs+'.length==='+count);
    const tab=await terminalEval(setupTabs+'.at(-1).dataset.id');
    assert.equal((await shellControl('tab-select',tab)).ok,true);
    await waitTerminal("document.getElementById('status').textContent==='Shell running' && document.getElementById('output').textContent.includes('setup-terminal-output')");
  };
  await selectSetup(1);
  assert.equal((await shellControl('line','fail-setup')).ok,true);
  const retrySetup=gatedPane.getByRole('button',{name:'Retry setup',exact:true});
  await retrySetup.waitFor();
  assert.equal((await session()).worktreeSetup,'failed');
  assert.ok((await events()).every(event=>event.t==='user'),'failed setup keeps the first prompt queued');
  const earlierAction=await terminalEval("window.heliosTerminal.state().then(s=>s.tabs.find(tab=>tab.name==='Imported fixture')?.id)");
  if (earlierAction) {
    assert.equal((await shellControl('tab-select',earlierAction)).ok,true);
    assert.equal((await shellControl('tab-close')).ok,true);
  }
  await retrySetup.evaluate(button=>button.click());
  await gatedPane.getByText('Waiting for worktree setup before the first turn.',{exact:true}).waitFor();
  assert.notEqual((await session()).worktreeSetupAttempt,gatedPending.worktreeSetupAttempt);
  await openTerminalFor(reopened,gatedId);
  await selectSetup(2);
  assert.equal((await shellControl('line','gated-output-fixture')).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell exited' && document.getElementById('output').textContent.includes('setup received: gated-output-fixture')");
  for(let attempt=0;attempt<120;attempt++){
    if(!(await session()).worktreeSetup && (await events()).some(event=>event.t!=='user'))break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal((await session()).worktreeSetup,undefined,'successful setup clears the gate');
  await gatedPane.getByText('Waiting for worktree setup before the first turn.',{exact:true}).waitFor({state:'hidden'});
  assert.ok((await events()).some(event=>event.t!=='user'),'first prompt starts after setup');
  console.log('desktop setup actions run once in a new linked worktree with the terminal closed');

  const cleanupBeforeQuit = await cleanupOutput(), gatedBeforeQuit = await readFile(gatedMarker,'utf8');
  const offlineCall = (path, body) => JSON.parse(execFileSync('/usr/bin/curl',[
    '--silent','--show-error','--fail','--unix-socket',socket,
    ...(body===undefined?[]:['-H','Content-Type: application/json','--data',JSON.stringify(body)]),'http://localhost'+path
  ],{encoding:'utf8',timeout:15000}));
  const sessionsURL='/api/harness/sessions';
  const {id:interruptedSetup}=offlineCall(sessionsURL,{
    cwd:projectDir,backend:'Local coder',mode:'plan',worktree:{name:'auto-setup-interrupted',start:'HEAD'},
    waitForWorktreeSetup:true,firstMessage:'Retain this prompt if setup is interrupted'
  });
  const interruptedMarker=join(await realpath(work),'auto-setup-interrupted','setup-marker.txt');
  async function waitForMarker(path) {
    for(let attempt=0;attempt<120;attempt++){
      if(await readFile(path,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;}))break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(await readFile(path,'utf8'),projectDir+'\n');
  }
  await waitForMarker(interruptedMarker);
  await app.close();
  const {id:closedCleanup}=offlineCall(sessionsURL,{cwd:linkedDir,backend:'Local coder',mode:'plan'});
  offlineCall(sessionsURL+'/'+closedCleanup+'/organization',{settled:true});
  const {id:closedSetup}=offlineCall(sessionsURL,{
    cwd:projectDir,backend:'Local coder',mode:'plan',worktree:{name:'auto-setup-closed-app',start:'HEAD'},
    waitForWorktreeSetup:true,firstMessage:'Keep this prompt until Helios reopens'
  });
  const offlineMarker=join(await realpath(work),'auto-setup-closed-app','setup-marker.txt');
  await assert.rejects(readFile(offlineMarker),{code:'ENOENT'});
  assert.equal(await cleanupOutput(),cleanupBeforeQuit);
  app = await startDesktop();
  const resumed = await app.firstWindow();
  await resumed.waitForURL(u=>at(u)===origin);
  await resumed.waitForFunction(()=>window.Helios?.current?.section && !Helios.booting);
  await resumed.waitForFunction(id=>Helios.call('GET','/api/harness/sessions/'+id).then(state=>state.worktreeSetup==='failed'),interruptedSetup);
  assert.equal(await readFile(interruptedMarker,'utf8'),projectDir+'\n','an interrupted action waits for an explicit retry');
  await waitCleanup(cleanupBeforeQuit+'settled\n');
  await waitForMarker(offlineMarker);
  await openTerminalFor(resumed,closedSetup);
  await selectSetup(1);
  assert.equal((await shellControl('line','resume-offline-setup')).ok,true);
  await resumed.waitForFunction(id=>Helios.call('GET','/api/harness/sessions/'+id).then(state=>!state.worktreeSetup),closedSetup);
  assert.equal(await cleanupOutput(),cleanupBeforeQuit+'settled\n');
  assert.equal(await readFile(gatedMarker,'utf8'),gatedBeforeQuit,'finished setup is not repeated after reopening Helios');
  console.log('desktop resumes missed worktree actions on reopening and keeps durable setup receipts');

  await openTerminalFor(resumed,linkedId);
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Setup fixture')");
  await actionButton('Remove Setup fixture');
  await waitTerminal("!document.getElementById('actions-list').textContent.includes('Setup fixture')");
  await editAction('Background setup','printf "%s\\n" "$T3CODE_PROJECT_ROOT" >> setup-marker.txt; printf "background-setup-terminal-output\\n"',false,false,true);
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Background setup')");
  assert.equal((await shellControl('action-background',true)).cancelled,true);
  assert.equal((await shellControl('actions-list')).background,null);
  await app.evaluate(()=>{globalThis.__heliosBackgroundActionsDialog=0;});
  const backgroundSetting = await shellControl('action-background',true);
  assert.ok(backgroundSetting.ok && Number.isSafeInteger(backgroundSetting.background.enabledAt));

  const cleanupBeforeBackground=await cleanupOutput();
  await app.close();
  const {id:headlessCleanup}=offlineCall(sessionsURL,{cwd:linkedDir,backend:'Local coder',mode:'plan'});
  offlineCall(sessionsURL+'/'+headlessCleanup+'/organization',{settled:true});
  const {id:headlessSetup}=offlineCall(sessionsURL,{
    cwd:projectDir,backend:'Local coder',mode:'plan',worktree:{name:'auto-setup-brain-only',start:'HEAD'},
    waitForWorktreeSetup:true,firstMessage:'Start after background setup'
  });
  const headlessMarker=join(await realpath(work),'auto-setup-brain-only','setup-marker.txt');
  await waitForMarker(headlessMarker);
  await waitCleanup(cleanupBeforeBackground+'settled\n');
  for(let attempt=0;attempt<120&&offlineCall(sessionsURL+'/'+headlessSetup).worktreeSetup;attempt++){
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(offlineCall(sessionsURL+'/'+headlessSetup).worktreeSetup,undefined);
  assert.equal(await readFile(headlessMarker,'utf8'),projectDir+'\n');
  console.log('Brain completes setup and cleanup while Electron is closed');
  app = await startDesktop();
  const afterBackground = await app.firstWindow();
  await afterBackground.waitForURL(u=>at(u)===origin);
  await afterBackground.waitForFunction(()=>window.Helios?.workspace?.projects?.().length>0 && !Helios.booting);
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(await readFile(headlessMarker,'utf8'),projectDir+'\n','desktop leaves completed Brain setup intact');
  assert.equal(await cleanupOutput(),cleanupBeforeBackground+'settled\n','desktop leaves completed Brain cleanup intact');
  await openTerminalFor(afterBackground,headlessSetup);
  await waitTerminal("Array.from(document.querySelectorAll('[role=tab]')).some(tab=>tab.textContent==='Background setup')");
  const backgroundTab=await terminalEval("Array.from(document.querySelectorAll('[role=tab]')).find(tab=>tab.textContent==='Background setup').dataset.id");
  assert.equal((await shellControl('tab-select',backgroundTab)).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Action completed' && document.getElementById('output').textContent.includes('background-setup-terminal-output') && document.getElementById('start').disabled && window.heliosTerminal.state().then(s=>s.readOnly)");
  console.log('desktop shows completed Brain action output in a read-only terminal');
  cleanupFixture=await mkdtemp(join(tmpdir(),'helios-desktop-cleanup-'));
  const cleanupRepos=await Promise.all(['cleanup-primary-','cleanup-companion-'].map(prefix=>mkdtemp(join(cleanupFixture,prefix)).then(path=>realpath(path))));
  for(const path of cleanupRepos){
    execFileSync('/usr/bin/git',['-C',path,'init','-q','-b','main'],{env:{PATH:'/usr/bin:/bin',HOME:home,GIT_CONFIG_NOSYSTEM:'1'}});
    await writeGitHistory(path,'main');
  }
  const {id:groupId}=offlineCall(sessionsURL,{cwd:cleanupRepos[0],backend:'Local coder',mode:'plan',
    worktree:{name:'desktop-cleanup-group',repositories:[cleanupRepos[1]]}});
  const createdGroup=offlineCall(sessionsURL+'/'+groupId), groupFolder=dirname(createdGroup.cwd);
  const cancelledGroup=await afterBackground.evaluate(id=>window.heliosDesktop.removeWorktreeGroup(id),groupId);
  assert.equal(cancelledGroup.cancelled,true,JSON.stringify(cancelledGroup));
  assert.ok((await stat(createdGroup.cwd)).isDirectory());
  assert.ok((await stat(createdGroup.dirs[0])).isDirectory());
  await app.evaluate(()=>{globalThis.__heliosWorktreeGroupDialog=0;});
  const removedGroup=await afterBackground.evaluate(id=>window.heliosDesktop.removeWorktreeGroup(id),groupId);
  assert.equal(removedGroup.ok,true,JSON.stringify(removedGroup));
  assert.deepEqual(removedGroup.removed,[createdGroup.cwd,...createdGroup.dirs]);
  await assert.rejects(stat(groupFolder),{code:'ENOENT'});
  assert.equal(offlineCall(sessionsURL+'/'+groupId).archived,true);
  console.log('desktop native confirmation removes a coordinated workspace only after approval');
  const remoteHome=join(work,'remote-home');
  await mkdir(remoteHome);
  remoteBrain=spawn(process.execPath,['--import',probeFixture,join(repo,'brain/src/main.ts')],{
    env:{...process.env,HOME:remoteHome,HELIOS_CONNECTORS_DISABLED:'1',HELIOS_VAULT:join(work,'remote-vault'),
      HELIOS_PORT:String(remotePort),HELIOS_SOCKET:join(work,'remote.sock'),HELIOS_JOBS_DIR:join(work,'remote-jobs')},
    stdio:['ignore','pipe','pipe']});
  await new Promise((ok,bad)=>{
    remoteBrain.stdout.on('data',d=>/listening/.test(d)&&ok());
    remoteBrain.once('exit',code=>bad(Error('remote fixture Brain exited '+code)));
  });
  {
    const page=afterBackground;
    const openBrains=()=>app.evaluate(({Menu})=>Menu.getApplicationMenu().getMenuItemById('remote-brains').click());
    await openBrains();
    const picker=page.getByRole('dialog',{name:'Remote Brains'}), address=picker.getByRole('textbox',{name:'Tailnet address or pairing link'});
    await address.fill('https://studio.tailnet.ts.net@outside.example');
    await picker.getByRole('button',{name:'Open workspace'}).click();
    await picker.getByRole('alert').getByText('Enter a tailnet HTTPS address or a Helios pairing link.').waitFor();
    await address.fill(remoteOrigin);
    const opening=app.waitForEvent('window');
    await picker.getByRole('button',{name:'Open workspace'}).click();
    const remotePage=await opening;
    await remotePage.waitForURL(url=>url.origin===remoteOrigin);
    await picker.waitFor({state:'detached'});
    assert.deepEqual(await remotePage.evaluate(()=>[typeof window.heliosDesktop,typeof window.require,typeof window.process]),
      ['undefined','undefined','undefined']);
    assert.equal(await remotePage.evaluate(async()=>(await fetch('/api/harness/sessions')).status),401);
    const cdp=await app.context().newCDPSession(remotePage);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true}});
    await remotePage.locator('.signin-go').click();
    await remotePage.locator('.signin').waitFor({state:'detached'});
    const remoteRepo=join(remoteHome,'remote-project');
    await mkdir(remoteRepo);
    await writeFile(join(remoteRepo,'README.md'),'Project on the remote Brain');
    await remotePage.locator('#tree [data-add="ws-project"]').click();
    const newRemoteProject=remotePage.getByRole('dialog',{name:'New project',exact:true});
    await newRemoteProject.locator('[name="cwd"]').fill(await realpath(remoteRepo));
    await newRemoteProject.locator('[name="backend"]').selectOption('Local general');
    const created=remotePage.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/harness/sessions'&&r.ok());
    await newRemoteProject.getByRole('button',{name:'Create',exact:true}).click();
    const {id:remoteId}=await (await created).json();
    await remotePage.waitForFunction(id=>Helios.current.page===id,remoteId);
    assert.equal(await remotePage.evaluate(id=>Helios.call('GET','/api/harness/sessions').then(rows=>rows.some(row=>row.id===id)),remoteId),true);
    assert.equal(await page.evaluate(id=>Helios.call('GET','/api/harness/sessions').then(rows=>rows.some(row=>row.id===id)),remoteId),false);
    await remotePage.locator('.ws-win.focus').getByRole('button',{name:'Terminal',exact:true}).click();
    const remoteDock=remotePage.getByRole('region',{name:'Project terminal',exact:true});
    await remoteDock.getByRole('checkbox',{name:'Enable preview'}).check();
    await remoteDock.getByRole('button',{name:'Start shell',exact:true}).click();
    await remoteDock.locator('[data-status]').filter({hasText:'Shell running'}).waitFor();
    const input=remoteDock.getByRole('textbox',{name:'Terminal keyboard input',exact:true});
    await input.focus();
    await remotePage.keyboard.insertText('printf "remote project\\n" > terminal.txt; printf "remote shell ready\\n"');
    await input.press('Enter');
    await remotePage.waitForFunction(()=>[...document.querySelectorAll('.ws-remote-terminal [data-terminal=screen-rows]>div')]
      .some(line=>line.textContent.trim()==='remote shell ready'));
    assert.equal(await readFile(join(remoteRepo,'terminal.txt'),'utf8'),'remote project\n');
    await remoteDock.getByRole('button',{name:'New shell tab',exact:true}).click();
    const remoteShells=remoteDock.getByRole('tablist',{name:'Remote shells'});
    await remoteShells.getByRole('tab',{name:'Shell 2',selected:true}).waitFor();
    await remoteShells.getByRole('tab',{name:'Shell 2'}).press('Meta+Shift+BracketLeft');
    await remoteShells.getByRole('tab',{name:'Shell 1',selected:true}).waitFor();
    await input.and(remotePage.locator(':focus')).waitFor();
    const previewPort=new URL(previewURL).port;
    await writeFile(join(remoteRepo,'page-title.txt'),'Remote route');
    await writeFile(join(remoteRepo,'preview-fixture.cjs'),`const http = require('node:http');
const fs = require('node:fs');
http.createServer((request,response)=>{
 if(request.url==='/asset.js') return response.writeHead(200,{'content-type':'text/javascript'}).end('document.querySelector("h1").textContent="Remote asset loaded"');
 if(request.url==='/remote-page') return response.writeHead(200,{'content-type':'text/html'}).end('<h1>'+fs.readFileSync('page-title.txt','utf8')+'</h1>');
 response.writeHead(200,{'content-type':'text/html'}).end('<h1>Remote markup</h1><script src="/asset.js"></script><a href="/remote-page">Open remote page</a>');
}).listen(${previewPort},'0.0.0.0',()=>console.log('Remote preview listening'));
`);
    await input.focus();
    await remotePage.keyboard.insertText('node preview-fixture.cjs');
    await input.press('Enter');
    await remotePage.waitForFunction(()=>[...document.querySelectorAll('.ws-remote-terminal [data-terminal=screen-rows]>div')]
      .some(line=>line.textContent.trim()==='Remote preview listening'));
    const localBefore=previewRequests.length;
    await remotePage.locator('.ws-win.focus').getByRole('button',{name:'Project servers',exact:true}).click();
    const remoteServers=remotePage.getByRole('dialog',{name:'Project servers'});
    await remoteServers.getByRole('button',{name:'Open '+previewURL,exact:true}).click();
    const remotePreview=remotePage.getByRole('region',{name:'Project preview',exact:true});
    await remotePreview.waitFor();
    const inPreview=(code)=>app.evaluate(async ({BrowserWindow},{origin,code})=>{
      const window=BrowserWindow.getAllWindows().find(item=>item.webContents.getURL().startsWith(origin+'/'));
      const view=window?.contentView.children.find(item=>item.webContents?.getURL().startsWith('http://127.0.0.1:'));
      return view?.webContents.executeJavaScript(code);
    },{origin:remoteOrigin,code});
    for(let attempt=0;attempt<80;attempt++){
      if(await inPreview('document.querySelector("h1")?.textContent')==='Remote asset loaded')break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(await inPreview('document.querySelector("h1")?.textContent'),'Remote asset loaded');
    assert.equal(await inPreview('typeof window.heliosDesktop + "," + typeof window.heliosRemotePreview + "," + document.cookie'),'undefined,undefined,');
    assert.equal(await inPreview('fetch('+JSON.stringify(remoteOrigin+'/api/health')+').then(()=>true,()=>false)'),false);
    assert.equal(previewRequests.length,localBefore,'the preview never connects to the desktop loopback server with the same port');
    await inPreview('document.querySelector("a").click()');
    for(let attempt=0;attempt<50;attempt++){
      if(await inPreview('document.querySelector("h1")?.textContent')==='Remote route')break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(await inPreview('document.querySelector("h1")?.textContent'),'Remote route');
    await writeFile(join(remoteRepo,'page-title.txt'),'Remote route reloaded');
    for(let attempt=0;attempt<80;attempt++){
      if(await inPreview('document.querySelector("h1")?.textContent').catch(()=>null)==='Remote route reloaded')break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(await inPreview('document.querySelector("h1")?.textContent'),'Remote route reloaded');
    assert.equal(await inPreview('location.pathname'),'/remote-page');
    console.log('desktop previews a remote project server in an isolated native view');
    await remoteDock.getByRole('button',{name:'Close',exact:true}).click();
    await remoteDock.waitFor({state:'detached'});
    await openBrains();
    assert.equal(await address.inputValue(),remoteOrigin);
    await picker.getByRole('button',{name:'Open workspace'}).click();
    await picker.waitFor({state:'detached'});
    assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length),2,'Reopening focuses the existing remote window');
    const blocked=await remotePage.evaluate(async()=>{
      try { return (await fetch('helios://app/api/people')).ok; } catch { return false; }
    });
    assert.equal(blocked,false);
    await remotePage.close();
    await openBrains();
    assert.equal(await address.inputValue(),remoteOrigin);
    await picker.getByRole('button',{name:'Open in browser'}).click();
    await picker.waitFor({state:'detached'});
    assert.equal(await app.evaluate(()=>globalThis.__heliosExternal.at(-1)),remoteOrigin+'/#/chats/start');
    console.log('desktop opens a passkey-authenticated second Brain with its own project sessions');

    await app.close();
    process.kill(replacement,'SIGTERM');
    const listenerStopped = () => new Promise(resolve=>{
      const client=connect(port,'127.0.0.1');
      const finish=stopped=>{client.destroy();resolve(stopped);};
      client.once('connect',()=>finish(false));
      client.once('error',error=>finish(error.code==='ECONNREFUSED'));
      client.setTimeout(1000,()=>finish(false));
    });
    for(let attempt=0;attempt<100 && !await listenerStopped();attempt++)await new Promise(resolve=>setTimeout(resolve,50));
    assert.equal(await listenerStopped(),true);
    replacement=undefined;
    app=await startDesktop();
    const offline=await app.firstWindow();
    await offline.waitForURL(STARTUP_URL);
    const offlineAddress=offline.getByRole('textbox',{name:'Tailnet address or pairing link'});
    assert.equal(await offlineAddress.inputValue(),remoteOrigin,'the startup page reads the saved address');
    const reopening=app.waitForEvent('window');
    await offline.getByRole('button',{name:'Open workspace'}).click();
    const reopened=await reopening;
    await reopened.waitForFunction(id=>window.Helios?.workspace?.projects?.().some(project=>project.id===id),remoteId);
    assert.equal(offline.url(),STARTUP_URL,'the project opened with the local Brain stopped');
    await offline.getByRole('button',{name:'Forget address'}).click();
    assert.equal(await offlineAddress.inputValue(),'');
    await startBrain();
    await offline.waitForURL(u=>u.href.split('#')[0]===origin+'/');
    await offline.waitForFunction(()=>window.Helios?.current?.section && !Helios.booting);
    await openBrains();
    assert.equal(await offline.getByRole('dialog',{name:'Remote Brains'}).getByRole('textbox',{name:'Tailnet address or pairing link'}).inputValue(),'');
    assert.equal(reopened.isClosed(),false);
    console.log('desktop reopens a saved remote workspace while the local Brain is stopped and reconnects independently');
  }

  const customShell = join(work, 'custom shell');
  await writeFile(customShell, '#!/bin/sh\nprintf "custom shell started\\n"\nexec /bin/bash --noprofile --norc "$@"\n', {mode:0o700});
  await app.close();
  app = await startDesktop(customShell);
  const custom = await app.firstWindow();
  await custom.waitForURL(u=>at(u)===origin);
  await custom.waitForFunction(()=>window.Helios?.current?.section && !Helios.booting);
  await openTerminalFor(custom,projectId);
  await waitTerminal("document.getElementById('output').textContent.includes('custom shell started')");
  const bashVersion = 'printf "\\nbash-version:%s\\n" "$BASH_VERSION"';
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(bashVersion)}).then(result=>result.ok)`),true);
  await waitTerminal("/\\nbash-version:[0-9]/.test(document.getElementById('output').textContent)");
  console.log('desktop starts the configured custom shell in the project PTY');
} finally {
  await app?.close().catch(() => {});
  if (remoteBrain && remoteBrain.exitCode === null) await new Promise(ok=>{remoteBrain.once('exit',ok);remoteBrain.kill('SIGTERM');});
  if (brain && brain.exitCode === null) await new Promise(ok => { brain.once('exit', ok); brain.kill('SIGTERM'); });
  if (!replacement && brain?.exitCode === 0) {
    try { replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim()); } catch {}
  }
  if (Number.isInteger(replacement) && replacement > 1 && replacement !== brain?.pid) {
    try { process.kill(replacement, 'SIGTERM'); } catch {}
    for (let i = 0; i < 100; i++) {
      try { process.kill(replacement, 0); } catch { break; }
      await new Promise(ok => setTimeout(ok, 50));
    }
  }
  await new Promise(ok => foreignServer.close(ok));
  for (const socket of previewSockets) socket.destroy();
  previewServer.closeAllConnections();
  await new Promise(ok => previewServer.close(ok));
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  if(cleanupFixture)await rm(cleanupFixture,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
