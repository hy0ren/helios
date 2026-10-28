#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { Client, Authenticator } from '../../brain/test/helpers/authenticator.ts';

const require = createRequire(import.meta.url); let chromium;
for (const candidate of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return require.resolve(n); } catch { return null; } }), join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(candidate).href)); if (chromium) break; } catch {}
}
assert(chromium, 'Playwright required');
const work = await mkdtemp(join(tmpdir(), 'helios-ground-ui-'));
let browser, server;
let nextQuery;
const upstream = createServer((req, res) => {
  if (req.url.startsWith('/content/book/Next')) nextQuery = new URL(req.url, 'http://upstream').searchParams;
  assert.equal(req.headers.cookie, undefined); assert.equal(req.headers['x-helios-session'], undefined);
  res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Quantum source</h1><script>parent.sourceExecuted=true; parent.document.body.innerHTML="ATTACK"; fetch("/api/chats")</script><a href="/content/book/Next?x=1&amp;y=2">Next passage</a>');
});
try {
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout(); const index = new Index(':memory:'); const log = new EventLog(vault);
  server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir: resolve('app/dist'),
    kiwixFetch: (url, opts) => { const u = new URL(url); assert.equal(u.origin, 'http://127.0.0.1:4110'); return fetch(`http://127.0.0.1:${upstream.address().port}${u.pathname}${u.search}`, opts); } });
  const client = new Client(server.url, `localhost:${new URL(server.url).port}`); assert.equal((await client.register(new Authenticator())).status, 200);
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BINARY || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }); const context = await browser.newContext();
  await context.addCookies([{ name: 'helios_session', value: client.cookie.split('=')[1], url: server.url, httpOnly: true, sameSite: 'Strict' }]);
  await context.addInitScript(token => localStorage.setItem('helios.session', token), client.session);
  const page = await context.newPage(); await page.goto(server.url + '/#/command/chats');
  await page.waitForFunction(() => window.Helios && Helios.chat);
  await page.evaluate(() => {
    const fixture = document.createElement('div'); fixture.id = 'citation-fixture';
    fixture.innerHTML = Helios.chat.sources([{ lib: 'Wikipedia', t: 'Quantum article', ref: '/kiwix/content/book/Q' }, { t: 'Public paper', ref: 'https://example.org/paper' }, { t: 'Unsafe', ref: '/kiwix/content/../../api/chats' }, { t: 'Script', ref: 'javascript:alert(1)' }]); document.body.appendChild(fixture);
  });
  assert.equal(await page.locator('#citation-fixture a').count(), 2);
  assert.equal(await page.locator('#citation-fixture a').nth(1).getAttribute('target'), '_blank');
  await page.locator('#citation-fixture a').first().click();
  const frame = page.frameLocator('.chat-source-reader iframe'); await frame.getByRole('heading', { name: 'Quantum source' }).waitFor();
  assert.equal(await page.locator('.chat-source-reader iframe').getAttribute('sandbox'), 'allow-same-origin');
  assert.equal(await page.evaluate(() => window.sourceExecuted), undefined);
  assert.equal(await page.locator('#citation-fixture').count(), 1);
  await frame.getByText('Next passage').click(); await page.waitForFunction(() => document.querySelector('.chat-source-reader iframe').contentWindow.location.pathname === '/kiwix/content/book/Next');
  assert.equal(await page.evaluate(() => window.sourceExecuted), undefined);
  assert.equal(nextQuery.get('y'), '2'); assert.equal(nextQuery.has('amp;y'), false);
  await page.getByRole('button', { name: 'Close', exact: true }).click(); await page.locator('.chat-source-reader').waitFor({ state: 'detached' });
  console.log('PASS grounding source reader: real session cookie, local navigation, script isolation, safe external refs');
} finally {
  await browser?.close(); await server?.close(); await new Promise(r => { upstream.close(r); upstream.closeAllConnections(); }); await rm(work, { recursive: true, force: true });
}
