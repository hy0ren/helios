#!/usr/bin/env node
/* Model choice in the chat panel against a real brain: the picker shows what each provider uses; Claude, Codex and
   local choices are saved in the brain (System/Models.md) and shared with the CLI.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/model-choices-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-models-live-')), vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };
const omlxRequests = [];
const modelId = 'apetersson/DeepSeek-V4.1-Flash-1214-oQ2h-177GB-Abliterated-MLX';
const fakeKey = 'helios-browser-fixture-only';
const omlx = createServer((req, res) => {
  omlxRequests.push(`${req.method} ${req.url}`);
  res.setHeader('Content-Type', 'application/json');
  if (req.headers.authorization !== `Bearer ${fakeKey}`) { res.writeHead(401).end('{}'); return; }
  res.end(JSON.stringify({ data: [{ id: modelId, max_model_len: 65536 }, { id: 'owner/small' }] }));
});
let browser, brain;
try {
  await new Promise((ok, fail) => { omlx.once('error', fail); omlx.listen(0, '127.0.0.1', ok); });
  await writeFile(join(home, '.env'), `OMLX_API_KEY_IPV4_${omlx.address().port}=${fakeKey}\n`, { mode: 0o600 });
  brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((ok, bad) => { brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section);
  await page.evaluate(() => Helios.panel.open());
  const picker=page.getByRole('group',{name:'Model and intelligence'});
  const option=name=>picker.getByRole('option',{name:typeof name==='string' ? new RegExp('^'+name.replace(/[.]/g,'\\.')+'(,|$)') : name}).first();
  const saved = async () => (await page.evaluate(() => Helios.call('GET', '/api/model-choices'))).choices;
  const open=async()=>{ await page.locator('#hp-model').click(); await picker.getByRole('option').first().waitFor(); };
  const use=async name=>{ await option(name).click(); await picker.getByRole('button',{name:'Use model'}).click(); await picker.waitFor({state:'detached'}); };
  const highlighted=()=>picker.locator('[role=option][aria-selected=true]').getAttribute('aria-label');

  await open();
  const search=picker.getByRole('combobox',{name:'Search models'});
  const mod=process.platform==='darwin'?'Meta':'Control';
  await option('Claude').click();
  assert.match(await highlighted(),/^Claude Sonnet/,'a provider opens at the model it uses');
  await option('Claude Opus').click();
  await search.press(mod+'+Shift+ArrowDown');
  await picker.getByRole('listbox',{name:'Codex models',exact:true}).waitFor();
  await search.press(mod+'+Shift+ArrowUp');
  assert.match(await highlighted(),/^Claude Opus/,'cycling back restores the tentative selection');
  assert.equal((await saved()).claude,'sonnet','keyboard preview does not save a model');
  await search.press('ArrowLeft');
  await picker.getByRole('listbox',{name:'Providers',exact:true}).waitFor();
  await search.press('ArrowRight');
  await picker.getByRole('listbox',{name:'Claude models',exact:true}).waitFor();
  await search.fill('Opus');
  await search.press('End'); await search.press('ArrowLeft');
  assert.equal(await search.evaluate(input=>input.selectionStart),3,'arrow keys still move the search caret');
  await search.fill('');
  await use('Claude Opus');
  assert.equal((await saved()).claude,'opus');
  assert.equal(await page.locator('#hp-model .cc-m').textContent(),'Claude');

  await open();
  await option('Claude').click();
  await option('Claude Haiku').click();
  const star=picker.getByRole('button',{name:'Favorite model',exact:true});
  await star.focus();
  await star.press('Space');
  assert.equal(await star.getAttribute('aria-pressed'),'true');
  assert.match(await picker.getByRole('option').first().getAttribute('aria-label'),/^Claude Haiku/);
  assert.equal((await saved()).claude,'opus','adding a favorite leaves the active model alone');
  await search.press('Escape');
  await open();
  await picker.getByRole('button',{name:'Favorites',exact:true}).click();
  await picker.getByRole('listbox',{name:'Favorite models'}).waitFor();
  assert.equal(await picker.getByRole('option').count(),1);
  await option('Claude Haiku').click();
  assert.equal(await star.getAttribute('aria-pressed'),'true');
  await star.click();
  await picker.getByText('No favorite models.',{exact:true}).waitFor();
  await search.press('ArrowLeft');
  await picker.getByRole('listbox',{name:'Providers',exact:true}).waitFor();
  assert.equal(await picker.getByRole('button',{name:'Favorites',exact:true}).count(),0);
  await search.press('Escape');

  // Codex saves custom IDs typed in the search and keeps them available after a reset.
  await open();
  await search.fill('gpt-5.5-codex');
  const customCodex=/^gpt-5\.5-codex, Custom with Codex/;
  await option(customCodex).click();
  await star.click();
  await search.press('Escape');
  await open();
  await picker.getByRole('button',{name:'Favorites',exact:true}).click();
  await use(customCodex);
  assert.equal((await saved()).codex,'gpt-5.5-codex');
  await page.evaluate(() => Helios.prefs.set('model','Codex'));
  await open();
  await option('Codex').click();
  assert.match(await highlighted(),/^gpt-5\.5-codex/);
  await star.click();
  assert.equal(await star.getAttribute('aria-pressed'),'false');
  await use('Codex, Default');
  assert.equal((await saved()).codex,'');

  await open();
  assert.match(await picker.getByRole('option',{name:/Local$/}).first().getAttribute('aria-label'),/^Qwen3\.8 Flash Next/,'the local model goes by its own name');
  assert.equal(await picker.getByRole('option',{name:/Local (general|coder)/}).count(), 0, 'there is one local model, with no general or coder');
  // Adding a local model: the dialog's fields go to the brain (intercepted here: no Hugging Face from tests).
  let added = null;
  await page.route('**/api/models', r => { if (r.request().method() !== 'POST') return r.continue(); added = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: 'local-small', name: 'Small', role: 'general', state: 'downloading', loaded: false } }); });
  await picker.getByRole('option',{name:/Local$/}).first().click();
  await picker.getByRole('button',{name:'Add local model'}).click();
  await page.locator('dialog.dlg input[name="repo"]').fill('owner/small-GGUF');
  await page.locator('dialog.dlg input[name="file"]').fill('small.gguf');
  await page.locator('dialog.dlg input[name="name"]').fill('Small');
  assert.equal(await page.locator('dialog.dlg select[name="role"]').count(), 0, 'added models are general');
  await page.locator('dialog.dlg button[type="submit"]').click();
  for (let i = 0; i < 50 && !added; i++) await page.waitForTimeout(100);
  assert.deepEqual(added, { repo: 'owner/small-GGUF', file: 'small.gguf', name: 'Small', role: 'general' });
  await page.getByText(/Downloading Small/).first().waitFor();
  await page.unroute('**/api/models');
  await page.evaluate(() => Helios.openSettings('models'));
  await page.getByRole('combobox', { name: 'Local model', exact: true }).waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Local coder model', exact: true }).count(), 0);
  await page.evaluate(() => Helios.closeSettings());
  const baseUrl = `http://127.0.0.1:${omlx.address().port}`;
  const desktopViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { Helios.navigate('command', 'models'); Helios.panel.close(); });
  await page.getByRole('button', { name: 'Add oMLX model' }).click();
  const omlxDialog = page.getByRole('dialog', { name: 'Add oMLX model' });
  assert.equal(await omlxDialog.getByLabel('oMLX address').inputValue(), 'http://127.0.0.1:8000');
  await omlxDialog.getByLabel('oMLX address').fill(baseUrl);
  await page.evaluate(() => Helios.rerender());
  assert.equal(await omlxDialog.count(), 1, 'a page repaint keeps the oMLX dialog open');
  assert.equal(await omlxDialog.getByLabel('oMLX address').inputValue(), baseUrl);
  await omlxDialog.getByRole('button', { name: 'Find models' }).click();
  const modelSelect = omlxDialog.getByRole('combobox', { name: 'Model', exact: true });
  await modelSelect.waitFor();
  await modelSelect.press('Space');
  const flash = page.getByRole('option', { name: modelId, exact: true });
  await flash.waitFor();
  const choiceBounds = await flash.boundingBox();
  assert.ok(choiceBounds.x + choiceBounds.width <= 390);
  await flash.click();
  assert.equal(await omlxDialog.getByLabel('Context size').inputValue(), '65536');
  await omlxDialog.getByLabel('Name', { exact: true }).fill('Flash coder');
  await page.evaluate(() => Helios.data.replace('notes', Helios.data.list('notes')));
  assert.equal(await omlxDialog.getByLabel('Name', { exact: true }).inputValue(), 'Flash coder', 'data landing in the background keeps the open form');
  await omlxDialog.getByRole('combobox', { name: 'Role', exact: true }).press('Space');
  await page.getByRole('option', { name: 'Coder', exact: true }).click();
  await omlxDialog.getByRole('button', { name: 'Add model', exact: true }).click();
  await omlxDialog.waitFor({ state: 'detached' });
  await page.setViewportSize(desktopViewport);
  const addedModel = await page.evaluate(async () => (await Helios.call('GET', '/api/models')).find(m => m.runtime === 'omlx'));
  assert.equal(addedModel.baseUrl, baseUrl);
  assert.equal(addedModel.modelId, modelId);
  assert.equal(addedModel.role, 'coder');
  assert.equal(addedModel.ctx, 65536);
  assert.ok(!JSON.stringify(addedModel).includes(fakeKey));
  assert.ok(!(await readFile(join(vault, 'Helios/System/Models.md'), 'utf8')).includes(fakeKey));
  assert.notEqual((await saved()).coder, addedModel.id, 'adding a model does not select it');
  const connect = page.getByRole('button', { name: 'Connect Flash coder' });
  const disconnect = page.getByRole('button', { name: 'Disconnect Flash coder' });
  const focused = page.locator(':focus');
  await connect.press('Enter');
  const modelRow = page.locator('.sec-command .mdl').filter({ hasText: 'Flash coder' });
  await modelRow.getByText('Ready', { exact: true }).waitFor();
  await disconnect.and(focused).waitFor();
  await disconnect.press('Enter');
  await connect.and(focused).waitFor();
  assert.ok(omlxRequests.length > 0 && omlxRequests.every(path => path === 'GET /v1/models'));
  assert.doesNotMatch(await modelRow.textContent(), /GB|in memory/);
  await page.evaluate(() => Helios.openSettings('models'));
  const coder = page.getByRole('combobox', { name: 'Local coder model', exact: true });
  await coder.getByRole('option', { name: 'Flash coder', exact: true }).waitFor({ state: 'attached' });
  await page.evaluate(() => Helios.closeSettings());
  await page.evaluate(() => { Helios.navigate('command', 'overview'); Helios.panel.open(); });
  await open();
  await option('Flash coder').click();
  await use('Flash coder');
  assert.equal((await saved()).coder, addedModel.id);
  // The exact model survives reopening the picker.
  await page.evaluate(() => Helios.prefs.set('model','Claude'));
  await open();
  assert.match(await highlighted(),/^Claude, Opus/);
  await page.keyboard.press('Enter');
  assert.match(await highlighted(),/^Claude Opus/);
  await page.keyboard.press('Enter'); await picker.waitFor({state:'detached'});
  assert.equal(await page.locator('#hp-model .cc-m').textContent(), 'Claude');
  assert.equal((await saved()).claude, 'opus');
  assert.match(await readFile(join(vault, 'Helios/System/Models.md'), 'utf8'), /claude: opus/);

  await page.evaluate(() => Helios.panel.close());
  const checkout=join(work,'checkout');
  await mkdir(checkout);
  const project=await page.evaluate(async cwd=>{
    const row=await Helios.call('POST','/api/harness/sessions',{cwd,backend:'Claude',mode:'plan'});
    Helios.navigate('chats',row.id);
    return row.id;
  },checkout);
  const projectModel=page.locator('.ws-win.focus [data-wp="model"]');
  await projectModel.click();
  await option('Claude').click();
  const inherited=option(/^Claude, Global default: (?:Claude )?Opus$/);
  await inherited.waitFor({timeout:4000});
  await inherited.click();
  assert.match(await picker.locator('.mp-choice').textContent(),/Opus \(global default\)/);
  await use('Claude Sonnet');
  const config=()=>page.evaluate(id=>Helios.call('GET','/api/harness/sessions/'+id),project);
  assert.equal((await config()).model,'sonnet');
  assert.equal((await saved()).claude,'opus','a project override does not update the global choice');
  await projectModel.click();
  await option('Claude').click();
  await inherited.click();
  await picker.getByRole('button',{name:'Use model'}).click();
  await picker.waitFor({state:'detached'});
  assert.equal((await config()).model,undefined);
  assert.equal((await saved()).claude,'opus');

  for (const viewport of [{width:1024,height:640},{width:390,height:420}]) {
    await page.setViewportSize(viewport);
    const panelToggle=page.getByRole('button',{name:'Show Helios panel',exact:true});
    await panelToggle.click();
    const hidePanel=page.getByRole('button',{name:'Hide Helios panel',exact:true});
    await open();
    await option('Codex').click();
    await picker.getByRole('listbox',{name:'Codex models',exact:true}).waitFor();
    await page.waitForFunction(() => {
      const panel=document.querySelector('#helios-panel').getBoundingClientRect();
      const picker=document.querySelector('#hp-composer .mp').getBoundingClientRect();
      const model=document.querySelector('#hp-model').getBoundingClientRect();
      return picker.height>0 && picker.top>=panel.top && picker.bottom<=model.top && model.bottom<=panel.bottom;
    });
    await picker.getByRole('combobox',{name:'Search models'}).press('Escape');
    await picker.waitFor({state:'detached'});
    if (viewport.width===1024) {
      await page.locator('#scrim').click({position:{x:300,y:200}});
      await panelToggle.waitFor();
    } else {
      await hidePanel.click();
    }
  }
  assert.deepEqual(errors, []);
  console.log('model-choices-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (!brain || brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await new Promise(ok => omlx.close(ok));
  await rm(work, { recursive: true, force: true });
}
