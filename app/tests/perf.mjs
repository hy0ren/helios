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
import { freePort } from './lib.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), NOTES = 3000;
execFileSync('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')]);
const work = await mkdtemp(join(tmpdir(), 'hp-')), vault = join(work, 'v'), home = join(work, 'h'), socket = join(home, 'b/brain.sock');
await mkdir(join(vault, 'Helios/Perf'), { recursive: true }); await mkdir(join(home, 'b'), { recursive: true, mode: 0o700 });
for (let i = 0; i < NOTES; i++) await writeFile(join(vault, `Helios/Perf/n${i}.md`),
  `---\nid: n${i}\ntype: note\ncreated: "2026-01-01T00:00:00Z"\nupdated: "2026-01-01T00:00:00Z"\nsource: {kind: user, ref: perf}\nsensitivity: cloud\n---\nNote ${i} about lactate threshold training, tutoring prices and orbit ${i % 50}.\n`);

const call = (method, path, body) => new Promise((ok, bad) => {
  const r = http.request({ socketPath: socket, method, path, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
    let s = ''; res.on('data', d => { s += d; }); res.on('end', () => ok({ status: res.statusCode, text: s }));
  });
  r.on('error', bad); r.end(body ? JSON.stringify(body) : undefined);
});
async function p95(label, budget, run, n = 40) {
  const times = [];
  for (let i = 0; i < n; i++) { const t = performance.now(); const r = await run(i); times.push(performance.now() - t); assert.ok(r.status < 300, `${label}: ${r.status} ${r.text.slice(0, 120)}`); }
  const v = times.sort((a, b) => a - b)[Math.ceil(n * .95) - 1];
  console.log(`${label}: p95 ${v.toFixed(1)} ms (budget ${budget})`);
  assert.ok(v <= budget, `${label} took ${v.toFixed(1)} ms`);
}

async function phone(port) {
  const require = createRequire(import.meta.url);
  let chromium;
  for (const file of [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core',
    join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
    try { ({ chromium } = require(file)); if (chromium) break; } catch {}
  }
  assert(chromium, 'Playwright required');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [], assets = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.url().includes('/assets/')) assets.push(r); });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    // Use real compressed TCP responses and deterministic content, without timing a passkey prompt.
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 500000, uploadThroughput: 125000 });
    await page.goto(`http://localhost:${port}/?mock=1#/command/overview`, { waitUntil: 'domcontentloaded' });
    await page.locator('#main-scroll .view-overview h1').waitFor();
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
    const { bytes, paint, ready } = await page.evaluate(() => ({
      bytes: performance.getEntriesByType('navigation')[0].encodedBodySize,
      paint: performance.getEntriesByName('first-contentful-paint')[0].startTime, ready: performance.now(),
    }));
    console.log(`phone at 4 Mbps: ${bytes} bytes compressed, first content ${Math.round(paint)} ms, Overview ready ${Math.round(ready)} ms`);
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
  } finally { await browser.close(); }
}

const port = await freePort();
const started = performance.now();
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOME: home, HELIOS_VAULT: vault, HELIOS_SOCKET: socket, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_KNOWLEDGE_DIR: join(work, 'k'), HELIOS_PORT: String(port) } });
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
  await phone(port);
  console.log('perf: PASS');
} finally {
  brain.removeAllListeners('exit');
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
