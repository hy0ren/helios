#!/usr/bin/env node
/* Model choice in the chat panel against a real brain: the model menu shows what each provider uses; Claude, Codex and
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
  const menu = page.locator('.menu.float'), item = name => menu.locator('.menu-item', { hasText: name }).first();
  const saved = async () => (await page.evaluate(() => Helios.call('GET', '/api/model-choices'))).choices;

  // The menu says what each provider uses.
  await page.locator('#hp-model').click();
  await item('Claude').filter({ hasText: 'Sonnet' }).waitFor();
  await item('Local general').filter({ hasText: 'Helios General' }).waitFor();
  // Claude: pick Opus from its list.
  await item('More models').click(); await item('Claude model').click();
  await item('Opus').click();
  await page.waitForFunction(async () => (await Helios.call('GET', '/api/model-choices')).choices.claude === 'opus');
  // Codex: a name typed under Other is saved and listed next time.
  await page.locator('#hp-model').click(); await item('More models').click(); await item('Codex model').click(); await item('Other').click();
  await page.locator('dialog.dlg input[name="model"]').fill('gpt-5.5-codex');
  await page.locator('dialog.dlg button[type="submit"]').click();
  await page.waitForFunction(async () => (await Helios.call('GET', '/api/model-choices')).choices.codex === 'gpt-5.5-codex');
  await page.locator('#hp-model').click(); await item('More models').click(); await item('Codex model').click();
  await item('gpt-5.5-codex').waitFor(); await item('Codex default').click();
  await page.waitForFunction(async () => (await Helios.call('GET', '/api/model-choices')).choices.codex === '');
  // Local: every registry model, with its role.
  await page.locator('#hp-model').click(); await item('More models').click(); await item('Local models').click();
  await item('Helios Coder').filter({ hasText: 'Coder' }).waitFor(); await page.keyboard.press('Escape');
  // Adding a local model: the dialog's fields go to the brain (intercepted here: no Hugging Face from tests).
  let added = null;
  await page.route('**/api/models', r => { if (r.request().method() !== 'POST') return r.continue(); added = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: 'local-small', name: 'Small', role: 'coder', state: 'downloading', loaded: false } }); });
  await page.locator('#hp-model').click(); await item('More models').click(); await item('Local models').click(); await item('Add a local model').click();
  await page.locator('dialog.dlg input[name="repo"]').fill('owner/small-GGUF');
  await page.locator('dialog.dlg input[name="file"]').fill('small.gguf');
  await page.locator('dialog.dlg input[name="name"]').fill('Small');
  await page.locator('dialog.dlg select[name="role"]').selectOption('coder');
  await page.locator('dialog.dlg button[type="submit"]').click();
  for (let i = 0; i < 50 && !added; i++) await page.waitForTimeout(100);
  assert.deepEqual(added, { repo: 'owner/small-GGUF', file: 'small.gguf', name: 'Small', role: 'coder' });
  await page.getByText(/Downloading Small/).first().waitFor();
  await page.unroute('**/api/models');
  // Choosing the backend still works and the menu reflects the saved Claude model.
  await page.locator('#hp-model').click(); await item('Claude').filter({ hasText: 'Opus' }).click();
  assert.equal(await page.locator('#hp-model .cc-m').textContent(), 'Claude');
  assert.equal((await saved()).claude, 'opus');
  assert.match(await readFile(join(vault, 'Helios/System/Models.md'), 'utf8'), /claude: opus/);
  assert.deepEqual(errors, []);
  console.log('model-choices-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
