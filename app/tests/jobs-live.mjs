#!/usr/bin/env node
/* Jobs in live mode against a real brain on a temp vault. The agent CLI is a fixture (HELIOS_TEST_AGENT_CLI) that calls the
   brain's agent API with its job token, so a panel request, a Needs-you approval (passkey step-up via a virtual authenticator)
   and a cancel all run through the real runner, approvals and API. No sudo, no real agent.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/jobs-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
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

const work = await mkdtemp(join(tmpdir(), 'helios-jobs-live-'));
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
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.data.list('agents').length === 14);
  const main = page.locator('#main-scroll');
  const ask = async text => { await page.locator('#hp-input').fill(text); await page.locator('#hp-send').click(); };

  // A job from the panel: it runs, asks to write outside its workspace, and waits on Daniel.
  await ask('ask Scout to check the hosts file');
  await page.locator('#hp-thread').getByText('Started a job for Scout: check the hosts file. Follow it in Jobs.').waitFor();
  await page.evaluate(() => Helios.navigate('command', 'jobs'));
  const asking = main.locator('.jb-ask', { hasText: 'Scout asks to work outside its workspace' });
  await asking.waitFor();
  assert.match(await asking.textContent(), /Write \/etc\/hosts/);
  assert.equal(await asking.locator('[data-remember]').count(), 0, 'work outside the workspace is never a standing permission');
  assert.equal(await main.locator('.page-sample').count(), 0, 'Jobs is live');
  await main.locator('.lgroup', { hasText: 'Needs you' }).locator('.jb-ask', { hasText: 'Scout asks to work outside its workspace' }).waitFor();

  // Approve: a passkey step-up (virtual authenticator), then the agent carries on and finishes.
  await asking.getByRole('button', { name: 'Approve' }).click();
  await page.locator('.toast', { hasText: 'Approved' }).waitFor();
  await main.locator('.lgroup', { hasText: 'Finished recently' }).locator('[data-job]', { hasText: 'check the hosts file' }).waitFor();
  await main.getByText('Nothing needs you right now.').waitFor();
  const run = await page.evaluate(() => Helios.data.list('runs').find(r => r.x === 'check the hosts file' || r.x === 'Done.' || /hosts/.test(r.x)));
  assert.ok(run && run.steps.length >= 3, 'the run keeps its steps for the Activity log');

  // Allow from now on: a plain policy prompt becomes a saved limit, so the next write doesn't ask.
  await page.evaluate(() => Helios.call('PATCH', '/api/agents/scout', { limits: { 'local.write': 'ask' } }));
  await ask('ask Scout to save a note');
  const saving = main.locator('.jb-ask', { hasText: 'wants to write Projects/scout-' });
  await saving.locator('[data-remember]').check();
  await saving.getByRole('button', { name: 'Approve' }).click();
  await main.locator('.lgroup', { hasText: 'Finished recently' }).locator('[data-job]', { hasText: 'save a note' }).waitFor();
  await ask('ask Scout to save a note again');
  await main.locator('.lgroup', { hasText: 'Finished recently' }).locator('[data-job]', { hasText: 'save a note again' }).waitFor();
  assert.equal(await main.locator('.jb-ask').count(), 0, 'the saved limit answers without asking');

  // Cancel: a running job moves to finished as Cancelled.
  await ask('ask Scout to wait around');
  const live = main.locator('.jb-run', { hasText: 'wait around' });
  await live.waitFor();
  await live.getByRole('button', { name: 'Cancel wait around' }).click();
  await main.locator('.lgroup', { hasText: 'Finished recently' }).locator('[data-job]', { hasText: 'wait around' }).getByText('Cancelled').waitFor();
  await main.getByText('No jobs are running.', { exact: false }).waitFor();

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('jobs-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
