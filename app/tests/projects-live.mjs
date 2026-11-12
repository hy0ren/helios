#!/usr/bin/env node
/* Projects in live mode against a real brain on a temp vault: the starter projects are folders with Project.md; the
   sidebar and pages come from them; New project makes a folder; checking a step writes Project.md.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/projects-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const work = await mkdtemp(join(tmpdir(), 'helios-proj-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const put = async (rel, fm, body = '') => { await mkdir(dirname(join(vault, 'Helios', rel)), { recursive: true });
  await writeFile(join(vault, 'Helios', rel), `---\n${JSON.stringify({ id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, created: '2026-10-01T00:00:00Z', updated: '2026-10-01T00:00:00Z', ...fm })}\n---\n${body}`); };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');

  await page.waitForFunction(() => Helios.data.list('projects').length === 12);
  assert.ok(await readFile(join(vault, 'Helios/Projects/Posting/Project.md'), 'utf8'));
  const tree = await page.evaluate(() => Helios.sections.find(s => s.id === 'projects').tree.filter(n => n.group).map(g => [g.label, g.items.length]));
  assert.deepEqual(tree, [['Active', 10], ['Past', 2]]);

  await page.evaluate(() => Helios.navigate('projects', 'p-overview'));
  await main.getByText('10 active, 2 past', { exact: false }).waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Projects is live');

  await main.locator('[data-new-project]').click();
  const dlg = page.locator('dialog[open]');
  await dlg.locator('[name="name"]').fill('Kite');
  await dlg.getByRole('button', { name: 'Add project' }).click();
  await page.waitForFunction(() => Helios.current.page === 'p-kite' && document.querySelector('#main-scroll').textContent.includes('Kite'));
  assert.match(await readFile(join(vault, 'Helios/Projects/Kite/Project.md'), 'utf8'), /stage: Planning/);

  await page.evaluate(() => Helios.call('PATCH', '/api/projects/p-posting', { steps: [['Pick three topics', false], ['Set the cadence', false]] }));
  await page.evaluate(() => Helios.navigate('projects', 'p-posting'));
  const steps = main.locator('.pj-checks input[type=checkbox]');
  await steps.nth(1).waitFor();
  const { promise: firstWrite, resolve: writing } = Promise.withResolvers();
  const { promise: held, resolve: release } = Promise.withResolvers();
  let writes = 0;
  await page.route('**/api/projects/p-posting', async route => {
    if (route.request().method() === 'PATCH' && ++writes === 1) { writing(); await held; }
    await route.continue();
  });
  try {
    await steps.first().check();
    await firstWrite;
    await steps.nth(1).check();
  } finally { release(); }
  await page.waitForFunction(() => Helios.data.list('projects').find(p => p.id === 'p-posting').steps.every(([, done]) => done));
  assert.equal((await readFile(join(vault, 'Helios/Projects/Posting/Project.md'), 'utf8')).match(/- true/g)?.length, 2);

  await page.unroute('**/api/projects/p-posting');
  await page.route('**/api/projects/p-posting', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Test save failed"}' }));
  await steps.first().uncheck();
  await page.getByText('Test save failed', { exact: true }).waitFor();
  await page.evaluate(() => Helios.rerender());
  assert.equal(await steps.first().isChecked(), true, 'a failed edit reverts after a rerender');

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('projects-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
