import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRealEstate, summarize, REGIONS, FILES } from '../src/connectors/real-estate.ts';

const start = Date.parse('2026-11-10T12:00:00Z');
const dates = ['2025-09-30', '2026-07-31', '2026-08-31', '2026-09-30'];
function fixture(file: any, omit = '', older = false) {
  const head = ['RegionID', 'RegionName', 'RegionType', 'StateName', ...dates].join(',');
  const rows = REGIONS.filter((r: any) => r.geo === file.geo && r.id !== omit).map((r: any) => [r.regionId, JSON.stringify(r.match), r.geo === 'metro' ? 'msa' : r.geo, r.state, 100, 110, '', older ? '' : 120].join(','));
  return [head, '999,"Orange County",county,FL,1,1,1,1', ...rows].join('\r\n');
}
function harness() {
  let clock = start, down = '', omit = '', older = false; const calls: string[] = [];
  const c = createRealEstate({ now: () => clock, fetch: async (url: any) => {
    calls.push(String(url)); const file = FILES.find((f: any) => f.url === String(url))!;
    if (file.id === down) return new Response('private upstream failure', { status: 503 });
    const bytes = new TextEncoder().encode(fixture(file, omit, older && file.id === 'cityCondos'));
    // Split inside quoted names and CRLFs to check streamed decoding.
    return new Response(new ReadableStream({ start(controller) { for (let n = 0; n < bytes.length; n += 7) controller.enqueue(bytes.slice(n, n + 7)); controller.close(); } }));
  } });
  return { c, calls, tick: (n: number) => clock += n, down: (id: string) => down = id, omit: (id: string) => omit = id, older: () => older = true };
}

test('all eight regions retain exact geography, housing types and dates', async () => {
  const h = harness(), v = await h.c.view(); assert.equal(v.regions.length, 8);
  const irvine = v.regions.find((r: any) => r.id === 'irvine')!;
  assert.equal(irvine.home.value, 120); assert.equal(irvine.home.date, '2026-09-30');
  assert.equal(irvine.home.mom, null); assert.ok(Math.abs(irvine.home.yoy - 20) < 1e-8);
  assert.equal(irvine.rent.kind, 'All rental types'); assert.equal(irvine.apartmentRent, null);
  const sj = v.regions.find((r: any) => r.id === 'silicon-valley')!;
  assert.equal(sj.apartmentRent.kind, 'Multifamily apartment asking rent'); assert.match(sj.scope, /San Jose/);
  assert.match(v.regions.find((r: any) => r.id === 'orange-county')!.scope, /County/);
});
test('exact prior-month and prior-year periods are required; zero and missing prices are not observations', () => {
  const v = summarize([{ date: '2025-09-30', value: 100 }, { date: '2026-08-31', value: 110 }, { date: '2026-09-30', value: 121 }]);
  assert.ok(Math.abs(v.mom! - 10) < 1e-8); assert.ok(Math.abs(v.yoy! - 21) < 1e-8);
  const h = summarize([{ date: '2026-07-31', value: 100 }, { date: '2026-09-30', value: 121 }]);
  assert.equal(h.mom, null); assert.equal(h.yoy, null);
});
test('requests share one load per file and a daily cache', async () => {
  const h = harness(); await Promise.all([h.c.view(), h.c.view()]); assert.equal(h.calls.length, FILES.length);
  h.tick(23 * 3600e3); await h.c.view(); assert.equal(h.calls.length, FILES.length);
  h.tick(2 * 3600e3); await h.c.view(); assert.equal(h.calls.length, FILES.length * 2);
});
test('a failed dataset retains last good rows and timestamps, without blocking other data', async () => {
  const h = harness(), first = await h.c.view(), old = first.regions[0].condo;
  h.down('cityCondos'); h.tick(25 * 3600e3); const next = await h.c.view();
  assert.equal(next.regions[0].condo.status, 'stale'); assert.equal(next.regions[0].condo.fetchedAt, old.fetchedAt);
  assert.equal(next.regions[0].home.status, 'ok');
  const n = h.calls.length; await h.c.view(); assert.equal(h.calls.length, n);
  h.tick(3600e3 + 1); await h.c.view(); assert.equal(h.calls.length, n + 1);
  assert.ok(!JSON.stringify(next).includes('private upstream'));
});
test('a missing row never replaces that region with another state or drops good history', async () => {
  const h = harness(); await h.c.view(); h.omit('orange-county'); h.tick(25 * 3600e3);
  const v = await h.c.view(), oc = v.regions.find((r: any) => r.id === 'orange-county')!;
  assert.equal(oc.home.status, 'stale'); assert.equal(oc.home.value, 120);
});
test('cold failures and absent series are explicit; source dates are distinct from fetch dates', async () => {
  const h = harness(); h.down('cityCondos'); const v = await h.c.view();
  assert.equal(v.regions[0].condo.value, null); assert.equal(v.regions[0].condo.status, 'unavailable');
  h.tick(200 * 86400e3); const dated = await h.c.view(); assert.equal(dated.regions[0].home.outdated, true);
  assert.notEqual(dated.regions[0].home.date, dated.regions[0].home.fetchedAt.slice(0, 10));
});
test('invalid CSV schemas fail closed and do not fabricate observations', async () => {
  const c = createRealEstate({ fetch: async () => new Response('RegionID,RegionName\n52650,Irvine') });
  const v = await c.view(); assert.ok(v.regions.every((r: any) => r.home.status === 'unavailable'));
});

test('a truncated or regressed source cannot replace newer last-good figures', async () => {
  const h = harness(); await h.c.view(); h.older(); h.tick(25 * 3600e3);
  const v = await h.c.view(); assert.equal(v.regions[0].condo.status, 'stale'); assert.equal(v.regions[0].condo.value, 120);
});
test('matching a numeric region id still requires the right state and geographic type', async () => {
  const c = createRealEstate({ now: () => start, fetch: async (url: any) => {
    const file = FILES.find((f: any) => f.url === String(url))!;
    return new Response(fixture(file).replace('1286,"Orange County",county,CA', '1286,"Orange County",county,FL'));
  } });
  const v = await c.view(); assert.equal(v.regions[1].home.status, 'unavailable'); assert.equal(v.regions[0].home.status, 'ok');
});
