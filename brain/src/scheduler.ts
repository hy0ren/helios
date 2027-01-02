import type { EventLog } from './log.ts';
import { localDay } from './dates.ts';

export interface JobContext { signal: AbortSignal; occurrence: string; scheduledAt: string }
export interface ScheduledJob { id: string; when: string; run: (context: JobContext) => Promise<void>;
  catchUp?: boolean }   // false: a schedule just set or changed waits for its next time instead of running the one it missed
export interface SchedulerOptions {
  now?: () => Date;
  timers?: { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (timer: any) => void };
}
type Schedule = { kind: 'daily' | 'weekly'; hour: number; minute: number; weekday?: number } | { kind: 'every'; ms: number };
type Slot = { at: number; key: string };
type Entry = { job: ScheduledJob; schedule: Schedule; next: Slot | null; controller?: AbortController };
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function parse(when: string): Schedule {
  const interval = /^every ([1-9]\d*)(m|h)$/.exec(when);
  if (interval) {
    const ms = Number(interval[1]) * (interval[2] === 'm' ? 60_000 : 3_600_000);
    if (!Number.isSafeInteger(ms)) throw new Error('Invalid schedule');
    return { kind: 'every', ms };
  }
  const match = /^(daily|weekly (sun|mon|tue|wed|thu|fri|sat)) ([01]\d|2[0-3]):([0-5]\d)$/.exec(when);
  if (!match) throw new Error('Invalid schedule');
  return { kind: match[2] ? 'weekly' : 'daily', weekday: match[2] ? weekdays.indexOf(match[2]) : undefined, hour: +match[3], minute: +match[4] };
}
export const isSchedule = (when: string): boolean => { try { parse(when); return true; } catch { return false; } };
function localSlot(date: Date, schedule: Exclude<Schedule, { kind: 'every' }>): Slot {
  const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), schedule.hour, schedule.minute);
  // A nonexistent wall time runs at the first valid minute after the DST gap.
  if (at.getHours() !== schedule.hour || at.getMinutes() !== schedule.minute) {
    for (;;) {
      const previous = new Date(+at - 60_000);
      if (localDay(previous) !== localDay(date) || previous.getHours() * 60 + previous.getMinutes() < schedule.hour * 60 + schedule.minute) break;
      at.setTime(+previous);
    }
  }
  const keyDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (schedule.kind === 'weekly') keyDate.setDate(keyDate.getDate() - (keyDate.getDay() + 6) % 7);
  return { at: +at, key: localDay(keyDate) };
}
function slots(schedule: Schedule, now: Date): { due: Slot | null; next: Slot } {
  if (schedule.kind === 'every') {
    const at = Math.floor(+now / schedule.ms) * schedule.ms;
    return { due: { at, key: String(at) }, next: { at: at + schedule.ms, key: String(at + schedule.ms) } };
  }
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (schedule.kind === 'weekly') date.setDate(date.getDate() - (date.getDay() - schedule.weekday! + 7) % 7);
  let due = localSlot(date, schedule);
  if (due.at > +now) {
    date.setDate(date.getDate() - (schedule.kind === 'daily' ? 1 : 7)); due = localSlot(date, schedule);
  }
  date.setDate(date.getDate() + (schedule.kind === 'daily' ? 1 : 7));
  return { due, next: localSlot(date, schedule) };
}

export class Scheduler {
  #log: EventLog;
  #now: () => Date;
  #timers: NonNullable<SchedulerOptions['timers']>;
  #entries = new Map<string, Entry>();
  #attempts = new Map<string, number>();
  #completed = new Set<string>();
  #latest = new Map<string, string>();
  #last = new Map<string, { outcome: 'done' | 'fail' | 'cancel'; at: string }>();
  #timer: unknown;
  #started = false;
  #holding = false;
  hold(on: boolean): void {
    this.#holding = on;
    if (!on && this.#started) this.#enqueue(() => this.#tick());
  }
  #chain: Promise<void> = Promise.resolve();
  #runs = new Set<Promise<void>>();
  #activeIds = new Set<string>();
  #failure: unknown;
  constructor(log: EventLog, options: SchedulerOptions = {}) {
    this.#log = log; this.#now = options.now ?? (() => new Date());
    this.#timers = options.timers ?? { setTimeout, clearTimeout };
  }
  add(job: ScheduledJob): void {
    if (!job.id || this.#entries.has(job.id)) throw new Error('Duplicate or missing job id');
    const entry: Entry = { job, schedule: parse(job.when), next: null };
    this.#entries.set(job.id, entry);
    if (this.#started) this.#enqueue(() => { this.#initialize(entry); this.#tick(); });
  }
  remove(id: string): void {
    const entry = this.#entries.get(id);
    if (!entry) return;
    entry.controller?.abort(); this.#entries.delete(id);
    if (this.#started) this.#arm();
  }
  #key(entry: Entry, occurrence: string): string { return JSON.stringify([entry.job.id, entry.job.when, occurrence]); }
  #scheduleKey(entry: Entry): string { return JSON.stringify([entry.job.id, entry.job.when]); }
  #initialize(entry: Entry): void {
    const now = this.#now();
    const { due, next } = slots(entry.schedule, now);
    const latest = this.#latest.get(this.#scheduleKey(entry));
    const firstDailyBeforeDue = entry.schedule.kind === 'daily' && !latest && due?.key !== localDay(now);
    entry.next = entry.schedule.kind === 'every' || firstDailyBeforeDue || (entry.job.catchUp === false && !latest) ? next : due ?? next;
  }
  start(): void {
    if (this.#started) return;
    this.#started = true; this.#failure = undefined;
    this.#enqueue(async () => {
      const events = await this.#log.history('schedule');
      this.#attempts.clear(); this.#completed.clear(); this.#latest.clear(); this.#last.clear();
      for (const event of events) {
        if (!event || typeof event !== 'object' || Array.isArray(event) || event.type !== 'run'
          || typeof event.jobId !== 'string' || typeof event.schedule !== 'string' || typeof event.occurrence !== 'string') continue;
        const scheduleKey = JSON.stringify([event.jobId, event.schedule]);
        if (event.occurrence > (this.#latest.get(scheduleKey) ?? '')) this.#latest.set(scheduleKey, event.occurrence);
        const key = JSON.stringify([event.jobId, event.schedule, event.occurrence]);
        if (event.outcome === 'run') this.#attempts.set(key, (this.#attempts.get(key) ?? 0) + 1);
        else if (['done', 'fail', 'cancel'].includes(event.outcome ?? '')) {
          this.#completed.add(key);
          if (event.at > (this.#last.get(event.jobId)?.at ?? '')) this.#last.set(event.jobId, { outcome: event.outcome as 'done' | 'fail' | 'cancel', at: event.at });
        }
      }
      if (!this.#started) return;
      for (const entry of this.#entries.values()) this.#initialize(entry);
      this.#tick();
    });
  }
  #enqueue(fn: () => void | Promise<void>): void {
    this.#chain = this.#chain.then(fn).catch(error => { this.#failure = error; this.stop(); });
  }
  #tick(): void {
    if (this.#holding || !this.#started) return;
    const now = this.#now();
    for (const entry of this.#entries.values()) {
      if (!entry.next || entry.next.at > +now) continue;
      const { due, next } = slots(entry.schedule, now);
      entry.next = next;
      if (!due || entry.controller || this.#activeIds.has(entry.job.id) || (entry.schedule.kind !== 'every' && due.key < (this.#latest.get(this.#scheduleKey(entry)) ?? ''))) continue;
      const key = this.#key(entry, due.key);
      if (this.#completed.has(key) || (this.#attempts.get(key) ?? 0) >= 2) continue;
      entry.controller = new AbortController();
      const controller = entry.controller;
      this.#activeIds.add(entry.job.id);
      const run = this.#run(entry, due, key, controller).finally(() => { entry.controller = undefined; this.#activeIds.delete(entry.job.id); this.#runs.delete(run); });
      this.#runs.add(run);
    }
    this.#arm();
  }
  async #run(entry: Entry, slot: Slot, key: string, controller: AbortController): Promise<void> {
    const metadata = { type: 'run' as const, source: 'job' as const, title: `Scheduled job: ${entry.job.id}`, jobId: entry.job.id,
      schedule: entry.job.when, occurrence: slot.key, scheduledAt: new Date(slot.at).toISOString() };
    try {
      await this.#log.append({ ...metadata, outcome: 'run' });
      this.#attempts.set(key, (this.#attempts.get(key) ?? 0) + 1);
      this.#latest.set(this.#scheduleKey(entry), slot.key);
      let outcome: 'done' | 'fail' | 'cancel' = 'done';
      try {
        if (controller.signal.aborted) outcome = 'cancel';
        else await entry.job.run({ signal: controller.signal, occurrence: slot.key, scheduledAt: metadata.scheduledAt });
      }
      catch { outcome = controller.signal.aborted ? 'cancel' : 'fail'; }
      if (controller.signal.aborted) outcome = 'cancel';
      await this.#log.append({ ...metadata, outcome });
      this.#last.set(entry.job.id, { outcome, at: this.#now().toISOString() });
      this.#completed.add(key);
    } catch (error) {
      // The log wouldn't take the record (a full disk, say): this run is skipped or left unfinished, and later ones still get their chance.
      console.error('helios: scheduled run not recorded', entry.job.id, (error as Error).message);
    }
  }
  #arm(): void {
    if (this.#timer !== undefined) this.#timers.clearTimeout(this.#timer);
    const next = Math.min(...[...this.#entries.values()].map(e => e.next?.at ?? Infinity));
    this.#timer = Number.isFinite(next) ? this.#timers.setTimeout(() => {
      this.#timer = undefined; this.#enqueue(() => this.#tick());
    }, Math.min(2_147_483_647, Math.max(0, next - +this.#now()))) : undefined;
  }
  list(): { id: string; when: string; next: string | null; running: boolean; last: { outcome: 'done' | 'fail' | 'cancel'; at: string } | null }[] {
    return [...this.#entries.values()].map(({ job }) => ({ id: job.id, when: job.when, next: this.nextRun(job.id), running: this.#activeIds.has(job.id), last: this.#last.get(job.id) ?? null }))
      .sort((a, b) => (a.next ?? '\uffff').localeCompare(b.next ?? '\uffff'));
  }
  nextRun(id: string): string | null { const at = this.#entries.get(id)?.next?.at; return at === undefined ? null : new Date(at).toISOString(); }
  // ready waits for replay/timer dispatch; idle also waits for all current job callbacks.
  async ready(): Promise<void> { await this.#chain; if (this.#failure) throw this.#failure; }
  async idle(): Promise<void> { await this.ready(); await Promise.all(this.#runs); await this.ready(); }
  stop(): void {
    this.#started = false;
    if (this.#timer !== undefined) this.#timers.clearTimeout(this.#timer);
    this.#timer = undefined;
    for (const entry of this.#entries.values()) { entry.controller?.abort(); entry.next = null; }
  }
  // Never throws: the brain's shutdown carries on after it.
  async close(): Promise<void> { this.stop(); await this.#chain; await Promise.all(this.#runs); }
}
