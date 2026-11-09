import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Candlesticks and live prices for the Markets page, fetched only while someone is looking.
// Crypto: Coinbase's public market data. Indexes and metals: Yahoo through yfinance (tools/markets/fetch.py).
// Yahoo has no official API and its terms bar automated access; using it for personal use was Daniel's call (Nov 10).
export interface Candle { t: number; o: number; h: number; l: number; c: number; v?: number }
export type LiveRange = 'day' | '5d' | '1mo' | '90d' | '1y' | '5y';
export const validSymbol = (s: string) => /^[A-Z0-9^][A-Z0-9^=.\-]{0,19}$/.test(s);
export interface LiveView { id: string; name: string; kind: 'market' | 'crypto'; range: LiveRange; status: 'live' | 'closed' | 'daily' | 'unavailable'; price: number | null; pct: number | null; candles: Candle[]; updatedAt: string | null }
export interface YahooResult { candles: Candle[]; prior: number | null }
export const LIVE_SYMBOLS: { id: string; name: string; kind: LiveView['kind'] }[] = [
  { id: '^GSPC', name: 'S&P 500', kind: 'market' }, { id: '^IXIC', name: 'Nasdaq', kind: 'market' }, { id: 'GC=F', name: 'Gold', kind: 'market' }, { id: 'SI=F', name: 'Silver', kind: 'market' }, { id: 'PL=F', name: 'Platinum', kind: 'market' }, { id: 'PA=F', name: 'Palladium', kind: 'market' },
  { id: '^N225', name: 'Nikkei 225', kind: 'market' }, { id: '^FTSE', name: 'FTSE 100', kind: 'market' }, { id: '^GDAXI', name: 'DAX', kind: 'market' }, { id: '^HSI', name: 'Hang Seng', kind: 'market' },
  { id: 'BTC-USD', name: 'Bitcoin', kind: 'crypto' }, { id: 'ETH-USD', name: 'Ethereum', kind: 'crypto' }, { id: 'LTC-USD', name: 'Litecoin', kind: 'crypto' }, { id: 'BCH-USD', name: 'Bitcoin Cash', kind: 'crypto' },
];
const UA = 'Helios/1.0 (personal dashboard)', MAX = 2 * 1024 * 1024, PRICE_MS = 5_000, CANDLE_MS = 60_000, QUIET_MS = 10 * 60_000, DAILY_MS = 3600e3, RECENT_MS = 20 * 60_000, BACKOFF_MS = 60_000;
const PYTHON = fileURLToPath(new URL('../../../tools/markets/.venv/bin/python', import.meta.url)), SCRIPT = fileURLToPath(new URL('../../../tools/markets/fetch.py', import.meta.url));
const round = (n: number) => Math.round(n * 100) / 100;
const candle = (t: unknown, o: unknown, h: unknown, l: unknown, c: unknown, vol?: unknown): Candle | null => { const v = [t, o, h, l, c].map(Number); if (!v.every(Number.isFinite)) return null; const x = vol == null ? NaN : Number(vol); return Number.isFinite(x) ? { t: v[0], o: v[1], h: v[2], l: v[3], c: v[4], v: x } : { t: v[0], o: v[1], h: v[2], l: v[3], c: v[4] }; };
const yfinance = (id: string, range: LiveRange) => new Promise<YahooResult>((ok, bad) => execFile(PYTHON, [SCRIPT, id, range], { timeout: 45_000, maxBuffer: MAX }, (e, out) => { try { if (e) throw e; ok(JSON.parse(out)); } catch { bad(new Error('Prices unavailable')); } }));

// Fresh enough: the kept value. Otherwise fetch once however many ask, and fall back to the last good value.
// After a failure nothing is fetched for a minute: more requests only extend a Yahoo block.
export function createMemo(now: () => number) {
  const kept = new Map<string, { at: number; value: unknown }>(), pending = new Map<string, Promise<unknown>>(), failed = new Map<string, { at: number; error: unknown }>();
  function memo<T>(key: string, ttl: number | ((value: T) => number), load: () => Promise<T>): Promise<T> {
    const hit = kept.get(key);
    if (hit && now() - hit.at < (typeof ttl === 'function' ? ttl(hit.value as T) : ttl)) return Promise.resolve(hit.value as T);
    const running = pending.get(key); if (running) return running as Promise<T>;
    const miss = failed.get(key);
    if (miss && now() - miss.at < BACKOFF_MS) return hit ? Promise.resolve(hit.value as T) : Promise.reject(miss.error);
    const work = load().then(value => { kept.set(key, { at: now(), value }); failed.delete(key); return value; }, e => { failed.set(key, { at: now(), error: e }); if (hit) return hit.value as T; throw e; }).finally(() => pending.delete(key));
    pending.set(key, work); return work;
  }
  return { memo, kept };
}

export function createLive(d: { yahoo?: (id: string, range: LiveRange) => Promise<YahooResult>; fetch?: typeof fetch; now?: () => number } = {}) {
  const get = d.fetch ?? fetch, now = d.now ?? Date.now, yahoo = d.yahoo ?? yfinance, { memo, kept } = createMemo(now);
  async function json(url: string): Promise<any> {
    try {
      const r = await get(url, { headers: { 'user-agent': UA }, redirect: 'error', signal: AbortSignal.timeout(15_000) }), text = await r.text();
      if (!r.ok || text.length > MAX) throw 0;
      return JSON.parse(text);
    } catch { throw new Error('Prices unavailable'); }
  }
  const recent = (r: YahooResult) => !!r.candles.length && now() - r.candles.at(-1)!.t < RECENT_MS;

  async function crypto(id: string, name: string, range: LiveRange): Promise<LiveView> {
    const base = `https://api.exchange.coinbase.com/products/${id}`, bucket = range === 'day' ? 300 : 86400;
    const [stats, rows] = await Promise.all([memo<any>(`${id}:stats`, PRICE_MS, () => json(`${base}/stats`)), memo<any>(`${id}:${bucket}`, CANDLE_MS, () => json(`${base}/candles?granularity=${bucket}`))]);
    const list = (Array.isArray(rows) ? rows : []).map(r => candle(Number(r?.[0]) * 1000, r?.[3], r?.[2], r?.[1], r?.[4], r?.[5])).filter((c): c is Candle => !!c).sort((a, b) => a.t - b.t).slice(range === 'day' ? -288 : -90);
    const price = Number(stats?.last), open = Number(stats?.open);
    if (!Number.isFinite(price) || !list.length) throw new Error('Prices unavailable');
    const last = list.at(-1)!; last.c = price; last.h = Math.max(last.h, price); last.l = Math.min(last.l, price);
    return { id, name, kind: 'crypto', range, status: 'live', price, pct: range !== 'day' ? round((price / list[0].o - 1) * 100) : open > 0 ? round((price / open - 1) * 100) : null, candles: list, updatedAt: new Date(kept.get(`${id}:stats`)?.at ?? now()).toISOString() };
  }
  async function market(id: string, name: string, range: LiveRange, kind: LiveView['kind'] = 'market'): Promise<LiveView> {
    const key = `${id}:${range}`, got = await memo<YahooResult>(key, range === 'day' ? (r => recent(r) ? CANDLE_MS : QUIET_MS) : DAILY_MS, () => yahoo(id, range).then(r => { if (!r?.candles?.length) throw new Error('Prices unavailable'); return r; }));
    const list = (Array.isArray(got?.candles) ? got.candles : []).map(c => candle(c?.t, c?.o, c?.h, c?.l, c?.c, c?.v)).filter((c): c is Candle => !!c);
    if (!list.length) throw new Error('Prices unavailable');
    const price = list.at(-1)!.c, prior = Number(got.prior);
    return { id, name, kind, range, status: range !== 'day' ? 'daily' : kind === 'crypto' || recent(got) ? 'live' : 'closed', price, pct: prior > 0 ? round((price / prior - 1) * 100) : null, candles: list, updatedAt: new Date(kept.get(key)?.at ?? now()).toISOString() };
  }
  return {
    async view(id: string, range: LiveRange): Promise<LiveView | null> {
      if (!validSymbol(id)) return null;
      const listed = LIVE_SYMBOLS.find(s => s.id === id), symbol = listed ?? { id, name: id, kind: /-USD$/.test(id) ? 'crypto' as const : 'market' as const };
      try { return await (listed?.kind === 'crypto' && (range === 'day' || range === '90d') ? crypto : (i, n, r) => market(i, n, r, symbol.kind))(id, symbol.name, range); }
      catch { return { id, name: symbol.name, kind: symbol.kind, range, status: 'unavailable', price: null, pct: null, candles: [], updatedAt: null }; }
    },
  };
}
