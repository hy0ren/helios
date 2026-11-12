import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarketMood, parseMapBase } from '../src/connectors/market-mood.ts';

const start = Date.parse('2026-11-10T15:00:00Z');
const sentiment = { score: { score: 40 }, ts: start - 300000, recent: [{ date: '2026-11-09', score: 30 }, { date: '2026-11-03', score: 42 }, { date: '2026-10-09', score: 61 }, { date: '2025-11-10', score: 50 }] };
const stocks = Array.from({ length: 503 }, (_, i) => ({ name: i === 0 ? 'BRK-B' : `S${i}`, description: `Company ${i}`, value: 1000 + i }));
const base = { name: 'Root', children: [{ name: 'Technology', children: [{ name: 'Software', children: stocks }] }] };
const script = `self.webpackChunk.push([[1],{1(e){e.exports=${JSON.stringify(base)}}}]);`;
function harness() {
  let clock = start, down = false, partial = false; const calls: string[] = [];
  const r = createMarketMood({ now: () => clock, fetch: async (url: any) => {
    calls.push(String(url)); if (down) return new Response('blocked', { status: 418 });
    if (String(url).includes('feargreedchart.com')) return Response.json(sentiment);
    if (String(url).includes('map_perf')) return Response.json({ nodes: Object.fromEntries(stocks.slice(0, partial ? 10 : 503).map((s, i) => [s.name, i === 0 ? null : i % 2 ? 1.5 : -2])) });
    if (String(url).includes('/assets/')) return new Response(script);
    return new Response('<link href="/assets/dist-legacy/8119.v1.abc.js" data-chunk-id="map_base_sec">');
  } });
  return { r, calls, tick: (ms: number) => clock += ms, down: () => down = true, partial: () => partial = true };
}

test('US fear and greed uses the independent score, provider timestamp and historical comparisons', async () => {
  const h = harness(), v = await h.r.sentiment();
  assert.equal(v.status, 'ok'); assert.equal(v.data!.score, 40); assert.equal(v.data!.rating, 'Fear');
  assert.equal(v.data!.asOf, '2026-11-10T14:55:00.000Z'); assert.equal(v.data!.previousClose, 30);
  assert.equal(v.source, 'FearGreedChart');
  assert.deepEqual([v.data!.week, v.data!.month, v.data!.year], [42, 61, 50]);
  assert.deepEqual(h.calls, ['https://feargreedchart.com/api/?action=all']);
});
test('heat map combines all constituents with sector, industry, market cap and nullable daily change', async () => {
  const h = harness(), v = await h.r.heatmap();
  assert.equal(v.status, 'ok'); assert.equal(v.data!.rows.length, 503);
  assert.deepEqual(v.data!.rows[0], { symbol: 'BRK-B', name: 'Company 0', sector: 'Technology', industry: 'Software', marketCap: 1e9, pct: null });
  assert.equal(v.data!.rows[1].pct, 1.5); assert.equal(v.source, 'Finviz');
  assert.deepEqual(h.calls, ['https://finviz.com/map?t=sec', 'https://finviz.com/assets/dist-legacy/8119.v1.abc.js', 'https://finviz.com/api/map_perf?t=sec&st=d1']);
});
test('concurrent requests share loads; map caches five minutes, sentiment fifteen, and structure a day', async () => {
  const h = harness(); await Promise.all([h.r.heatmap(), h.r.heatmap(), h.r.sentiment(), h.r.sentiment()]);
  assert.equal(h.calls.length, 4); h.tick(299000); await h.r.heatmap(); await h.r.sentiment(); assert.equal(h.calls.length, 4);
  h.tick(2000); await h.r.heatmap(); await h.r.sentiment(); assert.equal(h.calls.length, 5);
  h.tick(600000); await h.r.heatmap(); await h.r.sentiment(); assert.equal(h.calls.length, 7);
});
test('provider failure returns last good data with original fetchedAt and backs off for fifteen minutes', async () => {
  const h = harness(), good = await h.r.sentiment(); h.down(); h.tick(901000);
  const stale = await h.r.sentiment(); assert.equal(stale.status, 'stale'); assert.deepEqual(stale.data, good.data); assert.equal(stale.fetchedAt, good.fetchedAt);
  const n = h.calls.length; h.tick(600000); await h.r.sentiment(); assert.equal(h.calls.length, n);
  h.tick(301000); await h.r.sentiment(); assert.equal(h.calls.length, n + 1);
});
test('cold failures are unavailable, carry no made-up score and do not leak upstream text', async () => {
  const h = harness(); h.down(); const v = await h.r.sentiment();
  assert.equal(v.status, 'unavailable'); assert.equal(v.data, null); assert.equal(v.fetchedAt, null); assert.ok(!JSON.stringify(v).includes('blocked'));
});
test('a partial map never replaces the complete last good map', async () => {
  const h = harness(), good = await h.r.heatmap(); h.partial(); h.tick(301000);
  const v = await h.r.heatmap(); assert.equal(v.status, 'stale'); assert.deepEqual(v.data, good.data);
});
test('map module is parsed as data and never executed', () => {
  assert.equal(parseMapBase(script).children.length, 1);
  const bare = script.replaceAll('"name":', 'name:').replaceAll('"children":', 'children:').replaceAll('"value":', 'value:').replaceAll('"description":', 'description:');
  assert.equal(parseMapBase(bare).children[0].children[0].children.length, 503);
  assert.throws(() => parseMapBase('e.exports={name:process.exit(),children:[]}'));
});
test('invalid scores, timestamps and unsafe map asset paths fail closed', async () => {
  for (const data of [{ score: { score: null }, ts: start }, { score: { score: 101 }, ts: start }, { score: { score: 50 }, ts: 'bad' }]) {
    const r = createMarketMood({ fetch: async () => Response.json(data) });
    assert.equal((await r.sentiment()).status, 'unavailable');
  }
  const urls: string[] = [];
  const r = createMarketMood({ fetch: async (url: any) => { urls.push(String(url)); return new Response('<link href="https://evil.example/a.js" data-chunk-id="map_base_sec">'); } });
  assert.equal((await r.heatmap()).status, 'unavailable'); assert.ok(urls.every(u => u.startsWith('https://finviz.com/')));
});

test('independent categories use the provider boundaries, including valid zero', async () => {
  for (const [n, label] of [[0, 'Extreme fear'], [20, 'Extreme fear'], [21, 'Fear'], [40, 'Fear'], [41, 'Neutral'], [60, 'Neutral'], [61, 'Greed'], [80, 'Greed'], [81, 'Extreme greed'], [100, 'Extreme greed']] as const) {
    const r = createMarketMood({ fetch: async () => Response.json({ score: { score: n }, ts: start }) });
    const v = await r.sentiment(); assert.equal(v.data!.rating, label); assert.equal(v.data!.score, n);
    assert.deepEqual([v.data!.previousClose, v.data!.week, v.data!.month, v.data!.year], [null, null, null, null]);
  }
});
test('history uses the closest prior trading day, ignores invalid rows and excludes today from previous close', async () => {
  const r = createMarketMood({ fetch: async () => Response.json({ score: { score: 45 }, ts: start, recent: [
    { date: '2026-11-10', score: 99 }, { date: '2026-11-11', score: 90 }, { date: 'bad', score: 50 }, { date: '2026-11-09', score: null },
    { date: '2026-10-09', score: 0 }, { date: '2026-11-02', score: 41 }, { date: '2026-11-06', score: 22 }, { date: '2026-11-09', score: 101 },
  ] }) });
  const d = (await r.sentiment()).data!; assert.deepEqual([d.previousClose, d.week, d.month, d.year], [22, 41, 0, null]);
});
test('month and year comparisons clamp calendar ends rather than rolling into the next month', async () => {
  const r = createMarketMood({ fetch: async () => Response.json({ score: { score: 45 }, ts: Date.parse('2024-03-31T14:00:00Z'), recent: [
    { date: '2024-02-29', score: 20 }, { date: '2024-03-01', score: 30 }, { date: '2023-03-31', score: 40 },
  ] }) });
  const d = (await r.sentiment()).data!; assert.equal(d.month, 20); assert.equal(d.year, 40);
});
