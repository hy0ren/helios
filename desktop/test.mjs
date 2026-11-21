#!/usr/bin/env node
/* Electron window against a real brain on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, '..'), require = createRequire(import.meta.url);
let _electron;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ _electron } = await import(pathToFileURL(c).href)); if (_electron) break; } catch {}
}
assert(_electron, 'Playwright _electron required');

const built = spawnSync('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')], { encoding: 'utf8' });
assert.equal(built.status, 0, built.stderr);
const work = await mkdtemp(join(tmpdir(), 'helios-desktop-'));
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
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const origin = 'helios://app', socket = join(work, 'b.sock'); // short path: macOS caps socket paths at 104 bytes
let brain, app, replacement;
let foreignHits = 0;
const foreignServer = createHttpServer((_req, res) => { foreignHits++; res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Foreign fixture</title>'); });
await new Promise(ok => foreignServer.listen(0, '127.0.0.1', ok));
const foreignURL = `http://127.0.0.1:${foreignServer.address().port}/`;
const at = (u) => { const x = new URL(String(u)); return x.protocol + '//' + x.host; }; // helios: is non-special, so URL.origin is 'null'
const startBrain = () => {
  brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env: { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_SOCKET: socket, HELIOS_TEST_AGENT_CLI: join(repo, 'app/tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, bad) => { brain.stdout.on('data', d => /listening/.test(d) && ok()); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
};
const startDesktop = () => _electron.launch({
  executablePath: createRequire(join(here, 'package.json'))('electron'),
  args: [join(here, 'main.mjs')],
  env: { ...process.env, HOME: home, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: socket, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_RETRY_MS: '500', ELECTRON_USER_DATA: join(work, 'ud') },
});
try {
  // Brain is down: the window shows the local "Starting Helios…" page.
  app = await startDesktop();
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByText('Starting Helios').waitFor();
  assert(!page.url().startsWith(origin), 'must not be on the brain yet');

  // Brain comes up: the window moves to it.
  await startBrain();
  await page.waitForURL(u => at(u) === origin, {waitUntil:'domcontentloaded'});
  // The socket vouches for Daniel's macOS user: no passkey screen, and data loads.
  await page.locator('#app').waitFor();
  assert.equal(await page.locator('.signin').count(), 0, 'desktop app must not ask for a passkey');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people')).status), 200);
  assert.equal(at(page.url()), origin);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  assert.equal(await page.evaluate(() => typeof process), 'undefined');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  // Location (weather) is granted to the main window's own top frame only.
  const geoState = (name) => navigator.permissions.query({ name }).then(s => s.state, () => 'denied');
  assert.equal(await page.evaluate(geoState, 'geolocation'), 'granted');

  // Native menu actions cross the preload bridge once and use the existing app controls.
  await page.waitForFunction(() => Helios.current.section && !Helios.booting);
  assert.deepEqual(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label)), ['Helios', 'File', 'Edit', 'View', 'Window']);
  assert.deepEqual(await app.evaluate(({ Menu }) => ['restart-brain', 'restart-helios'].map(id => Menu.getApplicationMenu().getMenuItemById(id).label)), ['Restart brain', 'Restart Helios']);
  assert.equal(await page.evaluate(async () => (await fetch('/api/restart', { method: 'POST', headers: { 'x-helios-control': 'restart' } })).status), 403, 'a renderer cannot forge the native restart marker');
  const chatCount = await page.evaluate(() => Helios.panel.tabs.list().length);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-chat').click());
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 1, chatCount);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+t' : 'Control+t');
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 2, chatCount);
  assert.equal(await page.evaluate(() => Helios.panel.tabs.list().length), chatCount + 2, 'the native shortcut opens exactly one tab');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('go-trash').click());
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'trash');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('settings').click());
  await page.waitForFunction(() => Helios.current.page === 'settings');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-project').click());
  await page.locator('dialog[open]').waitFor();
  await page.locator('dialog[open] [data-cancel]').click();

  // Native project launchers take a session ID and resolve the registered folder in the Brain.
  const projectFolder = join(work, '-project with spaces');
  await mkdir(projectFolder);
  const projectDir = await realpath(projectFolder);
  const fixtureGit = (...args) => execFileSync('/usr/bin/git', args, {cwd:projectDir,env:{...process.env,HOME:home,GIT_CONFIG_NOSYSTEM:'1'},stdio:'pipe'});
  fixtureGit('init','-q');
  fixtureGit('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-q','--allow-empty','-m','Fixture');
  const createProject = cwd => page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend:'Local coder', mode:'plan' }), cwd);
  const { id:projectId } = await createProject(projectDir);
  assert.equal(await page.evaluate(() => typeof window.heliosDesktop.openProject), 'function');
  await page.evaluate(() => Helios.navigate('chats','start'));
  await page.locator('.ws-root').waitFor();
  await page.evaluate(id => {
    Helios.addViews('chats', { [id]:Helios.workspace.view });
    Helios.workspace.open({kind:'project',id},'focus');
  }, projectId);
  await page.locator('.ws-win.focus .ws-folder', { hasText:'-project with spaces' }).waitFor();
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
  const unauthorized = await app.evaluate(async ({BrowserWindow}, { preload, id }) => {
    const other = new BrowserWindow({show:false,webPreferences:{preload,contextIsolation:true,nodeIntegration:false,sandbox:true}});
    try {
      await other.loadURL('data:text/html,<title>Other window</title>');
      return await other.webContents.executeJavaScript(`window.heliosDesktop.openProject(${JSON.stringify(id)},'terminal')`);
    } finally { other.destroy(); }
  }, { preload:join(here,'preload.cjs'),id:projectId });
  assert.deepEqual(unauthorized, {ok:false,error:'Forbidden'});
  assert.equal(await app.evaluate(() => globalThis.__heliosProjectLaunches.length),2);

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
  const terminalDialog = page.getByRole('dialog',{name:'Project terminal',exact:true});
  const showTerminal = async () => {
    await projectMenu.click();
    await page.getByRole('menuitem',{name:'Project terminal',exact:true}).click();
    await terminalDialog.waitFor();
  };
  assert.equal(await page.evaluate(()=>typeof window.heliosTerminal),'undefined');
  await showTerminal();
  await waitTerminal(`document.getElementById('path')?.textContent === ${JSON.stringify(projectDir)}`);
  await terminalEval("document.getElementById('start').click()");
  await waitTerminal("document.getElementById('status')?.textContent === 'Shell running'");
  const command = "printf '\\nlocation:%s\\n' \"$PWD\"";
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(command)}).then(result=>result.ok)`),true);
  await waitTerminal(`document.getElementById('output')?.textContent.includes(${JSON.stringify('\nlocation:'+projectDir)})`);
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.getElementById('actions-list').textContent==='No saved actions' && !document.getElementById('action-editor').elements.name.disabled");
  const actionButton = label => terminalEval("document.querySelector('#actions-list button[aria-label='+JSON.stringify(" + JSON.stringify(label) + ")+']').click()");
  const editAction = (name, command) => terminalEval("(() => {" +
    "const form=document.getElementById('action-editor'); form.elements.name.value="+JSON.stringify(name)+";" +
    "form.elements.command.value="+JSON.stringify(command)+"; form.requestSubmit();})()");
  assert.equal((await terminalEval("testControl('action-save',{name:'Invalid',command:'one\\ntwo'})")).ok,false);
  await editAction('Draft fixture','/bin/false');
  await waitTerminal("document.getElementById('actions-list').textContent.includes('Draft fixture')");
  await actionButton('Edit Draft fixture');
  const actionCommand = "printf '%s:%s\\n' 'action-fixture' \"$PWD\"; exit 7";
  await editAction('Run fixture',actionCommand);
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  assert.equal(await terminalEval("document.querySelectorAll('[role=tab]').length"),1,'saving does not run the command');
  const actionInfo = await terminalEval("testControl('actions-list').then(r=>r.actions[0])");
  assert.equal(actionInfo.command,actionCommand);
  await actionButton('Run Run fixture');
  await waitTerminal("!document.getElementById('actions').open && document.getElementById('status').textContent==='Shell exited (7)'");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'action-fixture:'+projectDir+'\n');
  assert.equal(await terminalEval("document.querySelector('[role=tab][aria-selected=true]').textContent"),'Run fixture');
  assert.equal((await terminalEval("testControl('tab-close')")).ok,true);
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && !document.getElementById('output').textContent.includes('action-fixture')");
  await terminalDialog.getByRole('button',{name:'Close',exact:true}).click();
  await terminalDialog.waitFor({state:'detached'});
  const hiddenTerminal = await selectedTerminal();
  assert.deepEqual(await terminalEval("testControl('line','unauthorized while hidden')"),{ok:false,error:'Forbidden'});
  assert.deepEqual(await terminalEval("testControl('action-run',"+JSON.stringify(actionInfo.id)+")"),{ok:false,error:'Forbidden'});
  await showTerminal();
  assert.deepEqual(await terminalEval("testControl('line','stale panel handle'," + JSON.stringify(hiddenTerminal) + ")"),{ok:false,error:'Forbidden'});
  await waitTerminal(`document.getElementById('output')?.textContent.includes(${JSON.stringify('\nlocation:'+projectDir)})`);
  const longCommand = "printf '\\n%s%s\\n' 'sleep-' 'fixture'; /bin/sleep 12";
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify(longCommand)}).then(result=>result.ok)`),true);
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\nsleep-fixture')");
  assert.equal(await terminalEval("testControl('interrupt').then(result=>result.ok)"),true);
  assert.equal(await terminalEval(`testControl('line',${JSON.stringify("printf '\\n%s%s\\n' 'interrupt-' 'fixture'")}).then(result=>result.ok)`),true);
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\ninterrupt-fixture')");
  await page.reload();
  await page.waitForFunction(()=>window.Helios && !Helios.booting);
  assert.deepEqual(await terminalEval("testControl('line','hidden after reload')"),{ok:false,error:'Forbidden'});
  await showTerminal();
  await waitTerminal("document.getElementById('output')?.textContent.includes('\\ninterrupt-fixture')");
  await terminalEval("document.getElementById('view-mode').click()");
  await waitTerminal("window.heliosTerminal.state().then(s=>s.screen.columns !== 110)");
  assert.equal(await terminalEval("getComputedStyle(document.getElementById('command')).display"),'none');
  assert.equal(await terminalEval("testControl('resize',{columns:73,rows:19}).then(r=>r.ok)"),true);
  assert.equal(await terminalEval("testControl('line','/bin/stty size').then(r=>r.ok)"),true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\n19 73')");
  const historyCommand = "for i in {1..240}; do printf '\\033[31mhistory-%03d\\033[0m\\n' \"$i\"; done";
  assert.equal((await terminalEval("testControl('line'," + JSON.stringify(historyCommand) + ")")).ok,true);
  await waitTerminal("document.getElementById('screen-rows').textContent.includes('history-240')");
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
  await terminalEval("document.getElementById('attach-output').click()");
  await terminalDialog.waitFor({state:'detached'});
  const excerptChip = page.getByRole('button',{name:'Terminal excerpt · Shell 1',exact:true});
  await excerptChip.click();
  const excerptPreview = page.locator('.ws-win.focus .ws-excerpt-preview');
  assert.match(await excerptPreview.textContent(),/history-010[ \t]*\n+history-011/);
  assert.equal(await page.locator('.ws-win.focus .ws-log .entry.me').count(),0);
  await page.getByRole('button',{name:'Remove terminal excerpt from Shell 1',exact:true}).click();
  await excerptChip.waitFor({state:'detached'});
  assert.equal(await projectDraft.evaluate(el=>document.activeElement===el),true);
  await showTerminal();
  await terminalEval("document.getElementById('keys').dispatchEvent(new KeyboardEvent('keydown',{key:'End',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}))");
  await waitTerminal("document.getElementById('live-output').hidden");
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
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'');
  assert.equal(await terminalEval("document.getElementById('line').value"),'');
  assert.deepEqual(await terminalEval("testControl('line','stale tab input'," + JSON.stringify(firstTab) + ")"),{ok:false,error:'Forbidden'});
  await terminalEval("document.getElementById('start').click()");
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
  await terminalEval("Array.from(document.querySelectorAll('[role=tab]')).find(tab=>tab.textContent==='Shell 2').click()");
  await waitTerminal("document.querySelector('[role=tab][aria-selected=true]')?.textContent === 'Shell 2'");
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
  assert.ok(!processState || processState.startsWith('Z'), 'Closing a terminal tab ends its background jobs');
  assert.equal(await terminalEval("testControl('line',\"printf '\\\\n%s%s\\\\n' 'surviving-' 'shell'\").then(r=>r.ok)"),true);
  await waitTerminal("document.getElementById('output').textContent.includes('\\nsurviving-shell')");
  const leftPane = await selectedTerminal();
  await terminalEval("document.getElementById('split-right').click()");
  await waitTerminal("document.getElementById('tab-content').dataset.split==='right' && document.getElementById('secondary-pane').dataset.focused==='true'");
  assert.match(await terminalEval("document.getElementById('output').textContent"),/surviving-shell/);
  await terminalEval("document.getElementById('start').click()");
  await waitTerminal("document.getElementById('status').textContent==='Shell running' && !document.getElementById('line-secondary').disabled");
  const rightPane = await selectedTerminal();
  assert.notEqual(rightPane.tab,leftPane.tab);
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
  await waitTerminal("document.activeElement.id==='line-secondary'");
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
  assert.equal((await terminalEval("testControl('tab-new')")).ok,false);
  assert.match((await terminalEval("testControl('action-run',"+JSON.stringify(actionInfo.id)+")")).error,/Close a terminal tab/);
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
  await terminalDialog.waitFor({state:'detached'});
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
    {text:'Explain this output\n\nTerminal excerpt from Shell 1\n> location:'+projectDir});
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
  const readerAttached = page.waitForEvent('frameattached');
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'reader-probe'; frame.sandbox = 'allow-same-origin'; frame.src = '/api/people'; document.body.append(frame); });
  const reader = await readerAttached;
  await reader.waitForURL('helios://app/api/people');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people/desktop-avery', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":14}',
  })).status), 200, 'parent remains writable while source reader exists');
  assert.equal(await reader.evaluate(async () => {
    try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":60}' })).status; }
    catch { return 'blocked'; }
  }), 'blocked', 'read-only sandboxed source frame cannot write');
  await page.locator('#reader-probe').evaluate((el, url) => { el.src = url; }, foreignURL);
  await page.waitForTimeout(300);
  assert.notEqual(reader.url(), foreignURL, 'foreign child navigation is blocked');
  assert.equal(foreignHits, 0, 'foreign child navigation never reaches the foreign server');
  await page.locator('#reader-probe').evaluate(el => el.remove());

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
  const [w, h] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
  assert.deepEqual([w, h], [1440, 900]);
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
  await openTerminalFor(page,projectId);
  await waitTerminal("!document.getElementById('keep-history').disabled");
  assert.equal(await terminalEval("document.getElementById('keep-history').getAttribute('aria-pressed')"),'false');
  await terminalEval("document.getElementById('keep-history').click()");
  await waitTerminal("document.getElementById('keep-history').getAttribute('aria-pressed')==='true'");
  assert.equal((await terminalEval("testControl('start')")).ok,true);
  const histCommand = "printf '\\033[31m%s%s\\033[0m\\n' 'restored-' 'output'; printf '\\033[?1049h%s%s\\033[?1049l' 'alternate-' 'only'";
  assert.equal((await terminalEval(`testControl('line',${JSON.stringify(histCommand)})`)).ok,true);
  await waitTerminal("document.getElementById('output').textContent.includes('alternate-only')");
  assert.equal((await terminalEval("testControl('tab-new')")).ok,true);
  await waitTerminal("document.querySelectorAll('[role=tab]').length===2");
  assert.equal((await terminalEval("testControl('tab-select',document.querySelector('[role=tab]').dataset.id)")).ok,true);
  await app.close();
  app = await startDesktop();
  const reopened = await app.firstWindow();
  await reopened.waitForURL(u => at(u) === origin, {waitUntil:'domcontentloaded'});
  await reopened.waitForFunction(() => window.Helios?.current?.section && !Helios.booting);
  await openTerminalFor(reopened,projectId);
  await waitTerminal("document.getElementById('output').textContent.includes('restored-output') && document.querySelectorAll('[role=tab]').length===2");
  assert.equal(await terminalEval("document.getElementById('status').textContent"),'Shell stopped');
  assert.equal(await terminalEval("document.getElementById('output').textContent.includes('alternate-only')"),false);
  const hasSavedColor = "window.heliosTerminal.state().then(s=>testControl('history',{generation:s.generation,from:Math.max(0,s.screen.history.next-64),count:64})).then(r=>r.page.rows.flat().some(([text,style])=>text.includes('restored-output')&&style.fg===1))";
  assert.equal(await terminalEval(hasSavedColor),true,'saved scrollback retains ANSI color');
  assert.equal((await terminalEval("testControl('start')")).ok,true);
  assert.equal(await terminalEval(hasSavedColor),true,'starting a fresh shell keeps the restored scrollback');
  await terminalEval("document.getElementById('keep-history').click()");
  await waitTerminal("document.getElementById('keep-history').getAttribute('aria-pressed')==='false'");
  await assert.rejects(readFile(join(work,'ud','terminal-history',projectId+'.json')), {code:'ENOENT'});
  console.log('desktop scrollback survives relaunch with styles and can be removed');

  await openTerminalFor(reopened,linkedId);
  await waitTerminal(`document.getElementById('path').textContent===${JSON.stringify(linkedDir)}`);
  assert.equal(await terminalEval("document.getElementById('status').textContent"),'Shell stopped','restarting Helios does not run an action');
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'','a linked chat has its own terminal history');
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  await actionButton('Run Run fixture');
  await waitTerminal("document.getElementById('status').textContent==='Shell exited (7)'");
  assert.equal(await terminalEval("document.getElementById('output').textContent"),'action-fixture:'+linkedDir+'\n');
  await terminalEval("document.getElementById('actions-open').click()");
  await waitTerminal("document.querySelector('#actions-list strong')?.textContent==='Run fixture'");
  await actionButton('Remove Run fixture');
  await waitTerminal("document.getElementById('actions-list').textContent==='No saved actions'");
  console.log('desktop project actions persist across relaunch and run in the active linked checkout');
} finally {
  await app?.close().catch(() => {});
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
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
