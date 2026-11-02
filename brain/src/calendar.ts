import { createHash } from 'node:crypto';
import type { Note } from './vault.ts';

export type Cal = 'personal' | 'training' | 'school' | 'social';
export interface CalendarEvent { date: string; s: number | null; e: number | null; allDay: boolean; title: string; cal: Cal; loc: string; notes: string; repeat: 'none' | 'daily' | 'weekly' }
export interface CalendarConfig { googleId: string; name: string; cal: Cal }
export const CALS: Cal[] = ['personal', 'training', 'school', 'social'];

const two = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
// Composite identity: the same event id can exist in two calendars.
export const eventId = (calendarId: string, googleId: string) => 'ev-' + createHash('sha256').update(JSON.stringify([calendarId, googleId])).digest('hex').slice(0, 32);
export const eventPath = (id: string, date: string) => `Calendar/${date.slice(0, 4)}/${date.slice(5, 7)}/${id}.md`;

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
    const e = localDate(end) === localDate(start) ? end.getHours() * 60 + end.getMinutes() : 1440;
    ev = { ...base, date: localDate(start), s, e, allDay: false };
  }
  const id = eventId(calendar.googleId, g.id);
  return { id, path: eventPath(id, ev.date), body: ev.notes,
    fm: { id, type: 'event', sensitivity: 'summary', source: { kind: 'service', ref: `gcal:${calendar.googleId}` }, ...ev,
      calendarId: calendar.googleId, googleId: g.id, attendees: attendeesOf(g.attendees), etag: String(g.etag ?? ''), googleUpdated: String(g.updated ?? ''),
      ...(g.end?.date ? { endDate: g.end.date } : {}), ...(endAt ? { endAt } : {}) } };
}

function offset(d: Date): string {
  const m = -d.getTimezoneOffset(), sign = m >= 0 ? '+' : '-';
  return `${sign}${two(Math.floor(Math.abs(m) / 60))}:${two(Math.abs(m) % 60)}`;
}
const at = (date: string, minutes: number) => {
  const [y, mo, d] = date.split('-').map(Number), when = new Date(y, mo - 1, d, 0, minutes);
  return `${localDate(when)}T${two(when.getHours())}:${two(when.getMinutes())}:00${offset(when)}`;
};
const addDays = (date: string, n: number) => { const [y, m, d] = date.split('-').map(Number); return localDate(new Date(y, m - 1, d + n)); };
const nextDay = (date: string) => addDays(date, 1);
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

export function validEvent(v: any): v is CalendarEvent {
  return v && typeof v === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(v.date) && typeof v.title === 'string' && v.title.length <= 1000 && CALS.includes(v.cal)
    && typeof v.allDay === 'boolean' && typeof v.loc === 'string' && v.loc.length <= 1000 && typeof v.notes === 'string' && v.notes.length <= 20000
    && ['none', 'daily', 'weekly'].includes(v.repeat)
    && (v.allDay ? v.s === null && v.e === null : Number.isInteger(v.s) && Number.isInteger(v.e) && v.s >= 0 && v.e <= 1440 && v.s < v.e);
}
// Event → Google request body (insert/patch). Times carry the Studio's local offset.
export function toGoogle(ev: CalendarEvent): Record<string, unknown> {
  const time = ev.allDay ? { start: { date: ev.date }, end: { date: nextDay(ev.date) } } : { start: { dateTime: at(ev.date, ev.s!) }, end: { dateTime: at(ev.date, ev.e!) } };
  return { summary: ev.title, location: ev.loc, description: ev.notes, ...time,
    recurrence: ev.repeat === 'none' ? [] : [`RRULE:FREQ=${ev.repeat.toUpperCase()}`] };
}

// An edit as a PATCH carrying only what changed, so Google keeps what Helios doesn't model: a multi-day span and the
// full recurrence rule (BYDAY, UNTIL, EXDATE). Moving only the date shifts the original end by the same days.
export function patchFor(fm: Record<string, any>, ev: CalendarEvent): Record<string, unknown> {
  const body = toGoogle(ev), was = wire(fm), sameTimes = ev.allDay === was.allDay && ev.s === was.s && ev.e === was.e;
  if (sameTimes && ev.date === was.date) { delete body.start; delete body.end; }
  else if (sameTimes && ev.allDay && typeof fm.endDate === 'string') body.end = { date: addDays(fm.endDate, daysFrom(was.date, ev.date)) };
  else if (sameTimes && typeof fm.endAt === 'string') {
    const end = new Date(fm.endAt), at0 = localDate(end);
    body.end = { dateTime: at(addDays(at0, daysFrom(was.date, ev.date)), end.getHours() * 60 + end.getMinutes()) };
  }
  if (ev.repeat === was.repeat) delete body.recurrence;
  return body;
}
const wire = (fm: Record<string, any>): CalendarEvent => ({ date: fm.date, s: fm.s ?? null, e: fm.e ?? null, allDay: !!fm.allDay, title: fm.title, cal: fm.cal, loc: fm.loc ?? '', notes: fm.notes ?? '', repeat: fm.repeat ?? 'none' });
export function eventRecord(n: Note): object {
  return { id: n.fm.id, ...wire(n.fm), createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: n.fm.source?.kind ?? 'vault', ref: n.path } };
}
export function proposalRecord(n: Note): object {
  return { id: n.fm.id, agent: n.fm.agent, why: n.fm.why, ev: { id: n.fm.id + '-ev', ...wire(n.fm.ev ?? {}) }, createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'vault', ref: n.path } };
}
