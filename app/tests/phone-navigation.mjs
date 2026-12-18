import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { launchChrome, loadChromium } from './lib.mjs';

const worker = await readFile(new URL('../sw.js', import.meta.url));
let revision = 1;
let unavailable = false;
const navigations = [];
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/sw.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' }).end(worker);
    return;
  }
  if (path !== '/') {
    res.writeHead(404).end();
    return;
  }
  if (unavailable) {
    res.writeHead(503).end();
    return;
  }
  const headers = { 'cache-control': 'no-cache', 'content-type': 'text/html', etag: `"${revision}"` };
  const sentEtag = req.headers['if-none-match'];
  const status = sentEtag === headers.etag ? 304 : 200;
  navigations.push({ sentEtag, status });
  res.writeHead(status, headers).end(status === 304 ? undefined : `<h1>Shell ${revision}</h1>`);
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
let browser;
try {
  browser = await launchChrome(await loadChromium());
  const page = await browser.newPage();
  const target = `http://127.0.0.1:${server.address().port}/?source=home-screen#/chats/start`;
  await page.goto(target);
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js'));
  await page.waitForFunction(() => navigator.serviceWorker.controller);

  const unchanged = await page.reload();
  assert.ok(unchanged.fromServiceWorker());
  await page.getByRole('heading', { name: 'Shell 1' }).waitFor();
  assert.deepEqual(navigations.at(-1), { sentEtag: '"1"', status: 304 });

  revision = 2;
  await page.reload();
  await page.getByRole('heading', { name: 'Shell 2' }).waitFor();
  assert.deepEqual(navigations.at(-1), { sentEtag: '"1"', status: 200 });

  unavailable = true;
  assert.equal((await page.reload()).status(), 503);
  await page.getByRole('heading', { name: 'Can’t reach Helios' }).waitFor();
  assert.equal(page.url(), target);
  console.log('phone-navigation: PASS');
} finally {
  await browser?.close();
  await new Promise(ok => server.close(ok));
}
