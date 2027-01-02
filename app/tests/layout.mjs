#!/usr/bin/env node
/* The dashboard and favorites are Daniel's to arrange, and the arrangement survives a reload. Real brain, temporary vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/layout.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), chromium = await loadChromium();
const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-layout-')), home = join(work, 'home'); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HOME: home, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: join(work, 'vault'), HELIOS_KNOWLEDGE_DIR: join(work, 'knowledge'), HELIOS_PORT: String(port) };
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
  const main = page.locator('#main-scroll');
  const go = async (section, p) => {
    await page.evaluate(([s, p]) => Helios.navigate(s, p), [section, p]);
    // The outgoing tree also has an Add favorite button until the new section loads.
    await page.waitForFunction(([s, p]) => Helios.current.section === s && Helios.current.page === p, [section, p]);
  };
  await page.addScriptTag({ path: axe });
  const reload = async () => { await page.reload(); await page.waitForFunction(() => Helios.current?.section && !Helios.booting); };
  const button = name => main.getByRole('button', { name, exact: true }), widget = id => main.locator(`[data-widget="${id}"]`);
  const customize = async () => { await page.waitForFunction(() => document.querySelector('.ov-custom[data-slot]')); await button('Customize dashboard').click(); };
  await go('command', 'overview'); await customize();
  await page.evaluate(() => Helios.rerender()); await button('Remove Markets').waitFor();   // new data redraws the page without closing the editor
  await main.getByText('Add your market keys', { exact: true }).waitFor();   // the panel has filled itself in
  await button('Remove Markets').click(); assert.equal(await widget('markets').count(), 1); assert.equal(await widget('markets').isVisible(), false);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Add Markets', 'focus stays on the control');
  await button('Move Today to left').click(); assert.equal(await main.locator('.ov-left [data-widget="today"]').count(), 1);
  await button('Make Today tall').click(); assert.match(await widget('today').getAttribute('class'), /ov-widget-tall/);
  await button('Move Agent city up').click(); const order = () => main.locator('.ov-left [data-widget]').evaluateAll(els => els.map(e => e.dataset.widget)); const arranged = await order(); assert.ok(arranged.indexOf('city') < arranged.indexOf('running'));
  await main.getByLabel('New workspace name').fill('Work'); await button('Create layout').click(); await button('Add Markets').click();
  await reload(); await widget('markets').waitFor(); assert.deepEqual(await order(), arranged);
  await customize(); await main.locator('[data-dashboard-profile]').selectOption('Personal'); assert.equal(await widget('markets').isVisible(), false, 'each workspace keeps its own layout');
  await button('Reset layout').click(); assert.equal(await widget('markets').isVisible(), true); assert.equal(await main.locator('.ov-right [data-widget="today"]').count(), 1);
  await page.addScriptTag({ path: axe }); assert.deepEqual(await page.evaluate(() => axe.run('.ov-custom', { runOnly: ['wcag2a', 'wcag2aa'] }).then(r => r.violations.map(v => [v.id, v.nodes[0].failureSummary]))), []);

  const tree = page.locator('#tree'); await go('briefing', 'today'); await tree.getByRole('button', { name: 'Add current page to favorites' }).click(); await go('command', 'overview'); await reload();
  await tree.locator('.favorite-row', { hasText: 'Today' }).click(); await page.waitForFunction(() => Helios.current.section === 'briefing' && Helios.current.page === 'today');
  await tree.getByRole('button', { name: 'Remove current page from favorites' }).click(); assert.equal(await tree.locator('.favorite-row').count(), 0);
  await go('chats', 'start'); await page.waitForFunction(() => Helios.current.section === 'chats'); assert.equal(await page.evaluate(() => Helios.favorites.canToggle()), false, 'a chat is never recorded as a favorite');
  assert.deepEqual(errors, []); console.log('PASS layout');
} finally { await browser?.close(); brain.kill(); await new Promise(ok => brain.exitCode !== null ? ok() : brain.once('exit', ok)); await rm(work, { recursive: true, force: true }); }
