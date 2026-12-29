import type { Note, Vault } from './vault.ts';
import type { Index } from './index-db.ts';
import { DAY } from './dates.ts';

// Wire records for the Plaid-backed finance notes (Pillars/Financial/...).
const meta = (n: Note) => ({ createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'service', ref: n.path } });
const generic = (n: Note): object => { const { created, updated, source, sensitivity, type, ...rest } = n.fm as any; return { ...rest, ...meta(n) }; };
export const accountRecord = (n: Note): object => ({ id: n.fm.id, name: n.fm.name, currency: 'USD', cash: n.fm.cash ?? 0, current: n.fm.current ?? n.fm.cash ?? 0,
  kind: String(n.fm.kind ?? ''), sub: String(n.fm.sub ?? ''), mask: String(n.fm.mask ?? ''), ...meta(n) });
// "Entered by you" wins: a basisOverride Daniel typed replaces Plaid's reported basis.
export const holdingRecord = (n: Note): object => {
  const f = n.fm as any;
  return { id: f.id, t: f.t, n: f.n, sh: f.sh, px: f.px, d: f.d ?? 0, plaid: Array.isArray(f.basisOverride) ? f.basisOverride : f.plaid ?? null, basisSource: basisSource(n), ...meta(n) };
};
export const cardRecord = generic;


// The Plaid basis, unless Daniel entered his own: then every figure says "entered by you".
export const basisSource = (n: Note): 'plaid' | 'you' => Array.isArray((n.fm as any).basisOverride) ? 'you' : 'plaid';

export interface Tx { id: string; date: string; merchant: string; amount: number; account?: string; category?: string }
const at = (d: string) => Date.parse(`${d}T12:00:00`);
const utcDay = (d: string) => Date.parse(d.slice(0, 10) + 'T00:00:00Z'); // calendar days: DST shifts local noon by an hour
const cents = (n: number) => Math.round(n * 100) / 100;

// dup: the later of two same-merchant, same-amount charges within 3 days. up: a monthly charge (3+ months at one price) that rose.
export function flags(txs: Tx[]): { dup: string[]; up: { merchant: string; from: number; to: number }[] } {
  const charges = txs.filter(t => t.amount < 0 && t.merchant).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const dup = charges.filter((t, i) => charges.slice(0, i).some(p => p.merchant === t.merchant && p.amount === t.amount && utcDay(t.date) - utcDay(p.date) <= 3 * DAY)).map(t => t.id);
  const up: { merchant: string; from: number; to: number }[] = [];
  for (const merchant of new Set(charges.map(t => t.merchant))) {
    const list = charges.filter(t => t.merchant === merchant), last = list.at(-1)!, before = list.slice(-4, -1);
    const monthly = list.slice(-4).every((t, i, a) => i === 0 || (at(t.date) - at(a[i - 1].date) >= 25 * DAY && at(t.date) - at(a[i - 1].date) <= 35 * DAY));
    if (before.length === 3 && monthly && before.every(t => t.amount === before[0].amount) && last.amount < before[0].amount)
      up.push({ merchant, from: -before[0].amount, to: -last.amount });
  }
  return { dup, up };
}

const NOT_SPENDING = /^(INCOME|TRANSFER_IN|TRANSFER_OUT|LOAN_PAYMENTS)$/;
// Average monthly spending over the last 90 days: charges, not transfers, card payments or income.
export const monthlySpend = (txs: Tx[], now = new Date()) =>
  cents(-txs.filter(t => t.amount < 0 && !NOT_SPENDING.test(t.category ?? '') && at(t.date) > +now - 90 * DAY && at(t.date) <= +now).reduce((s, t) => s + t.amount, 0) / 3);
export const cushion = (hysa: number, spend: number): number | null => (spend > 0 ? Math.round(hysa / spend * 10) / 10 : null);
export const interestYTD = (account: string, txs: Tx[], year: number) =>
  cents(txs.filter(t => t.account === account && t.amount > 0 && t.date.startsWith(`${year}-`) && /interest/i.test(t.merchant)).reduce((s, t) => s + t.amount, 0));

// Stooq daily closes; the value then is at today's share counts, so it measures the holdings, not deposits.
export async function vsBenchmark(holdings: { t: string; sh: number }[], days = 365, o: { fetch?: typeof fetch; now?: Date } = {}): Promise<{ portfolioPct: number | null; spxPct: number | null }> {
  const now = o.now ?? new Date(), d1 = new Date(+now - (days + 10) * DAY).toISOString().slice(0, 10).replace(/-/g, '');
  async function closes(sym: string): Promise<[string, number][]> {
    try {
      const r = await (o.fetch ?? fetch)(`https://stooq.com/q/d/l/?s=${encodeURIComponent(sym)}&i=d&d1=${d1}`, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
      const text = await r.text();
      if (!r.ok || text.length > 512 * 1024 || /^\s*</.test(text)) return [];
      return text.trim().split(/\r?\n/).slice(1).map(l => l.split(',')).map(v => [v[0], Number(v[4])] as [string, number]).filter(([d, c]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && c > 0);
    } catch { return []; }
  }
  const pair = (rows: [string, number][]): [number, number] | null => {
    if (!rows.length) return null;
    const [last, close] = rows.at(-1)!, cut = new Date(at(last) - days * DAY).toISOString().slice(0, 10);
    const then = rows.filter(([d]) => d <= cut).at(-1);
    return then ? [then[1], close] : null;
  };
  const pct = (a: number, b: number) => Math.round((b / a - 1) * 10000) / 100;
  const held = holdings.filter(h => /^[A-Za-z.\-]{1,10}$/.test(h.t) && h.sh > 0);
  const [spx, ...pairs] = await Promise.all(['^spx', ...held.map(h => `${h.t.toLowerCase()}.us`)].map(async s => pair(await closes(s))));
  let was = 0, is = 0;
  for (const [i, h] of held.entries()) {
    const p = pairs[i];
    if (p) { was += h.sh * p[0]; is += h.sh * p[1]; }
  }
  return { portfolioPct: was ? pct(was, is) : null, spxPct: spx ? pct(spx[0], spx[1]) : null };
}

// Yearly limits (the IRA contribution limit and the like) are Daniel's numbers in the vault, never constants in code.
const GOALS = 'System/Goals.md';
export async function readGoals(vault: Vault): Promise<{ limits: Record<string, number>; emergencyMonths: number }> {
  // Seed only when the file is missing; an unreadable file is left alone (defaults, no overwrite).
  let n = await vault.read(GOALS).catch((e: NodeJS.ErrnoException) => (e?.code === 'ENOENT' ? null : undefined));
  if (n === undefined) return { limits: {}, emergencyMonths: 6 };
  if (n === null) n = await vault.write(GOALS, { id: 'goals', type: 'goals', sensitivity: 'local', source: { kind: 'vault', ref: 'seed:goals' }, year: new Date().getFullYear(),
    limits: { iraContribution: 7000 }, emergencyMonths: 6 } as never, 'Yearly limits and targets for the Financial pillar. Update the IRA limit each January.\n');
  const f = n.fm as any, limits = f.limits && typeof f.limits === 'object' ? Object.fromEntries(Object.entries(f.limits).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number> : {};
  return { limits, emergencyMonths: typeof f.emergencyMonths === 'number' ? f.emergencyMonths : 6 };
}

// Daniel's lots for a holding (null puts Plaid's figures back). Only the holding note's basisOverride changes.
export async function setBasis(vault: Vault, index: Pick<Index, 'upsert'>, id: string, lots: { sh: number; px: number; date: string }[] | null): Promise<object | null | 'invalid'> {
  if (lots !== null && (!Array.isArray(lots) || !lots.length || lots.length > 200 || lots.some(l => !l || Object.keys(l).some(k => !['sh', 'px', 'date'].includes(k))
    || !(typeof l.sh === 'number' && l.sh > 0 && Number.isFinite(l.sh)) || !(typeof l.px === 'number' && l.px >= 0 && Number.isFinite(l.px)) || typeof l.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(l.date)))) return 'invalid';
  const n = (await vault.list('Pillars/Financial/Holdings', () => {})).find(x => x.fm.type === 'holding' && x.fm.id === id);
  if (!n) return null;
  const { basisOverride, ...fm } = n.fm as any;
  const note = await vault.write(n.path, (lots ? { ...fm, basisOverride: lots } : fm) as never, n.body);
  const record = holdingRecord(note);
  index.upsert('holdings', record, note);
  return record;
}

// Everything the Financial pages compute, from the Plaid notes and cached transactions. The benchmark (network) is
// fetched at most every 6 hours (10 minutes after a failure), and only when connectors are on.
export function createFinance(d: { vault: Vault; index: Pick<Index, 'list'>; transactions: () => Tx[]; benchmark: boolean; fetch?: typeof fetch; now?: () => Date }) {
  let bench: { at: number; v: Awaited<ReturnType<typeof vsBenchmark>> } | null = null;
  async function view() {
    const now = d.now?.() ?? new Date(), txs = d.transactions();
    const savings = (await d.vault.list('Pillars/Financial/Accounts', () => {})).filter(n => n.fm.type === 'account' && n.fm.sub === 'savings' && !n.fm.gone);
    const hysa = savings.reduce((s, n) => s + (Number(n.fm.current ?? n.fm.cash) || 0), 0), spend = monthlySpend(txs, now);
    if (d.benchmark && (!bench || +now - bench.at > (bench.v.spxPct === null ? 10 * 60_000 : 6 * 3_600_000))) {
      const holdings = (d.index.list('holdings') as { t: string; sh: number }[]);
      bench = { at: +now, v: await vsBenchmark(holdings, 365, { fetch: d.fetch, now }) };
    }
    return { flags: flags(txs), hysa, monthlySpend: spend, cushion: cushion(hysa, spend), goals: await readGoals(d.vault),
      interestYTD: Object.fromEntries(savings.map(n => [n.fm.id, interestYTD(String(n.fm.account ?? ''), txs, now.getFullYear())])),
      benchmark: bench?.v ?? { portfolioPct: null, spxPct: null } };
  }
  return { view };
}
