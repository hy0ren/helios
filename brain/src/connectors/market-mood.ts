// US stock sentiment and the S&P 500 map. Shared, on-demand snapshots; no Yahoo calls.
import { validSymbol } from './live-prices.ts';

const SENTIMENT = 'https://feargreedchart.com/api/?action=all';
const FINVIZ = 'https://finviz.com', MAP = FINVIZ + '/map?t=sec', PERF = FINVIZ + '/api/map_perf?t=sec&st=d1';
const FIVE_MIN = 300_000, BACKOFF = 900_000, DAY = 86_400_000, MAX = 2 * 1024 * 1024;
export interface MapRow { symbol: string; name: string; sector: string; industry: string; marketCap: number; pct: number | null }
interface Sentiment { score: number; rating: string; asOf: string; previousClose: number | null; week: number | null; month: number | null; year: number | null }
interface Snapshot<T> { source: string; status: 'ok' | 'stale' | 'unavailable'; fetchedAt: string | null; data: T | null }
interface MapNode { name: string; description?: string; value?: number; children?: MapNode[] }
const number = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;
const score = (v: unknown) => { const n = number(v); return n !== null && n >= 0 && n <= 100 ? n : null; };
const rating = (n: number) => n <= 20 ? 'Extreme fear' : n <= 40 ? 'Fear' : n <= 60 ? 'Neutral' : n <= 80 ? 'Greed' : 'Extreme greed';

// Finviz ships its map hierarchy as an object literal in a versioned module. Parse the literal as JSON, never execute it.
export function parseMapBase(text: string): MapNode {
  const start = /\b\w+\.exports\s*=\s*\{\s*(?:name|"name")\s*:\s*"Root"/.exec(text)?.index;
  if (start === undefined) throw new Error('Map unavailable');
  const from = text.indexOf('{', start); let depth = 0, quoted = false, escaped = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      const literal = text.slice(from, i + 1).replace(/"(?:\\.|[^"\\])*"|([A-Za-z_$][\w$]*)(?=\s*:)/g, (token, key) => key ? JSON.stringify(key) : token);
      const root = JSON.parse(literal);
      if (!Array.isArray(root.children)) throw new Error('Map unavailable');
      return root;
    }
  }
  throw new Error('Map unavailable');
}

export function createMarketMood(d: { fetch?: typeof fetch; now?: () => number } = {}) {
  const get = d.fetch ?? fetch, now = d.now ?? Date.now;
  async function text(url: string): Promise<string> {
    const r = await get(url, { headers: { 'user-agent': 'Mozilla/5.0', referer: url.startsWith(FINVIZ) ? MAP : 'https://feargreedchart.com/' }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error('Market data unavailable');
    // Bound the body while streaming, rather than accepting an unbounded provider response.
    let out = '', size = 0; const reader = r.body?.getReader(), decoder = new TextDecoder();
    if (!reader) throw new Error('Market data unavailable');
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX) throw new Error('Market data unavailable'); out += decoder.decode(value, { stream: true }); } return out + decoder.decode(); }
    finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }
  function snapshot<T>(source: string, ttl: number, load: () => Promise<T>) {
    let good: Snapshot<T> | undefined, next = 0, pending: Promise<Snapshot<T>> | undefined;
    let status: Snapshot<T>['status'] = 'unavailable';
    const view = (): Snapshot<T> => ({ source, status, data: good?.data ?? null, fetchedAt: good?.fetchedAt ?? null });
    return (): Promise<Snapshot<T>> => {
      if (pending) return pending;
      if (now() < next) return Promise.resolve(view());
      pending = load().then(data => { status = 'ok'; next = now() + ttl; good = { source, status, data, fetchedAt: new Date(now()).toISOString() }; return view(); }, () => { status = good ? 'stale' : 'unavailable'; next = now() + BACKOFF; return view(); }).finally(() => { pending = undefined; });
      return pending;
    };
  }
  let structure: MapNode | undefined, structureAt = 0;
  async function hierarchy() {
    if (structure && now() - structureAt < DAY) return structure;
    const html = await text(MAP), asset = /<link\b[^>]*href="(\/assets\/dist-legacy\/[\w.-]+\.js)"[^>]*data-chunk-id="map_base_sec"/.exec(html)?.[1];
    if (!asset) throw new Error('Map unavailable');
    const root = parseMapBase(await text(FINVIZ + asset));
    structure = root; structureAt = now(); return root;
  }
  return {
    sentiment: snapshot<Sentiment>('FearGreedChart', 15 * 60_000, async () => {
      const raw = JSON.parse(await text(SENTIMENT)), n = score(raw?.score?.score), stamp = number(raw?.ts);
      if (n === null || stamp === null || stamp <= 0 || !Number.isFinite(new Date(stamp).getTime())) throw new Error('Sentiment unavailable');
      const asOf = new Date(stamp).toISOString(), today = asOf.slice(0, 10);
      const history = (Array.isArray(raw.recent) ? raw.recent : []).filter((r: any) => {
        if (typeof r?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || score(r.score) === null) return false;
        const t = Date.parse(r.date); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === r.date;
      }).sort((a: any, b: any) => a.date.localeCompare(b.date));
      // Weekends and holidays use the most recent earlier session; a longer gap is missing data.
      const at = (day: string, exclusive = false) => {
        const floor = new Date(Date.parse(day) - 7 * DAY).toISOString().slice(0, 10);
        return history.findLast((r: any) => r.date >= floor && (exclusive ? r.date < day : r.date <= day))?.score ?? null;
      };
      const monthsAgo = (months: number) => {
        const d = new Date(stamp), date = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - months);
        const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        d.setUTCDate(Math.min(date, last)); return d.toISOString().slice(0, 10);
      };
      return { score: n, rating: rating(n), asOf, previousClose: at(today, true), week: at(new Date(stamp - 7 * DAY).toISOString().slice(0, 10)), month: at(monthsAgo(1)), year: at(monthsAgo(12)) };
    }),
    heatmap: snapshot<{ rows: MapRow[] }>('Finviz', FIVE_MIN, async () => {
      const root = await hierarchy(), perf = JSON.parse(await text(PERF))?.nodes;
      if (!perf || typeof perf !== 'object') throw new Error('Map unavailable');
      const rows: MapRow[] = [], seen = new Set<string>(); let covered = 0;
      for (const sector of root.children ?? []) for (const industry of sector.children ?? []) for (const node of industry.children ?? []) {
        const symbol = node.name, cap = number(node.value);
        if (typeof symbol !== 'string' || !validSymbol(symbol) || seen.has(symbol) || cap === null || cap <= 0 || typeof sector.name !== 'string' || typeof industry.name !== 'string') continue;
        seen.add(symbol); const pct = number(perf[symbol]); if (pct !== null) covered++;
        rows.push({ symbol, name: typeof node.description === 'string' ? node.description : symbol, sector: sector.name, industry: industry.name, marketCap: cap * 1e6, pct });
      }
      if (rows.length < 450 || covered < rows.length * .9) throw new Error('Incomplete map');
      return { rows };
    }),
  };
}
