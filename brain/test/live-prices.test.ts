import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLive } from '../src/connectors/live-prices.ts';

const NOW = Date.parse('2026-11-09T17:00:00Z');
const coinbase = (url: string) => {
  if (url.endsWith('/stats')) return { open: '100', high: '120', low: '90', last: '110' };
  const u = new URL(url), bucket = Number(u.searchParams.get('granularity')), end = Date.parse(u.searchParams.get('end')!) / 1000;
  return [[end - bucket, 95, 115, 100, 105, 7], [end - bucket * 2, 90, 112, 96, 100, 9]];
};
const bar = (t: number, c: number) => ({ t, o: c - 1, h: c + 2, l: c - 2, c });
function harness(yahoo?: (id: string, range: string) => any) {
  const urls: string[] = [], asked: string[] = []; let clock = NOW;
  const live = createLive({ requestGapMs: 0, now: () => clock,
    yahoo: async (id, range) => { asked.push(`${id}:${range}`); const v = (yahoo ?? (() => ({ candles: [bar(clock - 600e3, 500), bar(clock - 60e3, 510)], prior: 490 })))(id, range); if (v instanceof Error) throw v; return v; },
    fetch: (async (u: any, init: any) => { urls.push(String(u)); assert.match(init.headers['user-agent'], /^Helios\//); return new Response(JSON.stringify(coinbase(String(u)))); }) as typeof fetch });
  return { live, urls, asked, tick: (ms: number) => { clock += ms; } };
}

test('Coinbase candles arrive oldest first in open-high-low-close, and the newest moves with the live price', async () => {
  const { live, urls } = harness(); const v = (await live.view('BTC-USD', 'day'))!;
  assert.deepEqual(v.candles.map(c => [c.t, c.o, c.h, c.l, c.c]), [[NOW - 300000, 96, 112, 90, 100], [NOW, 100, 115, 95, 110]]);
  assert.deepEqual([v.price, v.pct, v.status], [110, 10, 'live']);
  assert.ok(urls.every(u => new URL(u).origin === 'https://api.exchange.coinbase.com'));
  assert.equal(new URL(urls.find(u => u.includes('candles'))!).searchParams.get('granularity'), '300');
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

test('listed crypto uses Coinbase on all six ranges even when Yahoo is blocked', async () => {
  const h = harness(() => new Error('Yahoo blocked'));
  for (const range of ['day', '5d', '1mo', '90d', '1y', '5y'] as const) {
    const v = (await h.live.view('BTC-USD', range))!; assert.equal(v.status, 'live', range); assert.ok(v.candles.length, range);
    assert.equal(v.kind, 'crypto');
  }
  assert.deepEqual(h.asked, []);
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
  assert.equal((await live.view('SHIB-USD', 'day'))!.price, 0.17955);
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
  const v = (await h.live.view('SHIB-USD', 'day'))!;
  assert.deepEqual([v.kind, v.status, v.name], ['crypto', 'live', 'SHIB-USD']);
  assert.deepEqual(h.asked, ['SHIB-USD:day']); assert.deepEqual(h.urls, []);
  await h.live.view('SHIB-USD', '90d'); assert.deepEqual(h.asked, ['SHIB-USD:day', 'SHIB-USD:90d']); assert.deepEqual(h.urls, []);
});

test('a coin with an old last bar is never a closed market', async () => {
  const h = harness(() => ({ candles: [bar(NOW - 3 * 3600e3, 2)], prior: 1.9 }));
  assert.equal((await h.live.view('DOGE-USD', 'day'))!.status, 'live');
});

function historyHarness() {
  let clock = NOW, last = 200, down = false, empty = false; const calls: string[] = [], yahoo: string[] = [];
  const live = createLive({ requestGapMs: 0, now: () => clock, yahoo: async (id, range) => { yahoo.push(`${id}:${range}`); throw new Error('blocked'); }, fetch: async (input: any) => {
    const url = new URL(input); calls.push(url.href);
    if (down) return new Response('down', { status: 503 });
    if (url.pathname.endsWith('/stats')) return Response.json({ last: String(last), open: '100' });
    const bucket = Number(url.searchParams.get('granularity')), from = Date.parse(url.searchParams.get('start')!) / 1000, to = Date.parse(url.searchParams.get('end')!) / 1000;
    assert.ok(to - from <= 300 * bucket, 'respect Coinbase 300-candle cap');
    const rows = []; for (let t = from; t < to && t * 1000 <= clock; t += bucket) rows.push([t, 90, 120, 100, 110, 5]);
    if (empty) return Response.json([]);
    // Boundary duplicates and an out-of-window future row must not leak into the chart.
    return Response.json([...rows.reverse(), rows[0], [to + bucket, 90, 120, 100, 110, 5]]);
  } });
  return { live, calls, yahoo, tick: (ms: number) => clock += ms, price: (n: number) => last = n, down: () => down = true, empty: () => empty = true };
}
test('missing ranges fetch full bounded windows, deduplicate pages and aggregate five-year daily data into weeks', async () => {
  const h = historyHarness();
  for (const [range, min] of [['5d', 470], ['1mo', 700], ['1y', 360], ['5y', 255]] as const) {
    const v = (await h.live.view('ETH-USD', range))!;
    assert.equal(v.status, 'live', range); assert.ok(v.candles.length >= min, `${range}: ${v.candles.length}`);
    assert.equal(new Set(v.candles.map(c => c.t)).size, v.candles.length);
    assert.ok(v.candles.every((c, i, a) => c.t <= NOW && (!i || c.t > a[i - 1].t)));
    assert.equal(v.price, 200); assert.equal(v.pct, 100); assert.equal(v.candles.at(-1)!.c, 200);
    if (range === '5y') { assert.ok(v.candles.length <= 263); assert.ok(v.candles.some(c => c.v === 35)); assert.ok(v.candles.every(c => c.o === 100 && c.l === 90)); }
  }
  assert.deepEqual(h.yahoo, []);
});
test('switching ranges reuses daily pages, and live price updates do not refetch archived history', async () => {
  const h = historyHarness(); await h.live.view('BTC-USD', '5y');
  const count = h.calls.filter(u => u.includes('candles')).length; assert.equal(count, 7);
  await h.live.view('BTC-USD', '90d'); await h.live.view('BTC-USD', '1y');
  assert.equal(h.calls.filter(u => u.includes('candles')).length, count);
  h.price(210); h.tick(6000);
  const v = (await h.live.view('BTC-USD', '5y'))!;
  assert.equal(v.price, 210); assert.equal(v.candles.at(-1)!.c, 210); assert.equal(v.pct, 110);
  assert.equal(h.calls.filter(u => u.includes('candles')).length, count);
});
test('failed or empty history refreshes preserve good long-range candles and respect backoff', async () => {
  for (const fail of ['down', 'empty'] as const) {
    const h = historyHarness(), first = (await h.live.view('BTC-USD', '1y'))!;
    h[fail](); h.tick(3600e3);
    const v = (await h.live.view('BTC-USD', '1y'))!; assert.equal(v.candles.length, first.candles.length); assert.equal(v.price, first.price);
    const count = h.calls.filter(u => u.includes('candles')).length; h.tick(30000); await h.live.view('BTC-USD', '1y'); assert.equal(h.calls.filter(u => u.includes('candles')).length, count);
  }
});
