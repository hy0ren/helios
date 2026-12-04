#!/usr/bin/env node
/* Notifications and the Activity log in live mode, from real event-log lines on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/notify-log-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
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

// Log lines at fixed local times: two runs overnight (yesterday 11:30 PM, today 2:10 AM) and one this afternoon.
const two = n => String(n).padStart(2, '0'), now = new Date();
const local = (dayOffset, h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, m);
const dayKey = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const lines = {};
const ev = (at, e) => { (lines[dayKey(at)] ||= []).push(JSON.stringify({ id: crypto.randomUUID(), at: at.toISOString(), ...e })); };
const job = (id, at, task, out, steps) => {
  ev(at, { type: 'run', jobId: id, agent: 'scout', by: 'Scout', tool: 'claude', outcome: 'run', title: task });
  steps.forEach((s, i) => ev(new Date(at.getTime() + (i + 1) * 60_000), { type: 'run', jobId: id, agent: 'scout', by: 'Scout', title: task, outcome: 'run', steps: [['', s]] }));
  ev(new Date(at.getTime() + 10 * 60_000), { type: 'run', jobId: id, agent: 'scout', by: 'Scout', title: task, outcome: out, ...(out === 'fail' ? { detail: 'Board timed out' } : {}) });
};
job('job-aaaaaaaa-0000-0000-0000-000000000001', local(-1, 23, 30), 'Night scan of 14 brands', 'done', ['WebSearch streetwear prices', 'Write notes/prices.md']);
job('job-aaaaaaaa-0000-0000-0000-000000000002', local(0, 2, 10), 'Recheck 3 boards', 'fail', ['WebFetch board 1']);
job('job-aaaaaaaa-0000-0000-0000-000000000003', local(0, Math.max(now.getHours() - 1, 8), 0), 'Price the hoodie line', 'done', ['WebSearch hoodie prices', 'Edit notes/hoodies.md', 'Write notes/summary.md']);
ev(local(0, Math.max(now.getHours() - 1, 8), 15), { type: 'notify', tone: 'need', source: 'agent', by: 'Ledger', title: 'Ledger needs you', detail: 'Approve a supplier email', link: ['command', 'jobs'] });

const work = await mkdtemp(join(tmpdir(), 'helios-notify-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios/System/Log'), { recursive: true }); await mkdir(home);
for (const [k, l] of Object.entries(lines)) await writeFile(join(vault, `Helios/System/Log/${k}.jsonl`), l.join('\n') + '\n');
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_JOBS_DIR: join(work, 'jobs') };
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
  await page.waitForFunction(() => Helios.current.section && Helios.data.status('notifications').status === 'ready' && Helios.data.status('runs').status === 'ready');
  const main = page.locator('#main-scroll');

  // A notify event lights the bell and shows in Notifications; Mark all read survives a reload.
  // The jobs' recovery on start adds no notifications, so the only unread one is Ledger's (plus the interrupted-free seeds).
  await page.waitForFunction(() => /Alerts, \d+ new/.test(document.getElementById('side-bell').getAttribute('aria-label')));
  await page.evaluate(() => Helios.navigate('command', 'inbox'));
  await main.getByText('Ledger needs you').waitFor();
  await main.getByRole('button', { name: 'Mark all read' }).click();
  await page.waitForFunction(() => document.getElementById('side-bell').getAttribute('aria-label') === 'Alerts');
  await page.reload();
  await page.waitForFunction(() => Helios.current.section && Helios.data.status('notifications').status === 'ready');
  await page.waitForFunction(() => document.getElementById('side-bell').getAttribute('aria-label') === 'Alerts');
  assert.equal(await page.evaluate(() => Helios.notify.unread()), 0, 'read state is in the brain, not the page');

  // The Activity log: finished jobs with their steps, and the Overnight tape counts runs from 11 PM to 7 AM.
  await page.evaluate(() => Helios.navigate('command', 'log'));
  assert.equal(await main.locator('.page-sample').count(), 0, 'Activity log is live');
  const hoodie = main.locator('.lg-row', { hasText: 'Price the hoodie line' });
  await hoodie.waitFor();
  assert.match(await hoodie.locator('.lg-tool').textContent(), /^Claude Code$/);
  await hoodie.locator('.lg-head').click();
  for (const s of ['WebSearch hoodie prices', 'Edit notes/hoodies.md', 'Write notes/summary.md']) await hoodie.getByText(s).waitFor();
  const sub = await main.locator('.page-head .sub').textContent();
  assert.match(sub, /While you slept, agents ran 2 times and 1 failed\./, 'live subtitle counts the runs between 11 PM and 7 AM');

  const inPlace = await page.evaluate(() => {
    const page = document.querySelector('#main-scroll').firstElementChild;
    const rows = Helios.data.list('notifications').map(row => ({ ...row, read: false }));
    Helios.data.replace('notifications', rows);
    return { samePage: document.querySelector('#main-scroll').firstElementChild === page, unread: Helios.notify.unread() };
  });
  assert.deepEqual(inPlace, { samePage: true, unread: 1 }, 'incoming alerts update the badge without replacing the current page');

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('notify-log-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
