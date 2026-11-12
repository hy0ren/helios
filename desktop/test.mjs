#!/usr/bin/env node
/* Electron window against a real brain on a temp vault.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs */
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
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
const personPath = join(vault, 'Helios/People/Desktop Avery.md');
await mkdir(dirname(personPath), { recursive: true });
await writeFile(personPath, `---
id: desktop-avery
type: person
sensitivity: local
source: {kind: user, ref: fixture}
name: Desktop Avery
handles: []
groups: [Fixture friends]
circle: Friendship
cadence: 30
bring: [["Ask about the fixture", false]]
log: []
updates: []
created: "2026-10-01T09:00:00Z"
updated: "2026-10-01T09:00:00Z"
---
Private fixture notes.
`);
const port = await new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const origin = 'helios://app', socket = join(work, 'b.sock'); // short path: macOS caps socket paths at 104 bytes
let brain, app, replacement;
let foreignHits = 0;
const foreignServer = createHttpServer((_req, res) => { foreignHits++; res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Foreign fixture</title>'); });
await new Promise(ok => foreignServer.listen(0, '127.0.0.1', ok));
const foreignURL = `http://127.0.0.1:${foreignServer.address().port}/`;
const at = (u) => { const x = new URL(String(u)); return x.protocol + '//' + x.host; }; // helios: is non-special, so URL.origin is 'null'
const startBrain = () => {
  brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env: { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home, HELIOS_SOCKET: socket, HELIOS_TEST_AGENT_CLI: join(repo, 'app/tests/fixtures/fake-agent.mjs'), HELIOS_JOBS_DIR: join(work, 'jobs') }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((ok, bad) => { brain.stdout.on('data', d => /listening/.test(d) && ok()); brain.once('exit', c => bad(new Error('brain exited ' + c))); });
};
try {
  // Brain is down: the window shows the local "Starting Helios…" page.
  app = await _electron.launch({
    executablePath: createRequire(join(here, 'package.json'))('electron'),
    args: [join(here, 'main.mjs')],
    env: { ...process.env, HOME: home, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_SOCKET: socket, HELIOS_TEST_NO_EXTERNAL: '1', HELIOS_RETRY_MS: '500', ELECTRON_USER_DATA: join(work, 'ud') },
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
  // Location (weather) is granted to the main window's own top frame only.
  const geoState = (name) => navigator.permissions.query({ name }).then(s => s.state, () => 'denied');
  assert.equal(await page.evaluate(geoState, 'geolocation'), 'granted');

  // Native menu actions cross the preload bridge once and use the existing app controls.
  await page.waitForFunction(() => Helios.current.section && !Helios.booting);
  assert.deepEqual(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map(item => item.label)), ['Helios', 'File', 'Edit', 'View', 'Window']);
  assert.deepEqual(await app.evaluate(({ Menu }) => ['restart-brain', 'restart-helios'].map(id => Menu.getApplicationMenu().getMenuItemById(id).label)), ['Restart brain', 'Restart Helios']);
  assert.equal(await page.evaluate(async () => (await fetch('/api/restart', { method: 'POST', headers: { 'x-helios-control': 'restart' } })).status), 403, 'a renderer cannot forge the native restart marker');
  const chatCount = await page.evaluate(() => Helios.panel.tabs.list().length);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-chat').click());
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 1, chatCount);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+t' : 'Control+t');
  await page.waitForFunction(n => Helios.panel.tabs.list().length === n + 2, chatCount);
  assert.equal(await page.evaluate(() => Helios.panel.tabs.list().length), chatCount + 2, 'the native shortcut opens exactly one tab');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('go-trash').click());
  await page.waitForFunction(() => Helios.current.section === 'command' && Helios.current.page === 'trash');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('settings').click());
  await page.waitForFunction(() => Helios.current.page === 'settings');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('new-project').click());
  await page.locator('dialog[open]').waitFor();
  await page.locator('dialog[open] [data-cancel]').click();

  // Exercise the actual renderer -> custom protocol -> owner-only socket write path.
  await page.evaluate(() => Helios.navigate('pillars', 'social:Friendship'));
  await page.locator('.pp-dossier', { hasText: 'Desktop Avery' }).waitFor();
  await page.locator('.pp-dossier [data-pp="goal"]').click();
  await page.locator('dialog.dlg select[name="cad"]').selectOption('14');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/people/desktop-avery') && r.request().method() === 'PATCH');
  await page.locator('dialog.dlg button[type="submit"]').click();
  const response = await saved;
  assert.equal(response.status(), 200, `real Electron cadence save: ${await response.text()}`);
  assert.match(await readFile(personPath, 'utf8'), /cadence: 14/);
  await page.locator('.pp-dossier', { hasText: 'Every 2 weeks' }).waitFor();
  const brought = page.waitForResponse(r => r.url().endsWith('/api/people/desktop-avery') && r.request().method() === 'PATCH');
  await page.locator('.pp-dossier .check', { hasText: 'Ask about the fixture' }).click();
  assert.equal((await brought).status(), 200);
  assert.match(await readFile(personPath, 'utf8'), /Ask about the fixture[\s\S]*true/);
  console.log('desktop local writes ok');

  // Approvals on the socket: the renderer can't approve (even forging the marker); main approves only after its native dialog.
  const started = await page.evaluate(async () => (await fetch('/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'scout', task: 'check the hosts file' }) })).status);
  assert.equal(started, 201);
  const pending = async () => page.evaluate(async () => (await (await fetch('/api/approvals')).json()));
  let asks = [];
  for (let i = 0; i < 100 && !asks.length; i++) { asks = await pending(); if (!asks.length) await new Promise(r => setTimeout(r, 100)); }
  assert.equal(asks.length, 1);
  const forged = await page.evaluate(async id => (await fetch(`/api/approvals/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: JSON.stringify({ decision: 'approve' }) })).status, asks[0].id);
  assert.equal(forged, 403, 'the proxy strips x-helios-* from the renderer');
  await app.evaluate(() => { globalThis.__heliosApproveDialog = 1; });
  await page.evaluate(() => Helios.navigate('command', 'jobs'));
  await page.locator('[data-act="approve-live"]').waitFor();
  await page.evaluate(() => Helios.reviewSpokenApproval());
  assert.equal((await pending()).length, 1, 'spoken approval still needs the native confirmation');
  assert.deepEqual(await page.evaluate(id => window.heliosDesktop.approve(id, 'approve'), asks[0].id), { ok: false, cancelled: true });
  assert.equal((await pending()).length, 1, 'Cancel in the dialog approves nothing');
  await app.evaluate(() => { globalThis.__heliosApproveDialog = 0; });
  assert.deepEqual(await page.evaluate(id => window.heliosDesktop.approve(id, 'approve'), asks[0].id), { ok: true });
  for (let i = 0; i < 100 && !(await page.evaluate(async () => (await (await fetch('/api/jobs')).json()).some(j => j.st === 'done'))); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(await page.evaluate(async () => (await (await fetch('/api/jobs')).json()).some(j => j.st === 'done')), 'the approved job finishes');
  // Synthetic empty recordings exercise the real renderer and owner socket without accessing a microphone or speech service.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    window.AudioContext = class {
      async resume() {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createAnalyser() { return { fftSize: 512, getFloatTimeDomainData() {} }; }
    };
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      mimeType = 'audio/webm';
      state = 'inactive';
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.onstop?.(); }
    };
  });
  for (const inline of [false, true]) {
    await page.evaluate(context => context
      ? Helios.panel.ask('', { title: 'Calendar', context: 'Fixture context', section: 'calendar' })
      : Helios.panel.tabs.open('Raw voice fixture'), inline);
    const received = page.waitForResponse(r => r.url().includes('/api/voice/turn?'));
    await page.evaluate(async () => { await Helios.voice.start(); Helios.voice.finish(); });
    const response = await received;
    assert.match(response.request().headers()['content-type'], inline ? /^multipart\/form-data;.*boundary=/ : /^audio\/webm$/);
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => Helios.voice.state === 'standing-by');
  }
  // Add phone: the renderer can't mint a pairing link; main does after its native dialog (no tailnet here, so it says so).
  assert.equal(await page.evaluate(async () => (await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approver': 'desktop' }, body: '{}' })).status), 403);
  await app.evaluate(() => { globalThis.__heliosPairDialog = 1; });
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.pair()), { ok: false, cancelled: true });
  await app.evaluate(() => { globalThis.__heliosPairDialog = 0; });
  assert.deepEqual(await page.evaluate(() => window.heliosDesktop.pair()), { ok: false, error: 'Phone access needs Tailscale set up first' });
  console.log('desktop approvals ok');

  // A renderer-chosen Origin is not provenance. Browser-started requests have no initiating frame.
  assert.equal(await app.evaluate(() => process.versions.electron), '45.0.0');
  for (const claimed of [undefined, 'null', 'file://', 'https://foreign.invalid', origin]) {
    const status = await app.evaluate(async ({ net }, claimed) => {
      const headers = { 'content-type': 'application/json' };
      if (claimed !== undefined) headers.origin = claimed;
      try {
        const r = await net.fetch('helios://app/api/people/desktop-avery', {
          method: 'PATCH', headers, body: JSON.stringify({ cadence: 60 }),
        });
        return r.status;
      } catch (e) {
        if (String(e).includes('ERR_BLOCKED_BY_CLIENT')) return 'blocked';
        throw e;
      }
    }, claimed);
    assert.equal(status, 'blocked', `unbound request with claimed Origin ${claimed}`);
  }

  // Opaque sandboxed children have no app authority, even when about:blank inherits a request factory.
  const attached = page.waitForEvent('frameattached');
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'write-probe'; frame.sandbox = 'allow-scripts'; document.body.append(frame); });
  const child = await attached;
  assert.equal(await child.evaluate(() => window === window.top), false);
  assert.notEqual(await child.evaluate(geoState, 'geolocation'), 'granted', 'subframes never get location');
  assert.equal(await child.evaluate(async () => {
    try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json', origin: 'helios://app' }, body: '{"cadence":60}' })).status; }
    catch { return 'blocked'; }
  }), 'blocked');
  await page.locator('#write-probe').evaluate(el => el.remove());

  // The real source reader uses allow-same-origin without scripts. Its presence cannot block app writes.
  const readerAttached = page.waitForEvent('frameattached');
  await page.evaluate(() => { const frame = document.createElement('iframe'); frame.id = 'reader-probe'; frame.sandbox = 'allow-same-origin'; frame.src = '/api/people'; document.body.append(frame); });
  const reader = await readerAttached;
  await reader.waitForURL('helios://app/api/people');
  assert.equal(await page.evaluate(async () => (await fetch('/api/people/desktop-avery', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":14}',
  })).status), 200, 'parent remains writable while source reader exists');
  assert.equal(await reader.evaluate(async () => {
    try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{"cadence":60}' })).status; }
    catch { return 'blocked'; }
  }), 'blocked', 'read-only sandboxed source frame cannot write');
  await page.locator('#reader-probe').evaluate((el, url) => { el.src = url; }, foreignURL);
  await page.waitForTimeout(300);
  assert.notEqual(reader.url(), foreignURL, 'foreign child navigation is blocked');
  assert.equal(foreignHits, 0, 'foreign child navigation never reaches the foreign server');
  await page.locator('#reader-probe').evaluate(el => el.remove());

  // Untrusted top-level documents (opaque data, file, and foreign HTTP) also cannot write.
  const foreignFile = join(work, 'foreign.html');
  await writeFile(foreignFile, '<!doctype html><title>Foreign fixture</title>');
  for (const url of ['data:text/html,<title>Opaque fixture</title>', pathToFileURL(foreignFile).href, foreignURL]) {
    const result = await app.evaluate(async ({ BrowserWindow }, url) => {
      const probe = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      try {
        await probe.loadURL(url);
        return await probe.webContents.executeJavaScript(`(async () => {
          const geo = await new Promise(ok => navigator.geolocation.getCurrentPosition(() => ok('granted'), e => ok(e.code === 1 ? 'denied' : 'error ' + e.code), { timeout: 5000 }));
          if (geo !== 'denied') return 'geolocation ' + geo;
          try { return (await fetch('helios://app/api/people/desktop-avery', { method: 'PATCH', headers: { 'content-type': 'application/json', origin: 'helios://app' }, body: '{"cadence":60}' })).status; }
          catch { return 'blocked'; }
        })()`);
      } finally { probe.destroy(); }
    }, url);
    assert.equal(result, 'blocked', `foreign document ${url}`);
  }
  assert.match(await readFile(personPath, 'utf8'), /cadence: 14/, 'rejected writes leave the vault unchanged');

  // Local editing never mints a privileged approval, even with forged reserved headers.
  for (const url of ['/api/mail/mail-' + 'a'.repeat(64) + '/send', '/api/proposals/fixture/approve']) {
    assert.equal(await page.evaluate(async url => (await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-helios-approval': 'forged', 'x-helios-session': 'forged' }, body: '{}',
    })).status, url), 403);
  }
  console.log('desktop write provenance security ok (Electron 45.0.0)');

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
  // The native menu restarts a real brain and reloads the same page after reconnection.
  const beforeRestart = await page.evaluate(async () => (await (await fetch('/api/health')).json()).brainStartedAt);
  const previousURL = page.url();
  await page.evaluate(() => { window.__beforeNativeRestart = true; });
  await app.evaluate(async ({ Menu, dialog }) => {
    dialog.showErrorBox = (title, message) => { globalThis.__restartError = { title, message }; };
    const item = Menu.getApplicationMenu().getMenuItemById('restart-brain');
    await item.click(item);
  });
  await page.waitForFunction(() => !window.__beforeNativeRestart, undefined, { timeout: 60000 }).catch(async error => {
    console.error('Native restart state:', await app.evaluate(({ Menu, BrowserWindow }) => ({ error: globalThis.__restartError, label: Menu.getApplicationMenu().getMenuItemById('restart-brain').label, windows: BrowserWindow.getAllWindows().map(w => ({ id: w.id, url: w.webContents.getURL(), destroyed: w.isDestroyed() })) })));
    throw error;
  });
  await page.waitForFunction(() => window.Helios?.current?.section && !Helios.booting);
  assert.equal(page.url(), previousURL);
  assert.notEqual(await page.evaluate(async () => (await (await fetch('/api/health')).json()).brainStartedAt), beforeRestart);
  replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim());
  assert(Number.isInteger(replacement) && replacement > 1 && replacement !== brain.pid);
  assert.equal(brain.exitCode, 0);
  console.log('desktop ok, including native brain restart and reconnection');
} finally {
  await app?.close().catch(() => {});
  if (brain && brain.exitCode === null) await new Promise(ok => { brain.once('exit', ok); brain.kill('SIGTERM'); });
  if (!replacement && brain?.exitCode === 0) {
    try { replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim()); } catch {}
  }
  if (Number.isInteger(replacement) && replacement > 1 && replacement !== brain?.pid) {
    try { process.kill(replacement, 'SIGTERM'); } catch {}
    for (let i = 0; i < 100; i++) {
      try { process.kill(replacement, 0); } catch { break; }
      await new Promise(ok => setTimeout(ok, 50));
    }
  }
  await new Promise(ok => foreignServer.close(ok));
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
