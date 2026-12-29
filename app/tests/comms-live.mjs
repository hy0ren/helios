#!/usr/bin/env node
/* Comms in live mode against a real brain on a temp vault. The agent CLI is a fixture (HELIOS_TEST_AGENT_CLI): a DM wakes
   Scout, a subagent is spawned and answers, an @mention wakes Ledger into a thread, and a Stop cancels it. Search, edit the
   topic, edit and pin a message and react to it, and delete a message run through the real API.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/comms-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadChromium, launchChrome, addPasskey, freePort } from './lib.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..'), repo = resolve(app, '..'), require = createRequire(import.meta.url);
const chromium = await loadChromium();
assert.equal(spawnSync('python3', [join(app, 'assemble.py'), '--out', join(app, 'dist/index.html')], { encoding: 'utf8' }).status, 0);

const work = await mkdtemp(join(tmpdir(), 'helios-comms-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
const port = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_TEST_AGENT_CLI: join(app, 'tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await new Promise((ok, bad) => { let err = ''; brain.stderr.on('data', d => { err += d; }); brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); }); brain.once('exit', c => bad(new Error('brain exited ' + c + err))); });
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(30000);
  const cdp = await context.newCDPSession(page);
  await addPasskey(cdp);
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section && Helios.data.list('agents').length === 16 && !Helios.booting);
  await page.waitForFunction(() => Helios.findPage('comms', 'dm-scout'));
  const log = page.locator('.cm-log'), composer = page.locator('.cm-compose textarea'), send = page.locator('.cm-compose .cm-send');
  const sendText = async text => { await composer.fill(text); await send.click(); };
  const go = async pid => {
    await page.evaluate(p => Helios.navigate('comms', p), pid);
    await page.waitForFunction(p => Helios.current.section === 'comms' && Helios.current.page === p, pid);   /* until then the last channel is still up */
    await log.waitFor();
  };

  // 1. A DM wakes Scout, whose answer lands in the message list.
  await go('dm-scout');
  await sendText('hello');
  await log.locator('.cm-msg', { hasText: 'hello' }).waitFor();
  await log.locator('.cm-text', { hasText: 'Done.' }).waitFor();

  // Fresh data landing while Daniel types keeps his place, in the channel and in a thread.
  const typeThrough = async box => {
    await box.click();
    await page.keyboard.type('half a ');
    await page.evaluate(() => Helios.data.replace('projects', [...Helios.data.list('projects')]));
    await page.keyboard.type('sentence');
    assert.equal(await box.inputValue(), 'half a sentence', 'a refresh keeps focus and the unsent text');
    await box.fill('');
  };
  await typeThrough(composer);

  // 2. Scout spawns a subagent: the start line, the subagent's reply under its own name, then Scout's answer.
  await sendText('please spawn a helper');
  await log.getByText('Started a subagent: researcher').waitFor();
  const sub = log.locator('.cm-grp.sub', { hasText: 'Scout › researcher' });
  await sub.locator('.cm-text', { hasText: 'Done.' }).waitFor();
  await log.locator('.cm-text', { hasText: 'Helper says: Done.' }).waitFor();

  // 3. @mention in #general wakes Ledger into a thread; Stop ends it, and "Stopped." lands in that thread.
  await go('general');
  await sendText('@ledger wait around');
  // The channel shows Ledger working in a thread, and its link opens that thread.
  const root = log.locator('.cm-msg', { hasText: '@ledger wait around' });
  await log.locator('.cm-work', { hasText: 'Ledger is working in a thread' }).locator('[data-open-thread]').click();
  const working = page.locator('.cm-side .cm-work', { hasText: 'Ledger is working' });
  await working.waitFor();
  assert.match(await working.locator('.cm-elapsed').innerText(), /\d+:\d{2}/, 'the working row counts elapsed time');
  await working.getByRole('button', { name: 'Stop Ledger' }).click();
  await working.waitFor({ state: 'detached' });
  await root.locator('[data-open-thread]', { hasText: '1 reply' }).waitFor();
  await page.locator('.cm-thread-replies', { hasText: 'Stopped.' }).waitFor();
  assert.equal(await page.locator('.cm-thread-replies .cm-name', { hasText: 'Ledger' }).count(), 1, 'the stop reply is from Ledger');
  await typeThrough(page.locator('.cm-thread textarea'));

  // 4. Search finds "hello" in the Scout DM; a hit opens that DM.
  await go('general');
  await page.locator('.cm-find').fill('hello');
  const hit = page.locator('[data-hit][data-ch="dm-scout"]', { hasText: 'hello' });
  await hit.waitFor();
  assert.equal(await hit.locator('mark', { hasText: 'hello' }).count(), 1, 'the match is highlighted');
  await hit.click();
  await page.waitForFunction(() => location.hash === '#/comms/dm-scout');
  await log.locator('.cm-msg', { hasText: 'hello' }).waitFor();

  // 5. Edit #general's topic from the header menu; the header shows it after the update.
  await go('general');
  await page.locator('.cm-more').click();
  await page.locator('.menu-item', { hasText: 'Edit topic' }).click();
  await page.locator('dialog.dlg input[name="topic"]').fill('Comms live test topic');
  await page.locator('dialog.dlg button[type="submit"]').click();
  await page.locator('.cm-topic', { hasText: 'Comms live test topic' }).waitFor();

  // 6. Delete Daniel's own "hello": it renders as "Message deleted" at once; the DELETE reaches the brain once Undo lapses (5s).
  await go('dm-scout');
  const mine = log.locator('.cm-msg', { hasText: 'hello' });
  await mine.hover();
  const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/comms\/dm-scout\/messages\//.test(r.url()), { timeout: 10000 });
  await mine.locator('[data-act="delete"]').click();
  await log.locator('.cm-gone', { hasText: 'Message deleted' }).waitFor();
  assert.equal((await deleted).status(), 200, 'the delete reaches the brain after the undo window');

  // 7a. Edit Daniel's own message: the editor saves through the brain (PATCH) and the message says it was edited.
  await go('dm-scout');
  const answers = await log.locator('.cm-text', { hasText: /^Done\.$/ }).count();
  await sendText('first draft');
  /* the live send replaces its pending copy, and Scout's answer lands: it moves the messages out from under the pointer */
  await page.waitForFunction(n => !document.querySelector('.cm-state, .cm-log .cm-work') &&
    [...document.querySelectorAll('.cm-log .cm-text')].filter(t => t.textContent.trim() === 'Done.').length > n, answers);
  const draft = log.locator('.cm-msg', { hasText: 'first draft' });
  await draft.hover();
  await draft.locator('[data-act="edit"]').click();
  await page.locator('.cm-edit textarea').fill('second draft');
  await page.locator('.cm-edit textarea').press('Enter');
  await log.locator('.cm-msg', { hasText: 'second draft' }).locator('.cm-edited').waitFor();
  assert.equal(await log.locator('.cm-msg', { hasText: 'first draft' }).count(), 0, 'the edit replaces the text');

  // 7b. Pin the message: the Pinned button counts it. A reaction adds Daniel's chip.
  const edited = log.locator('.cm-msg', { hasText: 'second draft' });
  await edited.hover();
  await edited.locator('[data-act="pin"]').click();
  await page.waitForFunction(() => document.querySelector('.cm-pin-n')?.textContent === '1');
  assert.equal(await page.locator('.cm-pins').isVisible(), true, 'a pin shows the Pinned button');
  await edited.hover();
  await edited.locator('[data-act="react"]').click();
  await page.locator('.menu-item', { hasText: '✅' }).click();
  await edited.locator('.cm-react.on', { hasText: '✅' }).waitFor();

  // 7. The sidebar lists #general and a DM for each agent.
  await page.locator('#tree .t-row[data-page="general"]').waitFor();
  assert.ok(await page.locator('#tree .t-row[data-page^="dm-"]').count() >= 2, 'the sidebar lists DMs for agents');
  assert.equal(await page.locator('#tree .t-row[data-page="dm-scout"]').count(), 1);

  // 8. The formatting row upgrades to a ui-sdk toolbar: one tab stop, and the arrow keys move along it.
  await go('general');
  await page.waitForFunction(() => customElements.get('ui-toolbar') && customElements.get('ui-toolbar-button'));
  const tb = page.locator('.cm-compose .cm-tb');
  await tb.locator('[data-fmt="bold"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.fmt), 'code', 'ArrowRight moves to the next button');
  assert.equal(await tb.locator('button[tabindex="0"]').count(), 1, 'the toolbar is one tab stop');
  await tb.locator('[data-fmt="code"]').click();
  assert.equal(await composer.inputValue(), '``', 'a toolbar button still formats once upgraded');
  await composer.fill('');

  // 9. While the Mac Studio is unreachable a message waits in the log, then goes out when it is back.
  /* the page's own connection check would report the real brain and end the outage early */
  await page.evaluate(() => { const { conn } = Helios, set = conn.set; set('unreachable'); conn.set = () => {}; window.reconnect = () => { conn.set = set; set('nominal'); }; });
  await page.locator('.cm-offline').waitFor();
  await sendText('held for later');
  const held = log.locator('.cm-msg', { hasText: 'held for later' });
  await held.locator('.cm-unsent.wait').waitFor();
  await page.evaluate(() => window.reconnect());
  await held.locator('.cm-unsent').waitFor({ state: 'detached' });
  await page.waitForFunction(() => [...document.querySelectorAll('.cm-msg')].some(m => m.textContent.includes('held for later') && !m.dataset.mid.startsWith('pending-')));
  assert.equal(await page.locator('.cm-offline').isHidden(), true, 'the offline note clears');

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('comms-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
