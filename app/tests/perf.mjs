#!/usr/bin/env node
/* Performance budgets on a real brain with a temp 3,000-note vault, over the desktop socket and throttled TCP.
   Budgets are loose on purpose: they catch an accidental full rescan, not a few milliseconds.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/perf.mjs */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPasskey, freePort } from './lib.mjs';
import { Index } from '../../brain/src/index-db.ts';
import { createNoteSearch } from '../../brain/src/note-search.ts';
import { Vault } from '../../brain/src/vault.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), NOTES = 3000, PEOPLE = 500;
/* two-word names, for the Map */
const person = i => `${'Ana Ben Cleo Dev Eve Finn Gia Hal Ida Jon'.split(' ')[i % 10]} ${'QWRTPSDFGH'[Math.floor(i / 10) % 10]}${'aeiou'[Math.floor(i / 100)]}lden`;
execFileSync('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')]);
const work = await mkdtemp(join(tmpdir(), 'hp-')), vault = join(work, 'v'), home = join(work, 'h'), socket = join(home, 'b/brain.sock');
await mkdir(join(vault, 'Helios/Perf'), { recursive: true }); await mkdir(join(home, 'b'), { recursive: true, mode: 0o700 });
for (let i = 0; i < NOTES; i++) await writeFile(join(vault, `Helios/Perf/n${i}.md`),
  `---\nid: n${i}\ntype: note\ncreated: "2026-01-01T00:00:00Z"\nupdated: "2026-01-01T00:00:00Z"\nsource: {kind: user, ref: perf}\nsensitivity: cloud\n---\nNote ${i} about lactate threshold training, tutoring prices and orbit ${i % 50}.\n[[n${i + 1}]] [[n${i % 50}]]${i % 3 ? '' : ' ' + person(i / 3 % PEOPLE)}\n`);
await mkdir(join(vault, 'Helios/People'));
for (let i = 0; i < PEOPLE; i++) await writeFile(join(vault, `Helios/People/p${i}.md`),
  `---\nid: p${i}\ntype: person\nname: ${person(i)}\ncontactId: p${i}\ncircle: Friendship\ncadence: 30\nbday: null\ngroups: []\nbring: []\nupdates: []\nlog: []\nhandles: []\ninContacts: true\nline: ""\ncreated: "2026-01-01T00:00:00Z"\nupdated: "2026-01-01T00:00:00Z"\nsource: {kind: user, ref: perf}\nsensitivity: local\n---\n`);

const call = (method, path, body) => new Promise((ok, bad) => {
  const r = http.request({ socketPath: socket, method, path, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
    let s = ''; res.on('data', d => { s += d; }); res.on('end', () => ok({ status: res.statusCode, text: s }));
  });
  r.on('error', bad); r.end(body ? JSON.stringify(body) : undefined);
});
// The budgets are for a Mac, where Helios runs. Elsewhere they double, which still catches a rescan.
const SLACK = process.platform === 'darwin' ? 1 : 2;
async function p95(label, macBudget, run, n = 40) {
  const budget = macBudget * SLACK;
  const times = [];
  for (let i = 0; i < n; i++) { const t = performance.now(); const r = await run(i); times.push(performance.now() - t); assert.ok(r.status < 300, `${label}: ${r.status} ${r.text.slice(0, 120)}`); }
  const v = times.sort((a, b) => a - b)[Math.ceil(n * .95) - 1];
  console.log(`${label}: p95 ${v.toFixed(1)} ms (budget ${budget})`);
  assert.ok(v <= budget, `${label} took ${v.toFixed(1)} ms`);
}

/** Cited answers over 3,000 long notes (about 3,000 characters each): the usual single look at 50, then both ways into the second look at 200. */
async function noteSearch() {
  const notes = new Vault(join(work, 's')), index = new Index(':memory:');
  await mkdir(join(notes.root, 'Perf'), { recursive: true });
  const line = 'Lactate threshold training went well, so the tutoring prices can wait. Orbit and recovery notes follow the schedule we agreed on last week.\n';
  const put = async (path, level = 'cloud', extra = '') => {
    await writeFile(join(notes.root, path), `---\nid: ${path.slice(5, -3)}\ntype: note\nsensitivity: ${level}\n---\n${line.repeat(22)}${extra}`);
    index.upsertNote(await notes.read(path));
  };
  for (let i = 0; i < NOTES; i++) await put(`Perf/n${i}.md`);
  let looks = 0;
  const search = createNoteSearch({ index: { matches: (...args) => { looks++; return index.matches(...args); } }, vault: notes });
  const measure = (label, budget, question, want) => p95(label, budget, async () => {
    looks = 0;
    const found = await search(question, { local: false });
    assert.deepEqual({ looks, passages: found.passages.length, private: found.private }, want);
    return { status: 200, text: '' };
  });
  const all = 'lactate threshold training tutoring prices orbit recovery schedule';
  await measure('note search for an answer', 50, all, { looks: 1, passages: 5, private: 0 });
  // Worst case: the whole first look is private, so all 200 are read.
  const first = index.matches(all.split(' '), 50).map(n => n.path);
  for (const path of first) await put(path, 'local');
  await measure('note search past private notes', 150, all, { looks: 2, passages: 5, private: 50 });
  for (const path of first) await put(path);
  // Three of these eight words are everywhere and a fourth is in three notes, so almost every candidate is dropped unread.
  for (let i = 0; i < 3; i++) await put(`Perf/n${i}.md`, 'cloud', 'Marathon.\n');
  await measure('note search with few matches', 100, 'lactate threshold training marathon sourdough mortgage passport telescope', { looks: 2, passages: 3, private: 0 });
}

async function loadChromium() {
  const require = createRequire(import.meta.url);
  let chromium;
  for (const file of [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core',
    join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
    try { ({ chromium } = require(file)); if (chromium) break; } catch {}
  }
  assert(chromium, 'Playwright required');
  return chromium.launch({ executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
}

/** The Map opened on a desktop: nothing of it loads before, and its layout never blocks the page. */
async function map(port, storageState) {
  const browser = await loadChromium();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, storageState }), errors = [], assets = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (r.url().includes('/assets/map-')) assets.push(r.url()); });
    await page.goto(`http://localhost:${port}/`);
    await page.waitForFunction(() => window.Helios?.live && !Helios.booting && document.querySelector('#main-scroll .view-overview h1') && Helios.data.status('people').status === 'ready');
    assert.equal(assets.length, 0, 'Overview should not load the Map');
    const stats = await page.evaluate(async () => {
      const opened = performance.now(); Helios.navigate('map', 'all');
      while (!Helios.mapGraph) await new Promise(r => setTimeout(r, 5));
      const { mount } = Helios.mapGraph; let graph;
      Helios.mapGraph.mount = (...args) => graph = mount(...args);
      while (!graph?.stats().settled) await new Promise(r => setTimeout(r, 20));
      const { first, slowest } = graph.stats(); return { first: first - opened, settled: performance.now() - opened, slowest, shown: document.querySelector('.map-status').textContent };
    });
    console.log(`map: first dots ${Math.round(stats.first)} ms (budget 1500), settled ${Math.round(stats.settled)} ms (budget 4000), slowest slice ${stats.slowest.toFixed(1)} ms (budget 50)`);
    assert.match(stats.shown, /^Showing 500 of 3,\d\d\d connected notes\.$/);
    assert.ok(stats.first <= 1500 && stats.settled <= 4000 && stats.slowest <= 50, 'the Map missed its budget');
    if (process.env.HELIOS_SHOTS) await page.screenshot({ path: join(process.env.HELIOS_SHOTS, 'map-full.png') });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

async function phone(port) {
  const browser = await loadChromium();
  try {
    const phoneOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' };
    const network = { offline: false, latency: 100, downloadThroughput: 500000, uploadThroughput: 125000 };
    const errors = [], assets = [];
    async function coldPage(storageState) {
      const view = await browser.newPage({ ...phoneOptions, storageState });
      view.on('pageerror', e => errors.push(e.message));
      const session = await view.context().newCDPSession(view);
      await session.send('Network.enable');
      await session.send('Network.emulateNetworkConditions', network);
      return view;
    }
    // A fresh context keeps the fixture session without inheriting a warmed service worker or cache.
    const login = await browser.newPage(phoneOptions);
    await addPasskey(await login.context().newCDPSession(login));
    await login.goto(`http://localhost:${port}/`);
    await login.locator('.signin-go').click();
    await login.waitForFunction(() => window.Helios?.live && !Helios.booting);
    const session = await login.context().storageState(), live = await coldPage(session);
    await login.close();
    const response = await live.goto(`http://localhost:${port}/#/command/overview`, { waitUntil:'domcontentloaded' });
    assert.equal(response.headers()['content-encoding'], 'gzip');
    await live.waitForFunction(() => window.Helios?.live && !Helios.booting &&
      ['agents','projects','runs','notifications'].every(key => Helios.data.status(key).status === 'ready') &&
      document.querySelector('#main-scroll .view-overview h1'));
    const liveReady = await live.evaluate(() => performance.now());
    console.log(`live phone at 4 Mbps: Overview and collections ready ${Math.round(liveReady)} ms`);
    assert.ok(liveReady < 5000, 'authenticated phone startup exceeded budget');
    await live.close();
    const page = await coldPage();
    page.on('response', r => { if (r.url().includes('/assets/')) assets.push(r); });
    // Keep deterministic fixture content for the isolated render and lazy-load budgets.
    await page.goto(`http://localhost:${port}/?mock=1#/command/overview`, { waitUntil: 'domcontentloaded' });
    await page.locator('#main-scroll .view-overview h1').waitFor();
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
    assert.equal(await page.locator('#lazy-wellness').textContent(), '', 'Pillar styles wait for first use');
    const { bytes, paint, ready } = await page.evaluate(() => ({
      bytes: performance.getEntriesByType('navigation')[0].encodedBodySize,
      paint: performance.getEntriesByName('first-contentful-paint')[0].startTime, ready: performance.now(),
    }));
    console.log(`fixture phone at 4 Mbps: ${bytes} bytes compressed, first content ${Math.round(paint)} ms, Overview ready ${Math.round(ready)} ms`);
    assert.ok(bytes > 0 && bytes < 800000, 'compressed HTML budget 800 KB');
    assert.ok(paint < 4000 && ready < 5000, 'phone startup exceeded budget');
    assert.equal(assets.length, 0, 'Overview should not request other sections or city sprites');
    await page.evaluate(() => Helios.navigate('agents', 'city'));
    await page.locator('.cv-stage image').first().waitFor({ state: 'attached' });
    await page.waitForFunction(() => performance.getEntriesByType('resource').some(r => r.name.endsWith('.webp')));
    const images = assets.filter(r => r.url().endsWith('.webp'));
    assert.ok(images.length && images.length < 46, 'load only the visible buildings');
    for (const image of images) {
      assert.equal(image.status(), 200);
      assert.equal(image.headers()['content-type'], 'image/webp');
      assert.match(image.headers()['cache-control'], /immutable/);
    }
    await page.evaluate(() => Helios.navigate('pillars', 'wellness'));
    await page.locator('.view-wellness [data-pillar-plot]').first().waitFor();
    await page.evaluate(() => Helios.navigate('command', 'overview'));
    await page.locator('.view-overview h1').waitFor();
    await page.evaluate(() => Helios.navigate('pillars', 'overview'));
    await page.locator('.sec-pillars.view-overview [data-pillar-plot]').first().waitFor();
    assert.ok((await page.locator('#lazy-wellness').textContent()).includes('.'), 'the first visit supplies the styles');
    const scripts = assets.filter(r => r.url().endsWith('.js'));
    assert.equal(scripts.length, 1, 'load the Pillars bundle only once');
    assert.match(scripts[0].url(), /\/assets\/pillars-[a-f0-9]+\.js$/);
    assert.match(scripts[0].headers()['cache-control'], /immutable/);
    const delayed = Promise.withResolvers();
    await page.route('**/assets/plugins-*.js', route => delayed.resolve(route), { times: 1 });
    await page.evaluate(() => Helios.navigate('plugins', 'overview'));
    const request = await delayed.promise;
    await page.evaluate(() => Helios.navigate('command', 'overview'));
    await page.locator('.sec-command.view-overview').waitFor();
    await request.continue();
    await page.waitForFunction(() => Helios.viewFor('plugins', 'overview').live);
    assert.equal(await page.evaluate(() => Helios.current.section), 'command', 'late script must not hijack navigation');
    await page.route('**/assets/connectors-*.js', route => route.abort(), { times: 1 });
    await page.evaluate(() => Helios.navigate('connectors', 'linked'));
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await page.locator('.sec-connectors .u-col').waitFor();
    assert.equal(await page.locator('#helios-errors').textContent(), '');
    assert.deepEqual(errors, []);
    return session;
  } finally { await browser.close(); }
}

const port = await freePort();
const started = performance.now();
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOME: home, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_VAULT: vault, HELIOS_SOCKET: socket, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_KNOWLEDGE_DIR: join(work, 'k'), HELIOS_PORT: String(port) } });
try {
  let err = '';
  brain.stderr.on('data', d => { err += d; });
  await new Promise((ok, bad) => { brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error(`brain exited ${c}\n${err}`))); });
  const boot = performance.now() - started;
  console.log(`startup with ${NOTES} notes: ${boot.toFixed(0)} ms (budget 20000)`);
  assert.ok(boot <= 20000);

  await p95('health', 800, () => call('GET', '/api/health'), 10);
  await p95('agents list', 150, () => call('GET', '/api/agents'));
  await p95('projects list', 150, () => call('GET', '/api/projects'));
  await p95('search', 200, i => call('GET', `/api/search?q=${encodeURIComponent('lactate orbit ' + i)}`));
  await p95('agent models', 100, () => call('GET', '/api/agent-models'));
  const space = JSON.parse((await call('POST', '/api/spaces', { kind: 'section', label: 'Perf' })).text);
  await p95('create note', 300, i => call('POST', '/api/notes', { folder: `${space.id}/${space.pages[0].id}`, title: `Perf ${i}`, body: 'Body' }));
  await p95('trash list', 150, () => call('GET', '/api/trash'));
  await p95('map', 300, () => call('GET', '/api/map'));
  await map(port, await phone(port));
  await noteSearch();
  console.log('perf: PASS');
} finally {
  brain.removeAllListeners('exit');
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
