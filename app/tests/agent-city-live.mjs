#!/usr/bin/env node
/* Agent city in live mode against a real brain on a temp vault: buildings and floors from /api/city, an agent waiting on an
   approval shows Needs you, New agent writes the agent note, Pause writes the brain, and Permissions shows the brain's policy.
   The agent CLI is the fake-agent fixture. No sudo, no real agent.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/agent-city-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-city-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  const selectModule = Promise.withResolvers();
  await page.route('**/ui-sdk/web/select.js*', async route => { await selectModule.promise; await route.continue(); }, { times:1 });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');
  const agent = id => page.evaluate(i => Helios.agents.get(i), id);

  assert.equal((await fetch('http://127.0.0.1:'+port+'/api/overnight')).status,401);
  await page.evaluate(() => Helios.navigate('briefing','overnight'));
  const taskBox = main.getByRole('textbox',{name:'Task',exact:true});
  await main.getByText(/Nothing scheduled/).waitFor();
  await taskBox.fill('Summarize the research');
  const schedule = main.getByRole('button',{name:'Schedule task'});
  assert.equal(await schedule.isDisabled(), true, 'wait for the assignee control before accepting a task');
  assert.equal(await schedule.evaluate(button => getComputedStyle(button).opacity), '1', 'loading keeps the schedule label legible');
  selectModule.resolve();
  await page.evaluate(() => Helios.data.replace('runs', [...Helios.data.list('runs')]));
  assert.equal(await taskBox.inputValue(), 'Summarize the research', 'a jobs refresh keeps the task draft');
  await schedule.click();
  await main.getByText('Summarize the research',{exact:true}).waitFor();
  await main.getByRole('button',{name:'Cancel task'}).press('Enter');
  await main.getByText('Cancelled',{exact:true}).waitFor();
  await main.getByRole('button',{name:'Mark reviewed'}).click();
  await main.getByRole('button',{name:'Remove from history'}).click();
  await main.getByText('Summarize the research',{exact:true}).waitFor({state:'detached'});

  await page.evaluate(() => Helios.call('POST','/api/overnight',{
    agent:'scout',task:'Private morning assignment',at:new Date(Date.now()+1500).toISOString(),
  }));
  await page.waitForFunction(async () => (await Helios.call('GET','/api/overnight')).items.some(i=>i.state==='done'), undefined, { polling:500, timeout:30000 });
  await page.evaluate(() => Helios.navigate('briefing','jobs'));
  const overnight = main.getByRole('link',{name:'Open overnight',exact:true});
  await overnight.waitFor();
  assert.equal(await main.getByText('Private morning assignment',{exact:false}).count(),0);
  await overnight.press('Enter');
  await main.getByText('Read report',{exact:true}).press('Enter');
  await main.locator('article pre').filter({hasText:'Done.'}).waitFor();

  const report=main.locator('article details[open] pre');
  await main.getByRole('button',{name:'Mark reviewed'}).press('Enter');
  await main.getByRole('button',{name:'Remove from history'}).waitFor();
  assert.equal(await report.isVisible(),true,'review keeps the report open');
  assert.equal(await main.getByRole('button',{name:'Remove from history'}).evaluate(b=>b===document.activeElement),true);

  // Use a team result without touching a project. The patch can arrive after the report.
  const teamId='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  let patchReady=false;
  await page.route('**/api/overnight',async route=>{
    if (route.request().method()!=='GET') return route.continue();
    const response=await route.fetch(), json=await response.json();
    json.items.push({id:teamId,task:'Compare layouts',label:'Studio',tool:'Claude',team:'studio',jobId:'test',
      at:new Date().toISOString(),state:'done',result:'Two alternatives.'});
    await route.fulfill({response,json});
  });
  const patchUrl='**/api/overnight/'+teamId+'/patch';
  await page.route(patchUrl,route=>patchReady ? route.fulfill({json:{patch:'diff --git a/file b/file'}})
    : route.fulfill({status:400,json:{error:'Could not access overnight work'}}));
  await taskBox.fill('Keep this scheduled');
  await schedule.press('Enter');
  const team=main.getByRole('article',{name:'Compare layouts'});
  const patch=team.getByRole('button',{name:'View patch'});
  await patch.press('Enter');
  await team.getByText(/No patch available yet/).waitFor();
  patchReady=true;
  await patch.press('Enter');
  const preview=team.getByText('diff --git a/file b/file');
  await preview.waitFor();
  const scheduled = main.getByRole('article',{name:'Keep this scheduled'});
  const id = await scheduled.getAttribute('data-night-id');
  await page.evaluate(id => Helios.call('POST','/api/overnight/'+id+'/cancel',{}),id);
  await scheduled.getByText('Cancelled',{exact:true}).waitFor({timeout:25000});
  assert.equal(await preview.evaluate(pre=>pre===document.activeElement),true,'periodic refresh keeps patch focus');
  assert.equal(await preview.isVisible(),true,'other tasks do not discard the loaded patch');
  assert.equal(await report.isVisible(),true,'other tasks do not close the report');
  await page.unroute(patchUrl);
  await page.unroute('**/api/overnight');

  // Buildings and floors come from System/Buildings.md through /api/city.
  await page.evaluate(() => Helios.navigate('agents', 'b-hq'));
  await page.waitForFunction(() => document.querySelector('#main-scroll').textContent.includes('Floor 3 · Knowledge vault'));
  assert.equal((await agent('librarian')).fl, 2);
  assert.ok((await readFile(join(vault, 'Helios/System/Buildings.md'), 'utf8')).includes('Helios HQ'));
  assert.equal((await agent('scout')).s, 'sched', 'no prototype progress in live mode');
  assert.equal((await agent('hermes')).b, 'b-hermes', 'Hermes has its own building');
  assert.ok(await page.evaluate(() => Helios.sections.find(s => s.id === 'agents').tree.find(n => n.label === 'Buildings').items.some(b => b.label === 'Hermes')));
  assert.equal((await agent('recruiter')).pct, undefined, 'no prototype board count in live mode');

  // A job that asks Daniel shows the agent as Needs you in the city.
  await page.locator('#hp-input').fill('ask Scout to check the hosts file'); await page.locator('#hp-send').click();
  await page.waitForFunction(() => Helios.agents.get('scout').s === 'need');
  await page.evaluate(() => Helios.navigate('agents', 'activity'));
  await main.locator('.ac-log').getByText('check the hosts file', { exact: false }).first().waitFor();

  // New agent: the brain writes the note; it shows on its floor.
  await page.evaluate(() => Helios.navigate('agents', 'city'));
  await main.locator('[data-ac="new"]').first().click();
  const dlg = page.locator('dialog[open]');
  await dlg.locator('[name="name"]').fill('Courier');
  await dlg.locator('[name="role"]').fill('Ship the print orders');
  await dlg.locator('[name="bldg"]').selectOption('b-print');
  await dlg.locator('[name="floor"]').selectOption('0');
  await dlg.getByRole('button', { name: 'Add agent' }).click();
  await page.waitForFunction(() => Helios.agents.get('courier') && Helios.agents.get('courier').b === 'b-print');
  assert.match(await readFile(join(vault, 'Helios/Agents/courier.md'), 'utf8'), /Ship the print orders/);

  // New building: the dialog's default style works, and it shows up in the city and survives a reload.
  await main.locator('[data-ac="new"]').first().click();
  const nb = page.locator('dialog[open]');
  await nb.locator('[name="name"]').fill('Forge');
  await nb.locator('[name="role"]').fill('Build things');
  await nb.locator('[name="bldg"]').selectOption('new');
  await nb.locator('[name="bname"]').fill('Workshop');
  await nb.locator('[name="fname"]').fill('First floor');
  const styles = await nb.locator('[data-pick="model"]').evaluateAll(b => b.map(x => x.dataset.value));
  await nb.getByRole('button', { name: 'Add agent' }).click();
  await page.waitForFunction(() => Helios.agents.get('forge')?.b === 'b-workshop');
  await page.waitForFunction(() => Helios.sections.find(s => s.id === 'agents').tree.find(n => n.label === 'Buildings').items.some(b => b.label === 'Workshop'));
  assert.match(await readFile(join(vault, 'Helios/System/Buildings.md'), 'utf8'), /Workshop/);
  // Every style the dialog offers is one the brain accepts.
  const refused = await page.evaluate(async styles => { const out = []; for (const style of styles) await Helios.call('POST', '/api/agents', { n: 'Try ' + style, role: 'x', building: { name: 'Try ' + style, style }, floor: { task: 'f' } }).catch(e => out.push(style + ': ' + e.message)); return out; }, styles);
  assert.deepEqual(refused, []);

  // Pause from Schedules writes the agent note.
  await page.evaluate(() => Helios.navigate('agents', 'schedules'));
  const pauseRequests = [];
  let releasePause, sawPause;
  const pauseGate = new Promise(resolve => { releasePause = resolve; });
  const firstPause = new Promise(resolve => { sawPause = resolve; });
  const holdPause = async r => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    pauseRequests.push(r.request().postDataJSON().paused);
    if (pauseRequests.length === 1) { sawPause(); await pauseGate; }
    await r.fallback();
  };
  await page.route('**/api/agents/builder', holdPause);
  await main.locator('[data-ac="pause"][data-id="builder"]').click(); await firstPause;
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  assert.deepEqual(pauseRequests, [true], 'Undo waits for the in-flight pause');
  const resumed = page.waitForResponse(r => r.url().endsWith('/api/agents/builder') && r.request().postDataJSON()?.paused === false && r.ok(), { timeout: 5000 });
  releasePause(); await resumed;
  await page.waitForFunction(() => Helios.agents.get('builder').s !== 'off');
  assert.deepEqual(pauseRequests, [true, false]);
  await page.unroute('**/api/agents/builder', holdPause);
  await main.locator('[data-ac="pause"][data-id="builder"]').click();
  await page.waitForFunction(() => Helios.agents.get('builder').s === 'off');
  for (let i = 0; i < 50 && !/"?paused"?: true/.test(await readFile(join(vault, 'Helios/Agents/builder.md'), 'utf8')); i++) await page.waitForTimeout(100);
  assert.match(await readFile(join(vault, 'Helios/Agents/builder.md'), 'utf8'), /"?paused"?: true/);

  // Model and thinking: the dialog offers what the agent's tool takes, and the note and the run pick it up.
  await page.evaluate(() => Helios.agents.open('courier'));
  await main.locator('[data-ac="engine"][data-id="courier"]').click();
  const md = page.locator('dialog[open]');
  await md.locator('[name="model"]').selectOption('claude-opus-5-5');
  assert.deepEqual(await md.locator('[name="effort"] option').allTextContents(), ['Tool default', 'Low', 'Medium', 'High', 'Extra high', 'Max']);
  await md.locator('[name="effort"]').selectOption('xhigh');
  await md.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => Helios.agents.get('courier').model === 'claude-opus-5-5' && Helios.agents.get('courier').effort === 'xhigh');
  const courier = await readFile(join(vault, 'Helios/Agents/courier.md'), 'utf8');
  assert.match(courier, /model: "?claude-opus-5-5/); assert.match(courier, /effort: "?xhigh/);
  await main.locator('[data-ac="engine"][data-id="courier"]').click();
  assert.equal(await page.locator('dialog[open] [name="model"]').inputValue(), 'claude-opus-5-5', 'the dialog reopens on the saved model');
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();

  // City edits are saved by the brain and survive a reload: floors, moves, model and connections.
  await page.evaluate(() => Helios.navigate('agents', 'b-print'));
  await page.evaluate(() => Helios.agents.open('courier'));
  let releaseCityRead, releaseCityWrite, capturedCity;
  const cityReadGate = new Promise(resolve => { releaseCityRead = resolve; });
  const cityWriteGate = new Promise(resolve => { releaseCityWrite = resolve; });
  const staleCity = new Promise(resolve => { capturedCity = resolve; });
  let heldRead = false, heldWrite = false;
  const holdCity = async r => {
    const method = r.request().method();
    if (method === 'GET' && !heldRead) {
      heldRead = true;
      const response = await r.fetch(); capturedCity(); await cityReadGate;
      await r.fulfill({ response });
      return;
    }
    if (method === 'POST' && !heldWrite) { heldWrite = true; await cityWriteGate; }
    await r.fallback();
  };
  await page.route('**/api/city', holdCity);
  const refreshRequest = page.waitForRequest(r => r.url().endsWith('/api/city') && r.method() === 'GET');
  await page.waitForFunction(() => Helios.data.status('runs').status === 'ready');
  await page.evaluate(() => Helios.emit('data', { type: 'runs' }));
  await refreshRequest; await staleCity;
  await main.locator('[data-ac="add-floor"]').click();
  await page.locator('dialog[open] [name="fname"]').fill('Darkroom');
  await page.locator('dialog[open]').getByRole('button', { name: 'Add floor' }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  const readArrives = page.waitForResponse(r => r.url().endsWith('/api/city') && r.request().method() === 'GET');
  releaseCityRead(); await readArrives;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await main.getByText('Darkroom', { exact: false }).count(), 'a stale refresh cannot remove an unsaved floor');
  await page.locator('[data-move="fl"][data-id="courier"]').selectOption('1');
  await page.waitForFunction(() => Helios.agents.get('courier').fl === 1);
  await main.locator('[data-ac="model"]').click();
  await page.locator('dialog[open] [data-pick="model"][data-value="spire"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Change model' }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  await main.locator('[data-ac="connect"]').first().click();
  await page.locator('dialog[open] [name="what"]').fill('Which prints sell best');
  await page.locator('dialog[open]').getByRole('button', { name: 'Connect' }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' });
  releaseCityWrite();
  const saved = () => readFile(join(vault, 'Helios/System/Buildings.md'), 'utf8');
  for (let i = 0; i < 40 && !/Which prints sell best/.test(await saved()); i++) await page.waitForTimeout(100);
  const file = await saved();
  assert.match(file, /Darkroom/); assert.match(file, /style: spire/); assert.match(file, /Which prints sell best/);
  assert.match(await readFile(join(vault, 'Helios/Agents/courier.md'), 'utf8'), /fl: 1/);
  await page.unroute('**/api/city', holdCity);
  await page.reload();
  await page.waitForFunction(() => window.Helios && Helios.current.section && !Helios.booting && Helios.agents.get('courier'));
  await page.evaluate(() => Helios.navigate('agents', 'b-print'));
  await main.getByText('Darkroom', { exact: false }).first().waitFor();
  await main.getByText('Which prints sell best', { exact: false }).first().waitFor();
  await page.waitForFunction(() => Helios.agents.get('courier').fl === 1);

  // Buildings on their own: build one with no agent, add and remove a floor, delete it. A built-in agent can be deleted.
  await page.evaluate(() => Helios.navigate('agents', 'city'));
  await main.locator('[data-ac="new-building"]').click();
  const by = page.locator('dialog[open]');
  await by.locator('[name="bname"]').fill('Annex');
  await by.locator('[name="fname"]').fill('Front desk');
  await by.getByRole('button', { name: 'Build it' }).click();
  await page.waitForFunction(() => Helios.current.page === 'b-annex');
  await main.locator('[data-ac="add-floor"]').click();
  await page.locator('dialog[open] [name="fname"]').fill('Back office');
  await page.locator('dialog[open]').getByRole('button', { name: 'Add floor' }).click();
  await main.getByText('Back office', { exact: false }).first().waitFor();
  await main.locator('[data-ac="drop-floor"]').first().click();
  await page.waitForFunction(() => document.querySelectorAll('#main-scroll [data-ac="drop-floor"]').length === 0);
  await main.locator('[data-ac="delete-building"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Delete building' }).click();
  await page.waitForFunction(() => Helios.current.page === 'city' && !Helios.sections.find(s => s.id === 'agents').tree.find(n => n.label === 'Buildings').items.some(b => b.label === 'Annex'));
  assert.doesNotMatch(await readFile(join(vault, 'Helios/System/Buildings.md'), 'utf8'), /Annex/);
  await page.evaluate(() => Helios.agents.open('lister'));
  await main.locator('[data-ac="delete"][data-id="lister"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Delete agent' }).click();
  await page.waitForFunction(() => !Helios.agents.list().some(a => a.id === 'lister'));

  // Permissions read the brain's decision.
  assert.equal(await page.evaluate(() => Helios.policy.decision('recruiter', 'send')), 'deny');
  assert.equal(await page.evaluate(() => Helios.policy.decision('courier', 'read')), 'ask', 'a new agent asks even to read');

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('agent-city-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
