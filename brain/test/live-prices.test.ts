import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLive } from '../src/connectors/live-prices.ts';

const NOW = Date.parse('2026-11-09T17:00:00Z');
const coinbase = (url: string) => url.endsWith('/stats') ? { open: '100', high: '120', low: '90', last: '110' } : [[2000, 95, 115, 100, 105, 7], [1000, 90, 112, 96, 100, 9]];
const bar = (t: number, c: number) => ({ t, o: c - 1, h: c + 2, l: c - 2, c });
function harness(yahoo?: (id: string, range: string) => any) {
  const urls: string[] = [], asked: string[] = []; let clock = NOW;
  const live = createLive({ now: () => clock,
    yahoo: async (id, range) => { asked.push(`${id}:${range}`); const v = (yahoo ?? (() => ({ candles: [bar(clock - 600e3, 500), bar(clock - 60e3, 510)], prior: 490 })))(id, range); if (v instanceof Error) throw v; return v; },
    fetch: (async (u: any, init: any) => { urls.push(String(u)); assert.match(init.headers['user-agent'], /^Helios\//); return new Response(JSON.stringify(coinbase(String(u)))); }) as typeof fetch });
  return { live, urls, asked, tick: (ms: number) => { clock += ms; } };
}

test('Coinbase candles arrive oldest first in open-high-low-close, and the newest moves with the live price', async () => {
  const { live, urls } = harness(); const v = (await live.view('BTC-USD', 'day'))!;
  assert.deepEqual(v.candles.map(c => [c.t, c.o, c.h, c.l, c.c]), [[1000000, 96, 112, 90, 100], [2000000, 100, 115, 95, 110]]);
  assert.deepEqual([v.price, v.pct, v.status], [110, 10, 'live']);
  assert.ok(urls.every(u => /^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/(stats|candles\?granularity=300)$/.test(u)));
});

test('crypto price refreshes every few seconds but candles only once a minute', async () => {
  const h = harness(); await h.live.view('BTC-USD', 'day'); await h.live.view('BTC-USD', 'day');
  assert.equal(h.urls.length, 2, 'cached inside the window');
  h.tick(6000); await h.live.view('BTC-USD', 'day');
  assert.deepEqual(h.urls.slice(2).map(u => u.split('/').pop()), ['stats']);
  h.tick(60_000); await h.live.view('BTC-USD', 'day');
  assert.ok(h.urls.slice(3).some(u => u.includes('candles')));
});

test('a market with fresh candles is live, and the change is against the prior close', async () => {
  const { live, asked } = harness(); const v = (await live.view('^GSPC', 'day'))!;
  assert.deepEqual(asked, ['^GSPC:day']);
  assert.deepEqual([v.price, v.pct, v.status, v.name], [510, 4.08, 'live', 'S&P 500']);
});

test('old candles read as a closed market and are fetched far less often', async () => {
  const h = harness(() => ({ candles: [bar(NOW - 3 * 3600e3, 500)], prior: 490 }));
  assert.equal((await h.live.view('GC=F', 'day'))!.status, 'closed');
  h.tick(5 * 60_000); await h.live.view('GC=F', 'day'); assert.equal(h.asked.length, 1);
  h.tick(6 * 60_000); await h.live.view('GC=F', 'day'); assert.equal(h.asked.length, 2);
});

test('an open market refreshes about once a minute', async () => {
  const h = harness(); await h.live.view('SI=F', 'day'); h.tick(30_000); await h.live.view('SI=F', 'day'); assert.equal(h.asked.length, 1);
  h.tick(31_000); await h.live.view('SI=F', 'day'); assert.equal(h.asked.length, 2);
});

test('the 90-day view is daily candles', async () => {
  const { live, asked } = harness(() => ({ candles: [bar(NOW - 2 * 864e5, 480), bar(NOW - 864e5, 500)], prior: 480 })); const v = (await live.view('^IXIC', '90d'))!;
  assert.deepEqual(asked, ['^IXIC:90d']); assert.deepEqual([v.price, v.pct, v.status], [500, 4.17, 'daily']);
});

test('platinum, palladium and foreign indexes are available', async () => {
  const { live, asked } = harness();
  const names = await Promise.all(['PL=F', 'PA=F', '^N225', '^FTSE', '^GDAXI', '^HSI'].map(async id => (await live.view(id, 'day'))?.name));
  assert.deepEqual(names, ['Platinum', 'Palladium', 'Nikkei 225', 'FTSE 100', 'DAX', 'Hang Seng']);
  assert.equal(asked.length, 6);
});

test('only well-formed symbols reach yfinance', async () => {
  const { live, asked } = harness();
  assert.equal(await live.view('$(touch /tmp/x)', 'day'), null); assert.equal(await live.view('-rf', '90d'), null); assert.equal(await live.view('aapl', 'day'), null); assert.deepEqual(asked, []);
  assert.equal((await live.view('AAPL', '1y'))!.status, 'daily'); assert.deepEqual(asked, ['AAPL:1y']);
});

test('an unlisted symbol uses its own symbol as the name, and volume passes through', async () => {
  const { live } = harness(() => ({ candles: [{ ...bar(NOW - 60e3, 200), v: 1234 }], prior: 190 })); const v = (await live.view('NVDA', 'day'))!;
  assert.deepEqual([v.name, v.kind, v.candles[0].v], ['NVDA', 'market', 1234]);
});

test('crypto uses Coinbase for day and 90d and Yahoo for the other ranges', async () => {
  const h = harness();
  await h.live.view('BTC-USD', 'day'); await h.live.view('BTC-USD', '90d'); assert.deepEqual(h.asked, []);
  const v = (await h.live.view('BTC-USD', '1y'))!; assert.deepEqual(h.asked, ['BTC-USD:1y']); assert.equal(v.kind, 'crypto');
});

test('a failure shows the last good figures, and is unavailable when there are none', async () => {
  let down = false;
  const h = harness((_, __) => down ? new Error('blocked') : { candles: [bar(NOW - 60e3, 510)], prior: 500 }); await h.live.view('^GSPC', 'day');
  down = true; h.tick(2 * 60_000); assert.equal((await h.live.view('^GSPC', 'day'))!.price, 510);
  const fresh = harness(() => new Error('blocked')); assert.equal((await fresh.live.view('^IXIC', 'day'))!.status, 'unavailable');
  const empty = harness(() => ({ candles: [], prior: null })); assert.equal((await empty.live.view('SI=F', 'day'))!.status, 'unavailable');
});

test('crypto over 90 days is the change over the period, and the day stays the 24-hour figure', async () => {
  const h = harness();
  assert.equal((await h.live.view('BTC-USD', '90d'))!.pct, 14.58);
  assert.equal((await h.live.view('BTC-USD', 'day'))!.pct, 10);
});

test('a price under a dollar keeps its decimals', async () => {
  const { live } = harness(() => ({ candles: [bar(NOW - 60e3, 0.17955)], prior: 0.17 }));
  assert.equal((await live.view('ADA-USD', 'day'))!.price, 0.17955);
});

test('an empty answer from Yahoo keeps the last good candles', async () => {
  let blank = false;
  const h = harness(() => blank ? { candles: [], prior: null } : { candles: [bar(NOW - 60e3, 510)], prior: 500 });
  await h.live.view('^GSPC', 'day');
  blank = true; h.tick(2 * 60_000);
  const v = (await h.live.view('^GSPC', 'day'))!;
  assert.deepEqual([v.status === 'unavailable', v.price, v.candles.length], [false, 510, 1]);
});

test('after a failure Yahoo gets one process a minute however often the page polls', async () => {
  const h = harness(() => new Error('blocked'));
  for (let i = 0; i < 12; i++) { assert.equal((await h.live.view('^IXIC', 'day'))!.status, 'unavailable'); h.tick(5_000); }
  assert.equal(h.asked.length, 1);
  await h.live.view('^IXIC', 'day'); assert.equal(h.asked.length, 2);
});

test('during the wait the last good figures stay up without another process', async () => {
  let down = false;
  const h = harness(() => down ? new Error('blocked') : { candles: [bar(NOW - 60e3, 510)], prior: 500 });
  await h.live.view('^GSPC', 'day'); down = true; h.tick(2 * 60_000);
  await h.live.view('^GSPC', 'day'); assert.equal(h.asked.length, 2);
  h.tick(30_000); assert.equal((await h.live.view('^GSPC', 'day'))!.price, 510); assert.equal(h.asked.length, 2);
  down = false; h.tick(31_000); await h.live.view('^GSPC', 'day'); assert.equal(h.asked.length, 3);
});

test('an unlisted coin is crypto and reads from Yahoo', async () => {
  const h = harness(() => ({ candles: [bar(NOW - 60e3, 2)], prior: 1.9 }));
  const v = (await h.live.view('DOGE-USD', 'day'))!;
  assert.deepEqual([v.kind, v.status, v.name], ['crypto', 'live', 'DOGE-USD']);
  assert.deepEqual(h.asked, ['DOGE-USD:day']); assert.deepEqual(h.urls, []);
  await h.live.view('DOGE-USD', '90d'); assert.deepEqual(h.asked, ['DOGE-USD:day', 'DOGE-USD:90d']); assert.deepEqual(h.urls, []);
});

test('a coin with an old last bar is never a closed market', async () => {
  const h = harness(() => ({ candles: [bar(NOW - 3 * 3600e3, 2)], prior: 1.9 }));
  assert.equal((await h.live.view('DOGE-USD', 'day'))!.status, 'live');
});
