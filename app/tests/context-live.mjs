#!/usr/bin/env node
/* The Context panel against the Brain's own context routes, on a temp vault. Only the claude CLI is faked. SHOTS=<dir> saves pictures. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { createBackendFactory } from '../../brain/src/harness/backends/index.ts';
import { createContext } from '../../brain/src/harness/backends/context.ts';
import { createTools } from '../../brain/src/harness/tools/index.ts';
import { addPasskey, launchChrome, loadChromium } from './lib.mjs';

const dir = await realpath(await mkdtemp(join(tmpdir(), 'helios-context-live-')));
let browser, server, harness;
try {
  const appDir = join(dir, 'app'), dataDir = join(dir, 'data'), folder = join(dir, 'project');
  assert.equal(spawnSync('python3', ['app/assemble.py', '--out', join(appDir, 'index.html')], { encoding: 'utf8' }).status, 0);
  const vault = new Vault(join(dir, 'vault'));
  await vault.ensureLayout(); await mkdir(dataDir); await mkdir(folder);
  await writeFile(join(folder, 'AGENTS.md'), 'Keep changes small. '.repeat(200));
  const index = new Index(':memory:'), log = new EventLog(vault), prompts = [];
  const claude = async function* ({ prompt }) {
    prompts.push(prompt);
    yield { kind: 'text', text: prompt.startsWith('You write the summary') ? 'Daniel wants a dry run flag.' : JSON.stringify({ final: 'Understood.' }) };
    yield { kind: 'done', usage: { input: Math.round(prompt.length / 3), window: 1_000_000 } };
  };
  const backendFactory = createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: createTools({ vault, index }), internet: async () => true, claude, context: createContext({ vault }) });
  harness = await createHarness({ vault, index, log, dataDir, homeDir: dir, backendFactory });
  server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir, harness, probe: async () => true });
  const { id } = await harness.create({ cwd: folder, backend: 'Claude', mode: 'plan' });

  browser = await launchChrome(await loadChromium());
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })).newPage(), errors = [];
  page.setDefaultTimeout(10000); page.on('pageerror', e => errors.push(e.message));
  await addPasskey(await page.context().newCDPSession(page));
  await page.goto(server.url.replace('127.0.0.1', 'localhost') + '#/chats/start');
  await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  const win = page.locator('.ws-win.focus'), chip = win.locator('[data-wp="context"]'), panel = page.getByRole('dialog', { name: 'Context', exact: true });
  await win.waitFor(); await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'tab'), id);
  const percent = async () => Number(/(\d+)%/.exec(await chip.textContent())[1]), shot = name => process.env.SHOTS && page.screenshot({ path: join(process.env.SHOTS, name) });
  const send = async text => { await win.getByRole('textbox', { name: 'Message', exact: true }).fill(text); await win.getByRole('button', { name: 'Send', exact: true }).click(); };

  await chip.waitFor();
  await chip.click(); await panel.getByText('Estimated until the next reply', { exact: true }).waitFor();
  await panel.getByText(/ \/ 200K$/).waitFor();
  await panel.getByRole('button', { name: 'Memory files 1', exact: true }).click(); await panel.getByText('AGENTS.md', { exact: true }).waitFor();
  assert.equal(await panel.locator('[data-compact]').getAttribute('aria-disabled'), 'true');
  await panel.getByText('There is no conversation to compact yet.', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  await send('Add a dry run flag. ' + 'Detail. '.repeat(5000));
  await win.getByText('Understood.', { exact: true }).waitFor();
  await chip.click(); await panel.locator('[data-estimated]').waitFor({ state: 'hidden' }); await shot('context-live.png');
  await panel.getByText(/ \/ 1M$/).waitFor();
  const full = await percent();

  /* a limit the Brain offers now that it knows Claude's window, kept on the session */
  await panel.getByRole('combobox', { name: 'Auto-compact at' }).click(); await page.getByRole('option', { name: '400K', exact: true }).click();
  await panel.getByText(/ \/ 400K$/).waitFor(); assert.equal(harness.get(id).autoCompact, 400_000);
  assert.ok(await percent() > full, 'the same context is a larger share of a lower manual limit');

  await panel.getByRole('button', { name: 'Compact session', exact: true }).click();
  const divider = win.getByRole('button', { name: /^Earlier messages summarized,/ }); await divider.waitFor();
  await panel.getByText('Nothing has been said since the last compaction.', { exact: true }).waitFor(); await page.keyboard.press('Escape');
  await divider.click(); const summary = win.getByText('Daniel wants a dry run flag.', { exact: true }); await summary.waitFor();
  await page.waitForFunction(() => { const log = document.querySelector('.ws-win.focus .ws-log').getBoundingClientRect(), text = document.querySelector('.ws-compacted .md').getBoundingClientRect(); return text.height > 0 && text.bottom <= log.bottom + 1; });
  await shot('context-live-divider.png');
  await send('Go on'); await win.getByText('Understood.', { exact: true }).nth(1).waitFor();
  assert.ok(prompts.at(-1).includes('Daniel wants a dry run flag.') && !prompts.at(-1).includes('Detail. Detail.'), 'the model gets the summary, not the old messages');
  await page.reload(); await page.waitForFunction(() => document.querySelector('.signin-go,.ws-win'));
  if (await page.locator('.signin-go').count()) await page.locator('.signin-go').click();
  await divider.waitFor();
  assert.deepEqual(errors, []);
  console.log('context-live: PASS');
} finally {
  await browser?.close(); await server?.close(); await harness?.close(); await rm(dir, { recursive: true, force: true });
}
