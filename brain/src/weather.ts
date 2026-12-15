import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import type { Secrets } from './secrets.ts';

const API = 'https://api.openweathermap.org/data/2.5', ITEM = 'openweather', FRESH = 10 * 60_000, RETRY = 60_000;
const SLOTS = 8; // 3-hour forecast slots, so hours and the low/high cover the next 24 hours
const MIN_DAY_SLOTS = 4; // the forecast's last calendar day is often a stub; a low/high from one or two slots would mislead

// The board until Daniel edits it: his cities, then the world's tech, finance and travel hubs. Two calls each, paced by `pace`.
export const CITIES = ['Tokyo,JP', 'Seoul,KR', 'New York,NY,US', 'Los Angeles,CA,US', 'San Francisco,CA,US', 'Mountain View,CA,US', 'London,GB', 'Shanghai,CN', 'Beijing,CN', 'Moscow,RU', 'Paris,FR', 'Boston,MA,US', 'Miami,FL,US', 'Chicago,IL,US', 'Shenzhen,CN', 'Hong Kong,HK', 'Singapore,SG', 'Taipei,TW', 'Amsterdam,NL',
  'Seattle,WA,US', 'Austin,TX,US', 'Washington,DC,US', 'Toronto,CA', 'Vancouver,CA', 'Mexico City,MX', 'São Paulo,BR', 'Berlin,DE', 'Zurich,CH', 'Stockholm,SE', 'Dubai,AE', 'Mumbai,IN', 'Bengaluru,IN', 'Sydney,AU', 'Osaka,JP'];
const MAX_CITIES = 40, PER_MINUTE = 55, WAIT = 6000;   // OpenWeather's free tier allows 60 calls a minute

export interface Reading {
  city: string; country: string; lat: number; lon: number; temp: number; feels: number; desc: string; icon: string; low: number; high: number; humidity: number; wind: number; pressure: number; visibility: number | null; sunrise: number; sunset: number; tz: number;
  hours: { at: number; temp: number; pop: number; icon: string }[];
  days: { date: string; low: number; high: number; pop: number; icon: string; desc: string }[];
}
type Saved = { city?: string };
type Need = { need: 'setup' | 'city' };
type At = { lat: unknown; lon: unknown };
const sentence = (s: unknown) => { const t = String(s ?? ''); return t.charAt(0).toUpperCase() + t.slice(1); };
const pct = (p: unknown) => Math.round(Number(p ?? 0) * 100);

// One entry per calendar day in the city's own time zone; the day's sky is the slot nearest early afternoon.
export function dailyFrom(list: any[], tz: number, currentTemp: number): Reading['days'] {
  const local = (dt: number) => new Date((dt + tz) * 1000), byDate = new Map<string, any[]>();
  for (const x of list) { const d = local(x.dt).toISOString().slice(0, 10); byDate.set(d, [...(byDate.get(d) ?? []), x]); }
  return [...byDate].filter(([, s], i) => i === 0 || s.length >= MIN_DAY_SLOTS).map(([date, s], i) => {
    const temps = [...(i === 0 ? [currentTemp] : []), ...s.map(x => Math.round(x.main.temp))];
    const noon = s.reduce((a, b) => Math.abs(local(b.dt).getUTCHours() - 13) < Math.abs(local(a.dt).getUTCHours() - 13) ? b : a);
    return { date, low: Math.min(...temps), high: Math.max(...temps), pop: Math.max(...s.map(x => pct(x.pop))), icon: String(noon.weather?.[0]?.icon ?? ''), desc: sentence(noon.weather?.[0]?.description) };
  });
}

const num = (v: unknown) => typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
// Rounded to two places (about a kilometre) before anything is fetched or cached: precise enough for weather, no more.
function spot(at: At) {
  const [lat, lon] = [num(at.lat), num(at.lon)].map(n => Math.round(n * 100) / 100);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Bad location');
  return `lat=${lat}&lon=${lon}`;
}
const named = (city: string) => `q=${encodeURIComponent(city)}`;

// OpenWeather, read only. The key comes only from the repo's .env (OPENWEATHER_API_KEY) and goes in a header, never the URL. The secret item `openweather` (.env OPENWEATHER) holds just the home city.
// The board's cities live in `listFile` (not secret, so not .env); no file means the default CITIES.
export function createWeather(o: { secrets: Secrets; envFile?: string; listFile?: string; fetch?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void> }) {
  const get = o.fetch ?? fetch, now = o.now ?? Date.now, sleep = o.sleep ?? ((ms: number) => new Promise<void>(ok => setTimeout(ok, ms)));
  // ponytail: one sliding window for the whole brain; enough for one person's board.
  const sent: number[] = [];
  async function pace() {
    for (;;) {
      while (sent.length && now() - sent[0] >= 60_000) sent.shift();
      if (sent.length < PER_MINUTE) { sent.push(now()); return; }
      await sleep(60_000 - (now() - sent[0]) + 50);
    }
  }
  let cache = new Map<string, { at: number; value?: Reading; pending?: Promise<Reading>; failed?: { at: number; error: unknown } }>();

  // `where` is the query (a city or rounded coordinates) and the cache key.
  const call = async (path: string, key: string, where: string) => {
    await pace();
    const r = await get(`${API}/${path}?${where}&units=imperial`, { signal: AbortSignal.timeout(8000), redirect: 'error', headers: { 'x-api-key': key } });
    if (r.status === 401) throw new Error('OpenWeather didn’t accept that key. New keys can take a couple of hours to start working.');
    if (r.status === 404) throw new Error('OpenWeather couldn’t find that city. Try "Chicago, IL, US".');
    if (!r.ok) throw new Error(`OpenWeather answered ${r.status}`);
    return r.json() as Promise<any>;
  };
  async function load(key: string, where: string): Promise<Reading> {
    const [c, next] = await Promise.all([call('weather', key, where), call('forecast', key, where)]);
    const tz = Number(c.timezone ?? 0), temp = Math.round(c.main.temp), upcoming = next.list.slice(0, SLOTS);
    const temps = [temp, ...upcoming.map((x: any) => Math.round(x.main.temp))];
    return {
      city: String(c.name), country: String(c.sys?.country ?? ''), lat: Number(c.coord?.lat ?? 0), lon: Number(c.coord?.lon ?? 0), temp, feels: Math.round(c.main.feels_like), desc: sentence(c.weather?.[0]?.description), icon: String(c.weather?.[0]?.icon ?? ''),
      low: Math.min(...temps), high: Math.max(...temps), humidity: Math.round(c.main.humidity), wind: Math.round(c.wind?.speed ?? 0), pressure: Math.round(c.main.pressure),
      visibility: typeof c.visibility === 'number' ? Math.round(c.visibility / 160.934) / 10 : null, sunrise: Number(c.sys?.sunrise ?? 0), sunset: Number(c.sys?.sunset ?? 0), tz,
      hours: upcoming.map((x: any) => ({ at: x.dt, temp: Math.round(x.main.temp), pop: pct(x.pop), icon: String(x.weather?.[0]?.icon ?? '') })),
      days: dailyFrom(next.list, tz, temp),
    };
  }
  async function read(key: string, where: string, readings: typeof cache): Promise<Reading> {
    const c = readings.get(where) ?? { at: 0 };
    readings.set(where, c);
    if (c.value && now() - c.at < FRESH) return c.value;
    if (!c.value && c.failed && now() - c.failed.at < RETRY) throw c.failed.error;   // a failing place waits a minute, so retries can't burn through the rate limit
    c.pending ??= load(key, where).then(v => { c.value = v; c.at = now(); c.failed = undefined; return v; }).finally(() => { c.pending = undefined; });   // phone and desktop opening at once share one fetch
    try { return await c.pending; } catch (e) { c.failed = { at: now(), error: e }; if (c.value) return c.value; throw e; }   // a stale reading beats a blank page
  }
  const saved = async (): Promise<Saved> => { const raw = await o.secrets.get(ITEM); return raw ? JSON.parse(raw) : {}; };
  // Parsed on each use rather than loaded into process.env, which every agent the brain starts would inherit.
  const fromFile = async () => o.envFile ? parseEnv(await readFile(o.envFile, 'utf8').catch(() => '')).OPENWEATHER_API_KEY?.trim() : undefined;
  async function configured() {
    // A secrets read can overlap setup. Keep the settings and cache from the same generation.
    while (true) {
      const readings = cache, s = await saved(), key = await fromFile();
      if (readings === cache) return { readings, key, city: s.city };
    }
  }

  async function board(): Promise<string[]> {
    if (!o.listFile) return CITIES;
    try { const v = JSON.parse(await readFile(o.listFile, 'utf8')); if (Array.isArray(v?.cities) && v.cities.every((c: unknown) => typeof c === 'string')) return v.cities; } catch {}
    return CITIES;
  }

  return {
    // With coordinates, the weather where Daniel is; without, at home.
    async view(at?: At): Promise<(Reading & { here: boolean }) | Need> {
      const here = at && spot(at), { readings, key, city } = await configured();
      if (!key) return { need: 'setup' };
      if (here) return { ...await read(key, here, readings), here: true };
      return city ? { ...await read(key, named(city), readings), here: false } : { need: 'city' };
    },
    // Here, then home, then the board; one city failing leaves the rest standing. Whatever isn't in within a few seconds keeps
    // loading in the background and is counted in `pending`, so the page can ask again instead of waiting on the rate limit.
    async cities(at?: At): Promise<{ cities: (Reading & { home: boolean; here: boolean; q?: string })[]; list: string[]; pending: number } | Need> {
      const here = at && spot(at), { readings, key, city } = await configured();
      if (!key) return { need: 'setup' };
      const list = await board();
      const places: { where: string; here: boolean; home: boolean; q?: string }[] = [...(here ? [{ where: here, here: true, home: false }] : []), ...(city ? [{ where: named(city), here: false, home: true }] : []), ...list.map(q => ({ where: named(q), here: false, home: false, q }))];
      const done: (PromiseSettledResult<Reading> | undefined)[] = places.map(() => undefined);
      const all = Promise.all(places.map((p, i) => read(key, p.where, readings).then(value => { done[i] = { status: 'fulfilled', value }; }, reason => { done[i] = { status: 'rejected', reason }; })));
      let waited: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([all, new Promise<void>(ok => { waited = setTimeout(ok, WAIT); })]);
      clearTimeout(waited);
      const seen = new Map<string, Reading & { home: boolean; here: boolean; q?: string }>();
      let pending = 0;
      done.forEach((r, i) => {
        if (!r) { pending++; return; }
        if (r.status !== 'fulfilled') return;
        const p = places[i], id = `${r.value.city},${r.value.country}`, was = seen.get(id);
        if (was) { was.home ||= p.home; was.here ||= p.here; was.q ??= p.q; } else seen.set(id, { ...r.value, home: p.home, here: p.here, ...(p.q ? { q: p.q } : {}) });
      });
      if (!seen.size && !pending && done.length) throw (done[0] as PromiseRejectedResult).reason;   // nothing loaded and nothing still coming
      return { cities: [...seen.values()], list, pending };
    },
    // Replace the board's cities. New names are checked with OpenWeather first, so a typo never reaches the board.
    async setCities(input: { cities?: unknown; reset?: unknown }): Promise<{ list: string[] }> {
      if (!o.listFile) throw new Error('Weather can’t save cities here');
      if (input.reset === true) { await rm(o.listFile, { force: true }); return { list: CITIES }; }
      if (!Array.isArray(input.cities)) throw new Error('Send a list of cities');
      const seen = new Set<string>(), clean = input.cities.filter((c): c is string => typeof c === 'string').map(c => c.trim().replace(/\s*,\s*/g, ','))
        .filter(c => c && !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()));   // first spelling wins
      if (clean.some(c => c.length > 80)) throw new Error('City names are 80 characters at most');
      if (clean.length > MAX_CITIES) throw new Error(`The board holds ${MAX_CITIES} cities at most`);
      const key = await fromFile(), old = new Set((await board()).map(c => c.toLowerCase()));
      if (!key) throw new Error('Add OPENWEATHER_API_KEY to the .env file at the root of the Helios folder.');
      for (const c of clean.filter(c => !old.has(c.toLowerCase())))
        await read(key, named(c), cache).catch(e => { throw new Error(/find that city/.test(e.message) ? `OpenWeather couldn’t find "${c}". Try "Berlin, DE".` : e.message); });
      const tmp = `${o.listFile}.${randomUUID()}.tmp`;
      try {
        await writeFile(tmp, JSON.stringify({ cities: clean }), { flag: 'wx', mode: 0o600 });
        await rename(tmp, o.listFile);
      } catch (e) { await rm(tmp, { force: true }).catch(() => {}); throw e; }
      return { list: clean };
    },
    // Only the home city is saved, checked live first; the key never comes from a request.
    async setup(input: { city?: unknown }): Promise<Reading> {
      const city = typeof input.city === 'string' ? input.city.trim() : '', key = await fromFile();
      if (!key) throw new Error('Add OPENWEATHER_API_KEY to the .env file at the root of the Helios folder.');
      if (!city || city.length > 80) throw new Error('Enter a city, like "Chicago, IL, US".');
      const value = await load(key, named(city));
      await o.secrets.set(ITEM, JSON.stringify({ city }));
      cache = new Map(cache);   // a new generation, so a read that started before this can't write into it; the board stays warm
      cache.set(named(city), { at: now(), value });
      return value;
    },
  };
}
