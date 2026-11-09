import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWeather, dailyFrom, CITIES } from '../src/weather.ts';

const KEY = 'abcdef0123456789abcdef0123456789', sky = [{ description: 'broken clouds', icon: '04d' }];
const current = { name: 'Chicago', timezone: 0, sys: { country: 'US', sunrise: 1, sunset: 2 }, main: { temp: 40.4, feels_like: 36.6, humidity: 88, pressure: 1020 }, visibility: 16093, weather: sky, wind: { speed: 7.2 } };
const forecast = { list: [52.2, 38.1, 45, 47, 44, 43, 41, 42, 99].map((temp, i) => ({ dt: 1_794_200_000 + i * 10800, pop: i === 1 ? 0.4 : 0, weather: sky, main: { temp } })) };
const body = (url: string) => new Response(JSON.stringify(url.includes('/forecast') ? forecast : current));

function harness(respond: (url: string) => Response = body) {
  const store: Record<string, string> = {}, calls: { url: string; key: string }[] = []; let clock = 1_000_000;
  const weather = createWeather({
    secrets: { get: async k => store[k] ?? null, set: async (k, v) => { store[k] = v; }, del: async () => {} }, now: () => clock,
    fetch: (async (u: any, init: any) => { const url = String(u); calls.push({ url, key: init.headers['x-api-key'] }); return respond(url); }) as typeof fetch,
  });
  return { weather, store, calls, tick: (ms: number) => { clock += ms; } };
}
const inCity = (url: string, city: string) => decodeURIComponent(url).includes(`q=${city}&`);

test('asks for setup until a key and city are saved', async () => {
  const { weather, calls } = harness();
  assert.deepEqual(await weather.view(), { need: 'setup' });
  assert.deepEqual(await weather.cities(), { need: 'setup' });
  assert.equal(calls.length, 0);
});

test('reads now plus the next 24 hours, with the key only in a header', async () => {
  const { weather, store, calls } = harness();
  const view = await weather.setup({ key: KEY, city: ' Chicago, IL, US ' });
  assert.deepEqual([view.city, view.temp, view.feels, view.desc, view.low, view.high, view.visibility], ['Chicago', 40, 37, 'Broken clouds', 38, 52, 10]);
  assert.equal(view.hours.length, 8);
  assert.equal(JSON.parse(store.openweather).city, 'Chicago, IL, US');
  assert(calls.every(c => c.key === KEY && !c.url.includes(KEY)));
});

test('changing city keeps the saved key', async () => {
  const { weather, store } = harness();
  await weather.setup({ key: KEY, city: 'Chicago' });
  await weather.setup({ city: 'Boston' });
  assert.deepEqual(JSON.parse(store.openweather), { key: KEY, city: 'Boston' });
});

test('a rejected key or unknown city stores nothing', async () => {
  for (const [status, words] of [[401, /accept/], [404, /find that city/]] as const) {
    const { weather, store } = harness(() => new Response('{}', { status }));
    await assert.rejects(weather.setup({ key: KEY, city: 'Nowhere' }), words);
    assert.deepEqual(store, {});
  }
  await assert.rejects(harness().weather.setup({ key: 'nope', city: 'Chicago' }), /look like/);
});

test('caches for ten minutes, then keeps the last reading through an outage', async () => {
  let down = false;
  const h = harness(url => down ? new Response('{}', { status: 500 }) : body(url));
  await h.weather.setup({ key: KEY, city: 'Chicago' });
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
  await h.weather.setup({ key: KEY, city: 'Chicago, IL, US' });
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
