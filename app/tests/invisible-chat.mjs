#!/usr/bin/env node
/* Invisible chats in the app: answered by a real brain and chat service, written nowhere, gone when closed. */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { Caps } from '../../brain/src/caps.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { createChatService } from '../../brain/src/chat.ts';
import { startServer } from '../../brain/src/server.ts';
import { loadChromium, launchChrome, addPasskey } from './lib.mjs';

const chromium = await loadChromium();
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', 'app/dist/index.html']).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-invisible-chat-'));
const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault), prompts = [], locals = [];
let hold = null, stopped = false;
const chat = createChatService({ dataDir: work, vault, index, caps: new Caps(work), models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true,
  notes: async (q, o) => /BLUEJAY/.test(q) ? o.local ? { passages: [{ lib: 'Vault', t: 'Private note', ref: 'Pillars/Financial/p.md', s: 'private words', sensitivity: 'local' }], private: 0 } : { passages: [], private: 1 } : { passages: [], private: 0 },
  local: async function* (_url, messages) { locals.push(JSON.stringify(messages)); yield { kind: 'text', text: 'Local reply ' + locals.length }; yield { kind: 'done' }; },
  claude: async function* (o) {
    prompts.push(o.prompt);
    yield { kind: 'text', text: 'Reply ' + prompts.length };
    if (hold) { await new Promise(ok => { o.signal.addEventListener('abort', ok, { once: true }); }); stopped = true; return; }
    yield { kind: 'done', sessionId: 's' };
  } });
const server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, index, log, chat, policy: createPolicy(log), appDir: new URL('../dist', import.meta.url).pathname, version: 'test' });
const onDisk = async () => { const out = []; for (const f of await readdir(work, { recursive: true, withFileTypes: true })) if (f.isFile()) out.push(await readFile(join(f.parentPath, f.name), 'latin1')); return out.join('\n'); };
let browser;
try {
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(10000); page.on('pageerror', e => errors.push(e.message));
  await addPasskey(await context.newCDPSession(page));
  await page.goto(server.url); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });

  // From anywhere, the command opens one, even when Chats is slow to load; the Chats list has it too.
  await page.waitForFunction(() => !Helios.booting);
  let slowed = 0;
  await page.route('**/assets/chats-*.js', async route => { slowed++; await new Promise(ok => setTimeout(ok, 4000)); await route.continue(); });
  assert.equal(await page.evaluate(() => Helios.commands.runMenu('new-invisible-chat')), true);
  const win = page.locator('.ws-win.focus'), pane = win.locator('.ws-invisible');
  await pane.getByRole('heading', { name: 'Invisible chat' }).waitFor();
  assert.equal(slowed, 1); await page.unroute('**/assets/chats-*.js');
  assert.equal(await page.locator('#tree [data-add="ws-invisible"]').count(), 1);
  const box = pane.locator('textarea'), send = async text => { await box.fill(text); await box.press('Enter'); };
  await send('ZEBRA first question'); await pane.getByText('Reply 1', { exact: true }).waitFor();
  await pane.locator('.composer:not(.thinking)').waitFor();
  await send('ZEBRA second question'); await pane.getByText('Reply 2', { exact: true }).waitFor();
  assert.match(prompts[1], /ZEBRA first question[\s\S]*Reply 1[\s\S]*ZEBRA second question/, 'the model sees the conversation so far');
  if (process.env.HELIOS_SHOTS) await page.screenshot({ path: join(process.env.HELIOS_SHOTS, 'invisible-chat.png') });

  // Nothing on disk, in the index, in the browser's storage or in the address.
  await pane.locator('.composer:not(.thinking)').waitFor();
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  assert.doesNotMatch(await onDisk(), /ZEBRA/);
  assert.equal((await vault.list('Chats', () => {})).length, 0);
  assert.equal(index.list('chats').length, 0);
  const history=await page.evaluate(()=>Helios.call('POST','/api/activity',{q:'ZEBRA'}));
  assert.equal(history.total,0,'invisible chats leave no Time Machine activity');
  assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>Helios.call('GET','/api/decisions'))),/ZEBRA/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href])), /ZEBRA|"invisible/);

  // Stop ends the reply at the brain; closing the window during a reply does too.
  await pane.locator('.composer:not(.thinking)').waitFor();
  hold = true; await send('ZEBRA stop me'); await pane.getByText('Reply 3', { exact: true }).waitFor();
  await pane.getByRole('button', { name: 'Stop reply' }).click(); await pane.getByText('Reply stopped').waitFor();
  for (let i = 0; i < 100 && !stopped; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(stopped, true); stopped = false;
  await send('ZEBRA close me'); await pane.getByText('Reply 4', { exact: true }).waitFor();
  await page.evaluate(() => Helios.workspace.closeActiveTab());
  await page.locator('.ws-invisible').waitFor({ state: 'detached' });
  for (let i = 0; i < 100 && !stopped; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(stopped, true, 'closing the window stops its reply');
  assert.equal(await page.evaluate(() => Helios.workspace.canReopenTab()), false, 'a closed invisible chat can’t be reopened');
  hold = null;

  // Ask locally adds a turn; the window remembers its answer and stays on local models from then on.
  await page.evaluate(() => Helios.commands.runMenu('new-invisible-chat')); await pane.waitFor();
  const cloudTurns = prompts.length;
  await send('ZEBRA BLUEJAY'); await pane.getByText('1 private note also matched.').waitFor();
  await pane.getByRole('button', { name: 'Ask locally' }).click(); await pane.getByText('Local reply 1', { exact: true }).waitFor();
  assert.equal(await pane.locator('.entry.me').count(), 2, 'the first answer stays');
  await pane.locator('.composer:not(.thinking)').waitFor();
  await send('ZEBRA follow up'); await pane.getByText('Local reply 2', { exact: true }).waitFor();
  assert.match(locals[1], /Local reply 1[\s\S]*ZEBRA follow up/, 'the local answer is part of the conversation');
  assert.equal(prompts.length, cloudTurns + 1, 'nothing after the private answer goes to the cloud');
  await page.evaluate(() => Helios.workspace.closeActiveTab()); await page.locator('.ws-invisible').waitFor({ state: 'detached' });

  // A reload doesn't bring one back, and an ordinary chat is still saved.
  await page.locator('#tree [data-add="ws-invisible"]').click(); await page.locator('.ws-invisible').waitFor();
  await page.reload(); await page.waitForFunction(() => window.Helios?.live && Helios.workspace);
  await page.evaluate(() => Helios.navigate('chats', 'start')); await page.locator('.ws-win').first().waitFor();
  assert.equal(await page.locator('.ws-invisible').count(), 0);
  const plain = page.locator('.ws-win.focus textarea').first(); await plain.fill('Ordinary question'); await plain.press('Enter');
  await page.waitForFunction(() => Helios.data.list('chats').length === 1);
  assert.doesNotMatch(await onDisk(), /ZEBRA/);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => Helios.commands.runMenu('new-invisible-chat')); await page.locator('.ws-invisible').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone');
  if (process.env.HELIOS_SHOTS) await page.screenshot({ path: join(process.env.HELIOS_SHOTS, 'invisible-chat-phone.png') });
  assert.deepEqual(errors, []);
  console.log('invisible-chat: PASS');
} finally { await browser?.close(); await server.close(); await chat.close(); await rm(work, { recursive: true, force: true }); }
