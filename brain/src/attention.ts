import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays } from './calendar.ts';
import { DAY, localDay } from './dates.ts';
import type { EventLog } from './log.ts';
import type { Mission } from './missions.ts';
import { createQueue } from './queue.ts';
import { writeAtomic } from './write-atomic.ts';

export const KINDS = ['conflict', 'deadline', 'mission', 'project', 'job', 'watch', 'routine', 'service', 'connector', 'backup'] as const;
type Kind = typeof KINDS[number];
export interface Finding { id: string; kind: Kind; title: string; why: string; next: string; href: string; urgent: boolean; projectId?: string }
interface Event { id: string; title: string; date: string; on?: string[]; s?: number; e?: number; allDay?: boolean; repeat?: 'none' | 'daily' | 'weekly' }
export interface AttentionData {
  events: Event[]; missions: Mission[]; commitments: { title: string; due: string; source: string }[];
  projects: { id: string; name: string; past?: boolean; updatedAt?: string; next?: string }[];
  jobs: { id: string; t: string; agent: string; out: string; updatedAt: string; watch?: true; overnight?: true }[];
  connectors: { id: string; name: string; need?: string }[]; services?: { id: string; name: string; last: {outcome: 'done' | 'fail' | 'cancel'; at: string} | null }[]; backup: { state: string; at?: string };
}
type NoticeRule = { priority: 'off' | 'urgent' | 'all'; cooldownHours: number };
const DEFAULT_RULES = Object.fromEntries(KINDS.map(k => [k, { priority: 'urgent', cooldownHours: 4 }])) as Record<Kind, NoticeRule>;
const DEFAULTS = { notificationRules: DEFAULT_RULES, projectIds: null as string[] | null, conflictDays: 7, failureHours: 24, kinds: Object.fromEntries(KINDS.map(k => [k, k !== 'routine' && k !== 'service'])) as Record<Kind, boolean>, deadlineDays: 3, projectDays: 14, backupHours: 30, notify: false, quietFrom: 22, quietTo: 7 };
export type AttentionSettings = typeof DEFAULTS;
const RANGE = { conflictDays: [1, 7], failureHours: [1, 168], deadlineDays: [0, 30], projectDays: [1, 365], backupHours: [1, 30], quietFrom: [0, 23], quietTo: [0, 23] } as const;

const COOLDOWN = 4 * 3_600_000;
const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m % 1440 < 720 ? 'AM' : 'PM'}`;
const dayName = (day: string, today: string) => day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow'
  : new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** Everything that needs Daniel, worked out from records alone: no model reads or writes any of it. An id covers the facts behind
 *  the finding, so a dismissed one comes back only when they change. */
export function findAttention(d: AttentionData, s: AttentionSettings, now: number): Finding[] {
  const today = localDay(new Date(now)), soon = addDays(today, s.deadlineDays), out: Finding[] = [];
  const add = (kind: Kind, facts: unknown[], f: Omit<Finding, 'id' | 'kind'>) => {
    if (s.kinds[kind]) out.push({ id: createHash('sha256').update(JSON.stringify([kind, ...facts])).digest('hex').slice(0, 24), kind, ...f });
  };
  const due = (day: string) => day < today ? `was due ${dayName(day, today)}` : `is due ${dayName(day, today)}`;

  for (let i = 0; i < s.conflictDays; i++) {
    const day = addDays(today, i), minute = i ? -1 : new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const timed = d.events.filter(e => !e.allDay && Number.isFinite(e.s) && Number.isFinite(e.e) && e.e! > e.s! && e.e! > minute && (e.on ?? [e.date]).includes(day))
      .sort((a, b) => a.s! - b.s! || a.id.localeCompare(b.id));
    timed.forEach((a, n) => {
      for (const b of timed.slice(n + 1)) {
        if (b.s! >= a.e!) break;
        if (a.title === b.title && a.s === b.s && a.e === b.e) continue;   // one meeting on two calendars
        add('conflict', [day, a.id, a.s, a.e, b.id, b.s, b.e], { title: `${a.title} and ${b.title} overlap ${dayName(day, today)}`, urgent: i < 2,
          why: `${a.title} runs until ${clock(a.e!)}, and ${b.title} starts at ${clock(b.s!)}.`, next: 'Move or shorten one of them.', href: '#/briefing/calendar' });
      }
    });
  }
  // A calendar series shows a schedule, not whether anyone attended.
  for (const e of d.events) {
    if (e.repeat !== 'weekly' || e.allDay || !Number.isInteger(e.s)) continue;
    const days = [...new Set(e.on ?? [])].filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort();
    const past = days.filter(day => day < today && day >= addDays(today, -42));
    const next = days.find(day => (day === today && e.s! > new Date(now).getHours() * 60 + new Date(now).getMinutes()) || day === addDays(today, 1));
    if (past.length < 3 || !next) continue;
    add('routine', [e.id, next, e.s], { title: `Prepare for ${e.title} ${dayName(next, today)}`, urgent: false,
      why: `Your calendar scheduled this weekly ${past.length} times in the last six weeks. This does not confirm attendance.`,
      next: 'Review the calendar event and prepare if useful.', href: '#/briefing/calendar' });
  }
  for (const m of d.missions) {
    if (m.status !== 'active') continue;
    const href = '#/command/missions?mission=' + encodeURIComponent(m.id);
    if (m.deadline && m.deadline <= soon) add('deadline', [m.id, m.deadline], { title: `${m.title} ${due(m.deadline)}`, urgent: m.deadline <= today,
      why: `${m.summary.done} of ${m.summary.total} tasks are done.`, next: m.summary.next ? `Next: ${m.summary.next}.` : 'Review the plan.', href });
    for (const t of m.tasks) if (!t.group && t.state !== 'done' && t.due && t.due <= soon) add('deadline', [m.id, t.id, t.due], { title: `${t.title} ${due(t.due)}`,
      urgent: t.due < today, why: `It’s part of ${m.title}.`, next: t.state === 'waiting' ? 'Finish what it’s waiting for first.' : 'Finish it or change the date.', href });
    if (m.summary.blocked || m.summary.stalled) add('mission', [m.id, m.progressedAt, m.summary.reason], { title: `${m.title} is ${m.summary.blocked ? 'blocked' : 'stalled'}`,
      why: m.summary.reason, next: m.summary.next ? `Next: ${m.summary.next}.` : 'Clear the blocker or pause the mission.', href, urgent: false });
  }
  for (const c of d.commitments) if (c.due && c.due.slice(0, 10) < today) add('deadline', [c.source, c.title, c.due], { title: `${c.title} ${due(c.due.slice(0, 10))}`,
    why: `It’s still open in ${c.source}.`, next: 'Finish it, or move its date there.', href: '#/briefing/today', urgent: true });
  for (const p of d.projects) {
    const idle = Math.floor((now - Date.parse(p.updatedAt ?? '')) / DAY);
    if (!p.past && (s.projectIds === null || s.projectIds.includes(p.id)) && idle >= s.projectDays) add('project', [p.id, p.updatedAt], { title: `${p.name} hasn’t changed in ${idle} days`, urgent: false,
      projectId: p.id, why: `You asked to hear after ${s.projectDays} days.`, next: p.next ? `Next: ${p.next}` : 'Choose a next step or mark it finished.', href: '#/projects/' + encodeURIComponent(p.id) });
  }
  for (const j of d.jobs) if (j.out === 'fail' && !j.watch && now - Date.parse(j.updatedAt) >= 0 && now - Date.parse(j.updatedAt) < s.failureHours * 3_600_000) add('job', [j.id, j.updatedAt], { title: `${j.agent} couldn’t finish ${j.overnight ? 'overnight work' : 'a job'}`,
    why: j.t, next: 'Open it to see what stopped.', href: j.overnight ? '#/briefing/overnight' : '#/briefing/jobs', urgent: false });
  for (const j of d.jobs) if (j.out === 'fail' && j.watch && now - Date.parse(j.updatedAt) >= 0 && now - Date.parse(j.updatedAt) < s.failureHours * 3_600_000)
    add('watch', [j.id, j.updatedAt], { title: `${j.agent} couldn’t finish a watch check`, why: j.t,
      next: 'Review the watch and its last run.', href: '#/briefing/watches', urgent: false });
  for (const service of d.services ?? []) if (service.last?.outcome === 'fail')
    add('service', [service.id, service.last.at], {title: `${service.name} scheduled service failed`,
      why: `Its latest scheduled run failed at ${new Date(service.last.at).toLocaleString()}.`,
      next: 'Review the scheduled run in the activity log.', href: '#/command/log', urgent: false});
  for (const c of d.connectors) if (c.need) add('connector', [c.id, c.need], { title: `${c.name} needs you`, why: c.need, next: 'Reconnect it so its data stays current.', href: '#/connectors/health', urgent: true });
  const backupAge = d.backup.at ? now - Date.parse(d.backup.at) : NaN;
  const backupLate = d.backup.state === 'overdue' || d.backup.state === 'ok' && Number.isFinite(backupAge) && backupAge > s.backupHours * 3_600_000;
  if (d.backup.state === 'failed' || backupLate) add('backup', [d.backup.state, d.backup.at, backupLate], { title: d.backup.state === 'failed' ? 'The last backup failed' : 'Backups are overdue',
    why: d.backup.at ? `The last recorded run was ${new Date(d.backup.at).toLocaleString()}.` + (backupLate && d.backup.state === 'ok' ? ` Your threshold is ${s.backupHours} hours.` : '') : 'No recent run was recorded.', next: 'Check the backup log.', href: '#/command/overview', urgent: true });
  return [...new Map(out.map(f => [f.id, f])).values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

type Seen = { kind: Kind; title: string; first: string; gone?: string; hidden?: string; until?: string; told?: true; projectId?: string };
const isKind = (k: string): k is Kind => (KINDS as readonly string[]).includes(k);
function settingsFrom(v: any): AttentionSettings | null {
  if (!v || typeof v !== 'object' || !v.kinds || typeof v.kinds !== 'object' || typeof v.notify !== 'boolean') return null;
  if (Object.entries(v.kinds).some(([k, on]) => !isKind(k) || typeof on !== 'boolean') || KINDS.some(k => !['routine','watch','service'].includes(k) && typeof v.kinds[k] !== 'boolean')) return null;
  for (const [k, [low, high]] of Object.entries(RANGE)) { const value = v[k] === undefined && ['backupHours','conflictDays','failureHours'].includes(k) ? DEFAULTS[k as 'backupHours' | 'conflictDays' | 'failureHours'] : v[k]; if (!Number.isInteger(value) || value < low || value > high) return null; }
  if (v.projectIds != null && (!Array.isArray(v.projectIds) || v.projectIds.length > 200 || v.projectIds.some((id: unknown) => typeof id !== 'string' || !id || id.length > 200) || new Set(v.projectIds).size !== v.projectIds.length)) return null;
  const notificationRules = structuredClone(DEFAULT_RULES);
  if (v.notificationRules !== undefined) {
    if (!v.notificationRules || typeof v.notificationRules !== 'object' || Array.isArray(v.notificationRules)) return null;
    for (const [kind, rule] of Object.entries<any>(v.notificationRules)) {
      if (!isKind(kind) || !rule || !['off','urgent','all'].includes(rule.priority) || !Number.isInteger(rule.cooldownHours) || rule.cooldownHours < 4 || rule.cooldownHours > 168) return null;
      notificationRules[kind] = { priority: rule.priority, cooldownHours: rule.cooldownHours };
    }
  }
  return { notificationRules, projectIds: v.projectIds ?? null, conflictDays: v.conflictDays ?? DEFAULTS.conflictDays, failureHours: v.failureHours ?? DEFAULTS.failureHours, kinds: { ...DEFAULTS.kinds, ...v.kinds }, deadlineDays: v.deadlineDays, projectDays: v.projectDays, backupHours: v.backupHours ?? DEFAULTS.backupHours, notify: v.notify, quietFrom: v.quietFrom, quietTo: v.quietTo };
}
const quiet = (s: AttentionSettings, hour: number) => s.quietFrom <= s.quietTo ? hour >= s.quietFrom && hour < s.quietTo : hour >= s.quietFrom || hour < s.quietTo;

export function createAttention(d: { dir: string; log: Pick<EventLog, 'append'>; data(): Promise<{ data: AttentionData; unavailable: string[] }>; now?: () => number }) {
  const path = join(d.dir, 'attention.json'), now = d.now ?? Date.now, serial = createQueue();
  let state: { settings: AttentionSettings; seen: Record<string, Seen>; toldAt: number; toldByKind: Partial<Record<Kind, number>>; checkedAt: string } | undefined;
  async function load() {
    if (state) return state;
    let saved: any = {};
    try { saved = JSON.parse(await readFile(path, 'utf8')); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
    return state = { settings: settingsFrom(saved?.settings) ?? structuredClone(DEFAULTS), toldAt: Number(saved?.toldAt) || 0, toldByKind: Object.fromEntries(Object.entries(saved?.toldByKind ?? {}).filter(([k,v]) => isKind(k) && typeof v === 'number' && Number.isFinite(v))) as Partial<Record<Kind, number>>, checkedAt: Number.isFinite(Date.parse(saved?.checkedAt)) ? saved.checkedAt : '',
      seen: saved?.seen && typeof saved.seen === 'object' ? Object.fromEntries(Object.entries<Seen>(saved.seen).filter(([, v]) => v && isKind(v.kind) && typeof v.title === 'string')) : {} };
  }
  async function save(next: NonNullable<typeof state>) { await writeAtomic(path, JSON.stringify(next) + '\n', 0o600); state = next; }

  /** Compares what's true now with what was seen before; a source that couldn't be read never marks its findings as resolved. */
  async function check() {
    const before = await load(), at = new Date(now()).toISOString(), { data, unavailable } = await d.data();
    const found = findAttention(data, before.settings, now()), ids = new Set(found.map(f => f.id)), seen = structuredClone(before.seen);
    for (const f of found) { const old = seen[f.id]?.gone ? undefined : seen[f.id]; seen[f.id] = { ...old, kind: f.kind, title: f.title, first: old?.first ?? at, ...(f.projectId ? {projectId:f.projectId} : {}) }; }
    if (!unavailable.length) for (const [id, s] of Object.entries(seen)) if (!ids.has(id) && !s.gone && before.settings.kinds[s.kind] && !(s.kind === 'project' && before.settings.projectIds !== null && (!s.projectId || !before.settings.projectIds.includes(s.projectId)))) s.gone = at;
    const kept = Object.entries(seen).sort(([, a], [, b]) => Number(!!a.gone) - Number(!!b.gone) || (b.gone ?? b.first).localeCompare(a.gone ?? a.first)).slice(0, 300);
    const next = { ...before, seen: Object.fromEntries(kept) };
    if (JSON.stringify(next) !== JSON.stringify(before)) await save(next);
    const open = found.filter(f => { const s = seen[f.id]; return !s.hidden && !(s.until && s.until > at); });
    return { open, unavailable, state: next, projects: data.projects.filter(p => !p.past).slice(0,200).map(({id,name}) => ({id,name})) };
  }
  async function view() {
    const { open, unavailable, state: s, projects } = await check(), ids = new Set(open.map(f => f.id)), at = new Date(now()).toISOString();
    const history = Object.entries(s.seen).filter(([id]) => !ids.has(id)).map(([id, v]) => ({ id, kind: v.kind, title: v.title, first: v.first,
      state: v.gone ? 'resolved' : v.hidden ? 'dismissed' : v.until && v.until > at ? 'snoozed' : 'off', at: v.gone ?? v.hidden ?? v.until ?? v.first }));
    return { items: open.map(f => ({ ...f, first: s.seen[f.id].first })), history: history.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50), settings: s.settings, projects, unavailable, checkedAt: s.checkedAt, at };
  }
  async function act(input: any) {
    const s = await load();
    if (input?.action === 'settings') {
      const settings = settingsFrom(input.settings && typeof input.settings === 'object' ? { ...s.settings, ...input.settings } : input.settings);
      if (!settings) return { error: 'Enter whole numbers within the limits shown.' };
      await save({ ...s, settings });
      return view();
    }
    if (input?.action === 'checked') {   // where “What changed” starts next time: when the page was read, not when the button was pressed
      const seen = input.at === undefined ? now() : typeof input.at === 'string' ? Date.parse(input.at) : NaN;
      if (!(seen <= now())) return { error: 'Refresh the briefing and try again.' };
      if (!(seen <= Date.parse(s.checkedAt))) await save({ ...s, checkedAt: new Date(seen).toISOString() });
      return view();
    }
    const one = typeof input?.id === 'string' && Object.hasOwn(s.seen, input.id) ? s.seen[input.id] : undefined;
    if (!one) return { error: 'That alert has already changed. Refresh to see what’s left.' };
    const at = new Date(now()).toISOString(), change: Partial<Seen> | null = input.action === 'dismiss' ? { hidden: at, until: undefined }
      : input.action === 'snooze' && (input.days === 1 || input.days === 7) ? { until: new Date(now() + input.days * DAY).toISOString(), hidden: undefined, told: undefined }
      : input.action === 'restore' ? { hidden: undefined, until: undefined } : null;
    if (!change) return { error: 'Choose snooze, dismiss or restore.' };
    await save({ ...s, seen: { ...s.seen, [input.id]: { ...one, ...change } } });
    return view();
  }
  /** At most one notification every four hours, never in quiet hours, each alert once. It says how many, never what: it can reach a lock screen. */
  async function tick() {
    const { open, state: s } = await check();
    if (!s.settings.notify || quiet(s.settings, new Date(now()).getHours()) || now() - s.toldAt < COOLDOWN) return;
    const fresh = open.filter(f => { const rule = s.settings.notificationRules[f.kind]; return !s.seen[f.id].told && rule.priority !== 'off' && (rule.priority === 'all' || f.urgent) && now() - (s.toldByKind[f.kind] ?? 0) >= rule.cooldownHours * 3_600_000; });
    if (!fresh.length) return;
    const seen = { ...s.seen };
    for (const f of fresh) seen[f.id] = { ...seen[f.id], told: true };
    const toldByKind = { ...s.toldByKind }; for (const f of fresh) toldByKind[f.kind] = now();
    await save({ ...s, seen, toldByKind, toldAt: now() });
    await d.log.append({ type: 'notify', source: 'system', by: 'Helios', tone: 'need', title: fresh.length === 1 ? 'Something needs your attention' : `${fresh.length} things need your attention`, link: ['briefing', 'alerts'] });
  }
  return { view: () => serial(view), act: (input: unknown) => serial(() => act(input)), tick: () => serial(tick) };
}
export type Attention = ReturnType<typeof createAttention>;
