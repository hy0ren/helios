import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import type { Secrets } from '../secrets.ts';

// The briefing's view of a price.
export interface Quote { sym: string; close: number; prevClose: number; pct: number; date: string }
export type MarketGroup = 'us' | 'foreign' | 'metals' | 'crypto' | 'energy' | 'commodities' | 'currencies' | 'rates' | 'supply';
export interface MarketRow { id: string; name: string; group: MarketGroup; unit: string; value: number; prev: number; change: number; pct: number | null; date: string; points: number[]; source: 'FRED' | 'EIA' }
export interface MarketSnapshot { rows: MarketRow[]; fetchedAt: string | null }
export interface MarketView extends MarketSnapshot { need: string[]; failed: string[]; loading: boolean }
type Series = [id: string, name: string, group: MarketGroup, unit: string];

// FRED has no spot gold or silver price any more: these two daily indexes track them. It has no platinum or palladium.
export const FRED_SERIES: Series[] = [
  ['SP500', 'S&P 500', 'us', 'index'], ['NASDAQCOM', 'Nasdaq', 'us', 'index'], ['DJIA', 'Dow Jones', 'us', 'index'],
  ['NIKKEI225', 'Nikkei 225', 'foreign', 'index'],
  ['NASDAQQGLDI', 'Gold index', 'metals', 'index'], ['NASDAQQSLVO', 'Silver index', 'metals', 'index'],
  ['CBBTCUSD', 'Bitcoin', 'crypto', 'usd'], ['CBETHUSD', 'Ethereum', 'crypto', 'usd'], ['CBLTCUSD', 'Litecoin', 'crypto', 'usd'], ['CBBCHUSD', 'Bitcoin Cash', 'crypto', 'usd'],
  ['DCOILWTICO', 'WTI crude', 'energy', 'usd'], ['DCOILBRENTEU', 'Brent crude', 'energy', 'usd'], ['DHHNGSP', 'Natural gas', 'energy', 'usd'],
  ['PCOPPUSDM', 'Copper, monthly', 'commodities', 'usd'], ['PWHEAMTUSDM', 'Wheat, monthly', 'commodities', 'usd'],
  ['DEXUSEU', 'Dollars per euro', 'currencies', 'fx'], ['DEXUSUK', 'Dollars per pound', 'currencies', 'fx'], ['DEXJPUS', 'Yen per dollar', 'currencies', 'fx'], ['DEXCHUS', 'Yuan per dollar', 'currencies', 'fx'],
  ['DFF', 'Fed funds', 'rates', 'rate'], ['DGS2', '2-year Treasury', 'rates', 'rate'], ['DGS10', '10-year Treasury', 'rates', 'rate'], ['DGS30', '30-year Treasury', 'rates', 'rate'], ['T10Y2Y', '10-year minus 2-year', 'rates', 'rate'],
];
// EIA's weekly petroleum status report, US.
export const EIA_SERIES: Series[] = [
  ['WCESTUS1', 'Crude stocks, excluding reserve', 'supply', 'barrels'], ['WGTSTUS1', 'Gasoline stocks', 'supply', 'barrels'], ['WDISTUS1', 'Distillate stocks', 'supply', 'barrels'],
  ['WCRFPUS2', 'Crude production', 'supply', 'flow'], ['WCRIMUS2', 'Crude imports', 'supply', 'flow'], ['WPULEUS3', 'Refinery utilization', 'supply', 'percent'],
];
const QUOTE_SYMBOL: Record<string, string> = { SP500: '^spx', NASDAQCOM: '^ndq', DJIA: '^dji', NASDAQQGLDI: 'xauusd' };
const POINTS = 90, WEEKS = 27, STALE = 6 * 3600e3, MAX = 2 * 1024 * 1024;
const KEY = { FRED: 'fred-api-key', EIA: 'eia-api-key' } as const;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

function rowFrom([id, name, group, unit]: Series, source: MarketRow['source'], newestFirst: { date: string; value: number }[]): MarketRow | null {
  if (newestFirst.length < 2 || !(newestFirst[1].value !== 0 || group === 'rates')) return null;
  const [now, before] = newestFirst, moves = unit === 'rate';
  return { id, name, group, unit, value: now.value, prev: before.value, change: round(now.value - before.value, 4), pct: moves ? null : round((now.value / before.value - 1) * 100), date: now.date,
    points: newestFirst.slice(0, source === 'EIA' ? WEEKS : POINTS).map(o => o.value).reverse(), source };
}
const observation = (date: unknown, raw: unknown) => { const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN; return typeof date === 'string' && Number.isFinite(value) ? { date, value } : null; };

export function createMarkets(o: { secrets: Secrets; cache: { marketSnapshot(): MarketSnapshot | undefined; putMarketSnapshot(s: MarketSnapshot): void }; envFile?: string; fetch?: typeof fetch; now?: () => number }) {
  const get = o.fetch ?? fetch, now = o.now ?? Date.now;
  let snapshot: MarketSnapshot = o.cache.marketSnapshot() ?? { rows: [], fetchedAt: null };
  let need: string[] = snapshot.rows.length ? [] : ['FRED', 'EIA'], failed: string[] = [], running: Promise<void> | undefined;
  // The key is part of these URLs (both services require it), so a failure is always reported in fixed words.
  async function json(url: string, source: string): Promise<any> {
    try {
      // FRED's front end hangs on Node's default client name.
      const r = await get(url, { headers: { 'user-agent': 'Helios/1.0 (personal dashboard)' }, redirect: 'error', signal: AbortSignal.timeout(20_000) }), text = await r.text();
      if (!r.ok || text.length > MAX) throw 0;
      return JSON.parse(text);
    } catch { throw new Error(`${source} unavailable`); }
  }
  // Parsed here rather than loaded into process.env, which every agent the brain starts would inherit.
  const fromFile = async () => o.envFile ? parseEnv(await readFile(o.envFile, 'utf8').catch(() => '')) : {};
  const key = async (name: keyof typeof KEY) => (await fromFile())[`${name}_API_KEY`]?.trim() || o.secrets.get(KEY[name]).catch(() => null);
  async function fred(series: Series, apiKey: string): Promise<MarketRow | null> {
    const body = await json(`https://api.stlouisfed.org/fred/series/observations?series_id=${series[0]}&api_key=${encodeURIComponent(apiKey)}&file_type=json&sort_order=desc&limit=${POINTS + 40}`, 'FRED');
    return rowFrom(series, 'FRED', (Array.isArray(body?.observations) ? body.observations : []).map((x: any) => observation(x?.date, x?.value)).filter(Boolean));
  }
  async function eia(apiKey: string): Promise<(MarketRow | null)[]> {
    const facets = EIA_SERIES.map(([id]) => `facets[series][]=${id}`).join('&');
    const body = await json(`https://api.eia.gov/v2/petroleum/sum/sndw/data/?api_key=${encodeURIComponent(apiKey)}&frequency=weekly&data[0]=value&${facets}&sort[0][column]=period&sort[0][direction]=desc&length=${EIA_SERIES.length * WEEKS}`, 'EIA');
    const data = Array.isArray(body?.response?.data) ? body.response.data : [];
    return EIA_SERIES.map(s => rowFrom(s, 'EIA', data.filter((x: any) => x?.series === s[0]).map((x: any) => observation(x?.period, x?.value)).filter(Boolean)));
  }
  async function run(): Promise<void> {
    const [fredKey, eiaKey] = [await key('FRED'), await key('EIA')];
    need = [...(fredKey ? [] : ['FRED']), ...(eiaKey ? [] : ['EIA'])];
    const missed: string[] = [], rows = new Map(snapshot.rows.map(r => [r.id, r]));
    let got = 0;
    const take = (series: Series, row: MarketRow | null | undefined) => { if (row) { rows.set(row.id, row); got++; } else missed.push(series[1]); };
    if (fredKey) for (const series of FRED_SERIES) take(series, await fred(series, fredKey).catch(() => null));
    if (eiaKey) { const fresh = await eia(eiaKey).catch(() => EIA_SERIES.map(() => null)); EIA_SERIES.forEach((s, i) => take(s, fresh[i])); }
    failed = missed;
    if (got) { snapshot = { rows: [...FRED_SERIES, ...EIA_SERIES].flatMap(([id]) => rows.get(id) ?? []), fetchedAt: new Date(now()).toISOString() }; o.cache.putMarketSnapshot(snapshot); }
  }
  const refresh = () => running ??= run().finally(() => { running = undefined; });
  const isStale = () => !snapshot.fetchedAt || now() - Date.parse(snapshot.fetchedAt) > STALE;
  return {
    refresh, isStale,
    view: (): MarketView => ({ ...snapshot, need, failed, loading: !!running }),
    async quotes(): Promise<Quote[]> {
      if (isStale()) await refresh();
      const q = snapshot.rows.filter(r => QUOTE_SYMBOL[r.id] && r.pct !== null).map(r => ({ sym: QUOTE_SYMBOL[r.id], close: r.value, prevClose: r.prev, pct: r.pct!, date: r.date }));
      if (!q.length) throw new Error('Quotes unavailable');
      return q;
    },
    async setKeys(keys: { fred?: unknown; eia?: unknown }): Promise<void> {
      const clean = (v: unknown) => typeof v === 'string' ? v.trim() : '';
      const fredKey = clean(keys.fred), eiaKey = clean(keys.eia);
      if (fredKey && !/^[a-z0-9]{32}$/.test(fredKey)) throw new Error('That doesn’t look like a FRED key. It should be 32 lowercase letters and numbers.');
      if (eiaKey && !/^[A-Za-z0-9]{20,64}$/.test(eiaKey)) throw new Error('That doesn’t look like an EIA key. Paste the whole key from your registration email.');
      if (fredKey) await o.secrets.set(KEY.FRED, fredKey);
      if (eiaKey) await o.secrets.set(KEY.EIA, eiaKey);
    },
  };
}
