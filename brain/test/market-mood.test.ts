import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarketMood, parseMapBase } from '../src/connectors/market-mood.ts';

const start = Date.parse('2026-11-10T15:00:00Z');
const stocks = Array.from({ length: 503 }, (_, i) => ({ name: i === 0 ? 'BRK-B' : `S${i}`, description: `Company ${i}`, value: 1000 + i }));
const base = { name: 'Root', children: [{ name: 'Technology', children: [{ name: 'Software', children: stocks }] }] };
const script = `self.webpackChunk.push([[1],{1(e){e.exports=${JSON.stringify(base)}}}]);`;
function harness() {
  let clock = start, down = false, partial = false; const calls: string[] = [];
  const r = createMarketMood({ now: () => clock, fetch: async (url: any) => {
    calls.push(String(url)); if (down) return new Response('blocked', { status: 418 });
    if (String(url).includes('cnn.io')) return Response.json({ fear_and_greed: { score: 24.7, rating: 'extreme fear', timestamp: '2026-11-10T14:55:00Z', previous_close: 30, previous_1_week: 42, previous_1_month: 61, previous_1_year: 50 } });
    if (String(url).includes('map_perf')) return Response.json({ nodes: Object.fromEntries(stocks.slice(0, partial ? 10 : 503).map((s, i) => [s.name, i === 0 ? null : i % 2 ? 1.5 : -2])) });
    if (String(url).includes('/assets/')) return new Response(script);
    return new Response('<link href="/assets/dist-legacy/8119.v1.abc.js" data-chunk-id="map_base_sec">');
  } });
  return { r, calls, tick: (ms: number) => clock += ms, down: () => down = true, partial: () => partial = true };
}

test('US fear and greed uses CNN score, source timestamp and historical comparisons', async () => {
  const h = harness(), v = await h.r.sentiment();
  assert.equal(v.status, 'ok'); assert.equal(v.data!.score, 24.7); assert.equal(v.data!.rating, 'Extreme fear');
  assert.equal(v.data!.asOf, '2026-11-10T14:55:00.000Z'); assert.equal(v.data!.previousClose, 30);
  assert.equal(v.source, 'CNN');
});
test('heat map combines all constituents with sector, industry, market cap and nullable daily change', async () => {
  const h = harness(), v = await h.r.heatmap();
  assert.equal(v.status, 'ok'); assert.equal(v.data!.rows.length, 503);
  assert.deepEqual(v.data!.rows[0], { symbol: 'BRK-B', name: 'Company 0', sector: 'Technology', industry: 'Software', marketCap: 1e9, pct: null });
  assert.equal(v.data!.rows[1].pct, 1.5); assert.equal(v.source, 'Finviz');
  assert.deepEqual(h.calls, ['https://finviz.com/map?t=sec', 'https://finviz.com/assets/dist-legacy/8119.v1.abc.js', 'https://finviz.com/api/map_perf?t=sec&st=d1']);
});
test('concurrent requests share loads and cache five minutes; map structure lasts a day', async () => {
  const h = harness(); await Promise.all([h.r.heatmap(), h.r.heatmap(), h.r.sentiment(), h.r.sentiment()]);
  assert.equal(h.calls.length, 4); h.tick(299000); await h.r.heatmap(); await h.r.sentiment(); assert.equal(h.calls.length, 4);
  h.tick(2000); await h.r.heatmap(); await h.r.sentiment(); assert.equal(h.calls.length, 6);
});
test('provider failure returns last good data with original fetchedAt and backs off for fifteen minutes', async () => {
  const h = harness(), good = await h.r.sentiment(); h.down(); h.tick(301000);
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
  for (const data of [{ score: null, timestamp: '2026-11-10' }, { score: 101, timestamp: '2026-11-10' }, { score: 50, timestamp: 'bad' }]) {
    const r = createMarketMood({ fetch: async () => Response.json({ fear_and_greed: data }) });
    assert.equal((await r.sentiment()).status, 'unavailable');
  }
  const urls: string[] = [];
  const r = createMarketMood({ fetch: async (url: any) => { urls.push(String(url)); return new Response('<link href="https://evil.example/a.js" data-chunk-id="map_base_sec">'); } });
  assert.equal((await r.heatmap()).status, 'unavailable'); assert.ok(urls.every(u => u.startsWith('https://finviz.com/')));
});
