#!/usr/bin/env node
/* Alerts, memory review, wider search and "what changed", on a real brain with connectors off and a temporary vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/intelligence.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort, settled } from './lib.mjs';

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
const weeklyStart = new Date(day); weeklyStart.setDate(weeklyStart.getDate() - 28);
const weeklyDate = [weeklyStart.getFullYear(), weeklyStart.getMonth() + 1, weeklyStart.getDate()].map(n => String(n).padStart(2, '0')).join('-');
await writeFile(join(work, 'vault/Helios/Calendar/weekly.md'), `---\nid: weekly\ntype: event\ndate: ${weeklyDate}\ntitle: Weekly planning\ncal: personal\ns: 600\ne: 660\nallDay: false\nrepeat: weekly\nsource: {kind: user, ref: fixture}\nsensitivity: local\n---\n`);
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
  const settle = () => settled(page);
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

  await call('POST', '/api/projects', {name:'Attention fixture'});
  await page.waitForFunction(() => Helios.call('GET','/api/projects').then(rows => rows.some(p => p.name === 'Attention fixture')));

  // Alerts: a real overlap, snoozed, brought back and dismissed; the rules are kept.
  await go('briefing', 'alerts');
  const alert = main.getByRole('article', { name: 'Lab review and Dentist overlap tomorrow' }), status = main.locator('.alert-work [data-night-status]');
  await alert.getByText('Lab review runs until 3:00 PM, and Dentist starts at 2:30 PM.').waitFor();
  await alert.getByRole('button', { name: 'Snooze a day' }).press('Enter'); await status.getByText('Alert snoozed.').waitFor(); assert.equal(await alert.count(), 0);
  const refreshed = page.waitForResponse(r => r.url().endsWith('/api/attention') && r.request().method() === 'GET'); await page.evaluate(() => Helios.emit('source', { type: 'events' })); await refreshed; await page.waitForTimeout(200);
  assert.equal(await status.textContent(), 'Alert snoozed.', 'new data arriving doesn’t wipe what his action said'); assert.equal(await alert.count(), 0);
  await main.getByText('Earlier alerts (1)').click(); await main.getByRole('button', { name: /^Bring back/ }).press('Enter'); await alert.waitFor();
  await main.getByText('Choose what to watch').click();
  const routine = main.getByRole('switch', { name: 'Recurring calendar preparation' });
  assert.equal(await routine.getAttribute('aria-checked'), 'false');
  await routine.press('Space'); await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.kinds.routine));
  const prep = main.getByRole('article', {name: 'Prepare for Weekly planning tomorrow'});
  await prep.getByText(/does not confirm attendance/).waitFor();
  assert.equal(await prep.getByRole('link', {name: /Open:/}).getAttribute('href'), '#/briefing/calendar');
  await routine.press('Space'); await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => !a.settings.kinds.routine));
  assert.equal(await main.getByRole('switch', { name: 'Failed watch checks' }).getAttribute('aria-checked'), 'true');
  const overlaps = main.getByRole('switch', { name: 'Overlapping events' }); await overlaps.press('Space'); await alert.waitFor({ state: 'detached' });
  assert.equal((await call('GET', '/api/attention')).settings.kinds.conflict, false); await overlaps.press('Space'); await alert.waitFor();
  const projectChoice = main.getByRole('checkbox', {name:'Attention fixture'});
  await projectChoice.uncheck(); await page.waitForFunction(() => Helios.call('GET','/api/attention').then(a => Array.isArray(a.settings.projectIds) && !a.settings.projectIds.includes('p-attention-fixture')));
  await main.getByRole('button',{name:'Watch all projects'}).click(); await page.waitForFunction(() => Helios.call('GET','/api/attention').then(a => a.settings.projectIds === null));
  assert.equal(await projectChoice.isChecked(),true);
  await main.getByText('Notification rules').click();
  const jobRules = main.getByRole('group',{name:'Failed agent jobs'});
  await jobRules.getByLabel('Priority').selectOption('all');
  await page.waitForFunction(() => Helios.call('GET','/api/attention').then(a => a.settings.notificationRules.job.priority === 'all'));
  await jobRules.getByLabel('Cooldown in hours').fill('12'); await jobRules.getByLabel('Cooldown in hours').press('Tab');
  await page.waitForFunction(() => Helios.call('GET','/api/attention').then(a => a.settings.notificationRules.job.cooldownHours === 12));
  await main.getByText('Notification rules').click();
  const conflictsDays = main.getByRole('spinbutton',{name:'Days to check for conflicts'}); await conflictsDays.fill('5'); await conflictsDays.press('Tab');
  await page.waitForFunction(() => Helios.call('GET','/api/attention').then(a => a.settings.conflictDays === 5));
  const services = main.getByRole('switch', { name: 'Failed scheduled services' });
  assert.equal(await services.getAttribute('aria-checked'), 'false');
  await services.press('Space'); await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.kinds.service));
  const backupHours = main.getByRole('spinbutton', {name:'Hours since a successful backup'});
  await backupHours.fill('12'); await backupHours.press('Tab');
  await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.backupHours === 12));
  const days = main.getByRole('spinbutton', { name: 'Days before a deadline' }); await days.fill('5'); await days.press('Tab');
  await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.deadlineDays === 5));
  await main.getByRole('combobox', { name: 'Quiet from' }).selectOption('21'); await page.waitForFunction(() => Helios.call('GET', '/api/attention').then(a => a.settings.quietFrom === 21));
  await main.getByText('Notification rules').click();
  await sweep('.alert-work', 'alerts');
  await main.getByText('Notification rules').click();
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
  await search.getByLabel('Search everything or type a command').fill('Show decisions about databases');
  await results.filter({hasText:'Use Postgres'}).getByText(/Related concept in decision/).waitFor();
  await search.getByLabel('Search everything or type a command').fill('store'); await results.filter({ hasText: 'Matched title' }).first().waitFor();
  await search.getByLabel('Show').selectOption('Decisions'); await page.waitForFunction(() => [...document.querySelectorAll('.global-search [role=option] .search-type')].every(n => n.textContent === 'Decision'));
  await search.getByLabel('Changed').selectOption('Past week'); await results.filter({ hasText: 'Use Postgres' }).waitFor();
  assert.deepEqual(await page.evaluate(() => axe.run('.global-search', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => [v.id, v.nodes[0].failureSummary]))), []);
  if (shots) await page.screenshot({ path: join(shots, 'search.png'), animations: 'disabled' });
  await results.filter({ hasText: 'Use Postgres' }).click(); await page.waitForFunction(() => Helios.current.page === 'missions'); await main.getByText('Backups are simpler').first().waitFor();

  // Filters the brain answers: who or what it's about, how private it is, and when the file last changed.
  const put = (path, fm, body) => mkdir(dirname(join(work, 'vault/Helios', path)), { recursive: true }).then(() => writeFile(join(work, 'vault/Helios', path),
    `---\n${Object.entries({ created: '"2026-10-24T09:00:00Z"', updated: '"2026-10-24T09:00:00Z"', source: '{kind: user, ref: fixture}', ...fm }).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}\n`));
  await put('People/mira.md', { id: 'mira', type: 'person', name: 'Mira Vale', circle: 'Friends', cadence: 14, sensitivity: 'local' }, 'Met at the print shop.');
  await put('Projects/Atlas/Project.md', { id: 'atlas', type: 'project', name: 'Atlas', status: 'active', steps: '[]', next: 'Print it', sensitivity: 'cloud' }, 'A print shop catalogue.');
  await put('Knowledge/letterpress.md', { id: 'letterpress', type: 'note', title: 'Letterpress basics', sensitivity: 'cloud' }, 'Mira Vale runs the print shop.');
  await put('Knowledge/diary.md', { id: 'diary', type: 'note', title: 'Print diary', sensitivity: 'local' }, 'The print shop was closed.');
  await put('Knowledge/old-ink.md', { id: 'old-ink', type: 'note', title: 'Old ink', sensitivity: 'cloud' }, 'Ink from the print shop.');
  await utimes(join(work, 'vault/Helios/Knowledge/old-ink.md'), new Date(2026, 0, 2), new Date(2026, 0, 2));
  await page.waitForFunction(() => Helios.data.list('people').some(p => p.id === 'mira') && Helios.data.list('projects').some(p => p.id === 'atlas'));
  const titles = async want => { await page.waitForFunction(w => JSON.stringify([...document.querySelectorAll('.global-search [role=option] b')].map(n => n.textContent).sort()) === w, JSON.stringify([...want].sort()))
    .catch(async e => { throw new Error(`wanted ${want}, got ${await results.locator('b').allTextContents()}: ${e.message}`); }); };
  const pickAbout = search.getByLabel('About'), privacy = search.getByLabel('Privacy'), box = search.getByLabel('Search everything or type a command');
  await page.evaluate(() => Helios.search.open('print shop')); await results.filter({ hasText: 'Print diary' }).waitFor();
  await privacy.selectOption('Only this Mac'); await titles(['Mira Vale', 'Print diary']);
  await privacy.selectOption('Cloud allowed'); await titles(['Atlas', 'Letterpress basics', 'Old ink']);
  await search.getByLabel('Changed').selectOption('Past week'); await titles(['Atlas', 'Letterpress basics']);
  await privacy.selectOption('Any level'); await results.filter({ hasText: 'Print diary' }).waitFor(); assert.equal(await results.filter({ hasText: 'Old ink' }).count(), 0, 'notes follow the date filter too');
  // Missions, memories and agent work carry a level too, so the Sensitivity filter keeps the ones that match it.
  await call('POST', '/api/memory', { action: 'add', topic: 'Quokka cloud', text: 'quokka', cloud: true }); await call('POST', '/api/memory', { action: 'add', topic: 'Quokka private', text: 'quokka', cloud: false });
  const sensitivity = search.locator('[data-search-sensitivity]'), quokka = want => page.waitForFunction(w => JSON.stringify([...document.querySelectorAll('#global-search-results [role=option] b')].map(x => x.textContent).filter(t => t.startsWith('Quokka')).sort()) === JSON.stringify(w), want);
  await search.locator('[data-search-since]').selectOption('Any time'); await search.locator('[data-search-about]').selectOption({ index: 0 }); await box.fill('quokka'); await quokka(['Quokka cloud', 'Quokka private']);
  await sensitivity.selectOption('local'); await quokka(['Quokka private']); await sensitivity.selectOption('cloud'); await quokka(['Quokka cloud']);
  await sensitivity.selectOption(''); await quokka(['Quokka cloud', 'Quokka private']); await box.fill('print shop');
  await search.getByLabel('Changed').selectOption('Any time'); await pickAbout.selectOption('Mira Vale'); await titles(['Letterpress basics', 'Mira Vale']);
  await box.fill(''); await titles(['Letterpress basics', 'Mira Vale']);
  await sweep('.global-search', 'search-filters');
  await search.getByLabel('Show').selectOption('People'); await titles(['Mira Vale']);
  await box.press('Enter'); await page.waitForFunction(() => Helios.current.section !== 'missions' && !document.querySelector('.search-note-reader')); await main.getByText('Mira Vale').first().waitFor();

  // Today: the brain's note is fixture text; what changed counts real work, and "Mark as seen" starts it again.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route('**/api/notes?folder=Briefings/Daily', route => route.fulfill({ json: [{ id: 'briefing-x', path: 'Briefings/Daily/x.md', date: new Date().toLocaleDateString('en-CA'), headline: 'A quiet day', body: 'Nothing urgent.' }] }));
  await page.route('**/api/briefing/commitments', route => route.fulfill({json:{items:[{title:'Undated fixture',due:'',source:'Fixture',path:'Fixture.md'},{title:'Overdue fixture',due:'2000-01-01',source:'Fixture',path:'Fixture.md'}],unavailable:[]}}));
  await go('briefing', 'today'); const changes = main.locator('#briefing-changes');
  // The live priorities label follows the local clock across the three briefing periods.
  await main.locator('#briefing-priorities').getByText('Overdue fixture').waitFor();
  const ordered = await main.locator('#briefing-priorities').innerText();
  assert(ordered.indexOf('Overdue fixture') < ordered.indexOf('Undated fixture'), 'overdue work precedes undated work');
  await page.evaluate(() => { window.RealDate = Date; });
  for (const [hour, label] of [[9, 'Priorities'], [14, 'This afternoon'], [19, 'Tonight and tomorrow']]) {
    await page.evaluate(hour => { const Original = window.RealDate; const fixed = new Original(); fixed.setHours(hour, 0, 0, 0); window.Date = class extends Original { constructor(...args) { super(...(args.length ? args : [fixed.getTime()])); } static now() { return fixed.getTime(); } }; Helios.rerender(); }, hour);
    await main.locator('#briefing-priorities').getByText(label, {exact:true}).waitFor();
  }
  await page.evaluate(() => { window.Date = window.RealDate; delete window.RealDate; });

  await changes.getByText('Use Postgres — Backups are simpler').waitFor(); await changes.getByText(/1 decision.*in the past day\./).waitFor();
  await changes.getByRole('button', { name: 'Mark as seen' }).click(); await changes.getByText('Nothing new.').waitFor();
  await main.getByText('Choose sections').click(); await main.getByLabel('Markets', { exact: true }).uncheck();
  await page.waitForFunction(() => ![...document.querySelectorAll('.sec-briefing h2')].some(n => n.textContent.trim() === 'Markets')); assert.equal(await main.getByLabel('Markets', { exact: true }).isChecked(), false);
  await main.getByLabel('Markets', { exact: true }).check();
  if (shots) await page.screenshot({ path: join(shots, 'today.png'), animations: 'disabled', fullPage: true });
  assert.deepEqual(await page.evaluate(() => axe.run('#briefing-changes, .br-sections', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => v.id))), []);

  // Timeline: only this mission, compared with the time before.
  await go('command', 'timeline'); await main.locator('ui-select[name=mission] ui-select-item', { hasText: 'Launch the store' }).waitFor({ state: 'attached' });
  await main.getByRole('combobox', { name: 'Mission', exact: true }).click();
  await main.getByRole('option', { name: 'Launch the store', exact: true }).click(); await main.getByLabel('Since').fill(`${new Date(Date.now() - 864e5).toLocaleDateString('en-CA')}T00:00`); await main.getByRole('button', { name: 'Search', exact: true }).click();
  await main.getByText(/decision 1 \(was 0\)/).waitFor(); await main.getByText('Showing 2 of 2 events.').waitFor();
  const sum = main.getByRole('region', { name: 'Summary' }); await sum.getByText('1 decision made.').waitFor(); await sum.getByRole('link', { name: /Use Postgres — Backups are simpler/ }).waitFor();
  await main.getByRole('combobox', { name: 'Mission', exact: true }).click(); await main.getByRole('option', { name: 'Any mission', exact: true }).click();
  await main.getByRole('button', { name: 'Past 7 days' }).click(); await sum.waitFor();
  assert.equal(await main.getByLabel('Since').inputValue(), await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 7); return d.toLocaleDateString('en-CA') + 'T00:00'; }));
  if (shots) await page.screenshot({ path: join(shots, 'timeline-summary.png'), animations: 'disabled', fullPage: true });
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

  // What changed: a burst of system events never hides real work, and "Mark as seen" only covers what the page had shown.
  const today = new Date(), logDay = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const record = (title, at, type = 'action') => ({ id: randomUUID(), at: new Date(at).toISOString(), type, title, by: 'Reader' });
  const logged = events => appendFile(join(work, 'vault/Helios/System/Log', logDay + '.jsonl'), events.map(e => JSON.stringify(e) + '\n').join(''));
  await call('POST', '/api/attention', { action: 'checked' });
  const quiet = changes.getByText('Nothing new.');
  await go('briefing', 'today'); await quiet.waitFor();
  await logged([record('Filed the lab notes', Date.now()), ...Array.from({ length: 90 }, () => record('Index refreshed', Date.now() + 1, 'system'))]);
  await go('briefing', 'alerts'); await go('briefing', 'today'); await changes.getByText('Filed the lab notes').waitFor();
  assert.match(await changes.innerText(), /90 system events, 1 action since/);
  await sweep('#briefing-changes', 'changes');
  await page.setViewportSize({ width: 390, height: 844 }); await settle();
  assert.ok(await changes.locator('.lrow').first().evaluate(row => row.querySelector('.lrow-trail').getBoundingClientRect().top < row.querySelector('.lrow-main').getBoundingClientRect().bottom), 'the arrow stays beside its row');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await logged([record('Landed while reading', Date.now())]);
  await changes.getByRole('button', { name: 'Mark as seen' }).click(); await changes.getByText('Landed while reading').waitFor();
  assert.equal(await changes.getByText('Filed the lab notes').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.priority), 'seen', 'focus stays on the button');
  await changes.getByRole('button', { name: 'Mark as seen' }).click(); await quiet.waitFor();
  await logged([record('Index refreshed', Date.now(), 'system')]);
  await go('briefing', 'alerts'); await go('briefing', 'today'); await changes.getByText('Only system events.').waitFor();
  // After more than a week a weekday alone would be ambiguous.
  await page.route('**/api/attention', async route => { const r = await route.fetch(), v = await r.json(); await route.fulfill({ response: r, json: { ...v, checkedAt: new Date(2026, 0, 5, 9).toISOString() } }); });
  await go('briefing', 'alerts'); await go('briefing', 'today'); await changes.getByText(/since Jan 5, 9:00 AM\./).waitFor(); await page.unroute('**/api/attention');

  // The day's list changes with the clock: tomorrow's tasks join it in the evening.
  const due = new Date(); due.setDate(due.getDate() + 1); const next = [due.getFullYear(), due.getMonth() + 1, due.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  await page.route('**/api/briefing/commitments', route => route.fulfill({ json: { items: [{ title: 'Return the library book', due: next, source: 'Reminders' }], unavailable: [] } }));
  for (const [hour, title, tasks] of [[9, 'Priorities', 0], [13, 'This afternoon', 0], [18, 'Tonight and tomorrow', 1]]) {
    const at = new Date(); at.setHours(hour, 0, 0, 0); await page.clock.setFixedTime(at);
    await go('briefing', 'alerts'); await go('briefing', 'today');
    const list = main.locator('#briefing-priorities'); await list.getByText(title, { exact: true }).waitFor();
    assert.equal(await list.getByText('Return the library book').count(), tasks, title);
  }

  assert.deepEqual(errors, []); console.log('PASS intelligence');
} finally { await browser?.close(); brain.kill(); await new Promise(ok => brain.exitCode !== null ? ok() : brain.once('exit', ok)); await rm(work, { recursive: true, force: true }); }
