#!/usr/bin/env node
// The ui-sdk browser build (npm @ui-sdk/web) loads from the brain under its CSP, every module is there, and a component upgrades in Helios colours.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';

const require = createRequire(import.meta.url);
let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(name => {
  try { return require.resolve(name); } catch { return null; }
}), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(resolve(candidate)).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');

const dir = await mkdtemp(join(tmpdir(), 'helios-ui-sdk-'));
const appDir = join(dir, 'app');
let browser, server;
try {
  execFileSync('python3', [fileURLToPath(new URL('../assemble.py', import.meta.url)), '--out', join(appDir, 'index.html')]);
  const vault = new Vault(join(dir, 'home', 'Helios'));
  await vault.ensureLayout();
  const index = new Index(':memory:'), log = new EventLog(vault);
  await index.rebuild(vault, log);
  server = await startServer({ config: { vault: join(dir, 'home'), root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] },
    vault, index, log, policy: createPolicy(log), appDir, probe: async () => true });

  browser = await chromium.launch({ executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route(/^https:\/\/fonts\./, route => route.abort());
  const problems = [];
  // Signed out, the app's own API calls fail; those show as 'Failed to load resource', and ui-sdk's own files are checked by status below.
  page.on('console', m => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && problems.push(m.text()));
  page.on('pageerror', e => problems.push(e.message));
  page.on('response', r => r.url().includes('/ui-sdk/') && r.status() !== 200 && problems.push(`${r.status()} ${r.url()}`));
  await page.goto(server.url);
  await page.locator('.signin').waitFor();

  const entries = (await readdir(join(appDir, 'ui-sdk', 'web'))).filter(f => f.endsWith('.js'));
  assert.ok(entries.length > 50, 'the whole web build is copied beside the app');
  const failed = await page.evaluate(async files => (await Promise.all(files.map(f => import(`/ui-sdk/web/${f}`).then(() => null, e => `${f}: ${e.message}`)))).filter(Boolean), entries);
  assert.deepEqual(failed, [], 'every entry and its chunks load from the brain');

  await page.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'ui-sdk-fixture';
    box.style = 'position:fixed;top:60px;left:60px;z-index:9999;padding:12px;background:var(--display)';
    box.innerHTML = '<label data-slot="label">Quiet hours <ui-switch><ui-switch-thumb></ui-switch-thumb></ui-switch></label>';
    document.body.append(box);
  });
  const toggle = page.getByRole('switch', { name: 'Quiet hours' });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  await toggle.focus();
  await page.keyboard.press('Space');
  assert.equal(await toggle.getAttribute('aria-checked'), 'true', 'Space turns the switch on');
  /* the switch eases into its checked colour and slides its thumb across, so read them once they settle */
  const arc = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--arc)';
    document.body.append(probe);
    return getComputedStyle(probe).color;
  });
  await page.waitForFunction(arc => getComputedStyle(document.querySelector('ui-switch')).backgroundColor === arc, arc, { timeout: 2000 })
    .catch(() => assert.fail('a checked switch is drawn in arc'));
  await page.waitForFunction(() => {
    const s = document.querySelector('ui-switch').getBoundingClientRect(), t = document.querySelector('ui-switch-thumb').getBoundingClientRect();
    return s.right - t.right < 5;
  }, null, { timeout: 2000 }).catch(() => assert.fail('the thumb slides to the checked end'));
  assert.deepEqual(problems, []);
  console.log('PASS ui-sdk');
} finally {
  await browser?.close(); await server?.close();
  await rm(dir, { recursive: true, force: true });
}
