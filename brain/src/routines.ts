import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Note, Vault } from './vault.ts';
import type { EventLog } from './log.ts';
import { localDay } from './dates.ts';
export { localDay } from './dates.ts';

// Wellness: Daniel's routines and products (Pillars/Wellness/Appearance), and each day's note (Pillars/Wellness/Daily),
// which Health, Garmin, routine checks and mood all write to. Everything here is local-only.
const ROOT = 'Pillars/Wellness';
const REMIND_DAYS = 5, VIEW_DAYS = 30;
export interface Product { sizeMl: number; perUseMl: number; usesPerDay: number; openedOn: string }

const ymd = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const pos = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const md = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function runsOutOn(p: Partial<Product>): { runsOut: string; remindOn: string } | null {
  if (!pos(p.sizeMl) || !pos(p.perUseMl) || !pos(p.usesPerDay) || !ymd(p.openedOn)) return null;
  const runsOut = addDays(p.openedOn, Math.floor(p.sizeMl! / p.perUseMl! / p.usesPerDay!));
  return { runsOut, remindOn: addDays(runsOut, -REMIND_DAYS) };
}

async function notes(vault: Vault, folder: string): Promise<Note[]> {
  const files = await readdir(await vault.resolve(folder)).catch(() => [] as string[]);
  return (await Promise.all(files.filter(f => f.endsWith('.md')).sort().map(f => vault.read(`${folder}/${f}`).catch(() => null)))).filter((n): n is Note => n !== null);
}
const products = async (vault: Vault) => (await notes(vault, `${ROOT}/Appearance/Products`)).filter(n => n.fm.type === 'product')
  .map(n => ({ name: basename(n.path, '.md'), ...(n.fm as unknown as Product), ...runsOutOn(n.fm as unknown as Product) }));
async function routines(vault: Vault): Promise<{ morning: string[]; night: string[] }> {
  const f = (await vault.read(`${ROOT}/Appearance/Routines.md`).catch(() => null))?.fm as any;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length <= 200) : []);
  return { morning: list(f?.morning), night: list(f?.night) };
}

// The manual and imported entries share one read-then-write queue per day.
const days = new Map<string, Promise<unknown>>();
export function onDay<T>(vault: Vault, date: string, fn: () => Promise<T>): Promise<T> {
  const key = `${vault.root}|${date}`, run = (days.get(key) ?? Promise.resolve()).then(fn), tail = run.catch(() => {});
  days.set(key, tail);
  void tail.then(() => { if (days.get(key) === tail) days.delete(key); });
  return run;
}

// Merge into the day's note; anything another source wrote stays.
const updateDay = (vault: Vault, date: string, fn: (fm: Record<string, unknown>) => Record<string, unknown>) => onDay(vault, date, async () => {
  const rel = `${ROOT}/Daily/${date}.md`, prev = await vault.read(rel).catch(() => null);
  const base = { id: `wellness-${date}`, type: 'wellness-day', date, ...prev?.fm, sensitivity: 'local', source: prev?.fm.source ?? { kind: 'user', ref: rel } };
  return vault.write(rel, { ...base, ...fn(base) } as never, prev?.body ?? '');
});

// Once per product and run-out date, on or after its reminder day (a day the brain was off still gets it).
export async function remindReorders(vault: Vault, log: Pick<EventLog, 'append' | 'all'>, today: string): Promise<string[]> {
  const sent = new Set((await log.all()).filter(e => e.type === 'notify' && typeof e.reorderKey === 'string').map(e => e.reorderKey as string));
  const out: string[] = [];
  for (const p of await products(vault)) {
    if (!p.runsOut || today < p.remindOn! || today > p.runsOut) continue;
    const reorderKey = `reorder:${p.name}:${p.runsOut}`;
    if (sent.has(reorderKey)) continue;
    await log.append({ type: 'notify', source: 'system', tone: 'info', title: `${p.name} runs out ${md(p.runsOut)}`, detail: 'Time to reorder it.', link: ['pillars', 'wellness:Appearance'], reorderKey });
    out.push(p.name);
  }
  return out;
}

export async function checkRoutine(vault: Vault, date: string, input: { routine: 'morning' | 'night'; step: string; done: boolean }): Promise<object | 'invalid'> {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !['routine', 'step', 'done'].includes(k)) || typeof input.done !== 'boolean') return 'invalid';
  const r = await routines(vault);
  if (!(input.routine === 'morning' || input.routine === 'night') || !r[input.routine].includes(input.step)) return 'invalid';
  const key = `${input.routine}:${input.step}`;
  const note = await updateDay(vault, date, fm => {
    const set = new Set(Array.isArray(fm.routines) ? fm.routines as string[] : []);
    if (input.done) set.add(key); else set.delete(key);
    return { routines: [...set] };
  });
  return { date, routines: note.fm.routines };
}

export async function setMood(vault: Vault, date: string, input: { score: number; note?: string }): Promise<object | 'invalid'> {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !['score', 'note'].includes(k)) || !Number.isInteger(input.score) || input.score < 1 || input.score > 5
    || ('note' in input && (typeof input.note !== 'string' || input.note.length > 2000))) return 'invalid';
  const note = await updateDay(vault, date, () => ({ mood: input.score, moodNote: input.note || undefined })); // undefined drops the old note
  return { date, mood: note.fm.mood };
}

const CHECKIN_AREAS = ['wellness', 'health', 'fitness', 'appearance', 'mental'] as const;
type CheckinArea = typeof CHECKIN_AREAS[number];
function checkinsOf(value: unknown): Partial<Record<CheckinArea, string>> {
  if (!value || typeof value !== 'object') return {};
  const fields = value as Record<string, unknown>;
  return Object.fromEntries(CHECKIN_AREAS.flatMap(key => typeof fields[key] === 'string' ? [[key, fields[key]]] : []));
}

export async function saveCheckin(vault: Vault, value: unknown, today = localDay()) {
  if (!value || typeof value !== 'object') return 'invalid';
  const { date, area, note } = value as Record<string, unknown>;
  if (!ymd(date) || date < addDays(today, -(VIEW_DAYS - 1)) || date > today ||
      !Number.isFinite(Date.parse(date)) || addDays(date, 0) !== date ||
      !CHECKIN_AREAS.includes(area as CheckinArea) || typeof note !== 'string' || !note.trim() || note.length > 2000) return 'invalid';
  const saved = await updateDay(vault, date, fm => ({ checkins: { ...checkinsOf(fm.checkins), [area as CheckinArea]: note.trim() } }));
  return { path: saved.path, date };
}

export async function wellnessView(vault: Vault, now = new Date()) {
  const today = localDay(now), from = addDays(today, -(VIEW_DAYS - 1));
  const days = (await notes(vault, `${ROOT}/Daily`)).filter(n => ymd(n.fm.date) && n.fm.date >= from && n.fm.date <= today)
    .map(n => { const f = n.fm as any; return { date: f.date as string, sleepMin: f.sleepMin, rhr: f.rhr, hrv: f.hrv, steps: f.steps, weightKg: f.weightKg, mood: f.mood, moodNote: f.moodNote,
      routines: Array.isArray(f.routines) ? f.routines : [], workouts: Array.isArray(f.workouts) ? f.workouts : [], garmin: f.garmin ?? null,
      checkins: checkinsOf(f.checkins) }; })
    .sort((a, b) => a.date.localeCompare(b.date));
  const r = await routines(vault), done = new Set(days.find(d => d.date === today)?.routines ?? []);
  const steps = (k: 'morning' | 'night') => r[k].map(s => [s, done.has(`${k}:${s}`)] as [string, boolean]);
  return { today, days, routines: { morning: steps('morning'), night: steps('night') }, products: (await products(vault)).sort((a, b) => (a.runsOut ?? '9').localeCompare(b.runsOut ?? '9')) };
}
