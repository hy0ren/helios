#!/usr/bin/env node
/* Notifications and the Activity log in live mode, from real event-log lines on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/notify-log-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

// Log lines at fixed local times: two runs overnight (yesterday 11:30 PM, today 2:10 AM) and one this afternoon.
const two = n => String(n).padStart(2, '0'), now = new Date();
const local = (dayOffset, h, m) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, m);
const dayKey = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const lines = {};
const ev = (at, e) => { (lines[dayKey(at)] ||= []).push(JSON.stringify({ id: crypto.randomUUID(), at: at.toISOString(), ...e })); };
const job = (id, at, task, out, steps) => {
  ev(at, { type: 'run', jobId: id, agent: 'scout', by: 'Scout', tool: 'claude', model: 'sonnet', outcome: 'run', title: task });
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
const port = await freePort();
const env = { ...process.env, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', serviceWorkers: 'block' });   // a service worker's requests skip page.route
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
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

  // The filters stay out of reach until their ui-sdk code has loaded: a press before that would be lost.
  const { promise: loaded, resolve: load } = Promise.withResolvers();
  await page.route(/\/ui-sdk\/.*toggle/, async route => { await loaded; await route.continue(); });
  await page.evaluate(() => Helios.navigate('command','timeline'));
  const query = main.getByRole('searchbox',{name:'Search history'});
  try {
    await main.locator('[data-kinds] button',{hasText:'Jobs 3'}).waitFor({state:'attached'});
    assert.equal(await page.evaluate(() => !!customElements.get('ui-toggle')), false, 'the filter code is still loading');
    assert.equal(await main.getByRole('button',{name:'Jobs 3',exact:true}).count(), 0, 'filters wait until they work');
  } finally { load(); }
  await main.getByRole('button',{name:'Jobs 3',exact:true}).press('Enter');
  await main.getByText('Showing 3 of 3 events.').waitFor();
  assert.equal(await main.locator('[data-history-rows] article').count(),3);
  await main.getByRole('button',{name:'Jobs 3',exact:true}).press('Space');
  await query.fill('hoodie');
  await query.press('Enter');
  await main.getByText('Showing 1 of 1 event.').waitFor();
  assert.equal(await main.getByRole('link',{name:/Price the hoodie line/}).getAttribute('href'),'#/command/log?job=job-aaaaaaaa-0000-0000-0000-000000000003');
  await main.getByText('Review result',{exact:true}).click();
  await main.getByLabel('Correction or note').fill('Compare like sizes');
  await page.evaluate(() => Helios.data.replace('projects', [...Helios.data.list('projects')]));
  assert.equal(await query.inputValue(), 'hoodie', 'a project refresh keeps the search and correction draft');
  await main.getByRole('button',{name:'Accepted',exact:true}).click();
  await main.getByText('accepted — Compare like sizes').waitFor();
  await main.locator('.history-stats > summary').click();
  await main.getByText('Scout — 2 completed, 1 failed').click();
  await main.getByText(/1 accepted, 0 reverted/).waitFor();

  await main.getByText('Selected models · claude / sonnet × 3').waitFor();
  // A period sums itself up: what finished, what failed and who did it. All of history stays a plain list.
  const sum = main.getByRole('region',{name:'Summary'});
  assert.equal(await sum.count(),0);
  await query.fill(''); await main.getByRole('button',{name:'Past 30 days',exact:true}).press('Enter');
  await sum.getByText(/2 jobs finished, 1 failed/).waitFor();
  await sum.getByText('Scout',{exact:true}).waitFor(); await sum.getByText(/2 finished, 1 failed/).waitFor();
  if (process.env.TIMELINE_SHOT) await page.screenshot({path:process.env.TIMELINE_SHOT,fullPage:true});
  await main.getByLabel('Since').fill(''); await query.fill('hoodie'); await query.press('Enter');
  await main.getByText('Showing 1 of 1 event.').waitFor(); assert.equal(await sum.count(),0);
  // The Timeline also covers jobs outside the client's recent runs.
  await page.evaluate(() => Helios.data.replace('runs', Helios.data.list('runs').filter(r=>!r.x.includes('hoodie'))));
  const archived=page.waitForResponse(r=>r.url().endsWith('/api/activity') && r.request().postDataJSON()?.jobId);
  await main.getByRole('link',{name:/Price the hoodie line/}).press('Enter');
  assert.equal((await archived).status(),200);
  await main.getByText('Edit notes/hoodies.md',{exact:true}).waitFor();
  assert.equal(await main.locator('.lg-row').count(),1);
  await main.getByRole('link',{name:'All runs',exact:true}).click();
  await main.locator('.lg-row',{hasText:'Night scan of 14 brands'}).waitFor();
  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('notify-log-live: PASS');
} finally {
  await browser?.close();
  // Stop the entire fixture process group before removing its temporary home.
  const group = brain.pid, exited = new Promise(ok => brain.exitCode !== null ? ok() : brain.once('exit', ok));
  try { process.kill(-group, 'SIGTERM'); } catch {}
  await exited;
  try { process.kill(-group, 'SIGKILL'); } catch {}
  for (const end = Date.now() + 5000; Date.now() < end; ) {
    try { process.kill(-group, 0); } catch (e) { if (e.code === 'ESRCH') break; }
    await new Promise(ok => setTimeout(ok, 50));
  }
  await rm(work, { recursive: true, force: true });
}
