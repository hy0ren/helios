import type { Note } from './vault.ts';
import { localMidnight } from './dates.ts';

// Garmin is the source of truth for training metrics, Strava for activities (and kudos); one session recorded by both
// is one activity. All of it is local-only (§7c).
export type Sport = 'Run' | 'Bike' | 'Swim' | 'Other';
export interface Activity { id: string; source: 'strava' | 'garmin'; sport: Sport; start: string; distM: number; durS: number; kudos?: number; stravaId?: string; metrics?: Record<string, number> }
export interface Plan { race: string; start: string; weeks: { wk: number; miles: number; long: number }[] }

const MATCH_MS = 10 * 60_000, DAY = 864e5;
export function mergeActivities(strava: Activity[], garmin: Activity[]): Activity[] {
  const used = new Set<string>();
  const out = garmin.map(g => {
    const s = strava.find(x => !used.has(x.id) && x.sport === g.sport && Math.abs(Date.parse(x.start) - Date.parse(g.start)) <= MATCH_MS);
    if (!s) return g;
    used.add(s.id);
    return { ...g, stravaId: s.id, ...(s.kudos !== undefined ? { kudos: s.kudos } : {}) };
  });
  return [...out, ...strava.filter(s => !used.has(s.id))].sort((a, b) => a.start.localeCompare(b.start));
}

const planStart = (p: Plan) => { const [y, m, d] = p.start.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
export function planWeek(plan: Plan | null, now: Date): { wk: number; of: number } | null {
  if (!plan || !/^\d{4}-\d{2}-\d{2}$/.test(plan.start) || !plan.weeks.length) return null;
  const days = Math.round((localMidnight(now) - planStart(plan)) / DAY);
  const wk = Math.floor(days / 7) + 1;
  return days < 0 || wk > plan.weeks.length ? null : { wk, of: plan.weeks.length };
}

const UNIT: Record<Exclude<Sport, 'Other'>, [string, number]> = { Run: ['mi', 1 / 1609.344], Bike: ['mi', 1 / 1609.344], Swim: ['yd', 1.0936133] };
const r1 = (n: number) => Math.round(n * 10) / 10;
// The `training` collection: per sport, the six full weeks before this one, this week so far, and the plan.
export function trainingRecords(plan: Plan | null, acts: Activity[], now: Date): object[] {
  const pw = planWeek(plan, now);
  // Weeks line up with the plan's start; with no plan, with Monday. Calendar arithmetic, so DST never moves a boundary.
  const origin = pw ? new Date(planStart(plan!)) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const weekAt = (n: number) => new Date(origin.getFullYear(), origin.getMonth(), origin.getDate() + ((pw ? pw.wk - 1 : 0) + n) * 7).getTime();
  const at = new Date(now).toISOString();
  return (Object.keys(UNIT) as (keyof typeof UNIT)[]).filter(k => (k === 'Run' && pw) || acts.some(a => a.sport === k)).map(k => {
    const [unit, per] = UNIT[k], mine = acts.filter(a => a.sport === k);
    const vol = (from: number, to: number) => r1(mine.filter(a => { const t = Date.parse(a.start); return t >= from && t < to; }).reduce((s, a) => s + a.distM * per, 0));
    const week = k === 'Run' && pw ? plan!.weeks[pw.wk - 1] : null;
    return { id: k.toLowerCase(), k, unit, wk: Array.from({ length: 6 }, (_, i) => vol(weekAt(i - 6), weekAt(i - 5))), now: vol(weekAt(0), weekAt(1)), plan: week?.miles ?? 0,
      note: k === 'Run' && pw ? `Week ${pw.wk} of ${pw.of}` : '', next: week ? `Long run ${week.long} mi this week` : '', race: plan?.race ?? '',
      createdAt: at, updatedAt: at, provenance: { kind: 'service', ref: 'Pillars/Wellness/Training/Plan.md' } };
  });
}

export function wellnessLines(plan: Plan | null, recovery: { bodyBattery?: number; hrv?: number } | null, now: Date): string[] {
  const pw = planWeek(plan, now), lines: string[] = [];
  if (pw) { const w = plan!.weeks[pw.wk - 1]; lines.push(`Week ${pw.wk} of ${pw.of}: ${w.miles} mi planned, long run ${w.long} mi`); }
  const rec = [recovery?.bodyBattery !== undefined ? `body battery ${recovery.bodyBattery}` : '', recovery?.hrv !== undefined ? `HRV ${recovery.hrv} ms` : ''].filter(Boolean);
  if (rec.length) lines.push(`Recovery: ${rec.join(', ')}`);
  return lines;
}

// Daniel's plan note (Pillars/Wellness/Training/Plan.md); a malformed one counts as no plan.
export function readPlan(n: Note | null): Plan | null {
  const f = n?.fm as any;
  if (!f || typeof f.start !== 'string' || !Array.isArray(f.weeks)) return null;
  const weeks = f.weeks.filter((w: any) => w && Number.isFinite(w.miles) && Number.isFinite(w.long)).map((w: any, i: number) => ({ wk: i + 1, miles: w.miles, long: w.long }));
  return { race: typeof f.race === 'string' ? f.race : '', start: f.start, weeks };
}
