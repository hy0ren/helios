#!/usr/bin/env node
/* Agent city in live mode against a real brain on a temp vault: buildings and floors from /api/city, an agent waiting on an
   approval shows Needs you, New agent writes the agent note, Pause writes the brain, and Permissions shows the brain's policy.
   The agent CLI is the fake-agent fixture. No sudo, no real agent.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/agent-city-live.mjs */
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

const work = await mkdtemp(join(tmpdir(), 'helios-city-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');
  const agent = id => page.evaluate(i => Helios.agents.get(i), id);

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

  // Pause from Schedules writes the agent note.
  await page.evaluate(() => Helios.navigate('agents', 'schedules'));
  await main.locator('[data-ac="pause"][data-id="builder"]').click();
  await page.waitForFunction(() => Helios.agents.get('builder').s === 'off');
  assert.match(await readFile(join(vault, 'Helios/Agents/builder.md'), 'utf8'), /"?paused"?: true/);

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
