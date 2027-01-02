#!/usr/bin/env node
/* Briefings, Connectors and Calendar in live mode against a real brain on a temp vault with fixture notes.
   Sign-in and the send step-up use a Chrome DevTools virtual authenticator; Google is never contacted
   (sends and calendar writes are intercepted at the page's network layer).
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/briefing-live.mjs */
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

const work = await mkdtemp(join(tmpdir(), 'helios-briefing-live-'));
const vault = join(work, 'vault'), home = join(work, 'home'), root = join(vault, 'Helios');
const mailId = 'mail-' + 'a'.repeat(64);
const note = (fm, body = '') => `---\n${fm.trim()}\ncreated: "2026-10-28T05:30:00Z"\nupdated: "2026-10-28T05:30:00Z"\n---\n${body}`;
const fixtureDay = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pastLabel = new Date(fixtureDay(-1) + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const rawFiles = {
  'Reminders/Work.md': note(`
id: reminders-work
type: reminders
sensitivity: local
source: {kind: service, ref: "reminders:work"}`, '- [ ] Send Alex the revised figures (due 2026-10-27)\n- [x] Completed task\n  private annotation'),
  'Todoist/Lab.md': note(`
id: todoist-lab
type: todoist
sensitivity: local
source: {kind: service, ref: "todoist:lab"}`, `- [ ] File the lab report (due 2026-10-28)
- [ ] Call the courier (due 2026-10-28 09:15)
- [ ] Check sample LAB-33802020-015030293072791840297634024279
- [ ] Future lab task (due ${fixtureDay(1)})`),
  'Projects/Old lab/Project.md': note(`
id: p-old-lab
type: project
sensitivity: local
source: {kind: user, ref: lab}
name: Old lab
status: active
steps: []
next: Recheck the samples`).replace('updated: "2026-10-28T05:30:00Z"', 'updated: "2024-03-01T08:00:00Z"'),
  'Calendar/next.md': note(`
id: next
type: event
sensitivity: local
source: {kind: service, ref: gcal}
date: "${fixtureDay(1)}"
title: Lab meeting
cal: school
s: 615
e: 675
notes: Bring the red folder`),
  'Briefings/Daily/2026-10-28.md': note(`
id: briefing-2026-10-28
type: briefing
sensitivity: local
source: {kind: service, ref: herald}
date: "2026-10-28"
headline: A quiet Wednesday with one reply due
mail: [{id: ${mailId}, from: Alex Kim, subj: "Lunch?", due: "", draft: "Sure, Thursday works."}]
today: []
markets: [{sym: "^spx", pct: 0.5}]
gold: -0.2
holdings: {total: 2500, dayPct: 1.2}
news: [{title: Trade deal signed, why: Prices may ease., link: "https://bbc.test/1", source: BBC World}]
wellness: []
people: []`, 'Alex asked about lunch; a draft is ready.\n\nMarkets closed up.\n'),
  'Briefings/Daily/2026-10-27.md': note(`
id: briefing-2026-10-27
type: briefing
sensitivity: local
source: {kind: service, ref: herald}
date: "2026-10-27"
headline: Tuesday was steady
mail: []
today: []
markets: []
gold: null
holdings: {total: 0, dayPct: null}
news: []
wellness: []
people: []`, 'Nothing pressing.\n'),
  [`Mail/${mailId}.md`]: note(`
id: ${mailId}
type: mail
sensitivity: local
source: {kind: service, ref: "gmail:x"}
from: Alex Kim <alex@example.test>
when: "2026-10-28T04:00:00.000Z"
subj: "Lunch?"
sum: Wants lunch Thursday.
due: null
urgent: false
needsReply: true
version: v1
status: draft
payload: {account: owner@example.test, threadId: t1, to: desk@example.test, subject: "Re: Lunch?", messageId: "<m1@example.test>", references: "", body: "Sure, Thursday works."}`, 'Wants lunch Thursday.\n'),
  'System/Connectors.md': note(`
id: connectors
type: connectors
sensitivity: local
source: {kind: vault, ref: System/Connectors.md}
connectors: [{id: gmail, name: Gmail, logo: mail, what: Inbox summaries and reviewed replies, pillars: [Professional], tier: summary, access: Read inbox, every: every 15m, need: Sign in again, needKey: k1, last: "", next: "", expiry: ""}]`),
};
const files = Object.fromEntries(Object.entries(rawFiles).map(([path, text]) => [path.replaceAll('2026-10-28', fixtureDay(0)).replaceAll('2026-10-27', fixtureDay(-1)), text.replaceAll('2026-10-28', fixtureDay(0)).replaceAll('2026-10-27', fixtureDay(-1))]));
for (const [path, text] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    const Original = window.EventSource;
    window.EventSource = class extends Original { constructor(...args) { super(...args); (window.testStreams ||= []).push(this); } };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  const sends = [], writes = [];
  await page.route('**/api/mail/*/send', async r => { sends.push({ headers: r.request().headers(), body: r.request().postDataJSON() }); await r.fulfill({ json: { id: mailId, status: 'sent' } }); });
  await page.route('**/api/events', async r => { if (r.request().method() !== 'POST') return r.continue(); writes.push(r.request().postDataJSON()); await r.fulfill({ status: 201, json: { id: 'ev-' + 'b'.repeat(32) } }); });

  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.data.list('mail').length === 1);

  // Today: Herald's note, not sample content.
  const scheduled = [];
  await page.route('**/api/overnight', async route => {
    if (route.request().method() !== 'GET') scheduled.push(route.request().postData());
    await route.fulfill({ json: {
      choices: [{ agent: 'fixture', label: 'Fixture', tool: 'Local coder' }],
      items: [{ id:'finished', task:'Review the build report', state:'done', label:'Fixture', tool:'Local coder',
        at:new Date().toISOString(), updatedAt:new Date().toISOString() }]
    } });
  });
  await page.route('**/api/approvals', route => route.fulfill({ json: [{ id:'pending', by:'Researcher', action:'install', detail:'Library helper' }] }));
  let failDaily = true;
  await page.route('**/api/notes?folder=Briefings/Daily', r => failDaily ? r.fulfill({ status: 503, json: { error: 'Fixture daily unavailable' } }) : r.continue());
  await page.clock.setFixedTime(new Date(`${fixtureDay(0)}T12:00:00`));
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  const main = page.locator('#main-scroll');
  await main.getByText(/Fixture daily unavailable/).waitFor();
  failDaily = false;
  await main.getByRole('button', { name: 'Retry', exact: true }).click();
  await main.getByText('A quiet Wednesday with one reply due').waitFor().catch(async e => { console.error('PAGE:', (await main.textContent()).slice(0, 600), errors, await page.evaluate(() => JSON.stringify(Helios.state.briefing))); throw e; });
  for (const s of ['Lunch?', 'Trade deal signed', 'Prices may ease.', 'Alex asked about lunch']) await main.getByText(s, { exact: false }).first().waitFor();
  assert.equal(await main.locator('.page-sample').count(), 0, 'Today is live, not Sample');
  const priorities = main.locator('#briefing-priorities');
  await priorities.getByText('Send Alex the revised figures').waitFor();
  assert.match(await priorities.innerText(), /Overdue/);
  assert.doesNotMatch(await priorities.innerText(), /Completed task|private annotation/);
  assert.match(await priorities.innerText(), /Researcher/);
  assert.match(await priorities.innerText(), /Bring the red folder/);
  assert.match(await priorities.innerText(), /Recheck the samples/);
  assert.match(await priorities.innerText(), /Review the build report/);
  await priorities.getByRole('button', {name:/Send Alex the revised figures/}).press('Enter');
  const evidence = page.getByRole('dialog', {name:'Vault note'});
  await evidence.getByText('Reminders/Work.md').waitFor();
  await evidence.getByRole('button', { name:'Close' }).click();
  if (process.env.BRIEFING_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BRIEFING_SCREENSHOT_DIR, 'priorities-desktop.png') });
  if (await page.evaluate(() => Helios.panel.isOpen())) await page.locator('#tb-panel').click();
  await page.setViewportSize({ width:390, height:844 });
  // From 5 PM the page looks ahead, so tomorrow's lab task joins the list.
  const evening = await page.evaluate(() => new Date().getHours() >= 17);
  const moreTasks = priorities.getByRole('button', { name: `${evening ? 3 : 2} more tasks`, exact: true });
  const report = priorities.getByRole('button', {name:/File the lab report/});
  assert.ok(await priorities.getByRole('button', { name:/Call the courier.*09:15/ }).isVisible(), 'timed commitments precede date-only tasks on the same day');
  assert.equal(await report.isVisible(),false);
  await moreTasks.press('Enter');
  await report.waitFor();
  assert.equal(await moreTasks.getAttribute('aria-expanded'),'true');
  assert.equal(/Future lab task/.test(await priorities.innerText()), evening, 'tomorrow’s task shows only in the evening');
  await page.evaluate(() => Helios.rerender());
  await report.waitFor();
  await report.click();
  await evidence.getByText('Todoist/Lab.md').waitFor();
  await evidence.getByRole('button', {name:'Close'}).click();
  await page.setViewportSize({width:320,height:740});
  if (process.env.BRIEFING_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BRIEFING_SCREENSHOT_DIR, 'priorities-expanded.png') });
  assert.ok(await priorities.evaluate(el => [...el.querySelectorAll('button.lrow, a.lrow, ui-collapsible-trigger button')].every(n => {
    const box = n.getBoundingClientRect();
    return box.height >= 44 && box.left >= 0 && box.right <= innerWidth && n.scrollWidth <= n.clientWidth + 1;
  })), 'all expanded phone priorities fit and are easy to tap');
  await moreTasks.click();
  await report.waitFor({state:'hidden'});
  await page.setViewportSize({width:390,height:844});
  if (process.env.BRIEFING_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BRIEFING_SCREENSHOT_DIR, 'priorities-phone.png') });
  assert(await priorities.evaluate(el => [el, ...el.querySelectorAll('.lrow,.lrow-title,.lrow-desc')].every(n => n.scrollWidth <= n.clientWidth + (n === el ? 11 : 1))), 'priority text wraps on phones');   // a row's hover fill reaches 10px past the section
  await priorities.getByRole('button', {name:/Draft a project review checklist/}).click();
  const draft = page.getByRole('textbox', {name:'Task', exact:true});
  await draft.waitFor();
  assert.match(await draft.inputValue(), /checklist/);
  assert.doesNotMatch(await draft.inputValue(), /Alex|Old lab|samples|red folder/);
  assert.deepEqual(scheduled, [], 'a suggested task stays a draft');
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => Helios.navigate('briefing','today'));
  await priorities.getByText('Send Alex the revised figures').waitFor();
  // Ask about this briefing sends the note itself (the brain reads it and keeps it on a local model).
  let asked = null;
  await page.route('**/api/chat', r => { asked = r.request().postDataJSON(); return r.fulfill({ status: 503, json: { error: 'fixture' } }); });
  await main.getByRole('button', { name: 'Ask about this briefing' }).click();
  for (let i = 0; i < 50 && !asked; i++) await page.waitForTimeout(100);
  assert.ok(asked && asked.context.length === 1 && /^Briefings\/Daily\/[\d-]+\.md$/.test(asked.context[0]), 'the briefing note is the context: ' + JSON.stringify(asked));
  await page.unroute('**/api/chat');

  // Send shows the exact recipient and subject, then asks for the passkey.
  await main.locator('[data-act="send-live"]').click();
  const dlg = page.locator('dialog.dlg');
  await dlg.getByText('desk@example.test').waitFor(); await dlg.getByText('Re: Lunch?').waitFor();
  await dlg.locator('button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#main-scroll').textContent.includes('Sent'));
  assert.equal(sends.length, 1); assert.deepEqual(sends[0].body, { version: 'v1' }); assert.ok(sends[0].headers['x-helios-stepup'], 'step-up token sent');

  // Past briefings in the tree come from the vault.
  await page.locator('#tree').getByText(pastLabel).click();
  await main.getByText('Tuesday was steady').waitFor();
  assert.equal(await priorities.count(),0, 'past briefings never include current priorities');

  // Briefing caches follow actual vault note events while the window remains open.
  const dailyPath = join(root, `Briefings/Daily/${fixtureDay(0)}.md`);
  const daily = files[`Briefings/Daily/${fixtureDay(0)}.md`];
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  await writeFile(dailyPath, daily.replace('A quiet Wednesday with one reply due', 'Fresh morning reach out').replace('people: []', 'people: [{id: fixture-person, name: Fixture Friend, why: Newly generated reach-out}]'));
  await main.getByText('Fresh morning reach out', { exact: true }).waitFor();
  await main.getByText('Newly generated reach-out', { exact: true }).waitFor();
  // A superseded daily response cannot overwrite a newer note event.
  let heldDaily = false, releaseDaily, capturedDaily;
  const dailyCaptured = new Promise(resolve => { capturedDaily = resolve; });
  const holdDaily = async route => {
    if (heldDaily) return route.continue();
    heldDaily = true;
    const response = await route.fetch(); capturedDaily();
    await new Promise(resolve => { releaseDaily = resolve; });
    await route.fulfill({ response });
  };
  await page.route('**/api/notes?folder=Briefings/Daily', holdDaily);
  await writeFile(dailyPath, daily.replace('A quiet Wednesday with one reply due', 'Outdated daily'));
  await dailyCaptured;
  await writeFile(dailyPath, daily.replace('A quiet Wednesday with one reply due', 'Newest daily'));
  await main.getByText('Newest daily', { exact: true }).waitFor();
  const dailyFinished = page.waitForResponse(r => r.url().includes('/api/notes?folder=Briefings/Daily'));
  releaseDaily(); await (await dailyFinished).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.doesNotMatch(await main.textContent(), /Outdated daily/, 'stale daily response ignored');
  await page.unroute('**/api/notes?folder=Briefings/Daily', holdDaily);

  // The newest old note belongs in Past; Today never promotes it to today's briefing.
  await rm(dailyPath);
  await main.getByText(/Herald hasn.t written a briefing/).waitFor();
  await priorities.getByText('Send Alex the revised figures').waitFor();
  await page.locator('#tree').getByText(pastLabel).waitFor();
  assert.doesNotMatch(await main.textContent(), /Tuesday was steady/);
  await writeFile(dailyPath, daily);
  await main.getByText('A quiet Wednesday with one reply due').waitFor();
  // Weekly/yearly empty caches also invalidate, and failures expose a retry.
  await page.evaluate(() => Helios.navigate('briefing', 'week'));
  await main.getByText('Nothing here yet.').waitFor();
  await mkdir(join(root, 'Briefings/Weekly'), { recursive: true });
  const weekly = note('id: weekly-fixture\ntype: briefing\nsensitivity: local\nsource: {kind: service, ref: herald}\nweekStart: "2026-10-19"\nweekEnd: "2026-10-25"\nevents: 2\nspending: []', 'New weekly review');
  await writeFile(join(root, 'Briefings/Weekly/fixture.md'), weekly);
  await main.getByText('New weekly review', { exact: true }).waitFor();
  await page.evaluate(() => Helios.navigate('briefing', 'year'));
  await main.getByText('Nothing here yet.').waitFor();
  let failYear = true;
  await page.route('**/api/notes?folder=Briefings/Yearly', r => failYear ? r.fulfill({ status: 503, json: { error: 'Fixture year unavailable' } }) : r.continue());
  await mkdir(join(root, 'Briefings/Yearly'), { recursive: true });
  await writeFile(join(root, 'Briefings/Yearly/fixture.md'), note('id: yearly-fixture\ntype: briefing\nsensitivity: local\nsource: {kind: service, ref: herald}\nday: 301\ngoals: [{label: Fixture goal, actual: 2, target: 3, unit: books, status: behind}]'));
  await main.getByText(/Fixture year unavailable/).waitFor();
  failYear = false;
  await main.getByRole('button', { name: 'Retry', exact: true }).click();
  await main.getByText('Fixture goal', { exact: true }).waitFor();
  // A missed note update is recovered when a real SSE connection reopens.
  await page.evaluate(() => { for (const stream of window.testStreams) stream.close(); });
  await writeFile(join(root, 'Briefings/Weekly/fixture.md'), weekly.replace('New weekly review', 'Reconnected weekly review'));
  await page.evaluate(() => Helios.source.poll());
  await page.evaluate(() => Helios.navigate('briefing', 'week'));
  await main.getByText('Reconnected weekly review', { exact: true }).waitFor();
  // The watcher can publish the same save just after the reconnect invalidation.
  const rerenders = await page.waitForFunction(() => {
    const live = Helios.state.briefing.live;
    if (live.refreshing || live.loading.Weekly || !live.notes.Weekly?.some(n => n.body.includes('Reconnected weekly review'))) return false;
    const previous = Helios.call, reads = [];
    Helios.call = (...args) => { if (args[1].startsWith('/api/notes?folder=Briefings/')) reads.push(args[1]); return previous(...args); };
    try { for (let i = 0; i < 5; i++) Helios.rerender(); }
    finally { Helios.call = previous; }
    return reads;
  });
  assert.deepEqual(await rerenders.jsonValue(), [], 'rerenders never refetch settled briefing caches');

  // Connection health: the connector that needs sign-in, with its button.
  await page.evaluate(() => Helios.navigate('connectors', 'health'));
  await main.getByText('Sign in again').first().waitFor();
  assert.ok(await main.locator('[data-cn="reconnect"]').count() >= 1);
  assert.equal(await main.locator('.page-sample').count(), 0, 'Connection health is live');

  // Calendar: a new event goes to the brain's API, not into a fixture.
  await page.evaluate(() => Helios.navigate('briefing', 'calendar'));
  await page.evaluate(() => document.querySelector('[data-c="add"], [data-act="add"]')?.click());
  if (!(await page.locator('dialog.dlg').count())) await main.getByRole('button', { name: /new event|add event/i }).first().click();
  await page.locator('dialog.dlg input[name="title"]').fill('Coffee with Alex');
  await page.locator('dialog.dlg button[type="submit"]').click();
  await page.waitForFunction(() => document.body.textContent.includes('to Google Calendar'));
  assert.equal(writes.length, 1); assert.equal(writes[0].title, 'Coffee with Alex'); assert.equal(writes[0].cal, 'personal');
  // Left open past midnight, the calendar's today moves with the clock.
  const tomorrow = await page.evaluate(() => {
    const Real = Date, off = 864e5;
    window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + off])); } static now() { return Real.now() + off; } };
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.keyboard.press('Escape');
  await main.locator('[data-c="today"]').first().click();
  await page.waitForTimeout(200);
  assert.equal(await main.locator('.cal-col.today').first().getAttribute('data-slot'), tomorrow, 'today follows the clock');

  assert.deepEqual(errors, []);
  console.log('briefing-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
