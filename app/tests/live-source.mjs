#!/usr/bin/env node
/* Live mode against a real brain on a temp vault (no fixtures, no test bypass).
   Sign-in goes through the real screen with a Chrome DevTools virtual WebAuthn authenticator.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/live-source.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();

const built = spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' });
assert.equal(built.status, 0, built.stderr);

const work = await mkdtemp(join(tmpdir(), 'helios-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home };

let brain;
function startBrain() {
  brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  brain.stderr.on('data', d => { err += d; });
  return new Promise((ok, bad) => {
    brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); });
    brain.once('exit', c => bad(new Error('brain exited ' + c + '\n' + err)));
  });
}
const stopBrain = () => new Promise(ok => { if (!brain || brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
const person = (id, name) => `---
id: ${id}
type: person
created: "2026-10-24T09:00:00Z"
updated: "2026-10-24T09:00:00Z"
source: {kind: user, ref: obsidian}
sensitivity: local
name: ${name}
ini: QT
circle: Friendship
lastContact: {at: "2026-10-20T12:00:00.000Z", via: calendar}
line: Met at the lab.
cadence: 14
groups: [College]
bring: []
updates: []
log: []
---
Notes.
`;

let browser;
try {
  const dataDir = join(home, 'Library/Application Support/Helios');
  await mkdir(dataDir, { recursive: true, mode: 0o755 });   /* pre-existing and too open: the brain tightens it */
  await startBrain();
  assert.equal((await stat(dataDir)).mode & 0o777, 0o700, 'data dir is 0700');
  browser = await launchChrome(chromium);
  // Dialogs stay in the page for a moment while they close, so steps look only in the open one: dialog.dlg[open]:not([inert]).
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);

  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section);

  const TYPES = ['agents', 'mail', 'events', 'proposals', 'chats', 'jobs', 'knowledge', 'connectors', 'runs', 'people', 'tools', 'projects', 'training', 'accounts', 'cards', 'holdings', 'transactions', 'notifications', 'notes'];
  await page.waitForFunction(T => T.every(t => Helios.data.status(t).status === 'ready'), TYPES);
  assert.equal(await page.evaluate(T => T.reduce((n, t) => n + (t === 'knowledge' || t === 'agents' || t === 'projects' ? 0 : Helios.data.stored(t).length), 0), TYPES), 0, 'empty vault: no fixture records in live mode');
  await page.waitForFunction(() => Helios.data.stored('projects').length === 12); // the starter projects are notes in the vault, not fixtures
  assert.equal(await page.evaluate(() => Helios.data.stored('agents').length), 16, 'a new vault is seeded with the 13 canon agents, Hermes, the orchestrator and the lead');
  const libraries = await page.evaluate(() => Helios.data.stored('knowledge'));
  assert.deepEqual(libraries.filter(l => !l.suggested).map(l => l.id), ['wikipedia', 'stackoverflow', 'wikimed', 'gutenberg', 'devdocs', 'papers', 'osm']);
  assert.ok(libraries.every(l => l.name && l.status === 'not installed' && l.sizeGB === null && l.updated === null));
  assert.equal(await page.locator('.tb-sample').count(), 0, 'no Sample data chip in live mode');
  assert.ok(await page.evaluate(() => sessionStorage.length === 0 && /^[A-Za-z0-9_-]{43}$/.test(localStorage.getItem('helios.session'))), 'session header token kept in localStorage');

  await page.waitForFunction(() => Date.now() - Helios.conn.syncedAt < 10000);
  const collectionRequests = { events: 0, notes: 0 };
  const countCollection = req => {
    const path = new URL(req.url()).pathname;
    for (const type of Object.keys(collectionRequests)) if (path === `/api/${type}` && req.method() === 'GET') collectionRequests[type]++;
  };
  page.on('request', countCollection);
  const burst = 32;
  await Promise.all(Array.from({ length: burst }, (_, i) => writeFile(join(vault, `Helios/Calendar/live-burst-${i}.md`),
    `---\nid: live-burst-${i}\ntype: event\ndate: 2026-10-24\ntitle: Imported event ${i}\ncal: work\nallDay: true\ncreated: "2026-10-24T09:00:00Z"\nupdated: "2026-10-24T09:00:00Z"\nsource: {kind: user, ref: fixture}\nsensitivity: cloud\n---\nSynthetic calendar note.\n`)));
  await page.waitForFunction(n => Helios.data.stored('events').length === n && Helios.data.status('notes').status === 'ready', burst);
  page.off('request', countCollection);
  for (const [type, count] of Object.entries(collectionRequests)) assert.ok(count > 0 && count < burst, `${type}: ${count} collection requests for ${burst} updates`);

  // Pillars opens on a directory with keyboard navigation.
  await page.getByRole('button', { name: 'Pillars', exact: true }).click();
  const pillars = page.locator('#main-scroll');
  await pillars.getByRole('heading', { name: 'Pillars', exact: true }).waitFor();
  for (const name of ['Professional', 'Social', 'Romantic', 'Financial', 'Wellness']) {
    await pillars.getByRole('link', { name, exact: true }).waitFor();
  }
  await page.waitForFunction(() => {
    const covers = [...document.querySelectorAll('.pillar-cover')];
    return covers.length === 5 && covers.every(image => image.complete && image.naturalWidth > 0);
  });
  await pillars.getByRole('link', { name: 'Credit cards', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => Helios.current.page === 'financial:Credit cards');
  await page.goBack();
  const newPillar = pillars.getByRole('button', { name: 'New pillar', exact: true });
  await newPillar.waitFor();
  assert.equal(await page.evaluate(() => Helios.chat.context('Pillars').forceLocal), true, 'Pillars overview context stays local');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await pillars.getByRole('navigation', { name: 'Pillar pages' }).evaluate(el => el.scrollWidth <= el.clientWidth), true, 'directory fits a phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await newPillar.focus();
  await page.keyboard.press('Enter');
  const pillarDialog = page.getByRole('dialog', { name: 'Add pillar' });
  await pillarDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  // A closing dialog loses its role before it leaves the page and hands focus back: wait for the element.
  await page.waitForFunction(() => !document.querySelector('dialog.dlg'));
  assert.equal(await newPillar.evaluate(el => el === document.activeElement), true, 'Cancel returns focus to New pillar');

  // Every page renders without errors or prototype content on an empty vault.
  const pages = await page.evaluate(() => Helios.sections.flatMap(s => Helios.listPages(s.id).map(p => [s.id, p.id])));
  const prototypeNames = ['Marcus Lee', 'Chris Novak', 'Fathom', 'Kestrel', 'Harbor & Pine', 'Lattice Pay', 'Halyard', 'Brightline', 'Northbeam', 'Chase Sapphire', 'Amex Gold',
    'Ally', 'Fidelity', 'Atlas Knit', 'Anthelios', 'Taylor Kim', 'Northline', 'Fernway', 'Coastline Mfg', 'Kiehl', 'CeraVe', 'Philadelphia', 'Sensodyne', 'FZROX'];
  assert(pages.length > 20);
  const failed = [];
  for (const [s, p] of pages) {
    const before = (await page.locator('#helios-errors').textContent()).length;
    await page.evaluate(([s, p]) => Helios.navigate(s, p), [s, p]);
    await page.waitForFunction(([s, p]) => Helios.current.section === s && Helios.current.page === p, [s, p]);
    const main = page.locator('#main-scroll'), text = await main.textContent();
    assert.deepEqual(prototypeNames.filter(name => text.includes(name)), [], `${s}/${p}: prototype names`);
    assert.equal(await main.locator('.page-sample').count(), 0, `${s}/${p}: Sample badge`);
    const caught = (await page.locator('#helios-errors').textContent()).slice(before).trim();
    if (caught) failed.push(`${s}/${p}: ${caught.split('\n').slice(0, 3).join(' | ')}`);
  }
  assert.deepEqual(failed, [], 'pages that threw on an empty vault');
  // Collection-driven lists show their empty state.
  for (const [s, p] of [['pillars', 'social:Friendship'], ['command', 'inbox'], ['command', 'log']]) {
    await page.evaluate(([s, p]) => Helios.navigate(s, p), [s, p]);
    await page.locator('#main-scroll .empty').first().waitFor();
  }

  // Today reads Herald's notes.
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  await page.locator('#main-scroll', { hasText: "Herald hasn't written a briefing yet" }).waitFor();
  assert.equal(await page.locator('#main-scroll .page-sample').count(), 0, 'Today is live');
  // The prototype's sample days are not briefings in the vault: a direct link says so, with no sample content.
  await page.evaluate(() => Helios.navigate('briefing', 'day-1019'));
  await page.locator('#main-scroll', { hasText: 'This briefing isn’t in your vault.' }).waitFor();
  assert.equal(await page.locator('#main-scroll .page-sample').count() + await page.locator('.tb-sample').count(), 0, 'no sample badge or chip');
  await page.evaluate(() => Helios.navigate('command', 'inbox'));
  await page.waitForFunction(() => Helios.current.page === 'inbox');
  assert.equal(await page.locator('#main-scroll .page-sample').count(), 0, 'no badge on a collection-driven page');
  // The connection popover shows only what the brain reports: no invented latency, agents, models or connector counts.
  await page.waitForFunction(() => Helios.conn.health);
  await page.locator('#tb-conn').click();
  const pop = await page.locator('.conn-pop').textContent();
  assert.doesNotMatch(pop, /\d+\s*ms|Claude Code and Codex online|loaded|\d+ synced|Online, up 4 days/, 'no invented conn values: ' + pop);
  assert.match(pop, /Not connected yet/);
  await page.keyboard.press('Escape');
  await page.locator('.conn-pop').waitFor({ state: 'detached' });
  // Deleting a project asks first, then it leaves the sidebar and collection; its folder waits in the vault trash.
  await page.evaluate(() => Helios.navigate('projects', 'p-drone'));
  await page.locator('[data-pj="delete"]').click();
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]', { hasText: 'Delete project' }).click();
  await page.waitForFunction(() => Helios.current.page === 'p-overview' && !Helios.data.stored('projects').some(p => p.id === 'p-drone'));
  assert.equal(await page.locator('#main-scroll .pj-project-row', { hasText: 'Drone' }).count(), 0);
  assert.equal((await readdir(join(vault, 'Helios/.trash/Projects'))).filter(f => !f.endsWith('.json')).length, 1);
  await page.getByRole('button', { name: 'Open code folder', exact: true }).click();
  const codeFolder = page.getByRole('dialog', { name: 'New project', exact: true });
  await codeFolder.getByText(/absolute path on the Mac running this Brain/).waitFor();
  await codeFolder.getByRole('combobox', { name: 'Git checkouts on this Brain' }).waitFor();
  await codeFolder.getByRole('button', { name: 'Cancel' }).click();
  await codeFolder.waitFor({ state: 'detached' });
  // Sections, pages and notes made in the UI are vault files: they survive a reload, then rename, delete and restore.
  await page.evaluate(() => Helios.dialogs.addSection());
  await page.locator('dialog.dlg[open]:not([inert]) [name="name"]').fill('Travel');
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]').click();
  await page.waitForFunction(() => Helios.current.section === 'u-travel');
  await page.locator('[data-gv="note"]').first().click();
  await page.locator('dialog.dlg[open]:not([inert]) [name="title"]').fill('Packing');
  await page.locator('dialog.dlg[open]:not([inert]) [name="body"]').fill('Umbrella');
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]').click();
  await page.locator('.gv .row-title', { hasText: 'Packing' }).waitFor();
  assert.match(await readFile(join(vault, 'Helios/Spaces/Travel/Home/Packing.md'), 'utf8'), /sensitivity: local[\s\S]*Umbrella/);
  await page.reload();
  await page.waitForFunction(() => window.Helios && Helios.current.section === 'u-travel');
  await page.locator('.gv .row-title', { hasText: 'Packing' }).waitFor();
  await page.locator('[data-gv="rename-space"]').click();
  await page.locator('dialog.dlg[open]:not([inert]) [name="name"]').fill('Trips');
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]').click();
  await page.waitForFunction(() => Helios.sections.some(s => s.label === 'Trips'));
  await page.locator('.gv .row-title', { hasText: 'Packing' }).waitFor();
  await page.locator('[data-gv="del-space"]').click();
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]').click();
  await page.waitForFunction(() => !Helios.sections.some(s => s.user) && Helios.current.section === 'command');
  await page.evaluate(() => Helios.navigate('command', 'trash'));
  await page.locator('#trash-list .lrow-title', { hasText: 'Trips' }).waitFor();
  await page.locator('[data-tr="restore"][aria-label="Restore Trips"]').click();
  await page.waitForFunction(() => Helios.sections.some(s => s.label === 'Trips'));
  await page.locator('[data-tr="purge"][aria-label="Delete Drone for good"]').click();
  await page.locator('dialog.dlg[open]:not([inert]) button[type="submit"]').click();
  await page.locator('#trash-list .lrow-title', { hasText: 'Drone' }).waitFor({ state: 'detached' });
  // A brain older than its code on disk says so, and the banner clears once it's current.
  // The Offline banner outranks this one, so the check can't depend on this machine's real internet.
  await page.route('**/api/health', async r => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), internet: true } }); });
  await page.waitForFunction(() => Helios.conn.settled === 'nominal');
  assert.equal(await page.evaluate(() => Helios.conn.health.restartNeeded), false, 'unchanged code needs no restart');
  await page.evaluate(() => Helios.emit('health', Object.assign(Helios.conn.health, { restartNeeded: true })));
  await page.locator('#conn-banner', { hasText: 'Helios needs a restart' }).waitFor();
  await page.evaluate(() => Helios.emit('health', Object.assign(Helios.conn.health, { restartNeeded: false })));
  await page.locator('#conn-banner').waitFor({ state: 'hidden' });
  await page.unroute('**/api/health');

  // A failed create keeps the draft. A refresh that beats the POST response still lands on the new pillar.
  let createAttempts = 0;
  const createPillar = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    if (++createAttempts === 1) return route.fulfill({ status: 503, json: { error: 'Could not save the pillar. Try again.' } });
    const response = await route.fetch();
    await page.waitForFunction(() => !!Helios.findPage('pillars', 'u-creative'));
    await route.fulfill({ response });
  };
  await page.evaluate(() => Helios.navigate('pillars', 'overview'));
  await page.route('**/api/spaces', createPillar);
  await newPillar.click();
  await pillarDialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Creative');
  await pillarDialog.getByRole('textbox', { name: /^Pages/ }).fill('Writing & editing');
  const savePillar = pillarDialog.getByRole('button', { name: 'Add pillar', exact: true });
  await savePillar.click();
  await pillarDialog.getByRole('alert').getByText('Could not save the pillar. Try again.').waitFor();
  assert.equal(await pillarDialog.getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Creative');
  await savePillar.click();
  await page.waitForFunction(() => Helios.current.page === 'u-creative');
  await page.unroute('**/api/spaces', createPillar);
  await page.locator('#tree [data-page="overview"]').click();
  await pillars.getByRole('link', { name: 'Creative', exact: true }).waitFor();
  await page.reload();
  await pillars.getByRole('link', { name: 'Writing & editing', exact: true }).click();
  await page.waitForFunction(() => Helios.current.page === 'u-creative:writing-editing');
  await pillars.getByRole('button', { name: 'Delete pillar', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete Creative?' }).getByRole('button', { name: 'Delete pillar', exact: true }).click();
  await pillars.getByRole('heading', { name: 'Pillars', exact: true }).waitFor();
  await pillars.getByRole('link', { name: 'Creative', exact: true }).waitFor({ state: 'detached' });

  // An Obsidian edit reaches the open page without a reload.
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await writeFile(join(vault, 'Helios/People/quinn.md'), person('quinn', 'Quinn Tester'));
  await page.locator('#main-scroll', { hasText: 'Quinn Tester' }).waitFor();

  // Brain down: unreachable within 15 s. A note written meanwhile shows after the restart (reload on reconnect).
  // Studio health reads /api/health; its status rows follow H.conn.
  await page.waitForFunction(() => Helios.conn.settled !== 'unreachable' && Helios.conn.health);
  await page.evaluate(() => Helios.navigate('command', 'system'));
  await page.locator('[data-up]', { hasText: /^\d+[dh] \d+[hm]$/ }).waitFor();
  const studio = await page.locator('#main-scroll').textContent();
  assert.doesNotMatch(studio, /4d 6h|116 of 256/, 'no sample Studio readings in live mode');
  await stopBrain();
  const t0 = Date.now();
  await page.locator('#conn-banner[data-conn="unreachable"]:not([hidden])').waitFor({ timeout: 15000 });
  console.log(`unreachable after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.getByRole('region', { name: 'Mac Studio health' }).getByText('Unreachable', { exact: true }).waitFor();
  await page.locator('#main-scroll .row', { hasText: 'No link' }).waitFor();
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await writeFile(join(vault, 'Helios/People/rae.md'), person('rae', 'Rae Offline'));
  await startBrain();
  await page.waitForFunction(() => Helios.conn.settled !== 'unreachable', null, { timeout: 20000 });
  await page.locator('#main-scroll', { hasText: 'Rae Offline' }).waitFor();
  assert.notEqual(await page.locator('#conn-banner').getAttribute('data-conn') === 'unreachable' && await page.locator('#conn-banner').isVisible(), true, 'banner cleared');

  // Skeletons: a slow first load shows placeholders, never an empty page, and they clear when the data lands.
  await page.route('**/api/projects', async r => { await new Promise(ok => setTimeout(ok, 3000)); await r.continue(); });
  await page.reload();
  await page.locator('.sk-page[aria-busy="true"]').waitFor();
  await page.locator('.sk-page').waitFor({ state: 'detached' });
  await page.unroute('**/api/projects');

  // Worth adding: suggestions are grouped with a size, and leave the installed list alone.
  await page.evaluate(() => Helios.navigate('command', 'knowledge'));
  await page.locator('[data-suggested="se-fitness"]').waitFor();
  assert.match(await page.locator('[data-suggested="se-fitness"]').textContent(), /Physical Fitness Stack Exchange[\s\S]*80 MB/);
  assert.equal(await page.locator('[data-library="se-fitness"]').count(), 0);
  await page.locator('[data-add-library="se-fitness"]').click();
  await page.locator('dialog[open]').getByText('About 80 MB').waitFor();
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);

  // An uncaught failure is said out loud, once, instead of leaving a control quietly dead.
  await page.evaluate(() => { setTimeout(() => { throw new Error('fixture failure'); }); Promise.reject(new Error('fixture rejection')); });
  await page.waitForFunction(() => ['fixture failure', 'fixture rejection'].every(m => document.getElementById('helios-errors').textContent.includes(m)));
  assert.equal(await page.locator('#toasts .toast-msg', { hasText: 'Something went wrong on this page' }).count(), 1);
  errors.length = 0;

  // Session gone (signed out elsewhere / expired): the next brain call answers 401 and the page returns to sign-in.
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-session': localStorage.getItem('helios.session') || '' }, body: '{}' }));
  await page.locator('.signin-go', { hasText: 'Sign in with passkey' }).waitFor({ timeout: 10000 });
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.data.list('people').length === 2);

  // Reopening a warmed app still shows recovery and keeps the original route through sign-in.
  await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js'));
  await page.evaluate(()=>Helios.navigate('chats','start'));
  await page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true}).fill('Draft before disconnect');
  const target=`http://localhost:${port}/?source=home-screen#/chats/start`;
  const warmed = await page.goto(target);
  assert.equal(warmed.status(), 200);
  assert.ok(warmed.fromServiceWorker());
  await page.waitForFunction(()=>document.querySelector('.ws-win.focus textarea')?.value==='Draft before disconnect');
  await page.close();
  await stopBrain();
  const cold=await context.newPage();
  await cold.setViewportSize({width:390,height:844});
  const unavailable=await cold.goto(target);
  assert.equal(unavailable.status(),503);
  await cold.getByRole('heading',{name:'Can’t reach Helios'}).waitFor();
  assert.equal(await cold.getByRole('textbox',{name:'Message',exact:true}).count(),0);
  assert.equal(cold.url(),target);
  assert.equal(await cold.evaluate(()=>fetch('/api/people').then(()=>false,()=>true)),true,'the worker never answers for the API');
  assert.deepEqual(await cold.evaluate(()=>caches.keys()),[],'the worker does not keep live responses');
  const manualRetry=cold.waitForEvent('framenavigated',{predicate:frame=>frame===cold.mainFrame()});
  await cold.getByRole('button',{name:'Try again',exact:true}).press('Enter');
  await manualRetry;
  await startBrain();
  await cold.waitForFunction(()=>document.querySelector('.ws-win.focus textarea')?.value==='Draft before disconnect');
  assert.equal(cold.url(),target);
  const session=await cold.evaluate(()=>localStorage.getItem('helios.session'));
  assert.equal((await context.request.post(`http://localhost:${port}/api/auth/logout`,{data:{},headers:{origin:`http://localhost:${port}`,'x-helios-session':session}})).status(),200);
  await cold.close();
  await stopBrain();
  const locked=await context.newPage();
  await locked.goto(target);
  await locked.getByRole('heading',{name:'Can’t reach Helios'}).waitFor();
  await startBrain();
  await locked.getByRole('button',{name:'Sign in with passkey',exact:true}).waitFor({timeout:20000});
  assert.equal(locked.url(),target);
  console.log('live-source: PASS');
} finally {
  await browser?.close();
  await stopBrain();
  await rm(work, { recursive: true, force: true });
}
