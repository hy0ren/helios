#!/usr/bin/env node
/**
 * Real-browser checks for Comms in mock mode: the channel list, posting, @-autocomplete, the thread pane,
 * DMs, New channel, edit topic and archive, members per channel (Add agents, remove, /invite and /remove, @channel),
 * editing your own message, pins, reactions, own-only delete, search and jumping to a hit, the working row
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
import { launchChrome } from './lib.mjs';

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
const browser = await launchChrome(chromium);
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

  // mark as read: the divider's button clears the divider, and so does Escape in the log
  await page.locator('.cm-mark').click();
  assert.equal(await page.locator('.cm-new').count(), 0, 'Mark as read clears the divider');
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('helios.comms.read.v1')) || {}; m.general = 0; localStorage.setItem('helios.comms.read.v1', JSON.stringify(m)); Helios.navigate('comms', 'dm-scout'); });
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-new').waitFor();
  await page.locator('.cm-log').focus();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.cm-new').count(), 0, 'Escape in the log clears the divider');

  // the working row shows the job's progress line; a subagent nests under its parent
  assert.match(await page.locator('.cm-work').first().innerText(), /Shorts pass/, 'the working row shows the progress line');
  assert.equal(await page.locator('.cm-work-kids', { hasText: 'Scout › researcher is working' }).count(), 1, 'a subagent nests under its parent');
  assert.match(await page.locator('.cm-elapsed').first().innerText(), /\d+:\d{2}/, 'the working row counts elapsed time');

  // a deleted message stays as a muted line; a reply to it is still there
  assert.equal(await page.locator('.cm-gone', { hasText: 'Message deleted' }).count(), 1, 'a deleted message reads Message deleted');
  assert.equal(await page.locator('.cm-replies', { hasText: '1 reply' }).count() >= 1, true, 'a deleted message keeps its replies');

  // posting appends locally in mock mode, and keeps focus in the composer; a new message enters once
  const box = page.locator('.cm-compose textarea');
  await page.evaluate(() => { window.__enter = []; const enter = Helios.motion.enter; Helios.motion.enter = el => { window.__enter.push(el.dataset.mid); return enter(el); }; });
  await box.click();
  await box.pressSequentially('Hello from the test');
  assert.equal(await page.locator('.cm-compose .cm-send').isDisabled(), false, 'Send enables once there is text');
  await box.press('Enter');
  await page.locator('.cm-log', { hasText: 'Hello from the test' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-compose textarea')), true, 'focus stays in the composer');
  assert.equal(await box.inputValue(), '', 'the composer clears after sending');
  assert.equal(await page.evaluate(() => window.__enter.length), 1, 'a new message enters once, and the page load does not');

  // a continuation shows its clock in the gutter on hover; every time carries its full date; rows tint on hover
  await box.pressSequentially('Second line');
  await box.press('Enter');
  const second = page.locator('.cm-msg', { hasText: 'Second line' }), gut = second.locator('.cm-gut');
  await second.waitFor();
  assert.match(await gut.innerText(), /\d:\d{2}/, 'a continuation shows its clock in the gutter');
  assert.match(await gut.getAttribute('title'), /\d{4} at \d/, 'a time carries its full date in a title');
  assert.equal(await gut.evaluate(e => getComputedStyle(e).opacity), '0', 'the gutter clock is hidden until the row is hovered');
  await second.hover();
  await page.waitForFunction(el => getComputedStyle(el).opacity === '1', await gut.elementHandle());
  assert.equal(await second.evaluate(e => getComputedStyle(e).marginLeft), '-42px', 'a row reaches into the gutter');
  await page.waitForFunction(el => getComputedStyle(el, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)', await second.elementHandle());

  // day bars stick to the top of the log; inline code and fenced code get the monospace face
  assert.equal(await page.locator('.cm-day').first().evaluate(e => getComputedStyle(e).position), 'sticky', 'day dividers stick');
  await box.fill('Run `npm test` then\n\n```\nnpm test\n```');
  await box.press('Enter');
  await page.locator('.cm-text pre').waitFor();
  assert.match(await page.locator('.cm-text code').first().evaluate(e => getComputedStyle(e).fontFamily), /monospace|Menlo/, 'inline code uses the monospace face');

  // G1: capsules only where they are meant: the jump button, the intro's member stack, suggestions and channel chips
  const PILLS = ['cm-jump', 'cm-stack', 'cm-suggest', 'cm-room'];
  assert.deepEqual(await page.evaluate(PILLS => [...document.querySelectorAll('.sec-comms *')].filter(e => {
    const rs = getComputedStyle(e).borderTopLeftRadius, square = Math.abs(e.getBoundingClientRect().width - e.getBoundingClientRect().height) < 1;
    return !PILLS.some(c => e.classList.contains(c)) && (rs.endsWith('%') ? !(square && rs === '50%') : parseFloat(rs) > 12);   /* a circle reads as 50% */
  }).map(e => String(e.className.baseVal ?? e.className)), PILLS), [], 'no stray pill-shaped corners in Comms');
  // squircles only on the big surfaces; small controls and circles keep plain round corners (superellipse(1))
  assert.deepEqual(await page.evaluate(() => ['.cm-send', '.cm-tile', '.cm-find', '.cm-compose .cm-box'].map(q => getComputedStyle(document.querySelector('.sec-comms ' + q)).cornerTopLeftShape)),
    ['superellipse(1)', 'superellipse(1)', 'superellipse(1)', 'superellipse(2)'], 'the composer is a squircle; controls and circles are round');

  // a long message collapses to 14 lines; Show more opens it, and it stays open through a repaint
  await box.fill('word '.repeat(300));
  await box.press('Enter');
  await page.locator('.cm-text.clamp').waitFor();
  assert.equal(await page.locator('.cm-text.clamp').count(), 1, 'a long message collapses');
  await page.locator('.cm-more-text', { hasText: 'Show more' }).click();
  assert.equal(await page.locator('.cm-text.clamp').count(), 0, 'Show more opens the message');
  await box.fill('After the long one');
  await box.press('Enter');
  await page.locator('.cm-more-text', { hasText: 'Show less' }).waitFor();
  assert.equal(await page.locator('.cm-text.clamp').count(), 0, 'an opened message stays open on a repaint');
  await page.locator('.cm-more-text', { hasText: 'Show less' }).click();
  assert.equal(await page.locator('.cm-text.clamp').count(), 1, 'Show less collapses it again');

  // jump to latest: scrolling up shows the pill; it steps aside for the agent list; a click returns to the bottom
  await page.locator('.cm-log').evaluate(l => { l.scrollTop = 0; });
  const jump = page.locator('.cm-jump');
  await jump.waitFor();
  assert.equal(await jump.innerText(), 'Jump to latest', 'scrolling up offers Jump to latest');
  await box.click();
  await box.pressSequentially('@');
  assert.equal(await jump.isVisible(), false, 'the jump pill steps aside while the agent list is open');
  await box.fill('');
  await jump.click();
  await page.waitForFunction(() => { const l = document.querySelector('.cm-log'); return l.scrollHeight - l.scrollTop - l.clientHeight < 40; });
  assert.equal(await jump.isVisible(), false, 'Jump to latest returns to the bottom and hides');

  // live send: the message shows at once as Sending; a failed send keeps its text with Retry and Remove (network stubbed)
  await page.evaluate(() => {
    window.__call = Helios.call; window.__net = 'fail'; Helios.live = true;
    Helios.call = (m, p, b) => m !== 'POST' ? Promise.reject(new Error('offline'))
      : new Promise((ok, no) => setTimeout(() => (window.__net === 'ok'
        ? ok({ id: 'srv-' + Date.now(), ts: Date.now(), channel: 'general', from: 'daniel', text: b.text, hop: 0, level: 'local' })
        : no(new Error('offline'))), 300));
  });
  await box.pressSequentially('Saved while offline');
  await box.press('Enter');
  assert.equal(await page.locator('.cm-state', { hasText: 'Sending' }).count(), 1, 'a live send shows at once as Sending');
  await page.locator('.cm-unsent').waitFor();
  assert.match(await page.locator('.cm-unsent').innerText(), /Delivery uncertain/, 'a lost response is not treated as a failed delivery');
  assert.equal(await page.locator('.cm-log', { hasText: 'Saved while offline' }).count(), 1, 'a failed send keeps its text');
  assert.equal(await page.locator('[data-retry]').count(), 0, 'an uncertain delivery cannot be blindly retried');
  await page.locator('[data-remove]').click();
  assert.equal(await page.locator('.cm-unsent').count(), 0, 'Remove drops the failed message');
  await page.evaluate(() => { window.__net = 'ok'; });
  await box.pressSequentially('Saved online');
  await box.press('Enter');
  await page.locator('.cm-msg', { hasText: 'Saved online' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.cm-state'));
  assert.equal(await page.locator('.cm-log', { hasText: 'Saved online' }).count(), 1, 'a confirmed send replaces its pending copy');
  await page.evaluate(() => { Helios.call = window.__call; Helios.live = false; });

  // stop feedback: Stop reads Stopping and is busy until the job leaves; a failed stop restores it
  await page.evaluate(() => { window.__call = Helios.call; Helios.live = true; Helios.call = () => new Promise((ok, no) => setTimeout(() => no(new Error('offline')), 400)); });
  await page.locator('[data-stop="job-scout-7"]').click();
  const stopBtn = page.locator('.cm-work [data-stop="job-scout-7"]');
  assert.equal(await stopBtn.innerText(), 'Stopping', 'Stop reads Stopping at once');
  assert.equal(await stopBtn.getAttribute('aria-busy'), 'true', 'the stopping button is busy');
  assert.equal(await stopBtn.isDisabled(), true, 'the stopping button is disabled');
  await page.waitForFunction(() => document.querySelector('.cm-work [data-stop="job-scout-7"]')?.textContent === 'Stop');
  assert.equal(await stopBtn.getAttribute('aria-busy'), null, 'a failed stop restores the button');
  await page.evaluate(() => { Helios.call = window.__call; Helios.live = false; });

  // message actions: Daniel's own message can be deleted with Undo (agents' messages cannot)
  const mine = page.locator('.cm-msg', { hasText: 'Hello from the test' });
  await mine.hover();
  await mine.locator('[data-act="delete"]').click();
  await page.locator('.cm-gone', { hasText: 'Message deleted' }).nth(1).waitFor();   /* deleted at once, no dialog */
  await page.locator('#toasts').getByRole('button', { name: 'Undo' }).click();
  await page.locator('.cm-msg', { hasText: 'Hello from the test' }).waitFor();
  assert.equal(await page.locator('.cm-gone', { hasText: 'Message deleted' }).count(), 1, 'Undo restores the message and its text');
  assert.equal(await page.locator('.cm-msg', { hasText: 'Pulled 9 of 14' }).locator('[data-act="delete"]').count(), 0, 'an agent message has no delete action');
  // a pending delete survives switching channels: Undo still restores it
  await mine.hover();
  await mine.locator('[data-act="delete"]').click();
  await page.locator('.cm-gone', { hasText: 'Message deleted' }).nth(1).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  await page.locator('#toasts').getByRole('button', { name: 'Undo' }).click();
  await page.locator('.cm-msg', { hasText: 'Hello from the test' }).waitFor();
  assert.equal(await page.locator('.cm-gone', { hasText: 'Message deleted' }).count(), 1, 'Undo after a channel switch restores the message');

  // G5: Save for later toggles a message; the header's Saved view lists it and a click jumps back; G6: Quote and Copy link
  const pulled = page.locator('.cm-msg', { hasText: 'Pulled 9 of 14' });
  await pulled.hover();
  await pulled.locator('[data-act="save"]').click();
  assert.equal(await pulled.locator('[data-act="save"]').getAttribute('aria-pressed'), 'true', 'a saved message says so');
  assert.equal(await pulled.locator('[data-act="save"] svg').innerHTML(), await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = Helios.icon('bookmark'); return d.querySelector('svg').innerHTML; }), 'Save for later uses the bookmark icon');
  await page.locator('.cm-saved').click();
  assert.equal(await page.locator('.cm-saved').getAttribute('aria-pressed'), 'true', 'the Saved button is pressed in the Saved view');
  assert.equal(await page.locator('.cm-hits-n').innerText(), '1 saved', 'the Saved view lists the saved message');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.cm-hits-n').count(), 0, 'Escape returns from the Saved view to the channel');
  await page.locator('.cm-msg[data-mid="g3"]').waitFor();
  await page.locator('.cm-saved').click();
  await page.locator('.cm-hit', { hasText: 'Pulled 9 of 14' }).click();
  await page.locator('[data-mid="g3"].is-hit').waitFor();
  assert.equal(await page.locator('.cm-saved').getAttribute('aria-pressed'), 'false', 'opening a saved item leaves the Saved view');
  await pulled.hover();
  await pulled.locator('[data-act="save"]').click();
  assert.equal(await pulled.locator('[data-act="save"]').getAttribute('aria-pressed'), 'false', 'a second press removes it from saved');
  await page.evaluate(() => { window.__copied = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied = t; return Promise.resolve(); } } }); });
  await box.fill('');
  await pulled.hover();
  await pulled.locator('[data-act="quote"]').click();
  assert.equal(await box.inputValue(), '> Pulled 9 of 14 streetwear brands so far. Most price the heavyweight tee between $38 and $52.\n\n', 'Quote quotes the message and leaves a blank line');
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-compose textarea')), true, 'Quote focuses the composer');
  await box.fill('');
  await pulled.hover();
  await pulled.locator('[data-act="link"]').click();
  await page.waitForFunction(() => window.__copied.includes('?m='));
  assert.equal(await page.evaluate(() => window.__copied), await page.evaluate(() => location.origin + location.pathname + '#/comms/general?m=g3'), 'Copy link copies the message link');
  const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const dp = await dctx.newPage();
  dp.setDefaultTimeout(5000);
  await dp.goto(url + '#/comms/general?m=g3');
  await dp.locator('[data-mid="g3"].is-hit').waitFor();   /* a copied link opens the channel at the message */
  await dctx.close();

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

  // who this wakes: the hint names the agents a draft mentions; a saved draft shows in the sidebar until it is sent or cleared
  await box.pressSequentially('Ping @scout and @ledger');
  assert.equal(await page.locator('.cm-hint').innerText(), 'Wakes Scout and Ledger', 'the hint names the agents the draft wakes');
  await box.fill('');
  assert.equal(await page.locator('.cm-hint').innerText(), 'Shift+Enter for a new line', 'the hint goes back to the newline tip');
  await page.evaluate(() => Helios.navigate('comms', 'dm-ledger'));
  await page.locator('.cm-title', { hasText: 'Ledger' }).waitFor();
  await box.fill('Unfinished');
  await tree.locator('[data-page="dm-ledger"]', { hasText: 'draft' }).waitFor();
  await box.fill('');
  await tree.locator('[data-page="dm-ledger"]', { hasText: 'draft' }).waitFor({ state: 'detached' });
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();

  // Hermes, Muse and Dot have their own group; a crew nests as deep as it goes and a big one is cut to a count
  const main = tree.locator('.tree-group', { hasText: 'Main' });
  assert.deepEqual(await main.locator('[data-page]').evaluateAll(xs => xs.map(x => x.dataset.page)), ['dm-helios', 'dm-duet', 'dm-hermes', 'dm-muse', 'dm-dot'], 'the main recipients sit together');
  await page.evaluate(() => Helios.navigate('comms', 'dm-hermes'));
  const crew = page.locator('.cm-log .cm-work');
  await crew.first().waitFor();
  assert.equal(await page.locator('.cm-log .cm-work-kids .cm-work-kids .cm-work-kids .cm-work-kids', { hasText: 'Price checker is working' }).count(), 1, 'a subagent nests under its agent, lead, orchestrator and Hermes');
  assert.equal(await crew.count(), 10, 'three leaders, six of the eight agents and one subagent');
  assert.equal((await page.locator('.cm-log .cm-work-more').innerText()).trim(), '2 more working');
  await page.evaluate(() => Helios.navigate('comms', 'dm-helios'));
  await page.waitForFunction(() => Helios.current.page === 'dm-helios');
  assert.equal(await page.getByRole('button', { name: 'Memory', exact: true }).count(), 1, 'Helios offers Memory in its conversation');
  await page.evaluate(() => Helios.navigate('comms', 'dm-muse'));
  await page.waitForFunction(() => Helios.current.page === 'dm-muse');
  assert.equal(await page.getByRole('button', { name: 'Memory', exact: true }).count(), 0, 'external conversations do not expose Helios memory');
  await page.evaluate(() => Helios.navigate('comms', 'dm-muse'));
  await page.locator('.cm-intro', { hasText: 'Only what you write here is sent' }).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();

  // @-autocomplete: lists the agents, arrows and Enter pick one, Esc closes
  const pop = page.locator('#cm-pop');
  await box.pressSequentially('Ping @');
  assert.equal(await pop.locator('[role="option"]').count(), 8, 'a bare @ lists @channel, the five agents, Muse and Dot');
  assert.match(await pop.locator('[role="option"]').first().innerText(), /@channel[\s\S]*Everyone in this channel/, '@channel leads the list');
  assert.equal(await pop.locator('[role="option"]', { hasText: '@scout' }).locator('.dot.run').count(), 1, 'a working agent shows its dot in the agent list');
  await box.press('Escape');
  assert.equal(await pop.isHidden(), true, 'Escape closes the agent list');
  assert.equal(await box.inputValue(), 'Ping @', 'Escape keeps what was typed');
  await box.fill('');
  await box.pressSequentially('@le');
  assert.equal(await pop.locator('[role="option"]').count(), 1, 'the list narrows as you type');
  await box.press('Enter');
  assert.equal(await box.inputValue(), '@ledger ', 'Enter picks the agent');
  await box.fill('');

  // G7: a slash at the start of the composer lists commands; Enter on a complete command runs it; an unknown word sends as text
  await box.fill('/');
  assert.deepEqual(await pop.locator('[role="option"] .cm-pop-n').allInnerTexts(), ['/topic <text>', '/rename <name>', '/star', '/mute'], 'a slash lists the commands for a channel');
  await box.fill('/st');
  await box.press('Enter');
  assert.equal(await box.inputValue(), '/star', 'Enter picks a command from the list');
  await box.press('Enter');
  assert.equal(await tree.locator('.tree-group', { hasText: 'Starred' }).locator('[data-page="general"]').count(), 1, '/star stars the channel');
  assert.equal(await box.inputValue(), '', 'a command clears the composer');
  await box.fill('/star');
  await box.press('Enter');
  assert.equal(await tree.locator('.tree-ghead', { hasText: 'Starred' }).count(), 0, 'running /star again unstars it');
  await box.fill('/topic Pricing for the first capsule');
  await box.press('Enter');
  await page.locator('.cm-topic', { hasText: 'Pricing for the first capsule' }).waitFor();
  await box.fill('/topic');
  await box.press('Enter');
  assert.equal(await box.inputValue(), '/topic ', 'Enter on a command that takes text picks it');
  await box.press('Enter');
  await page.locator('#toasts', { hasText: 'Usage: /topic <text>' }).waitFor();
  assert.equal(await box.inputValue(), '/topic ', 'a command missing its text keeps the composer');
  await box.fill('/nope hi there');
  await box.press('Enter');
  await page.locator('.cm-log', { hasText: '/nope hi there' }).waitFor();
  assert.equal(await box.inputValue(), '', 'an unknown word sends as a message');
  await box.fill('/arch');
  assert.equal(await pop.isHidden(), true, '#general has no archive command');
  await box.fill('');

  // the thread pane: a reply count opens it; its own composer posts into the thread; Close returns to members
  assert.equal(await page.locator('.cm-replies', { hasText: '3 replies' }).locator('.cm-tile').count(), 2, 'a reply count shows each distinct replier once');
  await page.locator('.cm-replies').first().click();
  const thread = page.locator('.cm-thread');
  assert.equal(await thread.isVisible(), true, 'the thread composer shows');
  assert.match(await page.locator('.cm-thread-root').innerText(), /Form & Co/, 'the thread shows its root');
  await page.locator('.cm-thread textarea').pressSequentially('Thread reply from the test');
  await page.locator('.cm-thread textarea').press('Enter');
  await page.locator('.cm-thread-replies', { hasText: 'Thread reply from the test' }).waitFor();
  await page.locator('[data-close-thread]').click();
  assert.match(await page.locator('.cm-side-body').innerText(), /Members/, 'closing the thread shows the members');
  assert.equal(await page.locator('.cm-mem-h', { hasText: 'Working' }).count(), 1, 'members group the working agents first');
  assert.equal(await page.locator('.cm-mem-h', { hasText: 'Paused' }).count(), 0, 'an empty members group is left out');
  assert.match(await page.locator('.cm-member', { hasText: 'Scout' }).innerText(), /Shorts pass/, 'a working member shows its progress line');
  assert.equal(await thread.isHidden(), true, 'the thread composer hides with the thread');
  await page.locator('.cm-replies').first().click();
  await page.locator('.cm-thread textarea').press('Escape');
  assert.equal(await thread.isHidden(), true, 'Escape closes an empty thread composer');
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-compose textarea')), true, 'and returns focus to the main composer');

  // wide canvas: Escape in the right pane closes an open thread, and switching thread and members runs the view transition
  await page.evaluate(() => { window.__sw = 0; const sw = Helios.motion.switchView; Helios.motion.switchView = el => { window.__sw++; return sw(el); }; });
  await page.locator('.cm-replies').first().click();
  await page.locator('[data-close-thread]').focus();
  await page.keyboard.press('Escape');
  assert.equal(await thread.isHidden(), true, 'Escape in the right pane closes the thread on a wide canvas');
  assert.equal(await page.evaluate(() => window.__sw), 2, 'thread and members switch with a view transition');

  // search: matches are highlighted; a thread reply opens its thread and outlines the reply
  const find = page.locator('.cm-find');
  await find.fill('size charts');
  await page.locator('.cm-hit').first().waitFor();
  assert.ok(await page.locator('.cm-hit mark', { hasText: 'size charts' }).count() >= 1, 'search matches are wrapped in mark');
  await page.locator('.cm-hit').first().click();
  await page.locator('[data-mid="g6a"].is-hit').waitFor();
  assert.equal(await page.locator('.cm-thread-replies', { hasText: 'size charts' }).count(), 1, 'the thread reply opens its thread');

  // search results: ArrowDown from the field moves into the hits; Escape from a hit returns to the field
  await find.fill('Form');
  await page.locator('.cm-hit').first().waitFor();
  await find.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-hit')), true, 'ArrowDown moves from the search field into the results');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-find')), true, 'Escape from a result returns to the search field');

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
  await box.click();
  assert.equal(await page.locator('.cm-hint').innerText(), 'Wakes Scout', 'a DM hint says it wakes the agent');
  assert.match(await page.locator('.cm-topic').innerText(), /Working: Shorts pass/, 'a DM topic says what its agent is doing');

  // Alt+Arrow walks the sidebar in order (channels, then DMs); Alt+Shift+Arrow jumps to the next channel with unread
  await page.keyboard.press('Alt+ArrowDown');
  await page.locator('.cm-title', { hasText: 'Ledger' }).waitFor();
  await page.locator('.cm-log').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('helios.comms.read.v1')) || {}; m['dm-builder'] = 0; localStorage.setItem('helios.comms.read.v1', JSON.stringify(m)); Helios.navigate('comms', 'general'); });
  await page.locator('.cm-log').waitFor();
  await page.locator('.cm-log').focus();
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await page.locator('.cm-title', { hasText: 'Builder' }).waitFor();
  await page.locator('.cm-compose textarea').fill('still typing');
  await page.locator('.cm-compose textarea').focus();
  await page.keyboard.press('Alt+ArrowDown');
  assert.equal(await page.locator('.cm-title').innerText(), 'Builder', 'Alt+Arrow leaves a composer with text alone');
  await page.locator('.cm-compose textarea').fill('');
  await page.keyboard.press('Alt+ArrowDown');
  await page.locator('.cm-title', { hasText: 'Herald' }).waitFor();

  // no hover (touch): a tap on a message shows its actions; a tap on another row moves them; a tap elsewhere clears them
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true, reducedMotion: 'reduce' });
  const tp = await tctx.newPage();
  tp.setDefaultTimeout(5000);
  await tp.goto(url + '#/comms/general');
  await tp.locator('.cm-log').waitFor();
  const g3 = tp.locator('.cm-msg', { hasText: 'Pulled 9 of 14' }), g10 = tp.locator('.cm-msg', { hasText: 'Handed the unit costs' });
  await g3.locator('.cm-text').tap();
  assert.equal(await g3.evaluate(e => e.classList.contains('acts-on')), true, 'a tap shows the row actions');
  await g10.locator('.cm-text').tap();
  assert.equal(await g3.evaluate(e => e.classList.contains('acts-on')), false, 'a tap on another row moves the actions');
  assert.equal(await g3.locator('.cm-acts').evaluate(e => getComputedStyle(e).visibility), 'hidden', 'the moved actions leave the first row');
  assert.equal(await g10.locator('.cm-acts').evaluate(e => getComputedStyle(e).visibility), 'visible', 'the actions show without hover');
  await tp.locator('.cm-day').first().tap();
  assert.equal(await tp.locator('.acts-on').count(), 0, 'a tap elsewhere clears them');
  await tctx.close();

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
  assert.match(await page.locator('.cm-intro').innerText(), /This is the start of #research\. Papers and market notes/, 'the intro names the channel and its topic');
  assert.equal(await page.locator('.cm-intro [data-cm="topic"]').innerText(), 'Edit topic', 'a channel with a topic offers to edit it');
  assert.equal(await page.locator('.cm-intro [data-cm="agents"]').count(), 1, 'a listable channel offers Add agents from its intro');
  assert.match(await page.locator('.cm-stack').getAttribute('aria-label'), /^Show \d+ members$/, 'the member stack is named by its count');

  // the formatting toolbar: Bold and Code wrap the selection, Quote marks each line, Mention opens the agent list
  const ta = page.locator('.cm-compose textarea'), fmt = k => page.locator(`.cm-compose [data-fmt="${k}"]`);
  assert.equal(await page.locator('.cm-compose .cm-tb').getAttribute('aria-label'), 'Formatting', 'the toolbar is named');
  await ta.fill('ship it'); await ta.evaluate(e => e.setSelectionRange(0, 4));
  await fmt('bold').click();
  assert.equal(await ta.inputValue(), '**ship** it', 'Bold wraps the selection');
  assert.deepEqual(await ta.evaluate(e => [e.selectionStart, e.selectionEnd]), [2, 6], 'the selection stays on the wrapped text');
  await fmt('code').click();
  assert.equal(await ta.inputValue(), '**`ship`** it', 'Code wraps it in backticks');
  await ta.fill('one\ntwo'); await ta.evaluate(e => e.setSelectionRange(1, 6));
  await fmt('quote').click();
  assert.equal(await ta.inputValue(), '> one\n> two', 'Quote marks every selected line');
  await ta.fill('ask'); await ta.evaluate(e => e.setSelectionRange(3, 3));
  await fmt('mention').click();
  assert.equal(await ta.inputValue(), 'ask @', 'Mention adds an @ after a space');
  await page.locator('#cm-pop').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-compose textarea')), true, 'focus goes back to the field');
  await ta.press('Escape');

  // the length limit: the count shows near 20,000 and Send stops past it
  await ta.fill('x'.repeat(18500));
  assert.equal(await page.locator('.cm-compose .cm-count').innerText(), '18,500 / 20,000', 'the count shows near the limit');
  assert.equal(await page.locator('.cm-compose .cm-send').isDisabled(), false, 'a long message under the limit can send');
  await ta.fill('x'.repeat(20001));
  assert.equal(await page.locator('.cm-compose .cm-count.over').count(), 1, 'past the limit the count turns red');
  assert.equal(await page.locator('.cm-compose .cm-send').isDisabled(), true, 'past the limit Send is off');
  await ta.press('Enter');
  assert.equal(await page.locator('.cm-intro').count(), 1, 'Enter past the limit sends nothing');
  await ta.fill('');
  assert.equal(await page.locator('.cm-compose .cm-count').isHidden(), true, 'the count hides again');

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

  // G2: Members folds the right pane for this channel on a wide canvas; a thread opens it; the fold is kept per channel
  assert.equal(await page.locator('.cm-side').isVisible(), true, 'the right pane is open by default');
  const wide = () => page.locator('.cm-main').evaluate(e => e.getBoundingClientRect().width);
  const w0 = await wide();
  await page.locator('.cm-side-toggle').click();
  await page.locator('.cm-side').waitFor({ state: 'hidden', timeout: 2000 });   /* Members folds the right pane on a wide canvas */
  assert.deepEqual(await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.cm-side')); return [cs.width, cs.borderTopLeftRadius === getComputedStyle(document.documentElement).getPropertyValue('--r-float').trim(), cs.transitionProperty.includes('width')]; }), ['0px', true, true], 'the folded pane slides shut to no width and keeps its rounded corners');
  assert.equal(await page.locator('.cm-side-toggle').getAttribute('aria-expanded'), 'false', 'the Members button reports the fold');
  assert.ok(await wide() - w0 >= 300, 'the log takes the freed space');
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  assert.equal(await page.locator('.cm-side').isVisible(), true, 'the fold belongs to its channel');
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  await page.locator('.cm-side').waitFor({ state: 'hidden', timeout: 2000 });   /* the fold is remembered for the channel */
  await page.locator('.cm-replies').first().click();
  await page.locator('.cm-side').waitFor({ state: 'visible', timeout: 2000 });   /* a thread opens the pane */
  await page.locator('[data-close-thread]').click();
  await page.locator('.cm-side').waitFor({ state: 'hidden', timeout: 2000 });   /* closing the thread restores the fold */
  await page.locator('.cm-side-toggle').click();
  await page.locator('.cm-side').waitFor({ state: 'visible', timeout: 2000 });   /* Members opens the pane again */
  // the Members groups fold too, remembered per channel
  await page.locator('[data-mem="available"]').click();
  assert.equal(await page.locator('[data-mem="available"]').getAttribute('aria-expanded'), 'false', 'a members group folds');
  assert.equal(await page.locator('.cm-member', { hasText: 'Ledger' }).count(), 0, 'a folded group hides its rows');
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  assert.equal(await page.locator('[data-mem="available"]').getAttribute('aria-expanded'), 'false', 'the group fold is kept');
  await page.locator('[data-mem="available"]').click();
  assert.equal(await page.locator('.cm-member', { hasText: 'Ledger' }).count(), 1, 'an opened group shows its rows');

  // G3: starring moves a channel into a Starred group at the top of the sidebar; Unstar puts it back
  await page.locator('[data-cm="more"]').click();
  assert.equal(await page.locator('.menu-item', { hasText: 'Star channel' }).locator('svg').innerHTML(), await page.evaluate(() => { const d = document.createElement('div'); d.innerHTML = Helios.icon('star'); return d.querySelector('svg').innerHTML; }), 'Star channel uses the star icon');
  await page.locator('.menu-item', { hasText: 'Star channel' }).click();
  assert.equal(await tree.locator('.tree-group', { hasText: 'Starred' }).locator('[data-page="general"]').count(), 1, 'a starred channel moves into the Starred group');
  assert.equal(await tree.locator('.tree-group', { hasText: 'Channels' }).locator('[data-page="general"]').count(), 0, 'and leaves its own group');
  await page.locator('[data-cm="more"]').click();
  await page.locator('.menu-item', { hasText: 'Unstar channel' }).click();
  assert.equal(await tree.locator('.tree-ghead', { hasText: 'Starred' }).count(), 0, 'Unstar puts it back and drops the group');

  // G4: a muted channel shows no unread count; the working badge still shows, and the divider still marks new messages
  await page.evaluate(() => Helios.navigate('comms', 'dm-herald'));
  await page.locator('.cm-title', { hasText: 'Herald' }).waitFor();
  await page.locator('[data-cm="more"]').click();
  await page.locator('.menu-item', { hasText: 'Mute channel' }).click();
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('helios.comms.read.v1')) || {}; m['dm-herald'] = 0; m['dm-builder'] = 0; localStorage.setItem('helios.comms.read.v1', JSON.stringify(m)); Helios.navigate('comms', 'general'); });
  await page.locator('[data-page="dm-builder"] .t-count').waitFor();
  assert.equal(await tree.locator('[data-page="dm-herald"] .t-count').count(), 0, 'a muted channel shows no unread count');
  assert.equal(await tree.locator('.t-row.dim').count(), 1, 'a muted channel is dimmed in the sidebar');
  assert.equal(await tree.locator('[data-page="dm-herald"].dim').count(), 1, 'and it is the muted one');
  assert.match(await tree.locator('[data-page="dm-builder"] .t-count').innerText(), /^1/, 'an unmuted channel still shows its count');
  await page.evaluate(() => Helios.navigate('comms', 'dm-herald'));
  await page.locator('.cm-title', { hasText: 'Herald' }).waitFor();
  await page.locator('[data-cm="more"]').click();
  await page.locator('.menu-item', { hasText: 'Unmute channel' }).click();
  assert.equal(await tree.locator('.t-row.dim').count(), 0, 'Unmute clears the dimming');
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();

  // F1: #launch has a list, so its Members pane and @-list show only its agents; Add agents and remove edit the list; slash invite and remove too
  await tree.locator('[data-page="launch"]').waitFor();
  await page.evaluate(() => Helios.navigate('comms', 'launch'));
  await page.locator('.cm-title', { hasText: '#launch' }).waitFor();
  assert.deepEqual(await page.locator('.cm-side .cm-member .cm-mem-n').allInnerTexts(), ['Scout', 'Ledger'], 'a channel with a list shows only its agents');
  await page.locator('.cm-side [data-cm="agents"]').click();
  await page.locator('dialog.dlg').waitFor();
  assert.deepEqual(await page.locator('dialog.dlg input[name="member"]:checked').evaluateAll(xs => xs.map(x => x.value)), ['scout', 'ledger'], 'the dialog ticks the current agents');
  await page.locator('dialog.dlg input[name="member"][value="herald"]').check({ force: true });
  await page.locator('dialog.dlg').getByRole('button', { name: 'Save agents' }).click();
  await page.locator('.cm-side .cm-member', { hasText: 'Herald' }).waitFor();
  assert.equal(await page.locator('.cm-side .cm-member').count(), 3, 'saving the dialog adds Herald');
  await page.locator('.cm-side .cm-member', { hasText: 'Herald' }).hover();
  await page.locator('[aria-label="Remove Herald from #launch"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.cm-side .cm-member').length === 2);
  assert.equal(await page.locator('.cm-side .cm-member', { hasText: 'Herald' }).count(), 0, 'the remove control takes an agent out');
  await box.fill('/invite @builder');
  await box.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.cm-side .cm-member').length === 3);
  assert.equal(await box.inputValue(), '', '/invite runs at once, with no agent list in the way');
  await box.fill('/remove @builder');
  await box.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.cm-side .cm-member').length === 2);
  await box.fill('/invite @nobody');
  await box.press('Enter');
  await page.locator('#toasts', { hasText: 'No agent named @nobody' }).waitFor();
  assert.equal(await box.inputValue(), '/invite @nobody', 'an unknown agent keeps the composer');
  await box.fill('/');
  assert.deepEqual(await pop.locator('[role="option"] .cm-pop-n').allInnerTexts(), ['/topic <text>', '/rename <name>', '/star', '/mute', '/archive', '/invite @agent', '/remove @agent'], 'a channel with a list offers invite and remove');
  await box.fill('');
  await page.locator('.cm-side [data-cm="agents"]').click();
  await dialog.waitFor();
  await dialog.locator('input[name="member"][value="scout"]').uncheck({ force: true });
  await dialog.getByRole('button', { name: 'Save agents' }).click();
  await page.locator('.cm-side .cm-member', { hasText: 'Scout' }).waitFor({ state: 'detached' });
  await page.locator('.cm-side .cm-member', { hasText: 'Ledger' }).waitFor();
  assert.equal(await page.locator('.cm-side .cm-member', { hasText: 'Scout' }).count(), 0, 'unticking an agent takes it out of the channel');
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();
  assert.equal(await page.locator('.cm-side .cm-member').count(), 7, '#general has no list: every agent is a member');
  assert.equal(await page.locator('[data-cm="agents"]').count(), 0, '#general has no Add agents button');

  // a new channel with agents ticked gets that list; left unticked it is for everyone
  await tree.locator('[data-add="comms-channel"]').click();
  await dialog.waitFor();
  await dialog.locator('[name="name"]').fill('ops');
  await dialog.locator('input[name="member"][value="scout"]').check({ force: true });
  await dialog.getByRole('button', { name: 'Create channel' }).click();
  await page.locator('.cm-title', { hasText: '#ops' }).waitFor();
  assert.deepEqual(await page.locator('.cm-side .cm-member .cm-mem-n').allInnerTexts(), ['Scout'], 'a new channel takes the agents ticked in its dialog');

  // @channel: first in the list, and the hint says it wakes everyone in the channel
  await page.evaluate(() => Helios.navigate('comms', 'launch'));
  await page.locator('.cm-title', { hasText: '#launch' }).waitFor();
  await box.fill('@');
  assert.deepEqual(await pop.locator('[role="option"] .cm-pop-n').allInnerTexts(), ['@channel', '@ledger', '@scout', '@builder', '@herald', '@hermes', '@muse', '@dot'], 'the list leads with @channel, then the channel’s agents, then the rest');
  await box.fill('');
  await box.pressSequentially('Ping @channel');
  assert.equal(await page.locator('.cm-hint').innerText(), 'Wakes everyone in #launch', 'the hint says @channel wakes everyone');
  await box.fill('');

  // F2: edit your own message: Escape cancels, Enter saves with "(edited)"; ArrowUp in an empty composer edits the last one
  const own = page.locator('.cm-msg', { hasText: 'Pin the studio quote' });
  await own.hover();
  await own.locator('[data-act="edit"]').click();
  await page.locator('.cm-edit textarea').fill('Pin the studio quote once it is final, thanks.');
  await page.locator('.cm-edit textarea').press('Escape');
  assert.equal(await page.locator('.cm-edit').count(), 0, 'Escape cancels the edit');
  assert.match(await page.locator('.cm-log').innerText(), /Pin the studio quote once it is final\./, 'a cancelled edit keeps the text');
  await own.hover();
  await own.locator('[data-act="edit"]').click();
  await page.locator('.cm-edit textarea').fill('Pin the studio quote once it is final, thanks.');
  await page.locator('.cm-edit textarea').press('Enter');
  await page.locator('.cm-text', { hasText: 'thanks.' }).waitFor();
  assert.equal(await page.locator('.cm-msg', { hasText: 'thanks.' }).locator('.cm-edited').count(), 1, 'an edited message says so');
  assert.equal(await page.locator('.cm-msg', { hasText: 'Shoot dates' }).locator('[data-act="edit"]').count(), 1, 'Daniel\'s other message is editable too');
  await box.focus();
  await box.press('ArrowUp');
  assert.equal(await page.locator('.cm-edit textarea').inputValue(), 'Pin the studio quote once it is final, thanks.', 'ArrowUp in an empty composer edits the last message');
  await page.locator('.cm-edit textarea').press('Escape');
  assert.equal(await page.locator('.cm-msg', { hasText: 'Shoot dates' }).locator('[data-act="edit"]').count(), 1);

  // F3: pin: the Pinned button counts; its list jumps to the message; unpinning the last hides it
  const pinned = page.locator('.cm-msg', { hasText: 'Final quote is in' });
  assert.equal(await page.locator('.cm-pins').isVisible(), true, 'a pinned message shows the Pinned button');
  assert.equal(await page.locator('.cm-pins .cm-pin-n').innerText(), '1', 'the Pinned button counts the pins');
  assert.equal(await pinned.locator('.cm-pinned').count(), 1, 'a pinned message says so above its text');
  await page.locator('.cm-pins').click();
  assert.equal(await page.locator('.cm-pins').getAttribute('aria-pressed'), 'true', 'the Pinned button is pressed in the Pinned view');
  assert.match(await page.locator('.cm-log').innerText(), /Final quote is in/, 'the Pinned view lists the pins');
  await page.locator('.cm-hit', { hasText: 'Final quote is in' }).click();
  await page.locator('[data-mid="L5"].is-hit').waitFor();
  assert.equal(await page.locator('.cm-pins').getAttribute('aria-pressed'), 'false', 'a jump leaves the Pinned view');
  await pinned.hover();
  await pinned.locator('[data-act="pin"]').click();
  assert.equal(await page.locator('.cm-pins').isHidden(), true, 'unpinning the last pin hides the Pinned button');
  await own.hover();
  await own.locator('[data-act="pin"]').click();
  await page.locator('.cm-pins').waitFor();
  assert.equal(await page.locator('.cm-pins .cm-pin-n').innerText(), '1', 'pinning brings the button back');

  // F4: a reaction chip toggles Daniel's reaction (outlined in ember); Add reaction lists the six
  const reacted = page.locator('.cm-msg', { hasText: 'Harbour studio quoted' });
  assert.equal(await reacted.locator('.cm-react.on', { hasText: '✅' }).count(), 1, 'Daniel’s own reaction is outlined');
  await reacted.locator('.cm-react').click();
  assert.equal(await reacted.locator('.cm-react').count(), 0, 'a click takes Daniel’s reaction back');
  await reacted.hover();
  await reacted.locator('[data-act="react"]').click();
  assert.equal(await page.locator('.menu-item').count(), 6, 'Add reaction lists the six reactions');
  await page.locator('.menu-item', { hasText: '👀' }).click();
  await reacted.locator('.cm-react.on', { hasText: '👀' }).waitFor();
  assert.equal(await reacted.locator('.cm-react').count(), 1, 'the new reaction shows as a chip');
  await page.evaluate(() => Helios.navigate('comms', 'general'));
  await page.locator('.cm-log').waitFor();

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

  // the open drawer dims the page; a tap on the dim closes it and focus returns to Members
  assert.equal(await page.locator('.cm-scrim').isVisible(), true, 'an open drawer dims the page');
  await page.locator('.cm-scrim').click({ position: { x: 40, y: 300 } });
  await page.waitForFunction(() => !document.querySelector('.cm.drawer'));
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-side-toggle')), true, 'a tap on the dim returns focus to Members');

  // swipe right on the drawer: a short drag settles back open, a long one closes it; a drag left rubber-bands
  await page.locator('.cm-side-toggle').click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.cm-side')).visibility === 'visible');
  const h = await page.locator('.cm-side-head h2').boundingBox(), sx = h.x + 20, sy = h.y + h.height / 2;   /* left of the title, so a 200px drag stays on the 960px canvas */
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx - 20, sy);
  assert.match(await page.locator('.cm-side').evaluate(e => e.style.transform), /^translateX\(-/, 'dragging left rubber-bands');
  await page.mouse.up();
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 30, sy); await page.waitForTimeout(300); await page.mouse.up();
  assert.equal(await page.locator('.cm.drawer').count(), 1, 'a short slow swipe settles back open');
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(sx + 200, sy); await page.waitForTimeout(300); await page.mouse.up();
  await page.waitForFunction(() => !document.querySelector('.cm.drawer'));
  assert.equal(await page.locator('.cm-side').evaluate(e => e.style.transform), '', 'the swipe leaves no inline position behind');
  await page.setViewportSize({ width: 1440, height: 900 });

  // profiles: a member row opens the agent's profile; Mention fills the composer; Escape goes back to members
  await page.evaluate(() => { localStorage.removeItem('helios.comms.side.v1'); Helios.navigate('comms', 'general'); });
  await page.locator('.cm-mem-open[data-profile="scout"]').click();
  assert.equal(await page.locator('.cm-prof-n').innerText(), 'Scout', 'a member row opens the profile');
  assert.equal(await page.evaluate(() => document.activeElement.matches('[data-profile-back]')), true, 'focus moves to Back');
  assert.match(await page.locator('.cm-facts').innerText(), /@scout[\s\S]*Market research[\s\S]*Claude Code/, 'the profile lists handle, role and tool');
  assert.equal(await page.locator('.cm-prof-acts a', { hasText: 'Message' }).getAttribute('href'), '#/comms/dm-scout', 'Message opens the DM');
  assert.ok(await page.locator('.cm-side .cm-hit').count() > 0, 'the profile shows recent messages');
  await page.locator('.cm-prof-acts [data-mention]').click();
  assert.equal(await page.locator('.cm-compose textarea').inputValue(), '@scout ', 'Mention puts the handle in the composer');
  await page.locator('.cm-compose textarea').fill('');
  await page.locator('[data-profile-back]').focus();
  await page.keyboard.press('Escape');
  await page.locator('.cm-side-head h2', { hasText: 'Members' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.matches('.cm-mem-open[data-profile="scout"]')), true, 'Escape returns focus to the row');
  await page.locator('.cm-grp button.cm-name[data-profile]').first().click();
  assert.equal(await page.locator('.cm-prof').count(), 1, 'an agent name in the log opens its profile');
  await page.evaluate(() => Helios.navigate('comms', 'dm-scout'));
  await page.locator('.cm-title', { hasText: 'Scout' }).waitFor();
  assert.equal(await page.locator('.cm-side-toggle').innerText(), 'Profile', 'a DM names its pane Profile');
  assert.equal(await page.locator('.cm-prof-n').innerText(), 'Scout', 'a DM shows its agent beside the conversation');
  assert.equal(await page.locator('[data-profile-back]').count(), 0, 'a DM profile has no way back to members');

  // Mission panel keeps plans in the originating conversation and cleans up on close.
  await page.evaluate(() => {
    window.__originalCall = Helios.call; window.__missions = []; window.__reminders = []; window.__cleanup = 0;
    const mount = Helios.commsWork.mount;
    Helios.commsWork.mount = (...args) => { const dispose = mount(...args); return () => { window.__cleanup++; dispose(); }; };
    Helios.call = async (method, path, body) => {
      if (path === '/api/comms/follow-ups') {
        if (method === 'POST') {
          if (body.action === 'create') window.__reminders.push({...body,id:'r1'});
          else if (body.action === 'remove') window.__reminders = window.__reminders.filter(r => r.id !== body.id);
          else window.__reminders[0].paused = body.action === 'pause';
        }
        return window.__reminders;
      }
      if (path !== '/api/missions') return { choices: [] };
      if (method === 'POST') {
        if (body.action === 'create') window.__missions.push({ id: 'ms-1', title: body.title, origin: body.origin, status: 'active', revision: 1, blockedBy: [], summary: {done:0,total:1,next:'Verify'}, tasks: [{id:'t1',title:'Verify',state:'todo',group:false,assignments:[]}] });
        if (body.action === 'status') window.__missions[0].status = body.status;
        if (body.action === 'move') window.__missions[0].tasks[0].state = 'done';
      }
      return { missions: window.__missions };
    };
  });
  await page.evaluate(() => Helios.navigate('comms', 'dm-muse'));
  await page.locator('.cm-title', {hasText:'Muse'}).waitFor();
  await page.locator('.cm-compose textarea').fill('An editable external brief');
  await page.locator('.cm-compose textarea').press('Enter');
  const sourceMessage = page.locator('.cm-msg', {hasText:'An editable external brief'}).first();
  const sourceText = await sourceMessage.locator('.cm-text').innerText();
  await sourceMessage.hover();
  await sourceMessage.getByRole('button', {name:'Plan a mission from this message'}).click();
  assert.equal(await page.getByLabel('Mission brief').inputValue(), sourceText, 'selected message is editable in the local brief');
  assert.equal(await page.evaluate(() => window.__missions.length), 0, 'opening the brief starts no mission');
  await page.getByRole('button', {name:'Dismiss'}).click();
  await page.getByRole('button', {name:'Close missions'}).click();
  await page.getByRole('button', {name:'Missions', exact:true}).click();
  await page.getByRole('button', {name:'Start a Helios mission'}).click();
  await page.getByLabel('Mission brief').fill('Build a plan');
  await page.getByLabel('Success criteria').fill('Tests pass');
  await page.getByRole('button', {name:'Review and create plan'}).click();
  await page.getByRole('button', {name:'Pause', exact:true}).click();
  await page.getByRole('button', {name:'Resume', exact:true}).click();
  await page.getByRole('button', {name:'Record evidence'}).click();
  await page.getByLabel('Completion evidence').fill('Tests pass');
  await page.getByRole('button', {name:'Complete task'}).click();
  assert.equal(await page.evaluate(() => window.__missions[0].origin.channel), 'dm-muse');
  await page.getByRole('button', {name:'Close missions'}).click();
  assert.equal(await page.evaluate(() => window.__cleanup), 2);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button', {name:'Missions', exact:true}).click();
  assert.equal(await page.getByRole('button', {name:'Start a Helios mission'}).isVisible(), true, 'mission panel opens on a narrow screen');
  await page.getByRole('button', {name:'Close missions'}).click();
  await page.evaluate(() => Helios.navigate('comms', 'dm-helios'));
  await page.locator('.cm-title', {hasText:'Helios'}).waitFor();
  await page.getByRole('button', {name:'Missions', exact:true}).click();
  await page.getByText('Reminders and routines', {exact:true}).click();
  await page.getByLabel('Reminder', {exact:true}).fill('Review tomorrow');
  await page.getByLabel('First delivery').fill('2030-01-01T10:00');
  await page.getByRole('button', {name:'Schedule reminder'}).click();
  await page.getByRole('button', {name:'Pause', exact:true}).click();
  await page.getByRole('button', {name:'Resume', exact:true}).click();
  await page.getByRole('button', {name:'Remove', exact:true}).click();
  assert.equal(await page.evaluate(() => window.__reminders.length), 0, 'reminder removed on narrow screen');
  await page.getByRole('button', {name:'Close missions'}).click();
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('button', {name:'Missions', exact:true}).click();
  await page.getByText('Reminders and routines', {exact:true}).click();
  assert.equal(await page.getByRole('button', {name:'Schedule reminder'}).isVisible(), true, 'reminders open on wide screen');
  await page.getByRole('button', {name:'Close missions'}).click();
  await page.evaluate(() => { Helios.call = window.__originalCall; });

  assert.deepEqual(errors, [], 'no page errors');
  console.log('comms: all checks passed');
} finally {
  await browser.close();
}
