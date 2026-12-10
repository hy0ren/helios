#!/usr/bin/env node
/* Model choice in the chat panel against a real brain: the picker shows what each provider uses; Claude, Codex and
   local choices are saved in the brain (System/Models.md) and shared with the CLI.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/model-choices-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-models-live-')), vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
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
  assert.match(await picker.getByRole('option',{name:/Local general/}).first().getAttribute('aria-label'),/Helios General/);
  assert.equal(await picker.getByRole('option',{name:/Local coder/}).count(), 0, 'Helios General is the only local model offered');
  // Adding a local model: the dialog's fields go to the brain (intercepted here: no Hugging Face from tests).
  let added = null;
  await page.route('**/api/models', r => { if (r.request().method() !== 'POST') return r.continue(); added = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: 'local-small', name: 'Small', role: 'general', state: 'downloading', loaded: false } }); });
  await picker.getByRole('option',{name:/Local general/}).first().click();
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
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
