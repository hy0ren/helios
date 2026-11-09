import type { Secrets } from './secrets.ts';

const API = 'https://api.openweathermap.org/data/2.5', ITEM = 'openweather', FRESH = 10 * 60_000;
const SLOTS = 8; // 3-hour forecast slots, so hours and the low/high cover the next 24 hours
const MIN_DAY_SLOTS = 4; // the forecast's last calendar day is often a stub; a low/high from one or two slots would mislead

// Two calls each: 40 per refresh, under the free tier's 60 a minute.
export const CITIES = ['Tokyo,JP', 'Seoul,KR', 'New York,NY,US', 'Los Angeles,CA,US', 'San Francisco,CA,US', 'Mountain View,CA,US', 'London,GB', 'Shanghai,CN', 'Beijing,CN', 'Moscow,RU', 'Paris,FR', 'Boston,MA,US', 'Miami,FL,US', 'Chicago,IL,US', 'Shenzhen,CN', 'Hong Kong,HK', 'Singapore,SG', 'Taipei,TW', 'Amsterdam,NL'];

export interface Reading {
  city: string; country: string; temp: number; feels: number; desc: string; icon: string; low: number; high: number; humidity: number; wind: number; pressure: number; visibility: number | null; sunrise: number; sunset: number; tz: number;
  hours: { at: number; temp: number; pop: number; icon: string }[];
  days: { date: string; low: number; high: number; pop: number; icon: string; desc: string }[];
}
type Saved = { key: string; city: string };
type Need = { need: 'setup' };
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

// OpenWeather, read only. The key and home city live together in the Keychain as `openweather`; the key goes in a header, never the URL.
export function createWeather(o: { secrets: Secrets; fetch?: typeof fetch; now?: () => number }) {
  const get = o.fetch ?? fetch, now = o.now ?? Date.now;
  const cache = new Map<string, { at: number; value?: Reading; pending?: Promise<Reading> }>();

  const call = async (path: string, s: Saved) => {
    const r = await get(`${API}/${path}?q=${encodeURIComponent(s.city)}&units=imperial`, { signal: AbortSignal.timeout(8000), headers: { 'x-api-key': s.key } });
    if (r.status === 401) throw new Error('OpenWeather didn’t accept that key. New keys can take a couple of hours to start working.');
    if (r.status === 404) throw new Error('OpenWeather couldn’t find that city. Try "Chicago, IL, US".');
    if (!r.ok) throw new Error(`OpenWeather answered ${r.status}`);
    return r.json() as Promise<any>;
  };
  async function load(s: Saved): Promise<Reading> {
    const [c, next] = await Promise.all([call('weather', s), call('forecast', s)]);
    const tz = Number(c.timezone ?? 0), temp = Math.round(c.main.temp), upcoming = next.list.slice(0, SLOTS);
    const temps = [temp, ...upcoming.map((x: any) => Math.round(x.main.temp))];
    return {
      city: String(c.name), country: String(c.sys?.country ?? ''), temp, feels: Math.round(c.main.feels_like), desc: sentence(c.weather?.[0]?.description), icon: String(c.weather?.[0]?.icon ?? ''),
      low: Math.min(...temps), high: Math.max(...temps), humidity: Math.round(c.main.humidity), wind: Math.round(c.wind?.speed ?? 0), pressure: Math.round(c.main.pressure),
      visibility: typeof c.visibility === 'number' ? Math.round(c.visibility / 1609.34) : null, sunrise: Number(c.sys?.sunrise ?? 0), sunset: Number(c.sys?.sunset ?? 0), tz,
      hours: upcoming.map((x: any) => ({ at: x.dt, temp: Math.round(x.main.temp), pop: pct(x.pop), icon: String(x.weather?.[0]?.icon ?? '') })),
      days: dailyFrom(next.list, tz, temp),
    };
  }
  async function read(s: Saved): Promise<Reading> {
    const c = cache.get(s.city) ?? { at: 0 };
    cache.set(s.city, c);
    if (c.value && now() - c.at < FRESH) return c.value;
    c.pending ??= load(s).then(v => { c.value = v; c.at = now(); return v; }).finally(() => { c.pending = undefined; });   // phone and desktop opening at once share one fetch
    try { return await c.pending; } catch (e) { if (c.value) return c.value; throw e; }   // a stale reading beats a blank page
  }
  const saved = async (): Promise<Saved | null> => { const raw = await o.secrets.get(ITEM); return raw ? JSON.parse(raw) : null; };

  return {
    async view(): Promise<Reading | Need> {
      const s = await saved();
      return s ? read(s) : { need: 'setup' };
    },
    // Home first, then the board; one city failing leaves the rest standing.
    async cities(): Promise<{ cities: (Reading & { home: boolean })[] } | Need> {
      const s = await saved();
      if (!s) return { need: 'setup' };
      const got = await Promise.allSettled([s.city, ...CITIES].map(city => read({ key: s.key, city })));
      const seen = new Set<string>(), cities = got.flatMap((r, i) => {
        if (r.status !== 'fulfilled' || seen.has(`${r.value.city},${r.value.country}`)) return [];
        seen.add(`${r.value.city},${r.value.country}`);
        return [{ ...r.value, home: i === 0 }];
      });
      if (!cities.length) throw (got[0] as PromiseRejectedResult).reason;
      return { cities };
    },
    // The key is optional after the first save, so changing city doesn't mean finding the key again. Checked live before anything is stored.
    async setup(input: { key?: unknown; city?: unknown }): Promise<Reading> {
      const clean = (v: unknown) => typeof v === 'string' ? v.trim() : '';
      const city = clean(input.city), key = clean(input.key) || (await saved())?.key || '';
      if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('That doesn’t look like an OpenWeather key. It should be 32 letters and numbers.');
      if (!city || city.length > 80) throw new Error('Enter a city, like "Chicago, IL, US".');
      const value = await load({ key, city });
      await o.secrets.set(ITEM, JSON.stringify({ key, city }));
      cache.clear();   // a new key must not leave readings fetched with the old one looking fresh
      cache.set(city, { at: now(), value });
      return value;
    },
  };
}
