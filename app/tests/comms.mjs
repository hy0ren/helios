#!/usr/bin/env node
/**
 * Real-browser checks for Comms in mock mode: the channel list, posting, @-autocomplete, the thread pane,
 * DMs, New channel, edit topic and archive, own-only delete, search and jumping to a hit, the working row
 * with progress and a nested subagent, the composer draft, the unread divider, and the narrow drawer.
 * No brain is needed (file:// is always mock).
 * Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/comms.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const build = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }),
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(resolve(c)).href)); if (chromium) break; } catch { /* next */ }
}
assert(chromium, 'Playwright is unavailable');

const html = join(await mkdtemp(join(tmpdir(), 'helios-comms-')), 'helios.html');
const asm = spawnSync('python3', [join(build, 'assemble.py'), '--out', html], { encoding: 'utf8' });
assert.equal(asm.status, 0, asm.stderr);
const url = pathToFileURL(html).href;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
const errors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000); page.setDefaultNavigationTimeout(30000);
  page.on('pageerror', e => errors.push(e.message));

  await page.goto(url + '#/comms/general');
  await page.locator('.cm-log').waitFor();
  const tree = page.locator('#tree');

  // the sidebar is the channel list: channels, a New channel row, and DMs with unread and working badges
  assert.equal(await tree.locator('[data-page="general"]').count(), 1, 'the general channel is in the tree');
  assert.equal(await tree.locator('[data-page="dm-scout"]').count(), 1, 'a DM with Scout is in the tree');
  assert.equal(await tree.locator('[data-add="comms-channel"]').count(), 1, 'the New channel row is in the tree');
  assert.match(await tree.locator('[data-page="general"]').innerText(), /working/, 'general shows the working badge');
  assert.match(await tree.locator('[data-page="dm-scout"]').innerText(), /1/, 'the Scout DM shows its unread count');
  assert.match(await page.locator('.cm-title').innerText(), /#general/);
  assert.match(await page.locator('.cm-log').innerText(), /Form & Co/, 'the channel shows its messages');
  assert.equal(await page.locator('.cm-day').count() >= 2, true, 'day dividers render');
  assert.equal(await page.locator('.cm-work [data-stop="job-scout-7"]').count(), 1, 'the working row has a Stop button');

  // unread: a divider at the first message since the last visit; Send is off while the composer is empty
  assert.equal(await page.locator('.cm-new').count(), 1, 'the first unread message gets a New messages divider');
  assert.equal(await page.locator('.cm-compose .cm-send').isDisabled(), true, 'Send is disabled while the composer is empty');

  // the working row shows the job's progress line; a subagent nests under its parent
  assert.match(await page.locator('.cm-work').first().innerText(), /Shorts pass/, 'the working row shows the progress line');
  assert.equal(await page.locator('.cm-work-kids', { hasText: 'Scout › researcher is working' }).count(), 1, 'a subagent nests under its parent');
  assert.match(await page.locator('.cm-elapsed').first().innerText(), /\d+:\d{2}/, 'the working row counts elapsed time');

  // a deleted message stays as a muted line; a reply to it is still there
  assert.equal(await page.locator('.cm-gone', { hasText: 'Message deleted' }).count(), 1, 'a deleted message reads Message deleted');
  assert.equal(await page.locator('.cm-replies', { hasText: '1 reply' }).count() >= 1, true, 'a deleted message keeps its replies');

  // posting appends locally in mock mode, and keeps focus in the composer
  const box = page.locator('.cm-compose textarea');
  await box.click();
  await box.pressSequentially('Hello from the test');
  assert.equal(await page.locator('.cm-compose .cm-send').isDisabled(), false, 'Send enables once there is text');
  await box.press('Enter');
  await page.locator('.cm-log', { hasText: 'Hello from the test' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-compose textarea')), true, 'focus stays in the composer');
  assert.equal(await box.inputValue(), '', 'the composer clears after sending');

  // message actions: Daniel's own message can be deleted (agents' messages cannot)
  const mine = page.locator('.cm-msg', { hasText: 'Hello from the test' });
  await mine.hover();
  await mine.locator('[data-act="delete"]').click();
  await page.locator('dialog.dlg').getByRole('button', { name: 'Delete message' }).click();
  await page.locator('.cm-gone', { hasText: 'Message deleted' }).nth(1).waitFor();
  assert.equal(await page.locator('.cm-msg', { hasText: 'Pulled 9 of 14' }).locator('[data-act="delete"]').count(), 0, 'an agent message has no delete action');

  // the composer draft is per channel and comes back when you return
  await box.fill('Half a thought');
  await box.focus();
  assert.equal(await page.locator('.cm-hint').isVisible(), true, 'the Shift+Enter hint shows while the composer has focus');
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  assert.equal(await page.locator('.cm-compose textarea').inputValue(), 'Half a thought', 'the draft survives switching channels');
  await page.locator('.cm-compose textarea').fill('');

  // @-autocomplete: lists the agents, arrows and Enter pick one, Esc closes
  const pop = page.locator('#cm-pop');
  await box.pressSequentially('Ping @');
  assert.equal(await pop.locator('[role="option"]').count(), 4, 'a bare @ lists the four agents');
  await box.press('Escape');
  assert.equal(await pop.isHidden(), true, 'Escape closes the agent list');
  assert.equal(await box.inputValue(), 'Ping @', 'Escape keeps what was typed');
  await box.fill('');
  await box.pressSequentially('@le');
  assert.equal(await pop.locator('[role="option"]').count(), 1, 'the list narrows as you type');
  await box.press('Enter');
  assert.equal(await box.inputValue(), '@ledger ', 'Enter picks the agent');
  await box.fill('');

  // the thread pane: a reply count opens it; its own composer posts into the thread; Close returns to members
  await page.locator('.cm-replies').first().click();
  const thread = page.locator('.cm-thread');
  assert.equal(await thread.isVisible(), true, 'the thread composer shows');
  assert.match(await page.locator('.cm-thread-root').innerText(), /Form & Co/, 'the thread shows its root');
  await page.locator('.cm-thread textarea').pressSequentially('Thread reply from the test');
  await page.locator('.cm-thread textarea').press('Enter');
  await page.locator('.cm-thread-replies', { hasText: 'Thread reply from the test' }).waitFor();
  await page.locator('[data-close-thread]').click();
  assert.match(await page.locator('.cm-side-body').innerText(), /Members/, 'closing the thread shows the members');
  assert.equal(await thread.isHidden(), true, 'the thread composer hides with the thread');

  // search: matches are highlighted; a thread reply opens its thread and outlines the reply
  const find = page.locator('.cm-find');
  await find.fill('size charts');
  await page.locator('.cm-hit').first().waitFor();
  assert.ok(await page.locator('.cm-hit mark', { hasText: 'size charts' }).count() >= 1, 'search matches are wrapped in mark');
  await page.locator('.cm-hit').first().click();
  await page.locator('[data-mid="g6a"].is-hit').waitFor();
  assert.equal(await page.locator('.cm-thread-replies', { hasText: 'size charts' }).count(), 1, 'the thread reply opens its thread');

  // search: a channel hit scrolls to and outlines its message; Escape clears the search
  await find.fill('Form');
  await page.locator('.cm-hit').first().click();
  await page.locator('[data-mid="g6"].is-hit').waitFor();
  await find.fill('Form');
  await page.locator('.cm-hit').first().waitFor();
  await find.press('Escape');
  assert.equal(await find.inputValue(), '', 'Escape clears the search');
  assert.equal(await page.locator('.cm-hit').count(), 0, 'the results go with it');
  await page.locator('.cm-log', { hasText: 'Form & Co' }).waitFor();

  // a DM: the page title is the agent, and its messages show
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  assert.match(await page.locator('.cm-log').innerText(), /Nine of 14 brands/, 'the DM shows its messages');

  // New channel: the tree's add row opens a dialog, and the new channel opens with its intro
  await tree.locator('[data-add="comms-channel"]').click();
  const dialog = page.locator('dialog.dlg');
  await dialog.waitFor();
  await dialog.locator('[name="name"]').fill('research');
  await dialog.locator('[name="topic"]').fill('Papers and market notes');
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await page.locator('.cm-title', { hasText: '#research' }).waitFor();
  assert.equal(await tree.locator('[data-page="research"]').count(), 1, 'the new channel is in the tree');
  assert.match(await page.locator('.cm-intro').innerText(), /Mention @scout or any agent to bring them in\./, 'a new channel says how to bring agents in');

  // channel actions: edit the topic, then archive (it leaves the tree and the page goes back to general)
  await page.locator('[data-cm="more"]').click();
  await page.locator('.menu-item', { hasText: 'Edit topic' }).click();
  await dialog.waitFor();
  await dialog.locator('[name="topic"]').fill('Papers, notes and market reads');
  await dialog.getByRole('button', { name: 'Save topic' }).click();
  await page.locator('.cm-topic', { hasText: 'market reads' }).waitFor();
  await page.locator('[data-cm="more"]').click();
  await page.locator('.menu-item', { hasText: 'Archive' }).click();
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Archive #research\?/, 'archive asks first');
  await dialog.getByRole('button', { name: 'Archive channel' }).click();
  await page.locator('.cm-title', { hasText: '#general' }).waitFor();
  assert.equal(await tree.locator('[data-page="research"]').count(), 0, 'the archived channel leaves the tree');

  // narrow canvas: the right pane is a drawer, closed by default
  await page.setViewportSize({ width: 960, height: 900 });
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  assert.equal(await page.locator('.cm-side-toggle').isVisible(), true, 'Members is a button on a narrow canvas');
  assert.equal(await page.locator('.cm-side').isVisible(), false, 'the drawer is closed by default');
  await page.evaluate(() => Helios.panel.close({ instant: true }));   /* the Helios panel is an overlay here and would cover the button */
  await page.locator('.cm-side-toggle').click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.cm-side')).visibility === 'visible');   /* the drawer slides in */
  assert.equal(await page.locator('.cm-side').isVisible(), true, 'Members opens the drawer');
  await page.setViewportSize({ width: 1440, height: 900 });

  assert.deepEqual(errors, [], 'no page errors');
  console.log('comms: all checks passed');
} finally {
  await browser.close();
}
