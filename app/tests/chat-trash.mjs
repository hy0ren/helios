#!/usr/bin/env node
/* Quick chat deletion and selected Trash actions against a disposable vault. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { moveToTrash, listTrash } from '../../brain/src/trash.ts';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', 'app/dist/index.html']).status, 0);
const work = await mkdtemp(join(tmpdir(), 'helios-chat-trash-'));
const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
const ids = ['1', '2', '3'].map(n => `chat-${n.repeat(8)}-${n.repeat(4)}-4${n.repeat(3)}-8${n.repeat(3)}-${n.repeat(12)}`);
for (let i = 0; i < ids.length; i++) await vault.write(`Chats/${i}.md`, {
  id: ids[i], type: 'chat', title: `Chat ${i + 1}`, sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' },
  created: '2026-11-09T10:00:00Z', updated: `2026-11-09T10:0${i}:00Z`,
}, `### Daniel · 2026-11-09T10:00:00Z\n\nFixture ${i + 1}\n`);
await vault.write('Knowledge/keep.md', { id: 'keep-note', type: 'note', title: 'Keep this note', sensitivity: 'cloud', source: { kind: 'user', ref: 'fixture' } }, 'Keep me');
await moveToTrash(vault, 'Knowledge/keep.md', 'Keep this note');
const index = new Index(':memory:'), log = new EventLog(vault); await index.rebuild(vault, log);
const server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: new URL('../dist', import.meta.url).pathname, probe: async () => true });
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const page = await context.newPage(), errors = [], purged = [];
  page.setDefaultTimeout(10000); page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.method() === 'DELETE' && /\/api\/trash\//.test(r.url())) purged.push(r.url().split('/').at(-1)); });
  const cdp = await context.newCDPSession(page); await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(server.url); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.data.list('chats').length === 3);
  await page.evaluate(id => Helios.navigate('chats', id), ids[0]);
  await page.locator(`#tree [data-chat-trash="${ids[1]}"]`).click();
  await page.waitForFunction(id => !Helios.data.list('chats').some(c => c.id === id), ids[1]);
  assert.equal(await page.evaluate(() => Helios.current.page), ids[0], 'deleting another sidebar chat keeps the current chat open');
  assert.equal(await page.locator('dialog[open]').count(), 0, 'moving a chat to Trash takes one click');
  await page.locator('.ws-win.focus [data-ws="menu"]').click(); await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await page.waitForFunction(() => Helios.data.list('chats').length === 1);
  await page.locator(`#tree [data-chat-trash="${ids[2]}"]`).click();
  await page.waitForFunction(() => Helios.current.page === 'start');
  await page.evaluate(() => Helios.navigate('command', 'trash'));
  await page.locator('[data-tr-select]').first().waitFor();
  assert.equal(await page.locator('[data-tr-select]').count(), 4);
  const entries = await listTrash(vault), chats = entries.filter(x => x.from.startsWith('Chats/'));
  await page.locator(`[data-tr-select="${chats[0].id}"]`).check();
  await page.locator(`[data-tr-select="${chats[1].id}"]`).check();
  assert.equal(await page.locator('#trash-all').evaluate(n => n.indeterminate), true);
  // A background collection refresh must not clear the selection.
  await page.evaluate(() => Helios.rerender());
  await page.waitForFunction(() => document.querySelectorAll('[data-tr-select]:checked').length === 2);
  await page.locator('[data-tr="purge-selected"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
  assert.deepEqual(purged, [], 'cancel never deletes selected items');
  // A partial failure leaves the failed entry selected and reports it.
  await page.route(`**/api/trash/${chats[1].id}`, r => r.request().method() === 'DELETE' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Injected delete failure"}' }) : r.continue());
  await page.locator('[data-tr="purge-selected"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Delete for good', exact: true }).click();
  await page.locator('#trash-error').filter({ hasText: 'Injected delete failure' }).waitFor();
  assert.equal(await page.locator('[data-tr-select]').count(), 3);
  assert.equal(await page.locator(`[data-tr-select="${chats[1].id}"]`).isChecked(), true);
  assert.ok((await listTrash(vault)).some(x => x.name === 'Keep this note'), 'unselected notes stay in Trash');
  assert.ok((await listTrash(vault)).some(x => x.id === chats[2].id), 'unselected chats stay in Trash');
  await page.unroute(`**/api/trash/${chats[1].id}`);
  await page.locator('[data-tr="purge-selected"]').click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Delete for good', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-tr-select]').length === 2);
  await page.locator('#trash-all').check();
  assert.equal(await page.locator('[data-tr-select]:checked').count(), 2);
  await page.locator('#trash-all').uncheck();
  assert.equal(await page.locator('[data-tr-select]:checked').count(), 0);
  await page.locator(`[data-tr-select="${chats[2].id}"]`).check();
  await page.locator('[data-tr="restore-selected"]').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-tr-select]').length === 1);
  await page.waitForFunction(() => Helios.data.list('chats').length === 1);
  assert.deepEqual((await listTrash(vault)).map(x => x.name), ['Keep this note']);
  assert.deepEqual(errors, []); console.log('chat-trash: PASS');
} finally { await browser?.close(); await server.close(); await rm(work, { recursive: true, force: true }); }
