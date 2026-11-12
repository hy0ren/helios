import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createMemo } from './memo.ts';
import { validSymbol, type LiveView } from './live-prices.ts';

// Stock search, boards, analyst consensus and profiles for the Markets pages, through yfinance (tools/markets/research.py).
// Yahoo's analyst data is shown as data only; Helios never turns it into advice.
export { validSymbol };
export interface Row { symbol: string; name: string; price: number | null; change: number | null; pct: number | null; currency: string | null; points: number[] }
type Group = { title: string; symbols: [string, string][] };
export const BOARDS: { id: string; title: string; groups: Group[] }[] = [
  { id: 'domestic', title: 'Domestic markets', groups: [
    { title: 'Indexes', symbols: [['^GSPC', 'S&P 500'], ['^DJI', 'Dow Jones'], ['^IXIC', 'Nasdaq'], ['^RUT', 'Russell 2000'], ['^VIX', 'Volatility index']] },
    { title: 'Sectors', symbols: [['XLK', 'Technology sector fund'], ['XLF', 'Financials sector fund'], ['XLE', 'Energy sector fund'], ['XLV', 'Health care sector fund'], ['XLY', 'Consumer discretionary fund'], ['XLP', 'Consumer staples fund'], ['XLI', 'Industrials sector fund'], ['XLB', 'Materials sector fund'], ['XLU', 'Utilities sector fund'], ['XLRE', 'Real estate sector fund'], ['XLC', 'Communication sector fund']] }] },
  { id: 'international', title: 'International markets', groups: [
    { title: 'Europe', symbols: [['^FTSE', 'FTSE 100'], ['^GDAXI', 'DAX'], ['^FCHI', 'CAC 40'], ['^STOXX50E', 'Euro Stoxx 50']] },
    { title: 'Asia-Pacific', symbols: [['^N225', 'Nikkei 225'], ['^HSI', 'Hang Seng'], ['000001.SS', 'Shanghai Composite'], ['^KS11', 'KOSPI'], ['^BSESN', 'Sensex'], ['^AXJO', 'ASX 200']] },
    { title: 'Americas', symbols: [['^GSPTSE', 'TSX Composite'], ['^BVSP', 'Bovespa']] }] },
  { id: 'oil', title: 'Oil and energy', groups: [
    { title: 'Prices', symbols: [['CL=F', 'WTI crude'], ['BZ=F', 'Brent crude'], ['NG=F', 'Natural gas'], ['RB=F', 'Gasoline'], ['HO=F', 'Heating oil']] },
    { title: 'Companies', symbols: [['XOM', 'Exxon Mobil'], ['CVX', 'Chevron'], ['COP', 'ConocoPhillips'], ['SLB', 'Schlumberger']] },
    { title: 'Fund', symbols: [['XLE', 'Energy sector fund']] }] },
  { id: 'materials', title: 'Materials', groups: [
    { title: 'Industrial', symbols: [['HG=F', 'Copper'], ['ALI=F', 'Aluminum'], ['HRC=F', 'Steel'], ['LBR=F', 'Lumber']] },
    { title: 'Agriculture', symbols: [['ZC=F', 'Corn'], ['ZW=F', 'Wheat'], ['ZS=F', 'Soybeans'], ['KC=F', 'Coffee']] },
    { title: 'Companies', symbols: [['FCX', 'Freeport-McMoRan'], ['NUE', 'Nucor'], ['LIN', 'Linde']] },
    { title: 'Fund', symbols: [['XLB', 'Materials sector fund']] }] },
  { id: 'metals', title: 'Precious metals', groups: [
    { title: 'Metals', symbols: [['GC=F', 'Gold'], ['SI=F', 'Silver'], ['PL=F', 'Platinum'], ['PA=F', 'Palladium']] },
    { title: 'Funds', symbols: [['GLD', 'Gold fund'], ['SLV', 'Silver fund']] },
    { title: 'Miners', symbols: [['GDX', 'Gold miners fund'], ['NEM', 'Newmont'], ['AEM', 'Agnico Eagle']] }] },
  { id: 'crypto', title: 'Crypto', groups: [
    { title: 'Largest coins', symbols: [['BTC-USD', 'Bitcoin'], ['ETH-USD', 'Ethereum'], ['BNB-USD', 'BNB'], ['SOL-USD', 'Solana'], ['XRP-USD', 'XRP'], ['DOGE-USD', 'Dogecoin'], ['ADA-USD', 'Cardano'], ['AVAX-USD', 'Avalanche'], ['LINK-USD', 'Chainlink'], ['LTC-USD', 'Litecoin'], ['BCH-USD', 'Bitcoin Cash']] }] },
];
const CONSENSUS = ['AAPL|Apple', 'MSFT|Microsoft', 'NVDA|NVIDIA', 'GOOGL|Alphabet', 'AMZN|Amazon', 'META|Meta Platforms', 'TSLA|Tesla', 'BRK-B|Berkshire Hathaway', 'JPM|JPMorgan Chase', 'XOM|Exxon Mobil', 'UNH|UnitedHealth', 'LLY|Eli Lilly'];
const SEARCH_MS = 10 * 60_000, BOARD_MS = 3 * 60_000, PROFILE_MS = 30 * 60_000, UNKNOWN_MS = 2 * 60_000, CONSENSUS_MS = 6 * 3600e3, PARTIAL_MS = 10 * 60_000, CRYPTO_WAIT_MS = 8_000;
const PYTHON = fileURLToPath(new URL('../../../tools/markets/.venv/bin/python', import.meta.url)), SCRIPT = fileURLToPath(new URL('../../../tools/markets/research.py', import.meta.url));
const defaultRun = (args: string[], stdin?: string) => new Promise<string>((ok, bad) => {
  const child = execFile(PYTHON, [SCRIPT, ...args], { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (e, out) => e ? bad(e) : ok(out));
  child.stdin?.on('error', () => {}); child.stdin?.end(stdin ?? '');
});

export function createResearch(d: { run?: (args: string[], stdin?: string) => Promise<string>; now?: () => number; coin?: (id: string) => Promise<LiveView | null>; cryptoWait?: number } = {}) {
  const run = d.run ?? defaultRun, now = d.now ?? Date.now, { memo, kept } = createMemo(now);
  const call = async (args: string[], stdin?: string) => { try { return JSON.parse(await run(args, stdin)); } catch (e) { throw Object.assign(new Error('Market data unavailable'), { code: (e as { code?: unknown })?.code }); } };
  const iso = () => new Date(now()).toISOString();
  const spec = (id: string) => BOARDS.find(b => b.id === id);

  type Board = (typeof BOARDS)[number];
  const grouped = (b: Board, by: Map<string, Row>) => {
    const groups = b.groups.map(g => ({ title: g.title, rows: g.symbols.map(([s]) => by.get(s)).filter((r): r is Row => !!r) }));
    if (!groups.some(g => g.rows.length)) throw new Error('Market data unavailable');   // yfinance reports a block as an empty answer
    return groups;
  };
  async function yahoo(b: Board) {
    const out = await call(['board', b.groups.flatMap(g => g.symbols.map(([s, n]) => `${s}|${n}`)).join(',')]);
    return { groups: grouped(b, new Map<string, Row>((Array.isArray(out?.rows) ? out.rows : []).map((r: Row) => [r.symbol, r]))) };
  }
  async function coinbase(b: Board) {
    const by = new Map<string, Row>();
    for (const [symbol, name] of b.groups.flatMap(g => g.symbols)) {   // one at a time: Coinbase allows about 10 requests a second
      const v = await d.coin!(symbol).catch(() => null), closes = (v?.candles ?? []).map(c => c.c), prev = closes.at(-2), price = v?.price;
      if (price == null || !prev) continue;
      by.set(symbol, { symbol, name, price, change: price - prev, pct: (price / prev - 1) * 100, currency: null, points: closes });
    }
    return { groups: grouped(b, by), source: 'Coinbase' };
  }
  // Yahoo's board carries the full list, so it goes first; a block can hang for a minute, so it only gets a few seconds.
  const within = <T,>(work: Promise<T>, ms: number) => new Promise<T>((ok, bad) => { const timer = setTimeout(() => bad(new Error('Market data unavailable')), ms); work.then(ok, bad).finally(() => clearTimeout(timer)); });

  async function board(id: string) {
    const b = spec(id); if (!b) return null;
    return memo(`board:${id}`, BOARD_MS, async () => {
      const got: { groups: { title: string; rows: Row[] }[]; source?: string } = id === 'crypto' && d.coin ? await within(yahoo(b), d.cryptoWait ?? CRYPTO_WAIT_MS).catch(() => coinbase(b)) : await yahoo(b);
      const breadth = { up: 0, down: 0, flat: 0 };
      for (const r of got.groups.flatMap(g => g.rows)) breadth[r.pct != null && r.pct > 0 ? 'up' : r.pct != null && r.pct < 0 ? 'down' : 'flat']++;
      return { id, title: b.title, groups: got.groups, breadth, asOf: iso(), ...(got.source ? { source: got.source } : {}) };
    });
  }
  return {
    async search(q: string): Promise<{ results: unknown[] }> {
      const text = q.trim().slice(0, 64); if (!text) return { results: [] };
      return memo(`search:${text.toLowerCase()}`, SEARCH_MS, async () => { const out = await call(['search'], text); return { results: Array.isArray(out?.results) ? out.results : [] }; });
    },
    board,
    async pulse() {
      const got = await Promise.all(BOARDS.map(b => board(b.id).catch(() => null)));
      const sections = BOARDS.map((b, i) => {
        const v = got[i], rows = (v?.groups ?? []).flatMap(g => g.rows).filter(r => r.pct != null);
        const sorted = [...rows].sort((a, c) => c.pct! - a.pct!);
        return { id: b.id, title: b.title, ...(v?.breadth ?? { up: 0, down: 0, flat: 0 }), best: sorted[0] ?? null, worst: sorted.at(-1) ?? null };
      });
      return { sections, asOf: iso() };
    },
    consensus() {
      return memo<{ rows: unknown[]; asOf: string }>('consensus', v => v.rows.length === CONSENSUS.length ? CONSENSUS_MS : PARTIAL_MS, async () => {
        const out = await call(['consensus', CONSENSUS.join(',')]), rows = Array.isArray(out?.rows) ? out.rows : [];
        // ponytail: a company Yahoo drops for good keeps the older list until the brain restarts; compare by symbol if that ever matters
        if (!rows.length || rows.length < ((kept.get('consensus')?.value as { rows: unknown[] } | undefined)?.rows.length ?? 0)) throw new Error('Market data unavailable');
        return { rows, asOf: iso() };
      });
    },
    async profile(symbol: string): Promise<object | null> {
      if (!validSymbol(symbol)) return null;
      const key = `profile:${symbol}`;
      return memo<object | null>(key, v => v === null ? UNKNOWN_MS : PROFILE_MS, async () => { try { return await call(['profile', symbol]); } catch (e) { if ((e as { code?: unknown }).code === 3 && !kept.get(key)?.value) return null; throw e; } });
    },
  };
}
