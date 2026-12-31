import { randomUUID } from 'node:crypto';
import { HttpError } from './auth.ts';
import { addDays, eventsBetween } from './calendar.ts';
import { localDay } from './dates.ts';
import type { Mission } from './missions.ts';
import { createQueue } from './queue.ts';
import { moveToTrash } from './trash.ts';
import type { Vault } from './vault.ts';

const folder = 'System/Scenarios', HORIZON = 366;
export interface WorkInputs { hoursPerDay: number; weekends: boolean; hoursPerTask: number; changes: Record<string, { shift?: number; hours?: number; skip?: boolean }> }
export interface MoneyInputs { start: number; monthly: number; years: number; low: number; expected: number; high: number }
type Event = { date: string; on?: string[]; s?: number; e?: number; allDay?: boolean };

const num = (v: unknown, low: number, high: number, label: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < low || v > high) throw new HttpError(400, `${label} must be between ${low.toLocaleString('en-US')} and ${high.toLocaleString('en-US')}.`);
  return v;
};
const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
function workInputs(v: any): WorkInputs {
  if (!object(v) || typeof v.weekends !== 'boolean' || !object(v.changes) || Object.keys(v.changes).length > 200) throw new HttpError(400, 'Invalid workload scenario.');
  const changes: WorkInputs['changes'] = {};
  for (const [id, c] of Object.entries(v.changes)) {
    if (!/^[0-9a-f-]{36}$/.test(id) || !object(c)) throw new HttpError(400, 'Invalid workload scenario.');
    changes[id] = { ...(c.shift === undefined ? {} : { shift: Math.round(num(c.shift, -365, 365, 'Days moved')) }), ...(c.hours === undefined ? {} : { hours: num(c.hours, 0, 5000, 'Hours left') }), ...(c.skip === true ? { skip: true } : {}) };
  }
  return { hoursPerDay: num(v.hoursPerDay, 0.5, 16, 'Hours a day'), weekends: v.weekends, hoursPerTask: num(v.hoursPerTask, 0.25, 200, 'Hours per task'), changes };
}
function moneyInputs(v: any): MoneyInputs {
  if (!object(v)) throw new HttpError(400, 'Invalid savings scenario.');
  const rate = (x: unknown, label: string) => num(x, -50, 50, label), low = rate(v.low, 'The low return'), expected = rate(v.expected, 'The expected return'), high = rate(v.high, 'The high return');
  if (low > expected || expected > high) throw new HttpError(400, 'Order the returns from low to high.');
  return { start: num(v.start, 0, 1e9, 'The starting amount'), monthly: num(v.monthly, -1e6, 1e6, 'The monthly amount'), years: Math.round(num(v.years, 1, 50, 'Years')), low, expected, high };
}

/** When each active mission would finish: free hours each day go to whatever is due first. Tasks have no recorded sizes, so every
 *  one counts the same unless Daniel says otherwise, and the range runs from a quarter less work to half as much again. */
export function planWork(input: WorkInputs, missions: Mission[], events: Event[], today: string) {
  const work = missions.filter(m => m.status === 'active').map(m => {
    const c = input.changes[m.id] ?? {}, left = m.tasks.filter(t => !t.group && t.state !== 'done').length;
    return { id: m.id, title: m.title, left, hours: c.hours ?? left * input.hoursPerTask, deadline: m.deadline && c.shift ? addDays(m.deadline, c.shift) : m.deadline, actual: m.deadline, skip: !!c.skip };
  }), doing = work.filter(w => !w.skip && w.hours > 0).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
  const busy = new Map<string, number>(), end = addDays(today, HORIZON);
  // Overlapping events count twice. Good enough for a forecast; merge the intervals if the calendar is often double-booked.
  for (const e of eventsBetween(events, today, end)) if (!e.allDay && Number.isFinite(e.s) && Number.isFinite(e.e)) busy.set(e.date, (busy.get(e.date) ?? 0) + Math.max(0, e.e! - e.s!) / 60);
  const free = Array.from({ length: HORIZON }, (_, i) => { const day = addDays(today, i), weekday = new Date(day + 'T12:00:00').getDay();
    return { day, hours: !input.weekends && (weekday === 0 || weekday === 6) ? 0 : Math.max(0, input.hoursPerDay - (busy.get(day) ?? 0)) }; });
  const finish = (scale: number) => {
    const left = new Map(doing.map(w => [w.id, w.hours * scale])), done = new Map<string, string>();
    for (const { day, hours } of free) {
      let open = hours;
      for (const w of doing) {
        const need = left.get(w.id)!; if (done.has(w.id) || !open) continue;
        const used = Math.min(need, open); open -= used; left.set(w.id, need - used);
        if (need - used < 1e-9) done.set(w.id, day);
      }
    }
    return done;
  };
  const [early, likely, late] = [0.75, 1, 1.5].map(finish);
  const weeks = Array.from({ length: 8 }, (_, w) => {
    const from = addDays(today, w * 7), to = addDays(from, 6);
    return { from, free: Math.round(free.slice(w * 7, w * 7 + 7).reduce((s, d) => s + d.hours, 0) * 10) / 10, due: Math.round(doing.filter(x => x.deadline && x.deadline <= to && (w === 0 || x.deadline >= from)).reduce((s, x) => s + x.hours, 0) * 10) / 10 };
  });
  return { kind: 'work' as const, weeks, missions: work.map(w => ({ ...w, early: early.get(w.id) ?? '', likely: likely.get(w.id) ?? '', late: late.get(w.id) ?? '',
    risk: w.skip || !w.hours || !w.deadline ? '' : !likely.get(w.id) || likely.get(w.id)! > w.deadline ? 'late' : !late.get(w.id) || late.get(w.id)! > w.deadline ? 'tight' : 'fits' })) };
}
/** Compound growth, monthly. Arithmetic on Daniel's assumptions: not a forecast, and nothing here can move money. */
export function planMoney(i: MoneyInputs) {
  const run = (rate: number) => {
    const monthly = (1 + rate / 100) ** (1 / 12) - 1, out = [Math.round(i.start)];
    let total = i.start;
    for (let m = 1; m <= i.years * 12; m++) { total = Math.max(0, total * (1 + monthly) + i.monthly); if (m % 12 === 0) out.push(Math.round(total)); }
    return out;
  };
  return { kind: 'money' as const, low: run(i.low), expected: run(i.expected), high: run(i.high), paidIn: Math.round(i.start + i.monthly * 12 * i.years) };
}

export function createScenarios(d: { vault: Vault; missions(): Promise<Mission[]>; events(): Event[]; now?: () => Date }) {
  const serial = createQueue(), now = d.now ?? (() => new Date());
  async function run(kind: unknown, inputs: unknown) {
    if (kind === 'money') { const i = moneyInputs(inputs); return { inputs: i, result: planMoney(i) }; }
    if (kind === 'work') { const i = workInputs(inputs); return { inputs: i, result: planWork(i, await d.missions(), d.events(), localDay(now())) }; }
    throw new HttpError(400, 'Choose a workload or savings scenario.');
  }
  async function list() {
    const notes = (await d.vault.list(folder, () => {})).filter(n => n.fm.type === 'scenario' && /^scenario-[0-9a-f-]{36}$/.test(n.fm.id) && typeof n.fm.name === 'string');
    const saved = await Promise.all(notes.map(async n => ({ id: n.fm.id, name: String(n.fm.name), kind: n.fm.kind, saved: n.fm.created, ...await run(n.fm.kind, n.fm.inputs).catch(() => ({ inputs: null, result: null })) })));
    return { saved: saved.filter(s => s.result).sort((a, b) => String(b.saved).localeCompare(String(a.saved))) };
  }
  async function mutate(v: any) {
    if (v?.action === 'save') {
      if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 80) throw new HttpError(400, 'Name it in 80 characters or fewer.');
      const { inputs } = await run(v.kind, v.inputs);
      if ((await list()).saved.length >= 50) throw new HttpError(409, 'Delete a saved scenario before adding another.');
      const id = 'scenario-' + randomUUID();
      await d.vault.write(`${folder}/${id}.md`, { id, type: 'scenario', sensitivity: 'local', source: { kind: 'user', ref: id }, name: v.name.trim(), kind: v.kind, inputs }, 'A what-if. Nothing in it is a record of what happened.\n');
    } else if (v?.action === 'remove') {
      if (typeof v.id !== 'string' || !/^scenario-[0-9a-f-]{36}$/.test(v.id)) throw new HttpError(400, 'Choose a saved scenario.');
      const path = `${folder}/${v.id}.md`, n = await d.vault.read(path).catch(() => null);
      if (!n) throw new HttpError(404, 'That scenario is gone.');
      await moveToTrash(d.vault, path, 'Scenario: ' + String(n.fm.name));
    } else throw new HttpError(400, 'Invalid scenario change.');
    return list();
  }
  return { list, act: (v: any) => v?.action === 'run' ? run(v.kind, v.inputs) : serial(() => mutate(v)) };
}
export type Scenarios = ReturnType<typeof createScenarios>;
