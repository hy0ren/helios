import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { fetchPage, pageText, pageUrl, publicAddress } from '../src/page-fetch.ts';

const signal = new AbortController().signal, HTML = { 'content-type': 'text/html; charset=utf-8' };
type Reply = { status?: number; headers?: Record<string, string | string[]>; body?: string | Buffer | ((res: PassThrough) => void) };
/* A stand-in for https.request that uses the caller's lookup first, as the real one does. */
function web(pages: Record<string, Reply>, addresses: string[] = ['93.184.215.14'], ms?: number) {
  const seen: { url: string; headers: Record<string, string>; ip: string }[] = [], lookups: string[] = [];
  const lookup = ((name: string, _o: unknown, done: Function) => { lookups.push(name); setImmediate(() => done(null, addresses.map(address => ({ address, family: address.includes(':') ? 6 : 4 })))); }) as never;
  const request = ((url: string, options: any, onReply: (res: any) => void) => {
    const req = new EventEmitter() as any; let res: any;
    options.signal.addEventListener('abort', () => { const e = new Error('aborted'); req.emit('error', e); res?.destroy(e); });
    const go = (ip: string) => {
      seen.push({ url, headers: options.headers, ip });
      const page = pages[url] ?? { status: 404 };
      res = Object.assign(new PassThrough(), { statusCode: page.status ?? 200, headers: page.headers ?? HTML }); res.on('error', () => {});
      onReply(res);
      if (typeof page.body === 'function') page.body(res); else if (!res.destroyed) res.end(page.body ?? '');
    };
    req.end = () => { const host = new URL(url).hostname.replace(/^\[|\]$/g, ''); if (/^[\d.]+$|:/.test(host)) return setImmediate(go, host); options.lookup(host, { all: false }, (e: Error | null, ip: string) => e ? req.emit('error', e) : go(ip)); };
    return req;
  }) as never;
  return { seams: { lookup, request, ...(ms ? { ms } : {}) }, seen, lookups };
}

test('private, loopback and Tailscale addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.0.0.4', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.100.4.2', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fd7a:115c:a1e0::1', 'fe80::1', 'fe80::1%en0', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::', 'localhost', '']) assert.equal(publicAddress(ip), false, ip);
  for (const ip of ['93.184.215.14', '100.63.0.1', '172.32.0.1', '2606:4700::1111']) assert.equal(publicAddress(ip), true, ip);
});

test('only a plain https address is accepted', () => {
  assert.equal(pageUrl(' https://A.example/jobs?q=1#top '), 'https://a.example/jobs?q=1');
  for (const bad of ['http://a.example/', 'file:///etc/passwd', 'https://user:pass@a.example/', 'https://user@a.example/', 'a.example', '', 7, null, 'https://a.example/' + 'x'.repeat(2000)]) assert.equal(pageUrl(bad), null, String(bad).slice(0, 40));
});

test('a name with any private address is refused before a connection', async () => {
  const w = web({ 'https://a.example/': { body: 'Hi' } }, ['93.184.215.14', '100.100.4.2']);
  await assert.rejects(fetchPage('https://a.example/', signal, w.seams), /private address/); assert.equal(w.seen.length, 0);
});

test('a literal private address is refused without a lookup, however it is written', async () => {
  for (const url of ['https://127.0.0.1/', 'https://[::1]/', 'https://0x7f.1/', 'https://2130706433/', 'https://[::ffff:10.0.0.1]/']) {
    const w = web({}); await assert.rejects(fetchPage(url, signal, w.seams), /private address/, url); assert.equal(w.lookups.length + w.seen.length, 0);
  }
});

test('a redirect is checked like the first address', async () => {
  const to = (location: string): Reply => ({ status: 302, headers: { location, 'set-cookie': ['a=1'] } });
  for (const [location, why] of [['https://127.0.0.1/', /private address/], ['http://a.example/', /won’t open/], ['https://u:p@a.example/', /won’t open/], ['https://[', /won’t open/]] as const) {
    const w = web({ 'https://a.example/': to(location) }); await assert.rejects(fetchPage('https://a.example/', signal, w.seams), why); assert.equal(w.seen.length, 1);
  }
  const chain = Object.fromEntries([0, 1, 2, 3, 4, 5].map(i => [`https://a.example/${i}`, to(`/${i + 1}`)]));
  const loop = web({ ...chain, 'https://a.example/6': { body: 'Here' } }); await assert.rejects(fetchPage('https://a.example/0', signal, loop.seams), /too many times/); assert.equal(loop.seen.length, 6);
  const w = web({ ...chain, 'https://a.example/6': { body: 'Here' } }); assert.equal(await fetchPage('https://a.example/1', signal, w.seams), 'Here');
  for (const { headers } of w.seen) assert.deepEqual(Object.keys(headers).sort(), ['accept', 'accept-encoding', 'user-agent'], 'no cookie, no sign-in');
  assert.equal(w.seen[0].ip, '93.184.215.14');
});

test('too big, too slow, cut short and not a page are errors', async () => {
  const read = (page: Reply, ms?: number) => fetchPage('https://a.example/', signal, web({ 'https://a.example/': page }, undefined, ms).seams);
  let sent = 0;
  await assert.rejects(read({ headers: { ...HTML, 'content-length': '10' }, body: res => { const more = () => { if (res.destroyed) return; sent++; res.write(Buffer.alloc(100_000, 97)); setImmediate(more); }; more(); } }), /2 MB/); assert(sent < 40, 'cut off mid-stream');
  await assert.rejects(read({ body: res => { const t = setInterval(() => res.destroyed ? clearInterval(t) : res.write('a'), 5); } }, 60), /too long/);
  await assert.rejects(read({ body: res => { res.write('half'); setImmediate(() => res.destroy()); } }), /partway/);
  await assert.rejects(read({ status: 404 }), /answered 404/); await assert.rejects(read({ headers: { 'content-type': 'application/pdf' } }), /isn’t a web page/); await assert.rejects(read({ headers: {} }), /isn’t a web page/);
  await assert.rejects(read({ headers: { ...HTML, 'content-encoding': 'gzip' } }), /compressed/);
  assert.equal(await read({ headers: { 'content-type': 'text/plain' }, body: 'a <b>\n\n c' }), 'a <b>\nc');
  assert.equal(await read({ headers: { 'content-type': 'text/html; charset=iso-8859-1' }, body: Buffer.from([0x63, 0x61, 0x66, 0xe9]) }), 'café');
  const stop = new AbortController(), w = web({ 'https://a.example/': { body: () => { setImmediate(() => stop.abort(new Error('stopped'))); } } }); await assert.rejects(fetchPage('https://a.example/', stop.signal, w.seams), /stopped/);
});

test('the readable text, a block to a line', () => {
  const page = (cls: string) => `<!doctype html><HTML><head><title>Tab</title><meta name="d" content="META"><style>p{}</style></head><body class="${cls}"><!-- NOTE > --><script>if (a<b) "</p>"</script >
    <h1>Jobs &amp; <em>more</em></h1><p title="a > b">It&#39;s&nbsp;open&hellip; 3 < 4 &unknown; &#x41;&#0;</p><ul><li>One<li>Two</ul><table><tr><td>A<td>B</tr></table><noscript>Turn on JavaScript</noscript><p title=don't>End</p></body></HTML>`;
  assert.equal(pageText(page('x')), 'Jobs & more\nIt\'s open… 3 < 4 &unknown; A\ufffd\nOne\nTwo\nA B\nEnd'); assert.equal(pageText(page('y" data-z=">')), pageText(page('x')));
  assert.equal(pageText('&lt;script&gt;x'), '<script>x'); assert.equal(pageText('<p>' + 'a'.repeat(60_000)).length, 50_000);
  assert.equal(pageText('<head><title>T</title><body>No closing head'), 'No closing head');
});

test('hostile markup is read in linear time', () => {
  for (const evil of ['<script'.repeat(300_000), '<'.repeat(2_000_000), '<a "'.repeat(500_000), '<a b="'.repeat(300_000), '<!--'.repeat(500_000), '<title>'.repeat(280_000), '<title></title'.repeat(140_000), '&'.repeat(2_000_000), '&#1'.repeat(600_000), ' '.repeat(2_000_000), '<p>'.repeat(600_000)]) {
    const started = performance.now(); pageText(evil); const took = performance.now() - started; assert.ok(took < 1500, `${evil.slice(0, 14)} took ${Math.round(took)} ms`);
  }
});
