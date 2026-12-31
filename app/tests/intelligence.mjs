#!/usr/bin/env node
/* Alerts, memory review, wider search and "what changed", on a real brain with connectors off and a temporary vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/intelligence.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), chromium = await loadChromium(), shots = process.env.INTELLIGENCE_SHOTS;
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-intelligence-')), home = join(work, 'home'); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HOME: home, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: join(work, 'vault'), HELIOS_KNOWLEDGE_DIR: join(work, 'knowledge'), HELIOS_PORT: String(port) };
const day = new Date(); day.setDate(day.getDate() + 1); const tomorrow = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map(n => String(n).padStart(2, '0')).join('-');
await mkdir(join(work, 'vault/Helios/Calendar'), { recursive: true });
for (const [id, title, s, e] of [['ev-lab', 'Lab review', 840, 900], ['ev-dentist', 'Dentist', 870, 930]]) await writeFile(join(work, 'vault/Helios/Calendar', id + '.md'),
  `---\nid: ${id}\ntype: event\ndate: ${tomorrow}\ntitle: ${title}\ncal: work\ns: ${s}\ne: ${e}\nallDay: false\ncreated: "2026-10-24T09:00:00Z"\nupdated: "2026-10-24T09:00:00Z"\nsource: {kind: user, ref: fixture}\nsensitivity: local\n---\n`);
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }), page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
  const cdp = await context.newCDPSession(page); await addPasskey(cdp);
  await page.goto(`http://localhost:${port}/`); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && !Helios.booting);
  const call = (method, path, body) => page.evaluate(([m, p, b]) => Helios.call(m, p, b), [method, path, body]), main = page.locator('#main-scroll');
  const go = (section, p) => page.evaluate(([s, p]) => Helios.navigate(s, p), [section, p]);
  await page.addScriptTag({ path: axe });
  const settle = () => page.evaluate(async () => {   // theme and layout changes fade: measure once they have settled
    await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
    await Promise.all(document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished.catch(() => {})));
  });
  async function sweep(selector, name) {
    if (await page.evaluate(() => Helios.panel.isOpen())) await page.locator('#tb-panel').click();
    for (const width of [1440, 390, 320]) for (const theme of ['', 'apollo', 'luna']) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 }); await page.evaluate(t => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }, theme);
      await settle();
      assert.deepEqual(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1 ? [] : [...el.querySelectorAll('*')].filter(n => n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(n => n.outerHTML.slice(0, 120)).slice(0, 6)), [], `${name} overflows at ${width} ${theme}`);
      if (width < 600) assert.deepEqual(await page.locator(selector).evaluate(el => [...el.querySelectorAll('button:not(ui-switch button), a.btn, .input, summary')].filter(n => n.offsetParent && n.getBoundingClientRect().height < 43.5).map(n => n.outerHTML.slice(0, 90))), [], `${name} touch ${width}`);
      const found = await page.evaluate(s => axe.run(s, { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => [v.id, ...v.nodes.map(n => n.target + n.failureSummary)])), selector); assert.deepEqual(found, [], `${name} ${width} ${theme}`);
      if (shots) await page.screenshot({ path: join(shots, `${name}-${width}-${theme || 'flight'}.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 1000 }); await page.evaluate(() => { delete document.documentElement.dataset.theme; });
  }

  // Alerts: a real overlap, snoozed, brought back and dismissed; the rules are kept.
  await go('briefing', 'alerts');
  const alert = main.getByRole('article', { name: 'Lab review and Dentist overlap tomorrow' }), status = main.locator('.alert-work [data-night-status]');
  await alert.getByText('Lab review runs until 3:00 PM, and Dentist starts at 2:30 PM.').waitFor();
  await alert.getByRole('button', { name: 'Snooze a day' }).press('Enter'); await status.getByText('Alert snoozed.').waitFor(); assert.equal(await alert.count(), 0);
  await main.getByText('Earlier alerts (1)').click(); await main.getByRole('button', { name: /^Bring back/ }).press('Enter'); await alert.waitFor();
  await main.getByText('Choose what to watch').click();
  const overlaps = main.getByRole('switch', { name: 'Overlapping events' }); await overlaps.press('Space'); await alert.waitFor({ state: 'detached' });
  assert.equal((await call('GET', '/api/attention')).settings.kinds.conflict, false); await overlaps.press('Space'); await alert.waitFor();
  const days = main.getByRole('spinbutton', { name: 'Days before a deadline' }); await days.fill('5'); await days.press('Tab');
  await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.deadlineDays === 5));
  await main.getByRole('combobox', { name: 'Quiet from' }).selectOption('21'); await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.quietFrom === 21));
  await sweep('.alert-work', 'alerts');
  await alert.getByRole('button', { name: 'Dismiss' }).click(); await status.getByText('Alert dismissed.').waitFor(); await main.getByText('Nothing needs you right now.').waitFor();

  // Memory: an end date, a repeat, a switch that stops one being used, and "Still right".
  for (const [topic, text] of [['Commute', 'I take the early train to the lab on Mondays'], ['Mondays', 'I take the early train to the lab on Mondays usually']]) await call('POST', '/api/memory', { action: 'add', topic, text });
  await page.evaluate(() => Helios.openSettings('memory')); const memory = page.locator('.mem-row');
  const commute = memory.filter({ hasText: 'Commute' }).first(); await page.getByText('Repeats Mondays').waitFor();
  await page.getByRole('button', { name: 'Don’t use Mondays' }).press('Enter'); await page.getByText('Not used').waitFor(); await page.getByText('Repeats Mondays').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Edit Commute' }).click(); await page.getByLabel('Stop using after (optional)').fill(tomorrow); await page.getByRole('button', { name: 'Save memory' }).click();
  await commute.getByText(/You confirmed it .* · Until /).waitFor(); assert.equal((await call('GET', '/api/memory')).find(m => m.topic === 'Commute').until, tomorrow);
  assert.deepEqual(await page.evaluate(() => axe.run('.mem-results', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id))), []);
  if (shots) await page.screenshot({ path: join(shots, 'memory.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 }); await settle(); if (shots) await page.screenshot({ path: join(shots, 'memory-390.png'), animations: 'disabled' });
  assert.deepEqual(await page.locator('.mem-results').evaluate(el => [...el.querySelectorAll('*')].filter(n => n.getBoundingClientRect().right > innerWidth + 1).map(n => n.outerHTML.slice(0, 90))), []); await page.setViewportSize({ width: 1440, height: 1000 });

  // Search reaches missions, decisions and memories, says why each matched, and filters by kind and date.
  await page.keyboard.press('Escape'); const { mission: plan } = await call('POST', '/api/missions', { action: 'create', title: 'Launch the store' });
  await call('POST', '/api/missions', { action: 'decision', id: plan.id, revision: plan.revision, text: 'Use Postgres', reason: 'Backups are simpler' });
  const search = page.locator('.global-search'), results = search.getByRole('option');
  await page.evaluate(() => Helios.search.open('why did I choose postgres')); await results.filter({ hasText: 'Use Postgres' }).getByText(/Backups are simpler .* Matched decision/).waitFor();
  await search.getByLabel('Search everything or type a command').fill('store'); await results.filter({ hasText: 'Matched title' }).first().waitFor();
  await search.getByLabel('Show').selectOption('Decisions'); await page.waitForFunction(() => [...document.querySelectorAll('.global-search [role=option] .search-type')].every(n => n.textContent === 'Decision'));
  await search.getByLabel('Changed').selectOption('Past week'); await results.filter({ hasText: 'Use Postgres' }).waitFor();
  assert.deepEqual(await page.evaluate(() => axe.run('.global-search', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => [v.id, v.nodes[0].failureSummary]))), []);
  if (shots) await page.screenshot({ path: join(shots, 'search.png'), animations: 'disabled' });
  await results.filter({ hasText: 'Use Postgres' }).click(); await page.waitForFunction(() => Helios.current.page === 'missions'); await main.getByText('Backups are simpler').first().waitFor();

  // Today: the brain's note is fixture text; what changed counts real work, and "Mark as seen" starts it again.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/notes?folder=Briefings/Daily', route => route.fulfill({ json: [{ id: 'briefing-x', path: 'Briefings/Daily/x.md', date: new Date().toLocaleDateString('en-CA'), headline: 'A quiet day', body: 'Nothing urgent.' }] }));
  await go('briefing', 'today'); const changes = main.locator('#briefing-changes');
  await changes.getByText('Use Postgres — Backups are simpler').waitFor(); await changes.getByText(/1 decision.*in the past day\./).waitFor();
  await changes.getByRole('button', { name: 'Mark as seen' }).click(); await changes.getByText('Nothing new.').waitFor();
  await main.getByText('Choose sections').click(); await main.getByLabel('Markets', { exact: true }).uncheck();
  await page.waitForFunction(() => ![...document.querySelectorAll('.sec-briefing h2')].some(n => n.textContent.trim() === 'Markets')); assert.equal(await main.getByLabel('Markets', { exact: true }).isChecked(), false);
  await main.getByLabel('Markets', { exact: true }).check();
  if (shots) await page.screenshot({ path: join(shots, 'today.png'), animations: 'disabled', fullPage: true });
  assert.deepEqual(await page.evaluate(() => axe.run('#briefing-changes, .br-sections', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id))), []);

  // Timeline: only this mission, compared with the time before.
  await go('command', 'timeline'); const mission = main.locator('.history-view [name=mission]'); await mission.locator('option', { hasText: 'Launch the store' }).waitFor({ state: 'attached' });
  await mission.selectOption({ label: 'Launch the store' }); await main.getByLabel('Since').fill(`${new Date(Date.now() - 864e5).toLocaleDateString('en-CA')}T00:00`); await main.getByRole('button', { name: 'Search', exact: true }).click();
  await main.getByText(/decision 1 \(was 0\)/).waitFor(); await main.getByText('Showing 2 of 2 events.').waitFor();
  await sweep('.history-view', 'timeline');

  // Meetings: prepared from a real event, notes become outcomes, and an outcome becomes a decision in the mission.
  await go('briefing', 'meetings'); await main.getByRole('button', { name: 'Prepare for Lab review' }).click(); await main.getByRole('heading', { name: 'Lab review' }).waitFor();
  await main.getByRole('textbox', { name: 'Notes' }).fill('Decision: Use one store page\nAction: Order labels by 2027-01-08'); await main.getByRole('button', { name: 'Save', exact: true }).click(); await main.getByText('Action, due').waitFor();
  await main.getByRole('button', { name: 'Add to mission: Order labels' }).click(); await main.getByText('In a mission').waitFor(); await main.getByRole('button', { name: 'Add to mission: Use one store page' }).click(); await main.getByText('In a mission').nth(1).waitFor();
  const store = (await call('GET', '/api/missions')).missions[0]; assert.equal(store.decisions.at(-1).text, 'Use one store page'); assert.deepEqual(store.tasks.map(t => [t.title, t.due]), [['Order labels', '2027-01-08']]);
  await main.getByRole('button', { name: 'Summarize on this Mac' }).click(); await main.getByText(/never go to a cloud model/).waitFor();
  await sweep('.meet-work', 'meeting');
  await main.getByRole('link', { name: 'All meetings' }).click(); await main.getByText('2 outcomes').waitFor(); await main.getByRole('textbox', { name: 'Another meeting' }).fill('Store page review'); await main.getByRole('button', { name: 'Prepare', exact: true }).click();
  await main.getByText('Decisions so far').waitFor(); await main.getByRole('button', { name: 'Move to trash' }).click(); await main.getByText('Next seven days').waitFor();

  // What if: moving a deadline changes only the scenario.
  await call('POST', '/api/missions', { action: 'edit', id: store.id, revision: store.revision, title: store.title, objective: store.objective, description: '', criteria: '', priority: 'normal', deadline: tomorrow });
  await go('briefing', 'scenarios'); const hours = main.getByRole('spinbutton', { name: 'Hours left: Launch the store' }); await hours.fill('40'); await hours.press('Tab'); await main.getByText('Misses it').waitFor();
  const shift = main.getByRole('spinbutton', { name: 'Move deadline by days: Launch the store' }); await shift.fill('90'); await shift.press('Tab'); await main.getByText('Fits').waitFor(); assert.equal((await call('GET', '/api/missions')).missions[0].deadline, tomorrow);
  await main.getByRole('textbox', { name: 'Save this what-if as' }).fill('Later launch'); await main.getByRole('button', { name: 'Save scenario' }).click(); await main.getByText('0 of 1 deadlines missed').waitFor();
  await sweep('.meet-work', 'workload');
  await main.getByRole('button', { name: 'Savings' }).click(); await main.getByRole('spinbutton', { name: 'Added each month' }).fill('1000'); await main.getByRole('spinbutton', { name: 'Added each month' }).press('Tab'); await main.getByText(/You’d have put in \$120,000/).waitFor();
  await sweep('.meet-work', 'savings');
  await main.getByRole('button', { name: 'Open Later launch' }).click(); await main.getByText('Fits').waitFor(); await main.getByRole('button', { name: 'Delete Later launch' }).click(); await main.getByText('Scenario moved to the trash.').waitFor();

  // Matches are marked, and a title that looks like markup stays text.
  await call('POST', '/api/missions', { action: 'create', title: 'Fix <b>bold</b> labels', objective: 'Labels read well', description: '', criteria: '', priority: 'normal', plan: false });
  await page.evaluate(() => Helios.search.open('bold labels')); const found = page.locator('.global-search [role=option]', { hasText: 'Fix <b>bold</b> labels' }).first(); await found.waitFor();
  assert.deepEqual(await found.locator('b mark').allInnerTexts(), ['bold', 'labels']); assert.equal(await found.locator('b b').count(), 0); await page.keyboard.press('Escape');
  //NEXT

  assert.deepEqual(errors, []); console.log('PASS intelligence');
} finally { await browser?.close(); brain.kill(); await new Promise(ok => brain.exitCode !== null ? ok() : brain.once('exit', ok)); await rm(work, { recursive: true, force: true }); }
