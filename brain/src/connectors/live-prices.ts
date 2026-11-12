import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMemo } from './memo.ts';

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
  { id: 'BNB-USD', name: 'BNB', kind: 'crypto' }, { id: 'SOL-USD', name: 'Solana', kind: 'crypto' }, { id: 'XRP-USD', name: 'XRP', kind: 'crypto' }, { id: 'DOGE-USD', name: 'Dogecoin', kind: 'crypto' }, { id: 'ADA-USD', name: 'Cardano', kind: 'crypto' }, { id: 'AVAX-USD', name: 'Avalanche', kind: 'crypto' }, { id: 'LINK-USD', name: 'Chainlink', kind: 'crypto' },
];
const UA = 'Helios/1.0 (personal dashboard)', MAX = 2 * 1024 * 1024, PRICE_MS = 5_000, CANDLE_MS = 60_000, QUIET_MS = 10 * 60_000, DAILY_MS = 3600e3, RECENT_MS = 20 * 60_000;
const PYTHON = fileURLToPath(new URL('../../../tools/markets/.venv/bin/python', import.meta.url)), SCRIPT = fileURLToPath(new URL('../../../tools/markets/fetch.py', import.meta.url));
const round = (n: number) => Math.round(n * 100) / 100;
const candle = (t: unknown, o: unknown, h: unknown, l: unknown, c: unknown, vol?: unknown): Candle | null => { const v = [t, o, h, l, c].map(Number); if (!v.every(Number.isFinite)) return null; const x = vol == null ? NaN : Number(vol); return Number.isFinite(x) ? { t: v[0], o: v[1], h: v[2], l: v[3], c: v[4], v: x } : { t: v[0], o: v[1], h: v[2], l: v[3], c: v[4] }; };
const yfinance = (id: string, range: LiveRange) => new Promise<YahooResult>((ok, bad) => execFile(PYTHON, [SCRIPT, id, range], { timeout: 45_000, maxBuffer: MAX }, (e, out) => { try { if (e) throw e; ok(JSON.parse(out)); } catch { bad(new Error('Prices unavailable')); } }));

export function createLive(d: { yahoo?: (id: string, range: LiveRange) => Promise<YahooResult>; fetch?: typeof fetch; now?: () => number; requestGapMs?: number } = {}) {
  const get = d.fetch ?? fetch, now = d.now ?? Date.now, yahoo = d.yahoo ?? yfinance, { memo, kept } = createMemo(now);
  let nextRequest = 0;
  async function json(url: string): Promise<any> {
    try {
      const wait = Math.max(0, nextRequest - Date.now()); nextRequest = Math.max(nextRequest, Date.now()) + (d.requestGapMs ?? 250);
      if (wait) await new Promise(ok => setTimeout(ok, wait));
      const r = await get(url, { headers: { 'user-agent': UA }, redirect: 'error', signal: AbortSignal.timeout(15_000) }), text = await r.text();
      if (!r.ok || text.length > MAX) throw 0;
      return JSON.parse(text);
    } catch { throw new Error('Prices unavailable'); }
  }
  const recent = (r: YahooResult) => !!r.candles.length && now() - r.candles.at(-1)!.t < RECENT_MS;

  async function crypto(id: string, name: string, range: LiveRange): Promise<LiveView> {
    const base = `https://api.exchange.coinbase.com/products/${id}`, day = 86400e3;
    const bucket = range === 'day' ? 300 : range === '5d' ? 900 : range === '1mo' ? 3600 : 86400, width = bucket * 1000;
    const through = (Math.floor(now() / width) + 1) * width;
    const from = new Date(now());
    if (range === 'day' || range === '5d' || range === '90d') from.setTime(now() - (range === 'day' ? 1 : range === '5d' ? 5 : 90) * day);
    else {
      const date = from.getUTCDate(); from.setUTCDate(1); from.setUTCMonth(from.getUTCMonth() - (range === '1mo' ? 1 : range === '1y' ? 12 : 60));
      from.setUTCDate(Math.min(date, new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0)).getUTCDate()));
    }
    const since = Math.floor(from.getTime() / width) * width;
    async function history() {
      const all = new Map<number, Candle>();
      for (let end = through, page = 0; end > since; end -= 300 * width, page++) {
        const start = end - 300 * width, key = `${id}:coinbase:${bucket}:page:${page}`;
        const got = await memo<{ end: number; candles: Candle[] }>(key, v => v.end === end ? (page ? day : bucket === 86400 ? QUIET_MS : CANDLE_MS) : 0, async () => {
          const raw = await json(`${base}/candles?granularity=${bucket}&start=${encodeURIComponent(new Date(start).toISOString())}&end=${encodeURIComponent(new Date(end).toISOString())}`);
          if (!Array.isArray(raw)) throw new Error('Prices unavailable');
          const rows = raw.map(r => Array.isArray(r) && r.slice(0, 5).length === 5 && r.slice(0, 5).every(v => v != null && v !== '' && Number.isFinite(Number(v))) ? candle(Number(r[0]) * 1000, r[3], r[2], r[1], r[4], r[5]) : null)
            .filter((c): c is Candle => !!c && c.o > 0 && c.c > 0 && c.l > 0 && c.h > 0 && c.t >= start && c.t < end && c.t <= now());
          const old = kept.get(key)?.value as { candles?: Candle[] } | undefined;
          // Empty older windows can predate a coin's listing. An empty refresh must not erase a good page.
          if (!rows.length && (!page || raw.length || old?.candles?.length)) throw new Error('Prices unavailable');
          return { end, candles: rows };
        });
        for (const c of got.candles) if (c.t >= since && c.t <= now()) all.set(c.t, { ...c });
      }
      const list = [...all.values()].sort((a, b) => a.t - b.t);
      if (!list.length) throw new Error('Prices unavailable'); return list;
    }
    const [stats, list] = await Promise.all([memo<any>(`${id}:stats`, PRICE_MS, async () => {
      const s = await json(`${base}/stats`); if (s?.last == null || !Number.isFinite(Number(s.last)) || Number(s.last) <= 0) throw new Error('Prices unavailable'); return s;
    }), history()]);
    const price = Number(stats.last), open = Number(stats.open), prior = list[0].o, last = list.at(-1)!;
    // A fresh trade belongs only to the current interval, never to a cached candle from yesterday.
    if (last.t === through - width) { last.c = price; last.h = Math.max(last.h, price); last.l = Math.min(last.l, price); }
    let candles = list;
    if (range === '5y') {
      const weeks = new Map<number, Candle>(), week = 7 * day, monday = 4 * day;
      for (const c of list) {
        const t = Math.floor((c.t - monday) / week) * week + monday, old = weeks.get(t);
        if (!old) weeks.set(t, { ...c, t });
        else { old.h = Math.max(old.h, c.h); old.l = Math.min(old.l, c.l); old.c = c.c; if (c.v != null) old.v = (old.v ?? 0) + c.v; }
      }
      candles = [...weeks.values()];
    }
    return { id, name, kind: 'crypto', range, status: 'live', price, pct: range !== 'day' ? round((price / prior - 1) * 100) : open > 0 ? round((price / open - 1) * 100) : null, candles, updatedAt: new Date(kept.get(`${id}:stats`)?.at ?? now()).toISOString() };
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
      try { return await (listed?.kind === 'crypto' ? crypto : (i, n, r) => market(i, n, r, symbol.kind))(id, symbol.name, range); }
      catch { return { id, name: symbol.name, kind: symbol.kind, range, status: 'unavailable', price: null, pct: null, candles: [], updatedAt: null }; }
    },
  };
}
