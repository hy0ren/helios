#!/usr/bin/env node
/* Electron window against a real brain on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url)), repo = resolve(here, '..'), require = createRequire(import.meta.url);
let _electron;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ _electron } = await import(pathToFileURL(c).href)); if (_electron) break; } catch {}
}
assert(_electron, 'Playwright _electron required');

const built = spawnSync('python3', [join(repo, 'app/assemble.py'), '--out', join(repo, 'app/dist/index.html')], { encoding: 'utf8' });
assert.equal(built.status, 0, built.stderr);
const work = await mkdtemp(join(tmpdir(), 'helios-desktop-'));
const vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const origin = 'helios://app', socket = join(work, 'b.sock'); // short path: macOS caps socket paths at 104 bytes
let brain, app;
const at = (u) => { const x = new URL(String(u)); return x.protocol + '//' + x.host; }; // helios: is non-special, so URL.origin is 'null'
const startBrain = () => {
  brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env: { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_SOCKET: socket }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, bad) => { brain.stdout.on('data', d => /listening/.test(d) && ok()); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
};
try {
  // Brain is down: the window shows the local "Starting Helios…" page.
  app = await _electron.launch({
    executablePath: createRequire(join(here, 'package.json'))('electron'),
    args: [join(here, 'main.mjs')],
    env: { ...process.env, HELIOS_SOCKET: socket, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_RETRY_MS: '500', ELECTRON_USER_DATA: join(work, 'ud') },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.getByText('Starting Helios').waitFor();
  assert(!page.url().startsWith(origin), 'must not be on the brain yet');

  // Brain comes up: the window moves to it.
  await startBrain();
  await page.waitForURL(u => at(u) === origin);
  // The socket vouches for Daniel's macOS user: no passkey screen, and data loads.
  await page.locator('#app').waitFor();
  assert.equal(await page.locator('.signin').count(), 0, 'desktop app must not ask for a passkey');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people')).status), 200);
  assert.equal(at(page.url()), origin);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  assert.equal(await page.evaluate(() => typeof process), 'undefined');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);

  // Same-origin reload (11-source.js does this on 401) must still work.
  await page.evaluate(() => { window.__marker = 1; });
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => location.reload())]);
  assert.equal(await page.evaluate(() => window.__marker), undefined, 'reload must clear the marker');
  assert.equal(at(page.url()), origin);

  // location.href to a foreign origin is blocked; window.open(http/https) is handed to the (stubbed) default browser.
  await page.evaluate(() => { window.location.href = 'https://example.com/nav'; });
  await page.waitForTimeout(500);
  assert.equal(at(page.url()), origin, 'location.href to example.com must leave the window on the brain origin');
  await page.evaluate(() => window.open('https://example.com/open'));
  await page.evaluate(() => window.open('file:///etc/hosts'));
  await page.waitForTimeout(500);
  assert.equal(at(page.url()), origin);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  const opened = await app.evaluate(() => globalThis.__heliosExternal);
  assert(opened.includes('https://example.com/open'), 'window.open http(s) goes to the default browser: ' + opened);
  assert(!opened.some(u => u.startsWith('file:')), 'file: never opened');

  // Security prefs + native traffic lights.
  const prefs = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences());
  assert.equal(prefs.contextIsolation, true); assert.equal(prefs.nodeIntegration, false); assert.equal(prefs.sandbox, true);
  const [w, h] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
  assert.deepEqual([w, h], [1440, 900]);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.lights')).visibility), 'hidden');
  console.log('desktop ok');
} finally {
  await app?.close().catch(() => {});
  if (brain && brain.exitCode === null) await new Promise(ok => { brain.once('exit', ok); brain.kill('SIGTERM'); });
  await rm(work, { recursive: true, force: true });
}
