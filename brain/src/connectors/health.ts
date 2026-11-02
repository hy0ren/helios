import { isDeepStrictEqual } from 'node:util';
import type { Vault } from '../vault.ts';
import { onDay } from '../routines.ts';

// Health Auto Export (iOS) pushes JSON to POST /api/ingest/health: { data: { metrics: [...], workouts: [...] } }.
// Each day becomes Pillars/Wellness/Daily/<date>.md (local-only). A metric is set, never added to, so a re-sent day
// changes nothing; workouts are kept on their day keyed by start time + type. Unknown metrics are ignored.
const STAMP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/;
const bad = () => new Error('Not a Health Auto Export payload');
const LB = 0.45359237, MI = 1.609344;

function when(v: unknown): { day: string; iso: string } {
  const m = typeof v === 'string' ? STAMP.exec(v) : null;
  if (!m) throw bad();
  return { day: m[1], iso: `${m[1]}T${m[2]}${m[3]}:${m[4]}` };
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

type Day = { steps?: number; rhr?: number[]; hrv?: number[]; weightKg?: number; sleepH?: number; workouts?: Workout[] };
interface Workout { key: string; type: string; start: string; min: number; km?: number; kcal?: number }

export async function ingestHealth(vault: Vault, payload: any): Promise<{ days: string[]; workouts: number; ignored: string[] }> {
  const data = payload?.data;
  if (!data || typeof data !== 'object' || (data.metrics !== undefined && !Array.isArray(data.metrics)) || (data.workouts !== undefined && !Array.isArray(data.workouts))) throw bad();
  const days = new Map<string, Day>(), ignored = new Set<string>();
  const day = (d: string) => days.get(d) ?? days.set(d, {}).get(d)!;
  for (const m of data.metrics ?? []) {
    if (!m || typeof m.name !== 'string' || !Array.isArray(m.data)) throw bad();
    for (const p of m.data) {
      if (m.name === 'sleep_analysis') {
        // Aggregated nights carry sleepEnd; raw segments carry endDate and a stage. Either way the night belongs to the wake-up day.
        // With sleep stages (Apple Watch) `asleep` is 0 and the night is totalSleep, or the stages' sum; 0 counts as missing.
        const pos = (v: unknown) => { const n = num(v); return n !== null && n > 0 ? n : null; };
        const stages = ['core', 'deep', 'rem'].map(k => pos(p?.[k])).filter((v): v is number => v !== null);
        const asleep = pos(p?.totalSleep) ?? pos(p?.asleep) ?? (stages.length ? stages.reduce((a, b) => a + b, 0) : null);
        const seg = typeof p?.value === 'string' && !/in ?bed|awake/i.test(p.value) ? num(p?.qty) : null;
        const end = p?.sleepEnd ?? p?.endDate;
        if (asleep !== null) day(when(end).day).sleepH = asleep;
        else if (seg !== null) { const d = day(when(end).day); d.sleepH = (d.sleepH ?? 0) + seg; }
        continue;
      }
      const q = num(p?.qty), { day: d } = when(p?.date);
      if (q === null) continue;
      if (m.name === 'step_count') day(d).steps = (day(d).steps ?? 0) + q;
      else if (m.name === 'resting_heart_rate') (day(d).rhr ??= []).push(q);
      else if (m.name === 'heart_rate_variability') (day(d).hrv ??= []).push(q);
      else if (m.name === 'weight_body_mass') day(d).weightKg = /lb/i.test(String(m.units)) ? q * LB : q;
      else ignored.add(m.name);
    }
  }
  let workouts = 0;
  for (const w of data.workouts ?? []) {
    if (!w || typeof w.name !== 'string') throw bad();
    const start = when(w.start), dist = num(w.distance?.qty), kcal = num(w.activeEnergyBurned?.qty);
    const km = dist === null ? undefined : round(/mi/i.test(String(w.distance?.units)) ? dist * MI : /^m$/i.test(String(w.distance?.units)) ? dist / 1000 : dist, 2);
    const cal = kcal === null ? undefined : round(/kj/i.test(String(w.activeEnergyBurned?.units)) ? kcal / 4.184 : kcal);
    (day(start.day).workouts ??= []).push({ key: `${start.iso}|${w.name}`, type: w.name.slice(0, 80), start: start.iso, min: round((num(w.duration) ?? 0) / 60),
      ...(km !== undefined ? { km } : {}), ...(cal !== undefined ? { kcal: cal } : {}) });
    workouts++;
  }
  const avg = (a?: number[]) => (a?.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined);
  for (const [date, d] of [...days].sort()) await onDay(vault, date, async () => {
    const rel = `Pillars/Wellness/Daily/${date}.md`, prev = await vault.read(rel).catch(() => null);
    const set: Record<string, unknown> = {
      ...(d.sleepH !== undefined ? { sleepMin: round(d.sleepH * 60) } : {}), ...(d.rhr ? { rhr: round(avg(d.rhr)!) } : {}), ...(d.hrv ? { hrv: round(avg(d.hrv)!, 1) } : {}),
      ...(d.steps !== undefined ? { steps: round(d.steps) } : {}), ...(d.weightKg !== undefined ? { weightKg: round(d.weightKg, 1) } : {}),
    };
    if (d.workouts) {
      const kept = new Map<string, Workout>(((prev?.fm.workouts as Workout[]) ?? []).map(w => [w.key, w]));
      for (const w of d.workouts) kept.set(w.key, w);
      set.workouts = [...kept.values()].sort((a, b) => a.start.localeCompare(b.start));
    }
    const fm = { id: `wellness-${date}`, type: 'wellness-day', date, ...prev?.fm, ...set, sensitivity: 'local', source: { kind: 'service', ref: 'health-auto-export' } };
    if (prev && isDeepStrictEqual({ ...prev.fm, updated: '' }, { ...fm, updated: '' })) return;
    await vault.write(rel, fm as never, prev?.body ?? '');
  });
  return { days: [...days.keys()].sort(), workouts, ignored: [...ignored].sort() };
}
