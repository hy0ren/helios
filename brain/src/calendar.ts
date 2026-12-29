import { createHash } from 'node:crypto';
import type { Note } from './vault.ts';
import { localDay, two } from './dates.ts';

export type Cal = 'personal' | 'training' | 'school' | 'social';
export interface CalendarEvent { date: string; s: number | null; e: number | null; allDay: boolean; title: string; cal: Cal; loc: string; notes: string; repeat: 'none' | 'daily' | 'weekly' }
export interface CalendarConfig { googleId: string; name: string; cal: Cal }
export const CALS: Cal[] = ['personal', 'training', 'school', 'social'];

// Composite identity: the same event id can exist in two calendars.
export const eventId = (calendarId: string, googleId: string) => 'ev-' + createHash('sha256').update(JSON.stringify([calendarId, googleId])).digest('hex').slice(0, 32);
const eventPath = (id: string, date: string) => `Calendar/${date.slice(0, 4)}/${date.slice(5, 7)}/${id}.md`;

// `System/Calendars.md` lists the calendars Helios syncs; no config means no calendars, never a guess.
export function calendarsFrom(note: Note | undefined): CalendarConfig[] {
  const list = note?.fm.calendars;
  if (!Array.isArray(list)) return [];
  return list.filter((c: any) => c && typeof c.googleId === 'string' && c.googleId && typeof c.name === 'string' && CALS.includes(c.cal))
    .map((c: any) => ({ googleId: c.googleId, name: c.name, cal: c.cal }));
}

function repeatOf(recurrence: unknown): CalendarEvent['repeat'] {
  const rule = Array.isArray(recurrence) ? recurrence.find((r: unknown) => typeof r === 'string' && r.startsWith('RRULE:')) : undefined;
  const freq = /FREQ=(\w+)/.exec(rule ?? '')?.[1];
  return freq === 'DAILY' ? 'daily' : freq === 'WEEKLY' ? 'weekly' : 'none';
}

// The days Google leaves out of a series (EXDATE), as local dates.
const exdates = (recurrence: unknown): string[] => (Array.isArray(recurrence) ? recurrence : []).filter((r): r is string => typeof r === 'string' && r.startsWith('EXDATE'))
  .flatMap(r => r.slice(r.indexOf(':') + 1).split(',')).map(dayOf).filter(d => d !== '');
// A local date from 20261104, 20261104T090000 or 20261104T170000Z.
function dayOf(v: string): string {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(v.trim());
  return !m ? '' : m[7] ? localDay(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]))) : `${m[1]}-${m[2]}-${m[3]}`;
}
const WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], KNOWN = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST']);
// The days an event falls on, from its Google rule, between two dates (inclusive). A rule Helios can't read shows its first day only.
// ponytail: walks day by day, and reads the rule in the Studio's own time zone; both are fine until series span decades or zones.
export function occurrences(fm: Record<string, any>, from: string, to: string): string[] {
  const once = fm.date >= from && fm.date <= to ? [fm.date as string] : [];
  const text = typeof fm.rrule === 'string' ? fm.rrule : fm.repeat && fm.repeat !== 'none' ? `RRULE:FREQ=${String(fm.repeat).toUpperCase()}` : '';
  if (!text) return once;
  const rule = Object.fromEntries(text.replace(/^RRULE:/, '').split(';').map(p => p.split('='))) as Record<string, string | undefined>;
  const every = Number(rule.INTERVAL ?? 1), nums = (v?: string) => v?.split(',').map(Number);
  const byDay = rule.BYDAY?.split(',').map(d => /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d)).map(m => m && { nth: Number(m[1] ?? 0), day: WEEK.indexOf(m[2]) });
  const freq = rule.FREQ ?? '';
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq) || !Number.isInteger(every) || every < 1 || Object.keys(rule).some(k => !KNOWN.has(k)) || byDay?.some(d => !d)
    || (freq === 'YEARLY' && byDay && !rule.BYMONTH)) return once;
  const [y0, m0, d0] = (fm.date as string).split('-').map(Number), start = new Date(y0, m0 - 1, d0), weekStart = Math.max(0, WEEK.indexOf(rule.WKST ?? 'MO'));
  const months = nums(rule.BYMONTH), monthDays = nums(rule.BYMONTHDAY), skip = new Set([...(fm.skip ?? []), ...(fm.moved ?? [])]);
  const until = rule.UNTIL ? dayOf(rule.UNTIL) : '', count = rule.COUNT ? Number(rule.COUNT) : Infinity;
  // A UTC end on the last day may fall before that day's start time.
  const z = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(rule.UNTIL ?? ''), untilAt = z && !fm.allDay ? Date.UTC(+z[1], +z[2] - 1, +z[3], +z[4], +z[5], +z[6]) : Infinity;
  const weekOf = (n: number, dow: number) => Math.floor((n - (dow - weekStart + 7) % 7 + (start.getDay() - weekStart + 7) % 7) / 7);
  const onMonthDay = (d: Date) => {
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), dom = d.getDate();
    if (monthDays && !monthDays.some(n => (n < 0 ? last + 1 + n : n) === dom)) return false;
    if (byDay && !byDay.some(b => b!.day === d.getDay() && (!b!.nth || (b!.nth > 0 ? Math.ceil(dom / 7) === b!.nth : Math.ceil((last - dom + 1) / 7) === -b!.nth)))) return false;
    return !!(monthDays || byDay) || dom === d0;
  };
  const fits = (d: Date, n: number): boolean => {
    if (months && !months.includes(d.getMonth() + 1)) return false;
    if (freq === 'MONTHLY') return ((d.getFullYear() - y0) * 12 + d.getMonth() + 1 - m0) % every === 0 && onMonthDay(d);
    if (freq === 'YEARLY') return (d.getFullYear() - y0) % every === 0 && (!!months || d.getMonth() + 1 === m0) && onMonthDay(d);
    if (monthDays && !onMonthDay(d)) return false;
    if (freq === 'DAILY') return n % every === 0 && (!byDay || byDay.some(b => b!.day === d.getDay()));
    return weekOf(n, d.getDay()) % every === 0 && (byDay ? byDay.some(b => b!.day === d.getDay()) : d.getDay() === start.getDay());
  };
  const out: string[] = [];
  for (let n = 0, seen = 0; seen < count; n++) {
    const d = new Date(y0, m0 - 1, d0 + n), key = localDay(d);
    if (key > to || (until && key > until) || new Date(y0, m0 - 1, d0 + n, 0, fm.s ?? 0).getTime() > untilAt) break;
    if (n && !fits(d, n)) continue;   // the first day always counts
    seen++;
    if (key >= from && !skip.has(key)) out.push(key);
  }
  return out;
}
// Wire events between two dates, a repeating one once for each day it falls on.
export const eventsBetween = <T extends { date: string; on?: string[] }>(events: T[], from: string, to: string): T[] =>
  events.flatMap(e => (e.on ?? [e.date]).filter(d => d >= from && d <= to).map(date => ({ ...e, date })));

// R11: attendee emails for hangouts, minus the calendar owner.
const attendeesOf = (list: unknown): string[] => Array.isArray(list)
  ? list.filter((a: any) => a && !a.self && typeof a.email === 'string' && a.email.trim()).map((a: any) => a.email.trim().toLowerCase()) : [];

// Google event JSON → event note. Returns null for a cancelled event (its note is deleted).
export function fromGoogle(g: any, calendar: CalendarConfig): { id: string; path: string; fm: Record<string, unknown>; body: string } | null {
  if (!g || typeof g.id !== 'string' || !g.id) throw new Error('Invalid Google event');
  if (g.status === 'cancelled') return null;
  let ev: CalendarEvent, endAt: string | undefined;
  const base = { title: String(g.summary ?? '(No title)'), cal: calendar.cal, loc: String(g.location ?? ''), notes: String(g.description ?? ''), repeat: repeatOf(g.recurrence) };
  if (typeof g.start?.date === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.start.date)) throw new Error('Invalid Google event');
    ev = { ...base, date: g.start.date, s: null, e: null, allDay: true };
  } else {
    const start = new Date(g.start?.dateTime), end = new Date(g.end?.dateTime);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start) throw new Error('Invalid Google event');
    endAt = end.toISOString();
    const s = start.getHours() * 60 + start.getMinutes();
    // Local minutes, end exclusive; an event past midnight ends at 24:00 on its start day.
    const e = localDay(end) === localDay(start) ? end.getHours() * 60 + end.getMinutes() : 1440;
    ev = { ...base, date: localDay(start), s, e, allDay: false };
  }
  const id = eventId(calendar.googleId, g.id), rrule = (Array.isArray(g.recurrence) ? g.recurrence : []).find((r: unknown) => typeof r === 'string' && r.startsWith('RRULE:')), skip = exdates(g.recurrence);
  return { id, path: eventPath(id, ev.date), body: ev.notes,
    fm: { id, type: 'event', sensitivity: 'summary', source: { kind: 'service', ref: `gcal:${calendar.googleId}` }, ...ev,
      calendarId: calendar.googleId, googleId: g.id, attendees: attendeesOf(g.attendees), etag: String(g.etag ?? ''), googleUpdated: String(g.updated ?? ''),
      ...(rrule ? { rrule } : {}), ...(skip.length ? { skip } : {}),
      ...(g.end?.date ? { endDate: g.end.date } : {}), ...(endAt ? { endAt } : {}) } };
}

function offset(d: Date): string {
  const m = -d.getTimezoneOffset(), sign = m >= 0 ? '+' : '-';
  return `${sign}${two(Math.floor(Math.abs(m) / 60))}:${two(Math.abs(m) % 60)}`;
}
const at = (date: string, minutes: number) => {
  const [y, mo, d] = date.split('-').map(Number), when = new Date(y, mo - 1, d, 0, minutes);
  return `${localDay(when)}T${two(when.getHours())}:${two(when.getMinutes())}:00${offset(when)}`;
};
export const addDays = (date: string, n: number) => { const [y, m, d] = date.split('-').map(Number); return localDay(new Date(y, m - 1, d + n)); };
const nextDay = (date: string) => addDays(date, 1);
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

export function validEvent(v: any): v is CalendarEvent {
  return v && typeof v === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(v.date) && typeof v.title === 'string' && v.title.length <= 1000 && CALS.includes(v.cal)
    && typeof v.allDay === 'boolean' && typeof v.loc === 'string' && v.loc.length <= 1000 && typeof v.notes === 'string' && v.notes.length <= 20000
    && ['none', 'daily', 'weekly'].includes(v.repeat)
    && (v.allDay ? v.s === null && v.e === null : Number.isInteger(v.s) && Number.isInteger(v.e) && v.s >= 0 && v.e <= 1440 && v.s < v.e);
}
// Event → Google request body (insert/patch). Times carry the Studio's local offset; Google also needs a zone name to repeat one.
export function toGoogle(ev: CalendarEvent): Record<string, unknown> {
  const zone = ev.repeat === 'none' ? {} : { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  const time = ev.allDay ? { start: { date: ev.date }, end: { date: nextDay(ev.date) } } : { start: { dateTime: at(ev.date, ev.s!), ...zone }, end: { dateTime: at(ev.date, ev.e!), ...zone } };
  return { summary: ev.title, location: ev.loc, description: ev.notes, ...time,
    recurrence: ev.repeat === 'none' ? [] : [`RRULE:FREQ=${ev.repeat.toUpperCase()}`] };
}

// An edit as a PATCH carrying only what changed, so Google keeps what Helios doesn't model: a multi-day span and the
// full recurrence rule (BYDAY, UNTIL, EXDATE). Moving only the date shifts the original end by the same days.
export function patchFor(fm: Record<string, any>, ev: CalendarEvent): Record<string, unknown> {
  const was = wire(fm), sameTimes = ev.allDay === was.allDay && ev.s === was.s && ev.e === was.e;
  // The zone goes along only when the event starts to repeat: a series Google already has keeps its own.
  const starts = ev.repeat !== was.repeat && ev.repeat !== 'none', body = toGoogle(starts ? ev : { ...ev, repeat: 'none' }) as Record<string, any>;
  if (sameTimes && ev.date === was.date && (ev.allDay || !starts)) { delete body.start; delete body.end; }
  else if (sameTimes && ev.allDay && typeof fm.endDate === 'string') body.end = { date: addDays(fm.endDate, daysFrom(was.date, ev.date)) };
  else if (sameTimes && typeof fm.endAt === 'string') {
    const end = new Date(fm.endAt), at0 = localDay(end);
    body.end = { ...body.end, dateTime: at(addDays(at0, daysFrom(was.date, ev.date)), end.getHours() * 60 + end.getMinutes()) };
  }
  // A patch merges into what Google has, so the other kind of time has to be cleared by name.
  if (ev.allDay !== was.allDay) for (const k of ['start', 'end']) body[k] = { ...body[k], [ev.allDay ? 'dateTime' : 'date']: null };
  if (ev.repeat === was.repeat) delete body.recurrence;
  return body;
}
const wire = (fm: Record<string, any>): CalendarEvent => ({ date: fm.date, s: fm.s ?? null, e: fm.e ?? null, allDay: !!fm.allDay, title: fm.title, cal: fm.cal, loc: fm.loc ?? '', notes: fm.notes ?? '', repeat: fm.repeat ?? 'none' });
// The record of an event that repeats or lasts several days carries the days it falls on, two years either way, so the app and the briefing agree.
const YEARS = 2 * 366;
export function eventRecord(n: Note): object {
  const ev = wire(n.fm), today = localDay(), repeats = !!n.fm.rrule || ev.repeat !== 'none';
  const from = addDays(today, -YEARS), to = addDays(today, YEARS), long = ev.allDay && typeof n.fm.endDate === 'string' ? Math.min(daysFrom(ev.date, n.fm.endDate), 366) : 1;
  const starts = repeats ? occurrences(n.fm, from, to) : [ev.date];
  const on = long > 1 ? [...new Set(starts.flatMap(d => Array.from({ length: long }, (_, i) => addDays(d, i))))].sort() : starts;
  return { id: n.fm.id, ...ev, ...(repeats || long > 1 ? { on } : {}), createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: n.fm.source?.kind ?? 'vault', ref: n.path } };
}
export function proposalRecord(n: Note): object {
  return { id: n.fm.id, agent: n.fm.agent, why: n.fm.why, ev: { id: n.fm.id + '-ev', ...wire(n.fm.ev ?? {}) }, createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'vault', ref: n.path } };
}
