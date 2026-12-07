#!/usr/bin/env node
/* Plugins (tool hub) in live mode: the brain reads fixture coding-tool configs from a temp HOME, imports them into the hub,
   and Sync all writes the tools only after the diff is approved with a passkey (virtual authenticator). Never the real HOME.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/plugins-live.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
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

const work = await mkdtemp(join(tmpdir(), 'helios-plugins-live-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(join(vault, 'Helios'), { recursive: true }); await mkdir(home);
for (const t of ['claude', 'codex', 'cursor', 'antigravity', 'opencode']) await cp(join(repo, 'brain/test/fixtures/hub', t), home, { recursive: true });
const plug = join(home, '.claude/plugins/cache/market/tiny/1.0');   // an enabled Claude plugin with one skill
await mkdir(join(plug, 'skills/lazy'), { recursive: true }); await writeFile(join(plug, 'skills/lazy/SKILL.md'), '# Lazy\n');
await writeFile(join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'tiny@market': [{ scope: 'user', installPath: plug }] } }));
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: join(home, 'Library/Application Support/Helios/brain.sock'), HELIOS_VAULT: vault,
  HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_JOBS_DIR: join(work, 'jobs') };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
const cursor = async () => JSON.parse(await readFile(join(home, '.cursor/mcp.json'), 'utf8')).mcpServers;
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
  await page.waitForFunction(() => Helios.current.section && Helios.data.status('tools').status === 'ready');
  const main = page.locator('#main-scroll');
  await page.evaluate(() => Helios.navigate('plugins', 'overview'));
  assert.equal(await main.locator('.page-sample').count(), 0, 'Plugins is live');

  // Import: what the tools agree on joins the hub; github (different args in Claude and Codex) stays put.
  await main.getByRole('button', { name: 'Import from tools' }).click();
  await page.locator('.toast', { hasText: /Added \d+ items to the hub\. github differ/ }).waitFor();
  await main.locator('tr[data-hub="mcp:linear"]').waitFor();
  // Everything shows: github (only in some tools) and the plugin's skill are listed as not in the hub, never synced.
  await main.locator('tr[data-hub="mcp:github"] .th-c.off').first().waitFor();
  await main.locator('tr[data-hub="skill:lazy"]').click();
  await main.locator('#th-drawer').getByText('Only in Claude Code, not in the hub').waitFor();
  await page.evaluate(() => Helios.navigate('plugins', 'skills'));
  // Skills are rows with a plate now; a plugin's skill says which plugin it came from in its description.
  const lazy = main.locator('.lrow', { hasText: 'lazy' });
  await lazy.getByText(/from the .+ plugin/).waitFor();
  assert.equal(await lazy.getByRole('button', { name: 'Add to the hub' }).count(), 1);
  await page.evaluate(() => Helios.navigate('plugins', 'overview'));
  assert.equal((await cursor()).linear, undefined, 'import writes no tool');

  // Sync all: the diff first, then a passkey approval, then the tools change.
  await main.getByRole('button', { name: 'Sync all' }).click();
  const dlg = page.getByRole('dialog', { name: 'Sync all' });
  await dlg.getByText('cursor: add linear').waitFor();
  await dlg.getByRole('button', { name: 'Approve and sync' }).click();
  await page.locator('.toast', { hasText: /Approved\. Syncing/ }).waitFor();
  for (let i = 0; i < 100 && !(await cursor()).linear; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual((await cursor()).linear, { url: 'https://mcp.linear.app/sse' });
  assert.equal((await cursor()).github, undefined, 'items outside the hub are never pushed');
  await main.locator('tr[data-hub="mcp:linear"] .th-c.ok').nth(4).waitFor();
  await page.waitForFunction(() => Helios.data.list('tools').every(t => t.outside || t.st.every(s => s === 'ok')));

  assert.equal((await page.locator('#helios-errors').textContent()).trim(), '');
  assert.deepEqual(errors, []);
  console.log('plugins-live: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => { if (brain.exitCode !== null) return ok(); brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
