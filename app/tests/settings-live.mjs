#!/usr/bin/env node
/* Settings, usage, chat thinking levels and the Chats list, in the live app against a real brain on a temp vault.
   HOME is a temp folder, so no real subscription is read.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/settings-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const work = await mkdtemp(join(tmpdir(), 'helios-settings-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
await mkdir(join(vault, 'Helios/Chats'), { recursive: true }); await mkdir(join(home, '.claude'));
const inHours = h => Math.floor(Date.now() / 1000) + h * 3600;
await writeFile(join(home, '.claude/helios-usage.json'), JSON.stringify({ at: Date.now() / 1000, rate_limits: { five_hour: { used_percentage: 40, resets_at: inHours(2) }, seven_day: { used_percentage: 15, resets_at: inHours(100) } } }));
await writeFile(join(vault, 'Helios/Chats/2026-11-08-tax-question.md'), `---
id: chat-11111111-1111-4111-8111-111111111111
type: chat
title: Tax question
created: "2026-11-08T10:00:00Z"
updated: "2026-11-08T10:01:00Z"
source: {kind: user, ref: chat}
sensitivity: cloud
---
### Daniel · 2026-11-08T10:00:00Z

When are taxes due?

### Helios · 2026-11-08T10:01:00Z · claude

April 15.

`);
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
  await page.waitForFunction(() => Helios.current.section && Helios.agents.list().length === 14);
  const main = page.locator('#main-scroll');
  await page.waitForFunction(() => !Helios.booting);

  // The sidebar shows real numbers: no sample job count, and the gauges read this Mac.
  assert.equal(await page.evaluate(() => Helios.sections.find(s => s.id === 'command').tree.find(n => n.id === 'jobs').badge), undefined);
  await page.waitForFunction(() => document.querySelector('#side-foot .gauge').dataset.frac !== '0.668');
  assert.doesNotMatch(await page.locator('#side-foot').textContent(), /of 256 GB/);

  // Thinking level on the right-hand chat: every level, it sticks, and it goes out with the message.
  const chip = page.locator('#hp-effort');
  await page.locator('#hp-model').click(); await page.getByRole('menuitem', { name: /^Effort/ }).click();
  assert.deepEqual(await page.locator('[role="menu"] [role^="menuitem"]').evaluateAll(i => i.map(x => x.innerText.split('\n')[0])), ['Low', 'Medium', 'High', 'Extra high', 'Max']);
  await page.locator('[role="menu"] [role^="menuitem"]').filter({ hasText: 'Extra high' }).click();
  assert.equal(await chip.textContent(), 'Extra high');
  let sent;
  await page.route('**/api/chat', r => { sent = JSON.parse(r.request().postData()); r.abort(); });
  await page.locator('#hp-input').fill('Hello'); await page.locator('#hp-send').click();
  await page.waitForFunction(() => document.querySelector('#hp-input').value === '');
  for (let i = 0; i < 30 && !sent; i++) await page.waitForTimeout(100);
  assert.equal(sent.effort, 'Extra high'); await page.unroute('**/api/chat');

  // The Chats list is the real store: no sample chats, and rename and delete work.
  await page.evaluate(() => Helios.navigate('chats', Helios.sections.find(s => s.id === 'chats').def));
  await main.getByText('April 15.').waitFor();
  const tree = () => page.evaluate(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items.map(i => i.label));
  assert.deepEqual(await tree(), ['Tax question']);
  await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.locator('dialog[open] [name="title"]').fill('Taxes');
  await page.locator('dialog[open]').getByRole('button', { name: 'Rename' }).click();
  await page.waitForFunction(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items[0]?.label === 'Taxes');
  // The chat menu: find, pin, archive and restore, branch.
  const menu = async name => { await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name }).click(); };
  await main.locator('.ws-win.focus [data-ws="menu"]').click();
  assert.deepEqual(await page.locator('[role="menu"] [role^="menuitem"]').evaluateAll(i => i.map(x => x.innerText.trim())),
    ['Rename', 'Find in chat', 'Pin chat', 'Branch to new chat', 'Copy as Markdown', 'Save as note', 'Archive chat', 'Move to Trash']);
  await page.keyboard.press('Escape');
  await menu('Find in chat');
  await main.locator('.ws-win.focus .ws-find input').fill('April');
  await main.locator('.ws-win.focus .ws-find [role=status]', { hasText: /^1 of \d+$/ }).waitFor();
  await main.locator('.ws-win.focus .ws-find').getByRole('button', { name: 'Close find' }).click();
  const chatRec = () => page.evaluate(() => Helios.data.list('chats').find(c => c.title === 'Taxes'));
  await menu('Pin chat');
  await page.waitForFunction(() => Helios.data.list('chats').find(c => c.title === 'Taxes')?.pinned === true);
  await menu('Archive chat');
  await page.waitForFunction(() => Helios.sections.find(s => s.id === 'chats').tree.find(g => g.label === 'Recent').items.find(i => i.label === 'Archived chats')?.items[0]?.label === 'Taxes');
  await menu('Restore chat');
  await page.waitForFunction(() => !Helios.data.list('chats').find(c => c.title === 'Taxes')?.archived);
  assert.equal((await chatRec()).pinned, true, 'restoring keeps the pin');
  await menu('Unpin chat');
  await page.waitForFunction(() => Helios.data.list('chats').find(c => c.title === 'Taxes')?.pinned === undefined);
  await menu('Branch to new chat');
  await page.waitForFunction(() => Helios.data.list('chats').some(c => c.title === 'Branch of Taxes'));
  await main.locator('.ws-win.focus').getByText('April 15.').waitFor();
  await menu('Move to Trash');
  await page.waitForFunction(() => !Helios.data.list('chats').some(c => c.title === 'Branch of Taxes'));
  await page.evaluate(() => Helios.navigate('chats', Helios.data.list('chats').find(c => c.title === 'Taxes').id));
  await page.waitForFunction(() => Helios.workspace.windows().find(w => w.focused)?.pane.title() === 'Taxes');
  await main.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'a chat moves to Trash without a confirmation');
  await page.waitForFunction(() => Helios.current.page === 'start');
  await main.getByText('Ask anything, or type @ to bring in a note.').waitFor();

  // Usage: hover for the summary, click for the details.
  await page.locator('#rail-usage').hover();
  await page.locator('.usage-pop:not([hidden])').getByText('5h 40%', { exact: false }).waitFor();
  assert.match(await page.locator('.usage-pop').textContent(), /Week 15%/);
  await page.locator('#rail-usage').click();
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage');
  await main.getByText('40% used, 60% left').waitFor();
  assert.match(await main.textContent(), /Resets in/);
  assert.match(await main.textContent(), /doesn’t report banked resets/);

  // Settings: real controls that save.
  await page.evaluate(() => Helios.openSettings('models'));
  await page.waitForFunction(() => Helios.current.section === 'settings' && Helios.current.page === 'models');
  await main.locator('[data-set="p:effort"]').selectOption('Max');
  assert.equal(await chip.textContent(), 'Max', 'the chat follows the setting');
  await page.evaluate(() => Helios.navigate('settings', 'appearance'));
  await main.locator('[data-set="theme"]').selectOption('apollo');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'apollo');
  await page.evaluate(() => Helios.navigate('settings', 'voice'));
  await main.locator('[data-set="v:speed"]').waitFor();
  await main.locator('[data-set="v:voice"]').selectOption('am_adam');
  for (let i = 0; i < 40; i++) { if (/am_adam/.test(await readFile(join(vault, 'Helios/System/Voice.md'), 'utf8').catch(() => ''))) break; await page.waitForTimeout(100); }
  assert.match(await readFile(join(vault, 'Helios/System/Voice.md'), 'utf8'), /am_adam/);
  const rejectVoice = r => r.request().method() === 'POST'
    ? r.fulfill({ status: 503, json: { error: 'Voice settings unavailable' } }) : r.fallback();
  await page.route('**/api/voice/settings', rejectVoice);
  await main.locator('[data-set="v:voice"]').selectOption('af_heart');
  await page.getByText('Voice settings unavailable', { exact: true }).waitFor();
  assert.equal(await main.locator('[data-set="v:voice"]').inputValue(), 'am_adam', 'a rejected save restores the saved value');
  await page.unroute('**/api/voice/settings', rejectVoice);
  await page.evaluate(() => Helios.navigate('settings', 'models'));
  await main.locator('[data-set="m:claude"]').selectOption('claude-opus-5-5');
  await page.waitForFunction(async () => (await Helios.call('GET', '/api/model-choices')).choices.claude === 'claude-opus-5-5');
  await page.evaluate(() => Helios.navigate('settings', 'privacy'));
  assert.match(await main.textContent(), /Stays on this Mac/);
  assert.ok(await main.locator('[data-permission-open]').count() > 5);

  // Settings search: a query finds a row in another category, its control still works, Esc clears it, a second Esc closes Settings.
  const search = main.locator('[data-settings-search]');
  await page.keyboard.press('Meta+F');
  assert.equal(await page.evaluate(() => document.activeElement.matches('[data-settings-search]')), true, '⌘F focuses the search');
  await search.fill('theme');
  await main.getByText('Appearance: Display').waitFor();
  await main.locator('[data-settings-body] [data-set="theme"]').selectOption('luna');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'luna', 'a search hit saves like the page does');
  await main.locator('[data-settings-body] [data-set="theme"]').selectOption('apollo');
  await search.fill('zzz-nothing');
  await main.getByText('No settings match “zzz-nothing”.').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '', 'Esc clears the search');
  assert.match(await main.textContent(), /Agents and permissions/, 'the page comes back after Esc');
  await search.press('Escape');
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage', null, { timeout: 15000 });

  await page.evaluate(() => Helios.navigate('settings', 'studio'));
  assert.equal(await main.locator('[data-pair]').count(), 1);
  assert.equal(await main.getByRole('button', { name: 'Copy diagnostics' }).count(), 1, 'Studio has Copy diagnostics');
  await main.locator('[data-settings-close]').click();
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'usage', null, { timeout: 15000 });
  await page.reload();
  await page.waitForFunction(() => window.Helios && Helios.current.section && !Helios.booting);
  assert.equal(await page.locator('#hp-effort').textContent(), 'Max', 'it survives a reload');

  // A first-load failure reaches a stable error state, then the manual refresh recovers.
  let usageDown = true, usageRequests = 0;
  await page.route(/\/api\/usage(?:\?|$)/, r => { usageRequests++; return usageDown ? r.fulfill({ status: 503, json: { error: 'Usage unavailable' } }) : r.fallback(); });
  await page.goto(`http://localhost:${port}/#/command/usage`);
  await page.reload();
  await main.getByText('Usage couldn’t be loaded.', { exact: false }).waitFor();
  assert.equal(usageRequests, 1, 'rerendering the error does not restart the request');
  usageDown = false;
  await main.getByRole('button', { name: 'Refresh' }).click();
  await main.getByText('40% used, 60% left').waitFor();
  assert.equal(usageRequests, 2);

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('settings-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
