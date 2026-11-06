#!/usr/bin/env node
/* Voice on a real brain with a temp vault and the real capture and playback APIs.
   Chrome's fake audio device stands in for the mic, so no real microphone is touched.
   Speech-to-text points at a closed port and text-to-speech at a fake local server, on any machine.
   Run: PATH=/opt/homebrew/opt/node@24/bin:$PATH node app/tests/voice-live.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), require = createRequire(import.meta.url);
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');

const freePort = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
function tone() {
  const n = 12000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i / 12)), 44 + i * 2);
  return b;
}

const spoken = [];
const tts = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => { spoken.push(JSON.parse(body).text); res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(tone()); });
});
await new Promise(ok => tts.listen(0, '127.0.0.1', ok));

const work = await mkdtemp(join(tmpdir(), 'helios-voice-live-')), vault = join(work, 'vault'), home = join(work, 'home');
await mkdir(home); await mkdir(join(vault, 'Helios/Briefings/Daily'), { recursive: true });
const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
await writeFile(join(vault, `Helios/Briefings/Daily/${day}.md`), `---
id: br-1
type: briefing
created: "${day}T07:00:00Z"
updated: "${day}T07:00:00Z"
source: {kind: agent, ref: herald}
sensitivity: local
headline: Frontmatter stays quiet
date: "${day}"
---
See [the schedule](https://example.com/hidden) for today. Dr. Reyes is at 10:00.

Raw https://example.com/raw stays quiet.
`);

const port = await freePort(), closed = await freePort();
const env = { ...process.env, HELIOS_CONNECTORS_DISABLED: '1', HELIOS_VAULT: vault, HELIOS_KNOWLEDGE_DIR: join(work, 'libraries'), HELIOS_PORT: String(port), HOME: home,
  HELIOS_STT_URL: `http://127.0.0.1:${closed}`, HELIOS_TTS_URL: `http://127.0.0.1:${tts.address().port}` };
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let stderr = '';
brain.stderr.on('data', d => { stderr += d; });
await new Promise((ok, bad) => {
  brain.stdout.on('data', d => { if (/listening/.test(d)) ok(); });
  brain.once('exit', c => bad(new Error('brain exited ' + c + '\n' + stderr)));
});

let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    const send = window.fetch;
    window.fetch = (url, opts = {}) => { if (String(url).includes('/api/voice/turn')) window.__uploaded = opts.body?.size; return send(url, opts); };
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(15000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(`http://localhost:${port}/`);
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.current.section);

  // The wake-word toggle follows the brain's saved setting, through a reload.
  await page.evaluate(() => Helios.navigate('command', 'overview'));
  await page.locator('[data-voice-wake][aria-pressed="false"]').waitFor();
  await page.locator('[data-voice-wake]').click();
  await page.locator('[data-voice-wake][aria-pressed="true"]').waitFor();
  assert.match(await readFile(join(vault, 'Helios/System/Voice.md'), 'utf8'), /wakeWord: true/);
  await page.reload();
  await page.waitForFunction(() => window.Helios && Helios.current.section);
  await page.evaluate(() => Helios.navigate('command', 'overview'));
  await page.locator('[data-voice-wake][aria-pressed="true"]').waitFor();
  console.log('wake toggle reads and saves the real setting OK');

  // Holding Ctrl records real audio; recognition offline says so, and typing stays available.
  await page.keyboard.down('Control');
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.waitForTimeout(2500);   /* Chrome's recorder needs a moment on a cold start */
  await page.keyboard.up('Control');
  await page.waitForFunction(() => Helios.voice.state === 'blocked', null, { timeout: 30000 });
  assert.ok(await page.evaluate(() => window.__uploaded > 1000), 'a real recording reached the brain');
  assert.equal(await page.locator('.ov-cap').textContent(), 'Speech recognition is offline. You can still type in the chat.');
  await page.locator('#hp-input').fill('Typing still works');
  console.log('real recording uploads and offline recognition is reported OK');

  // Read it to me: real decoding and playback of the note's body only.
  await page.evaluate(() => Helios.navigate('briefing', 'today'));
  const read = page.locator('[data-act="read"][data-note]').first();
  assert.equal(await read.getAttribute('data-note'), `Briefings/Daily/${day}.md`);
  await read.click();
  await page.waitForFunction(() => Helios.voice.state === 'speaking');
  await page.waitForFunction(() => Helios.voice.state === 'standing-by', null, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-act="read"] span').textContent === 'Read it to me');
  const all = spoken.join(' ');
  assert.doesNotMatch(all, /Frontmatter|example\.com|https?:/);
  assert.match(all, /the schedule/); assert.match(all, /Dr\. Reyes is at 10:00/);
  console.log('briefing read-aloud decodes, plays and speaks the body only OK');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('voice-live PASS');
} finally {
  await browser?.close();
  brain.removeAllListeners('exit');
  brain.kill('SIGTERM');
  tts.close(); tts.closeAllConnections();
  await rm(work, { recursive: true, force: true });
}
