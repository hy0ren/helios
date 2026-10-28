export interface Quote { sym: string; close: number; prevClose: number; pct: number; date: string }
export const INDEXES = ['^spx', '^ndq', '^dji', 'xauusd'];
const MAX = 512 * 1024;

// Stooq's quote CSV with previous close. HTML (Stooq's bot check) or bad rows are unavailable, never 0%.
export function parseQuotes(csv: string, today: string): Quote[] {
  if (/^\s*</.test(csv)) throw new Error('Quotes unavailable');
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const cols = header.toLowerCase().split(',');
  const at = (name: string) => cols.indexOf(name);
  if ([at('symbol'), at('date'), at('close'), at('prev')].includes(-1)) throw new Error('Quotes unavailable');
  const out: Quote[] = [];
  for (const row of rows) {
    const v = row.split(',');
    const sym = v[at('symbol')]?.toLowerCase(), date = v[at('date')], close = Number(v[at('close')]), prev = Number(v[at('prev')]);
    if (!sym || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || date > today || !Number.isFinite(close) || !(prev > 0)) continue; // N/D and friends
    out.push({ sym, close, prevClose: prev, pct: Math.round((close / prev - 1) * 10000) / 100, date });
  }
  return out;
}

export async function quotes(symbols: string[], o: { fetch?: typeof fetch; today?: string } = {}): Promise<Quote[]> {
  const wanted = [...new Set([...INDEXES, ...symbols.map(s => s.toLowerCase())])].filter(s => /^[\^a-z0-9.\-]{1,20}$/.test(s)).slice(0, 100);
  const r = await (o.fetch ?? fetch)(`https://stooq.com/q/l/?s=${wanted.map(encodeURIComponent).join(',')}&f=sd2t2ohlcp&h&e=csv`, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  const text = await r.text();
  if (!r.ok || text.length > MAX || !/csv|text\/plain/i.test(r.headers.get('content-type') ?? 'text/csv')) throw new Error('Quotes unavailable');
  // f=sd2t2ohlcp: Stooq names the previous-close column "Prev".
  return parseQuotes(text, o.today ?? new Date().toISOString().slice(0, 10));
}
// Holdings tickers as Stooq US symbols.
export const stooqSymbol = (ticker: string) => `${ticker.toLowerCase()}.us`;
