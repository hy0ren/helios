import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWeather, dailyFrom, CITIES } from '../src/weather.ts';

const KEY = 'abcdef0123456789abcdef0123456789', sky = [{ description: 'broken clouds', icon: '04d' }];
const current = { name: 'Chicago', coord: { lat: 41.85, lon: -87.65 }, timezone: 0, sys: { country: 'US', sunrise: 1, sunset: 2 }, main: { temp: 40.4, feels_like: 36.6, humidity: 88, pressure: 1020 }, visibility: 16093, weather: sky, wind: { speed: 7.2 } };
const forecast = { list: [52.2, 38.1, 45, 47, 44, 43, 41, 42, 99].map((temp, i) => ({ dt: 1_794_200_000 + i * 10800, pop: i === 1 ? 0.4 : 0, weather: sky, main: { temp } })) };
const body = (url: string) => new Response(JSON.stringify(url.includes('/forecast') ? forecast : current));

const ENV_KEY = '0123456789abcdef0123456789abcdef';

function harness(respond: (url: string) => Response = body, env = `OPENWEATHER_API_KEY=${KEY}\n`) {
  const store: Record<string, string> = {}, calls: { url: string; key: string }[] = []; let clock = 1_000_000;
  const envFile = join(mkdtempSync(join(tmpdir(), 'helios-weather-')), '.env');
  writeFileSync(envFile, env);
  const listFile = join(mkdtempSync(join(tmpdir(), 'helios-weather-list-')), 'weather.json');
  const weather = createWeather({
    envFile, listFile,
    secrets: { get: async k => store[k] ?? null, set: async (k, v) => { store[k] = v; }, del: async () => {} }, now: () => clock, sleep: async ms => { clock += ms; },
    fetch: (async (u: any, init: any) => { const url = String(u); calls.push({ url, key: init.headers['x-api-key'] }); return respond(url); }) as typeof fetch,
  });
  return { weather, store, calls, listFile, tick: (ms: number) => { clock += ms; }, at: () => clock };
}
const inCity = (url: string, city: string) => decodeURIComponent(url).includes(`q=${city}&`);

test('asks for the .env key until there is one, and saving a city needs it', async () => {
  const { weather, calls, store } = harness(body, '');
  assert.deepEqual(await weather.view(), { need: 'setup' });
  assert.deepEqual(await weather.cities(), { need: 'setup' });
  await assert.rejects(weather.setup({ city: 'Chicago' }), /OPENWEATHER_API_KEY/);
  assert.equal(calls.length, 0); assert.deepEqual(store, {});
});

test('reads now plus the next 24 hours, with the key only in a header', async () => {
  const { weather, store, calls } = harness();
  const view = await weather.setup({ city: ' Chicago, IL, US ' });
  assert.deepEqual([view.city, view.lat, view.lon, view.temp, view.feels, view.desc, view.low, view.high, view.visibility], ['Chicago', 41.85, -87.65, 40, 37, 'Broken clouds', 38, 52, 10]);
  assert.equal(view.hours.length, 8);
  assert.equal(JSON.parse(store.openweather).city, 'Chicago, IL, US');
  assert(calls.every(c => c.key === KEY && !c.url.includes(KEY)));
});

test('only the city is saved; a key in the request or the Keychain is never used', async () => {
  const { weather, store, calls } = harness();
  assert.deepEqual(await weather.view(), { need: 'city' });
  await weather.setup({ key: ENV_KEY, city: 'Chicago' } as { city: string });
  assert.deepEqual(JSON.parse(store.openweather), { city: 'Chicago' });
  store.openweather = JSON.stringify({ key: ENV_KEY, city: 'Boston' });
  await weather.cities(); await weather.view();
  assert(calls.every(c => c.key === KEY));
});

test('a rejected key or unknown city stores nothing', async () => {
  for (const [status, words] of [[401, /accept/], [404, /find that city/]] as const) {
    const { weather, store } = harness(() => new Response('{}', { status }));
    await assert.rejects(weather.setup({ city: 'Nowhere' }), words);
    assert.deepEqual(store, {});
  }
});

test('caches for ten minutes, then keeps the last reading through an outage', async () => {
  let down = false;
  const h = harness(url => down ? new Response('{}', { status: 500 }) : body(url));
  await h.weather.setup({ city: 'Chicago' });
  await h.weather.view();
  assert.equal(h.calls.length, 2);
  h.tick(11 * 60_000); down = true;
  assert.equal(((await h.weather.view()) as { temp: number }).temp, 40);
  assert.equal(h.calls.length, 4);
});

test('the board lists home first, once, and survives one city failing', async () => {
  const named = (url: string, name: string) => new Response(JSON.stringify(url.includes('/forecast') ? forecast : { ...current, name }));
  const h = harness(url => {
    if (inCity(url, 'Moscow,RU')) return new Response('{}', { status: 500 });
    const hit = CITIES.find(c => inCity(url, c));
    return named(url, hit ? hit.split(',')[0] : 'Chicago');
  });
  await h.weather.setup({ city: 'Chicago, IL, US' });
  const r = await h.weather.cities() as { cities: { city: string; home: boolean }[] };
  assert.equal(r.cities[0].city, 'Chicago'); assert.equal(r.cities[0].home, true);
  assert.equal(r.cities.filter(c => c.city === 'Chicago').length, 1, 'home is also on the list, shown once');
  assert.equal(r.cities.length, CITIES.length - 1, 'every city but the failed one');
  assert(!r.cities.some(c => c.city === 'Moscow'));
});

test('days follow the city’s own calendar and drop a stub last day', () => {
  const start = Date.UTC(2026, 10, 9, 21) / 1000;   // 21:00 UTC; in Tokyo (+9h) that is already 06:00 on the 10th
  const list = Array.from({ length: 12 }, (_, i) => ({ dt: start + i * 10800, pop: i === 0 ? 0.7 : 0.1, weather: sky, main: { temp: 50 + i } }));
  const utc = dailyFrom(list, 0, 48), tokyo = dailyFrom(list, 32400, 48);
  assert.equal(utc[0].date, '2026-11-09'); assert.equal(tokyo[0].date, '2026-11-10');
  assert.equal(utc[0].low, 48, 'today includes the current temperature'); assert.equal(utc[0].pop, 70);
  assert.deepEqual(utc.map(d => d.date), ['2026-11-09', '2026-11-10'], 'the 11th has only three slots, so it is dropped');
});

test('weather here rounds the coordinates before fetching and caching', async () => {
  const h = harness(body);
  const r = await h.weather.view({ lat: '41.8812', lon: '-87.6279' }) as { here: boolean };
  assert.equal(r.here, true);
  assert(h.calls.every(c => c.url.includes('?lat=41.88&lon=-87.63&units=imperial')));
  await h.weather.view({ lat: 41.8779, lon: -87.6321 });
  assert.equal(h.calls.length, 2, 'the same rounded spot is one cache entry');
  for (const at of [{ lat: '91', lon: '0' }, { lat: '41', lon: null }, { lat: '', lon: '' }, { lat: 'x', lon: '1' }, { lat: 'Infinity', lon: '1' }])
    await assert.rejects(h.weather.view(at), /^Error: Bad location$/);
});

test('the board puts here first, merged with home when they are the same city', async () => {
  const h = harness(url => inCity(url, 'Tokyo,JP') ? new Response(JSON.stringify(url.includes('/forecast') ? forecast : { ...current, name: 'Tokyo', sys: { country: 'JP' } })) : body(url));
  const bare = await h.weather.cities() as { cities: { city: string; home: boolean; here: boolean }[] };
  assert(bare.cities.every(c => !c.home && !c.here), 'no home and no coordinates still shows the board');
  await h.weather.setup({ city: 'Chicago' });
  const r = await h.weather.cities({ lat: 41.88, lon: -87.63 }) as typeof bare;
  assert.deepEqual([r.cities[0].city, r.cities[0].here, r.cities[0].home], ['Chicago', true, true]);
  assert.equal(r.cities.filter(c => c.city === 'Chicago').length, 1);
  assert(r.cities.slice(1).every(c => !c.here && !c.home));
  const home = await h.weather.view() as { here: boolean; city: string };
  assert.deepEqual([home.city, home.here], ['Chicago', false]);
});

test('a failing place waits a minute before asking again, and a new city keeps the board cached', async () => {
  let down = true;
  const { weather, calls, tick } = harness(url => down && inCity(url, 'Tokyo,JP') ? new Response('', { status: 500 }) : body(url));
  await weather.setup({ city: 'Chicago' });
  await weather.cities();
  const asked = () => calls.filter(c => inCity(c.url, 'Tokyo,JP')).length, first = asked();
  await weather.cities();
  assert.equal(asked(), first);
  down = false; tick(61_000);
  await weather.cities();
  assert.ok(asked() > first);
  const before = calls.length;
  await weather.setup({ city: 'Boston' });
  await weather.cities();
  assert.equal(calls.length - before, 2);   // only Boston's own check; the board stays warm
});

test('the board list is editable: new names are checked, saved to its file, and reset brings back the defaults', async () => {
  const h = harness(url => inCity(url, 'Atlantis') ? new Response('{}', { status: 404 }) : body(url));
  await assert.rejects(h.weather.setCities({ cities: ['Berlin, DE', 'Atlantis'] }), /couldn’t find "Atlantis"/);
  assert.deepEqual(await h.weather.setCities({ cities: ['Berlin, DE', ' berlin,de ', 'Tokyo,JP'] }), { list: ['Berlin,DE', 'Tokyo,JP'] });
  assert.deepEqual(JSON.parse(readFileSync(h.listFile, 'utf8')), { cities: ['Berlin,DE', 'Tokyo,JP'] });
  const r = await h.weather.cities() as { list: string[]; cities: { q?: string }[] };
  assert.deepEqual(r.list, ['Berlin,DE', 'Tokyo,JP']);
  assert(r.cities.every(c => c.q && r.list.includes(c.q)));
  await assert.rejects(h.weather.setCities({ cities: Array.from({ length: 41 }, (_, i) => `City ${i}`) }), /40 cities/);
  assert.deepEqual(await h.weather.setCities({ reset: true }), { list: CITIES });
  assert.deepEqual((await h.weather.cities() as { list: string[] }).list, CITIES);
});

test('OpenWeather is asked at most 55 times a minute, and a slow board answers with what it has', async () => {
  const h = harness();
  await h.weather.setup({ city: 'Chicago' });
  const start = h.at();
  await h.weather.cities();
  const firstMinute = h.calls.filter((_, i) => i < 55).length;
  assert.equal(firstMinute, 55); assert(h.at() - start >= 60_000, 'the 56th call waited for the window');
  let hold: (() => void) | undefined;
  const slow = harness(url => { if (inCity(url, 'Tokyo,JP')) return new Promise<Response>(ok => { hold = () => ok(body(url)); }) as unknown as Response; return body(url); });
  const r = await slow.weather.cities() as { cities: unknown[]; pending: number };
  assert.equal(r.pending, 1); hold!();
});

test('an empty board with no home or here city returns an empty list, not a crash', async () => {
  const h = harness();
  writeFileSync(h.listFile, JSON.stringify({ cities: [] }));
  assert.deepEqual(await h.weather.cities(), { cities: [], list: [], pending: 0 });
});
