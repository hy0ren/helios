import type { Vault, Note } from '../vault.ts';

export interface Goal { id: string; label: string; target: number; unit: string; source: 'training' | 'transactions' | 'manual'; category?: string; actual?: number }
export interface ReviewSources { transactions(from: string, to: string): Promise<{ date: string; category: string; amount: number }[]>; events(from: string, to: string): Promise<unknown[]> }
const GOALS = 'System/Goals.md';
const two = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

// Monday–Sunday, local time.
export function weekOf(date: string): { start: string; end: string; label: string } {
  const d = parse(date), monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  // ISO week: the week containing that Monday's Thursday.
  const thursday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 3), jan1 = new Date(thursday.getFullYear(), 0, 1);
  const week = Math.floor((thursday.getTime() - jan1.getTime()) / 864e5 / 7) + 1;
  return { start: day(monday), end: day(sunday), label: `${thursday.getFullYear()}-W${two(week)}` };
}
export const dayOfYear = (date: string) => { const d = parse(date); return Math.round((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / 864e5) + 1; };
// Pace = actual / (target × dayOfYear / 365). Within 2% of the line counts as on pace (960 of 963 is not behind).
export function pace(actual: number | null, target: number, doy: number): 'on pace' | 'behind' | 'No data yet' {
  if (actual === null) return 'No data yet';
  return actual / (target * doy / 365) >= 0.98 ? 'on pace' : 'behind';
}

export function createReviews(o: { vault: Pick<Vault, 'read' | 'write'>; sources: ReviewSources }) {
  const goals = async (): Promise<Goal[]> => {
    const note = await o.vault.read(GOALS).catch(() => undefined);
    return Array.isArray(note?.fm.goals) ? (note!.fm.goals as Goal[]).filter(g => g && typeof g.id === 'string' && typeof g.label === 'string' && Number.isFinite(g.target) && g.target > 0) : [];
  };
  const budgets = async (): Promise<Record<string, number>> => ((await o.vault.read(GOALS).catch(() => undefined))?.fm.weeklyBudget as Record<string, number>) ?? {};
  async function actual(g: Goal, from: string, to: string): Promise<number | null> {
    if (g.source === 'manual') return Number.isFinite(g.actual) ? g.actual! : null;
    if (g.source === 'transactions' && g.category) {
      const rows = (await o.sources.transactions(from, to)).filter(t => t.category === g.category);
      return rows.length ? Math.round(rows.reduce((s, t) => s + Math.abs(t.amount), 0) * 100) / 100 : null;
    }
    return null; // training arrives in Phase 6
  }

  async function writeWeekly(date: string): Promise<Note> {
    const w = weekOf(date), budget = await budgets();
    const spent: Record<string, number> = {};
    for (const t of await o.sources.transactions(w.start, w.end)) if (t.amount < 0) spent[t.category] = Math.round(((spent[t.category] ?? 0) - t.amount) * 100) / 100;
    const spending = [...new Set([...Object.keys(spent), ...Object.keys(budget)])].sort().map(category => ({ category, spent: spent[category] ?? 0, budget: budget[category] ?? null }));
    const events = (await o.sources.events(w.start, w.end)).length;
    const lines = spending.map(s => `${s.category}: $${s.spent.toFixed(2)}${s.budget !== null ? ` of $${s.budget.toFixed(2)}${s.spent > s.budget ? ' (over)' : ''}` : ''}`);
    const body = [`Week of ${w.start} to ${w.end}.`, `${events} event${events === 1 ? '' : 's'} on the calendar.`, lines.length ? 'Spending:\n' + lines.map(l => `- ${l}`).join('\n') : 'No spending recorded.'].join('\n\n') + '\n';
    return o.vault.write(`Briefings/Weekly/${w.label}.md`, { id: `weekly-${w.label}`, type: 'review', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, weekStart: w.start, weekEnd: w.end, spending, events }, body);
  }
  async function writeYearly(date: string): Promise<Note> {
    const year = date.slice(0, 4), doy = dayOfYear(date);
    const rows = [];
    for (const g of await goals()) { const a = await actual(g, `${year}-01-01`, date); rows.push({ id: g.id, label: g.label, target: g.target, unit: g.unit, actual: a, status: pace(a, g.target, doy) }); }
    const body = [`Day ${doy} of 365.`, ...rows.map(r => `- ${r.label}: ${r.actual === null ? 'No data yet' : `${r.actual} of ${r.target} ${r.unit}, ${r.status}`}`)].join('\n') + '\n';
    return o.vault.write(`Briefings/Yearly/${year}.md`, { id: `yearly-${year}`, type: 'review', sensitivity: 'local', source: { kind: 'service', ref: 'herald' }, day: doy, goals: rows }, body);
  }
  return { writeWeekly, writeYearly };
}
