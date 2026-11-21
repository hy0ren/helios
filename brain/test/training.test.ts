import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { ConnectorCache } from '../src/connector-cache.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { mergeActivities, planWeek, trainingRecords, wellnessLines, type Activity } from '../src/training.ts';
import { createGarmin } from '../src/connectors/garmin.ts';
import { createStrava } from '../src/connectors/strava.ts';

const act = (o: Partial<Activity>): Activity => ({ id: 'x', source: 'strava', sport: 'Run', start: '2026-10-20T11:02:00Z', distM: 8000, durS: 2700, ...o });

test('a Strava run at 06:02 and a Garmin run at 06:05 are one activity with Garmin’s metrics, Strava’s id and kudos', () => {
  const merged = mergeActivities(
    [act({ id: 's1', start: '2026-10-20T11:02:00Z', kudos: 7, distM: 8050 })],
    [act({ id: 'g1', source: 'garmin', start: '2026-10-20T11:05:00Z', distM: 8012, metrics: { trainingLoad: 112, avgHr: 151 } })]);
  assert.equal(merged.length, 1);
  assert.deepEqual([merged[0].id, merged[0].stravaId, merged[0].kudos, merged[0].distM, merged[0].metrics?.trainingLoad], ['g1', 's1', 7, 8012, 112]);
});

test('a ride and a run at the same time stay two; a run 15 minutes apart stays two', () => {
  assert.equal(mergeActivities([act({ id: 's1', sport: 'Bike' })], [act({ id: 'g1', source: 'garmin' })]).length, 2);
  assert.equal(mergeActivities([act({ id: 's1', start: '2026-10-20T11:20:00Z' })], [act({ id: 'g1', source: 'garmin' })]).length, 2);
});

const PLAN = { race: 'Philadelphia Marathon, Nov 22', start: '2026-08-03', weeks: Array.from({ length: 18 }, (_, i) => ({ wk: i + 1, miles: 30 + i, long: 10 + Math.floor(i / 2) })) };

// Weeks are local days, so activity times here are local too (the test runs in any time zone).
const local = (day: number, h: number) => new Date(2026, 9, day, h).toISOString();
test('week 12 of 18 from the plan’s start; weekly miles against the plan', () => {
  assert.deepEqual(planWeek(PLAN, new Date('2026-10-20T12:00:00')), { wk: 12, of: 18 });
  assert.deepEqual(planWeek(PLAN, new Date('2026-07-20T12:00:00')), null, 'before the plan starts');
  const acts = [act({ id: 'r1', start: local(19, 7), distM: 1609.344 * 4 }), act({ id: 'r2', start: local(20, 6), distM: 1609.344 * 6 }),
    act({ id: 'r3', start: local(14, 7), distM: 1609.344 * 10 }), act({ id: 'b1', sport: 'Bike', start: local(18, 22), distM: 1609.344 * 20 })];
  const recs = trainingRecords(PLAN, acts, new Date('2026-10-20T12:00:00')) as any[];
  const run = recs.find(r => r.k === 'Run'), bike = recs.find(r => r.k === 'Bike');
  assert.deepEqual([run.unit, run.now, run.plan, run.note, run.race], ['mi', 10, 41, 'Week 12 of 18', 'Philadelphia Marathon, Nov 22']);
  assert.equal(run.wk.length, 6); assert.equal(run.wk.at(-1), 10, 'last full week (Oct 12–18)');
  assert.match(run.next, /Long run 15 mi/);
  assert.deepEqual([bike.now, bike.wk.at(-1)], [0, 20]);
  assert.ok(recs.every(r => typeof r.id === 'string' && r.createdAt && r.updatedAt));
});

test('the briefing’s wellness lines come from the plan and today’s recovery', () => {
  assert.deepEqual(wellnessLines(PLAN, { bodyBattery: 72, hrv: 68 }, new Date('2026-10-20T12:00:00')),
    ['Week 12 of 18: 41 mi planned, long run 15 mi', 'Recovery: body battery 72, HRV 68 ms']);
  assert.deepEqual(wellnessLines(null, null, new Date()), []);
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'training-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')), cache = new ConnectorCache(join(dir, 'index.db'));
  return { vault, log, index, cache };
}

test('a Garmin script failure is a connector need with the script’s error; Strava activities are still shown', async () => {
  const f = await fixture();
  f.cache.putActivities('strava', [act({ id: 's1' })]);
  const secrets = { get: async () => '{"email":"d@example.com","password":"pw"}', set: async () => {}, del: async () => {} };
  const garmin = createGarmin({ cache: f.cache, run: async (input: string) => { assert.match(input, /"password":"pw"/); throw Object.assign(new Error('exit 2'), { stderr: 'Login failed: Garmin asked for MFA\nTraceback secret stuff' }); } });
  await assert.rejects(garmin.definition.sync({ ...f, secrets }), (e: any) => e instanceof NeedsSignIn && e.need === 'Garmin: Login failed: Garmin asked for MFA');
  assert.deepEqual(f.cache.activities().map(a => a.id), ['s1']);
  const none = { ...secrets, get: async () => null };
  await assert.rejects(garmin.definition.sync({ ...f, secrets: none }), (e: any) => e instanceof NeedsSignIn && /\.env/.test(e.need));
});

test('Garmin export: activities to the cache, daily metrics onto the day’s Wellness note', async () => {
  const f = await fixture();
  const out = { activities: [{ id: 'g9', sport: 'Run', start: '2026-10-20T11:05:00Z', distM: 8000, durS: 2650, metrics: { trainingLoad: 98 } }],
    days: [{ date: '2026-10-20', hrv: 66, sleepMin: 410, bodyBattery: 71, trainingLoad: 640 }] };
  const secrets = { get: async () => '{"email":"d@example.com","password":"pw"}', set: async () => {}, del: async () => {} };
  await createGarmin({ cache: f.cache, run: async () => JSON.stringify(out) }).definition.sync({ ...f, secrets });
  assert.deepEqual(f.cache.activities().map(a => [a.id, a.source]), [['g9', 'garmin']]);
  const n = await f.vault.read('Pillars/Wellness/Daily/2026-10-20.md');
  assert.deepEqual((n.fm as any).garmin, { hrv: 66, sleepMin: 410, bodyBattery: 71, trainingLoad: 640 });
  assert.equal(n.fm.sensitivity, 'local');
});

test('Strava: OAuth tokens in the Keychain, activities to the cache, 401 → need', async () => {
  const f = await fixture();
  const store = new Map([['strava-client', '{"client_id":"123","client_secret":"shh"}']]);
  const secrets = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } };
  let status = 200;
  const fetcher = async (u: string, init?: any) => {
    const url = new URL(u);
    if (url.pathname === '/oauth/token') {
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get('client_secret'), 'shh');
      return Response.json({ access_token: 'at', refresh_token: 'rt', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'Bearer' });
    }
    assert.equal(init.headers.authorization, 'Bearer at');
    if (status !== 200) return new Response('{}', { status });
    return Response.json(url.searchParams.get('page') === '1' ? [{ id: 77, sport_type: 'Run', start_date: '2026-10-20T11:02:00Z', distance: 8050, moving_time: 2700, kudos_count: 7 }] : []);
  };
  const strava = createStrava({ secrets, cache: f.cache, fetch: fetcher as never, redirectUri: 'http://127.0.0.1:4100/oauth/strava/callback' });
  const url = new URL(await strava.connect());
  assert.equal(url.origin + url.pathname, 'https://www.strava.com/oauth/authorize');
  assert.equal(url.searchParams.get('scope'), 'activity:read_all');
  await assert.rejects(strava.callback(new URLSearchParams({ state: 'forged', code: 'c' })), /Strava/);
  await strava.callback(new URLSearchParams({ state: url.searchParams.get('state')!, code: 'c', scope: 'read,activity:read_all' }));
  assert.equal(JSON.parse(store.get('strava-tokens')!).refresh, 'rt');
  await strava.definition.sync({ ...f, secrets });
  assert.deepEqual(f.cache.activities().map(a => [a.id, a.sport, a.kudos]), [['77', 'Run', 7]]);
  status = 401;
  await assert.rejects(strava.definition.sync({ ...f, secrets }), NeedsSignIn);
});

test('GET /api/strava/connect and the Strava callback (TCP only)', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Authenticator, Client } = await import('./helpers/authenticator.ts');
  const f = await fixture(); const dir = join(f.vault.root, '..');
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const calls: string[] = [];
  const strava = { connect: async () => 'https://www.strava.com/oauth/authorize?x=1', callback: async (p: URLSearchParams) => { calls.push(p.get('code')!); } };
  const srv = await startServer({ config: { vault: dir, root: f.vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault: f.vault, log: f.log, index: f.index, policy: createPolicy(f.log), appDir, probe: async () => true, strava });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  assert.equal((await mac.get('/api/strava/connect')).status, 401);
  await mac.register(new Authenticator());
  assert.deepEqual((await mac.get('/api/strava/connect')).body, { url: 'https://www.strava.com/oauth/authorize?x=1' });
  const cb = await mac.get('/oauth/strava/callback?state=s&code=abc&scope=activity:read_all');
  assert.equal(cb.status, 200); assert.deepEqual(calls, ['abc']);
});

test('no plan and no activities: no training records (the page shows its empty state)', () => {
  assert.deepEqual(trainingRecords(null, [], new Date()), []);
  assert.deepEqual((trainingRecords(null, [act({ id: 'r', sport: 'Swim' })], new Date()) as any[]).map(r => r.k), ['Swim'], 'only sports with activities, until there is a plan');
});

test('weeks are calendar weeks across DST: Sunday 23:30 is last week, Monday 00:30 is this week (run with TZ=America/New_York)', () => {
  const plan = { ...PLAN, start: '2026-01-05' }, now = new Date(2026, 2, 25, 12);
  const acts = [act({ id: 'sun', start: new Date(2026, 2, 22, 23, 30).toISOString(), distM: 1609.344 * 3 }),
    act({ id: 'mon', start: new Date(2026, 2, 23, 0, 30).toISOString(), distM: 1609.344 * 5 })];
  const run = (trainingRecords(plan, acts, now) as any[]).find(r => r.k === 'Run');
  assert.deepEqual([run.now, run.wk.at(-1)], [5, 3]);
});
