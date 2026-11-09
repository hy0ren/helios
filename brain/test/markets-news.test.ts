import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkets, FRED_SERIES, EIA_SERIES } from '../src/connectors/markets.ts';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { headlines, FEEDS } from '../src/connectors/news.ts';

const FRED_KEY = 'abcdef0123456789abcdef0123456789', EIA_KEY = 'eiakeyeiakeyeiakeyeiakey12345678';
const newest = [['2026-11-06', '110'], ['2026-11-05', '.'], ['2026-11-04', '100'], ['2026-11-03', '95']];
const fredBody = (rows = newest) => JSON.stringify({ observations: rows.map(([date, value]) => ({ date, value })) });
const eiaBody = () => JSON.stringify({ response: { data: EIA_SERIES.flatMap(([series]) => [{ period: '2026-10-31', series, value: '420000' }, { period: '2026-10-24', series, value: '400000' }]) } });
function harness(keys: Record<string, string> = { 'fred-api-key': FRED_KEY, 'eia-api-key': EIA_KEY }, respond?: (url: string) => Response | Promise<Response>) {
  const urls: string[] = [], store: Record<string, string> = { ...keys }; let saved: any, clock = Date.parse('2026-11-07T12:00:00Z');
  const markets = createMarkets({
    secrets: { get: async k => store[k] ?? null, set: async (k, v) => { store[k] = v; }, del: async () => {} },
    cache: { marketSnapshot: () => saved, putMarketSnapshot: v => { saved = v; } }, now: () => clock,
    fetch: (async (u: any) => { const url = String(u); urls.push(url); return (respond ?? (url => new Response(url.includes('api.eia.gov') ? eiaBody() : fredBody())))(url); }) as typeof fetch,
  });
  return { markets, urls, store, tick: (ms: number) => { clock += ms; } };
}

test('a FRED gap is skipped, the change uses the last real close, and rates move in points', async () => {
  const { markets } = harness(); await markets.refresh();
  const { rows } = markets.view(), sp = rows.find(r => r.id === 'SP500')!, ten = rows.find(r => r.id === 'DGS10')!;
  assert.deepEqual([sp.value, sp.prev, sp.change, sp.pct, sp.date], [110, 100, 10, 10, '2026-11-06']);
  assert.deepEqual(sp.points, [95, 100, 110], 'oldest first, gaps left out');
  assert.equal(ten.pct, null); assert.equal(ten.change, 10);
  assert.equal(rows.length, FRED_SERIES.length + EIA_SERIES.length);
});

test('the view says when a fetch is under way', async () => {
  let release!: () => void; const gate = new Promise<void>(ok => { release = ok; });
  const { markets } = harness(undefined, async url => { await gate; return new Response(url.includes('api.eia.gov') ? eiaBody() : fredBody()); });
  assert.equal(markets.view().loading, false);
  const running = markets.refresh(); await new Promise(ok => setTimeout(ok));
  assert.equal(markets.view().loading, true); assert.deepEqual(markets.view().need, [], 'keys were found, so nothing is missing');
  release(); await running; assert.equal(markets.view().loading, false);
});

test('metals and crypto come through with everything else', async () => {
  const { markets } = harness(); await markets.refresh();
  const ids = markets.view().rows.map(r => r.id);
  for (const id of ['NASDAQQGLDI', 'NASDAQQSLVO', 'CBBTCUSD', 'CBETHUSD', 'CBLTCUSD', 'CBBCHUSD', 'NIKKEI225', 'WCESTUS1']) assert.ok(ids.includes(id), id);
});

test('keys only ever go to the two official hosts, and a failure never repeats them', async () => {
  const { markets, urls } = harness(undefined, url => { if (url.includes('series_id=DJIA')) throw new TypeError(`fetch failed for ${url}`); if (url.includes('series_id=DGS2')) return new Response('nope', { status: 500 }); return new Response(url.includes('api.eia.gov') ? eiaBody() : fredBody()); });
  await markets.refresh();
  assert.ok(urls.every(u => /^https:\/\/api\.(stlouisfed\.org\/fred\/series\/observations|eia\.gov\/v2\/petroleum\/sum\/sndw\/data\/)\?/.test(u)));
  assert.ok(urls.filter(u => u.includes('stlouisfed')).every(u => u.includes(FRED_KEY) && !u.includes(EIA_KEY)));
  assert.ok(urls.filter(u => u.includes('eia.gov')).every(u => u.includes(EIA_KEY) && !u.includes(FRED_KEY)));
  const view = markets.view(), shown = JSON.stringify(view);
  assert.deepEqual(view.failed.sort(), ['2-year Treasury', 'Dow Jones'].sort());
  assert.ok(view.rows.some(r => r.id === 'SP500'), 'one bad series does not lose the rest');
  assert.ok(!shown.includes(FRED_KEY) && !shown.includes(EIA_KEY));
});

test('with no keys nothing is fetched and the page is told which to add', async () => {
  const { markets, urls } = harness({ 'eia-api-key': EIA_KEY }); await markets.refresh();
  assert.deepEqual(markets.view().need, ['FRED']);
  assert.ok(urls.every(u => u.includes('eia.gov')));
  assert.deepEqual(harness({}).markets.view().need, ['FRED', 'EIA'], 'before the first refresh');
});

test('last good data survives a failed refresh, and only stale data is fetched again', async () => {
  let down = false;
  const h = harness(undefined, url => { if (down) return new Response('', { status: 503 }); return new Response(url.includes('api.eia.gov') ? eiaBody() : fredBody()); });
  await h.markets.quotes(); const first = h.urls.length; assert.ok(first > 0);
  await h.markets.quotes(); assert.equal(h.urls.length, first, 'fresh enough');
  down = true; h.tick(7 * 3600e3); await h.markets.quotes();
  assert.ok(h.urls.length > first); assert.equal(h.markets.view().rows.find(r => r.id === 'SP500')!.value, 110);
});

test('the briefing gets the same symbols it always read, and no data is unavailable rather than 0%', async () => {
  const { markets } = harness(); const q = await markets.quotes();
  assert.deepEqual(q.map(x => x.sym).sort(), ['^dji', '^ndq', '^spx', 'xauusd']);
  assert.deepEqual([q[0].close, q[0].prevClose, q[0].pct], [110, 100, 10]);
  await assert.rejects(harness({}).markets.quotes(), /Quotes unavailable/);
});

test('keys in the .env file win over Keychain, and never reach the process environment', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'markets-env-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const envFile = join(dir, '.env'), urls: string[] = []; await writeFile(envFile, `# market data\nFRED_API_KEY=${FRED_KEY}\nEIA_API_KEY="${EIA_KEY}"\n`);
  const make = (file: string) => createMarkets({ envFile: file, secrets: { get: async () => 'fromkeychainfromkeychainfromkeych', set: async () => {}, del: async () => {} }, cache: { marketSnapshot: () => undefined, putMarketSnapshot: () => {} }, now: () => 0,
    fetch: (async (u: any) => { urls.push(String(u)); return new Response(String(u).includes('eia.gov') ? eiaBody() : fredBody()); }) as typeof fetch });
  await make(envFile).refresh();
  assert.ok(urls.filter(u => u.includes('stlouisfed')).every(u => u.includes(FRED_KEY)));
  assert.ok(urls.filter(u => u.includes('eia.gov')).every(u => u.includes(EIA_KEY)));
  assert.equal(process.env.FRED_API_KEY, undefined); assert.equal(process.env.EIA_API_KEY, undefined);
  urls.length = 0; await make(join(dir, 'absent')).refresh();
  assert.ok(urls.length && urls.every(u => u.includes('fromkeychain')), 'no file: Keychain still works');
});

test('requests name Helios honestly: FRED hangs on the default client name', async () => {
  const seen: any[] = [];
  const markets = createMarkets({ secrets: { get: async k => k === 'fred-api-key' ? FRED_KEY : EIA_KEY, set: async () => {}, del: async () => {} }, cache: { marketSnapshot: () => undefined, putMarketSnapshot: () => {} },
    fetch: (async (u: any, init: any) => { seen.push(init); return new Response(String(u).includes('eia.gov') ? eiaBody() : fredBody()); }) as typeof fetch });
  await markets.refresh();
  assert.ok(seen.length && seen.every(i => /^Helios\//.test(i.headers['user-agent'])));
});

test('saved keys are checked for shape, stored, and never handed back', async () => {
  const { markets, store } = harness({});
  await assert.rejects(markets.setKeys({ fred: 'short' }), /doesn.t look like a FRED key/);
  await assert.rejects(markets.setKeys({ eia: 'bad key!' }), /doesn.t look like an EIA key/);
  await markets.setKeys({ fred: ` ${FRED_KEY} `, eia: EIA_KEY });
  assert.equal(store['fred-api-key'], FRED_KEY);
  assert.ok(!JSON.stringify(markets.view()).includes(FRED_KEY));
});

const now = Date.parse('2026-10-28T12:00:00Z');
const rss = (items: [string, string][]) => `<?xml version="1.0"?><rss><channel>${items.map(([t, d]) => `<item><title>${t}</title><link>https://example.test/${encodeURIComponent(t)}</link><pubDate>${d}</pubDate></item>`).join('')}</channel></rss>`;

test('an HTML feed is skipped and the others still return; duplicates across feeds collapse', async () => {
  const bodies: Record<string, string> = {
    [FEEDS[0].url]: rss([['Summit ends in agreement', 'Tue, 28 Oct 2026 09:00:00 GMT'], ['Old story', 'Sat, 25 Oct 2026 09:00:00 GMT']]),
    [FEEDS[1].url]: '<!DOCTYPE html><html><body>Service unavailable</body></html>',
    [FEEDS[2].url]: rss([['Summit Ends in Agreement!', 'Tue, 28 Oct 2026 08:00:00 GMT'], ['Storm reaches coast', 'Tue, 28 Oct 2026 07:00:00 GMT']]),
  };
  const items = await headlines({ now, fetch: async u => new Response(bodies[String(u)]) });
  assert.deepEqual(items.map(i => [i.source, i.title]), [['BBC World', 'Summit ends in agreement'], ['PBS NewsHour', 'Storm reaches coast']]);
});
