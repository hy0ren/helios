import type { Vault, Note } from '../vault.ts';
import { localDay } from '../dates.ts';

// limit: true means stay under the target (a spending cap), so lower is better.
export interface Goal { id: string; label: string; target: number; unit: string; source: 'training' | 'transactions' | 'manual'; category?: string; actual?: number; limit?: boolean }
export interface ReviewSources { transactions(from: string, to: string): Promise<{ date: string; category: string; amount: number }[]>; events(from: string, to: string): Promise<unknown[]>;
  activities?(from: string, to: string): Promise<{ sport: string; start: string; distM: number; durS: number }[]> }
const GOALS = 'System/Goals.md';
const two = (n: number) => String(n).padStart(2, '0');
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

// Monday–Sunday, local time.
export function weekOf(date: string): { start: string; end: string; label: string } {
  const d = parse(date), monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  // ISO week: the week containing that Monday's Thursday.
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3), jan1 = new Date(thursday.getFullYear(), 0, 1);
  const week = Math.floor(Math.round((thursday.getTime() - jan1.getTime()) / 864e5) / 7) + 1;
  return { start: localDay(monday), end: localDay(sunday), label: `${thursday.getFullYear()}-W${two(week)}` };
}
export const dayOfYear = (date: string) => { const d = parse(date); return Math.round((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 864e5) + 1; };
const daysInYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
// Pace = actual / (target × dayOfYear / days in the year). Within 2% of the line counts as on pace (960 of 963 is not behind).
// A limit is over once it passes the line by more than 2%.
export function pace(actual: number | null, target: number, doy: number, days = 365, limit = false): 'on pace' | 'behind' | 'over' | 'No data yet' {
  if (actual === null) return 'No data yet';
  const ratio = actual / (target * doy / days);
  return limit ? (ratio <= 1.02 ? 'on pace' : 'over') : ratio >= 0.98 ? 'on pace' : 'behind';
}
const PER_UNIT: Record<string, (a: { distM: number; durS: number }) => number> = { miles: a => a.distM / 1609.344, km: a => a.distM / 1000, hours: a => a.durS / 3600 };

export function createReviews(o: { vault: Pick<Vault, 'read' | 'write'>; sources: ReviewSources }) {
  const goals = async (): Promise<Goal[]> => {
    const note = await o.vault.read(GOALS).catch(() => undefined);
    return Array.isArray(note?.fm.goals) ? (note!.fm.goals as Goal[]).filter(g => g && typeof g.id === 'string' && typeof g.label === 'string' && Number.isFinite(g.target) && g.target > 0) : [];
  };
  const budgets = async (): Promise<Record<string, number>> => Object.fromEntries(Object.entries((await o.vault.read(GOALS).catch(() => undefined))?.fm.weeklyBudget ?? {}).map(([k, v]) => [k, Number(v)]).filter(([, v]) => Number.isFinite(v)));
  async function actual(g: Goal, from: string, to: string): Promise<number | null> {
    if (g.source === 'manual') return Number.isFinite(g.actual) ? g.actual! : null;
    if (g.source === 'transactions' && g.category) {
      const rows = (await o.sources.transactions(from, to)).filter(t => t.category === g.category);
      // Signed: a refund nets against the spending it returns.
      return rows.length ? Math.max(0, Math.round(-rows.reduce((s, t) => s + t.amount, 0) * 100) / 100) : null;
    }
    const per = PER_UNIT[g.unit];
    if (g.source === 'training' && per && o.sources.activities) {
      const rows = (await o.sources.activities(from, to)).filter(a => !g.category || a.sport === g.category);
      return rows.length ? Math.round(rows.reduce((s, a) => s + per(a), 0) * 10) / 10 : null;
    }
    return null;
  }

  async function writeWeekly(date: string): Promise<Note> {
    const w = weekOf(date), budget = await budgets();
    // Categories with money out; a refund in the same week nets against them.
    const txs = await o.sources.transactions(w.start, w.end), spent: Record<string, number> = {};
    for (const c of new Set(txs.filter(t => t.amount < 0).map(t => t.category)))
      spent[c] = Math.max(0, Math.round(-txs.filter(t => t.category === c).reduce((s, t) => s + t.amount, 0) * 100) / 100);
    const spending = [...new Set([...Object.keys(spent), ...Object.keys(budget)])].sort().map(category => ({ category, spent: spent[category] ?? 0, budget: budget[category] ?? null }));
    const events = (await o.sources.events(w.start, w.end)).length;
    const lines = spending.map(s => `${s.category}: $${s.spent.toFixed(2)}${s.budget !== null ? ` of $${s.budget.toFixed(2)}${s.spent > s.budget ? ' (over)' : ''}` : ''}`);
    const body = [`Week of ${w.start} to ${w.end}.`, `${events} event${events === 1 ? '' : 's'} on the calendar.`, lines.length ? 'Spending:\n' + lines.map(l => `- ${l}`).join('\n') : 'No spending recorded.'].join('\n\n') + '\n';
    return o.vault.write(`Briefings/Weekly/${w.label}.md`, { id: `weekly-${w.label}`, type: 'review', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, weekStart: w.start, weekEnd: w.end, spending, events }, body);
  }
  async function writeYearly(date: string): Promise<Note> {
    const year = date.slice(0, 4), doy = dayOfYear(date), days = daysInYear(+year);
    const rows = [];
    for (const g of await goals()) { const a = await actual(g, `${year}-01-01`, date); rows.push({ id: g.id, label: g.label, target: g.target, unit: g.unit, actual: a, status: pace(a, g.target, doy, days, g.limit === true) }); }
    const body = [`Day ${doy} of ${days}.`, ...rows.map(r => `- ${r.label}: ${r.actual === null ? 'No data yet' : `${r.actual} of ${r.target} ${r.unit}, ${r.status}`}`)].join('\n') + '\n';
    return o.vault.write(`Briefings/Yearly/${year}.md`, { id: `yearly-${year}`, type: 'review', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, day: doy, goals: rows }, body);
  }
  return { writeWeekly, writeYearly };
}
