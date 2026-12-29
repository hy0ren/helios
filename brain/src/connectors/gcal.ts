import { createHash } from 'node:crypto';
import type { Vault, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import type { createPolicy, Approval } from '../policy.ts';
import { NeedsSignIn, timeoutSignal, type ConnectorDef } from './base.ts';
import { localDay } from '../dates.ts';
import { createQueue } from '../queue.ts';
import { calendarsFrom, fromGoogle, toGoogle, patchFor, validEvent, eventRecord, eventId, CALS, type CalendarConfig, type CalendarEvent } from '../calendar.ts';

export class CalendarError extends Error { status: number; constructor(status = 503, message = 'Calendar unavailable') { super(message); this.status = status; } }
interface Options {
  vault: Vault; index: Pick<Index, 'upsert' | 'remove' | 'list' | 'notePath'>; log: EventLog; policy: Pick<ReturnType<typeof createPolicy>, 'execute'>;
  google: { googleToken(): Promise<string>; invalidate(): void }; fetch?: typeof fetch; now?: () => number;
}
const API = 'https://www.googleapis.com/calendar/v3/';
const CONFIG = 'System/Calendars.md';

export function createGcal(o: Options) {
  const fetcher = o.fetch ?? fetch, now = o.now ?? Date.now;
  // One writer at a time: sync, Daniel's edits and approvals never interleave.
  const serial = createQueue();

  async function call(path: string, init: { method?: string; body?: object; etag?: string; signal?: AbortSignal } = {}): Promise<{ status: number; value: any }> {
    let token = await o.google.googleToken();
    for (let attempt = 0; attempt < 2; attempt++) {
      let r: Response;
      try {
        r = await fetcher(API + path, { method: init.method ?? 'GET', redirect: 'error', signal: timeoutSignal(init.signal, 30_000),
          headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.etag ? { 'if-match': init.etag } : {}) },
          body: init.body ? JSON.stringify(init.body) : undefined });
      } catch { throw new CalendarError(); }
      if (r.status === 401 && attempt === 0) { await r.body?.cancel(); o.google.invalidate(); token = await o.google.googleToken(); continue; }
      const text = await r.text(); if (text.length > 4_000_000) throw new CalendarError();
      let value: any = null; if (text) { try { value = JSON.parse(text); } catch { throw new CalendarError(); } }
      return { status: r.status, value };
    }
    throw new CalendarError();
  }
  const config = async (): Promise<{ note?: Note; calendars: CalendarConfig[] }> => {
    const note = await o.vault.read(CONFIG).catch(e => { if (e.code === 'ENOENT') return undefined; throw e; });
    return { note, calendars: calendarsFrom(note) };
  };
  const existing = (id: string): string | undefined => o.index.notePath('events', id);
  async function apply(g: any, calendar: CalendarConfig, skipped?: unknown): Promise<Note | null> {
    const mapped = fromGoogle(g, calendar);
    const id = mapped?.id ?? eventId(calendar.googleId, g.id), prior = existing(id);
    if (!mapped) { if (prior) await o.vault.remove(prior); o.index.remove('events', id); return null; }
    // Days taken out of the series one at a time come as separate items, so an edit to the series keeps the ones already known.
    const moved = prior ? (await o.vault.read(prior).catch(() => null))?.fm.moved : skipped;
    const note = await o.vault.write(mapped.path, { ...mapped.fm, ...(moved ? { moved } : {}) } as any, mapped.body);
    // A date change moves the note between month folders; the old copy goes after the new one is safe.
    if (prior && prior !== mapped.path) await o.vault.remove(prior);
    o.index.upsert('events', eventRecord(note), note);
    return note;
  }

  // One day of a series that was cancelled or changed on its own: the series stops showing on that day (a changed one has its own note).
  async function skipDay(g: any, calendar: CalendarConfig) {
    const was = g?.originalStartTime, day = typeof was?.date === 'string' ? was.date : typeof was?.dateTime === 'string' && Number.isFinite(Date.parse(was.dateTime)) ? localDay(new Date(was.dateTime)) : '';
    const path = existing(eventId(calendar.googleId, g.recurringEventId));
    if (!day || !path) return;
    const series = await o.vault.read(path).catch(() => null);
    if (!series) return;   // unreadable: it isn't on the calendar either, and one bad note never stops the sync
    const moved = Array.isArray(series.fm.moved) ? series.fm.moved as string[] : [];
    if (moved.includes(day)) return;
    const note = await o.vault.write(path, { ...series.fm, moved: [...moved, day].sort() } as any, series.body);
    o.index.upsert('events', eventRecord(note), note);
  }

  async function dropNotes(drop: (calendarId: unknown) => boolean) {
    for (const rec of o.index.list('events') as any[]) {
      const note = await o.vault.read(rec.provenance.ref).catch(() => null);
      if (note && drop(note.fm.calendarId)) { await o.vault.remove(note.path); o.index.remove('events', rec.id); }
    }
  }

  async function syncCalendar(calendar: CalendarConfig, state: Record<string, string>, signal?: AbortSignal) {
    const base = `calendars/${encodeURIComponent(calendar.googleId)}/events?maxResults=250&showDeleted=true`;
    let token = state[calendar.googleId], page = '', pages = 0, exceptions: any[] = [];
    while (true) {
      if (++pages > 40) throw new CalendarError();
      const r = await call(base + (token ? `&syncToken=${encodeURIComponent(token)}` : '') + (page ? `&pageToken=${encodeURIComponent(page)}` : ''), { signal });
      if (r.status === 410 && token) {
        // Sync token expired: drop this calendar's imported notes and pull everything again.
        await dropNotes(id => id === calendar.googleId);
        token = ''; page = ''; pages = 0; exceptions = []; continue;
      }
      if (r.status !== 200 || !Array.isArray(r.value?.items)) throw new CalendarError();
      if (signal?.aborted) throw new CalendarError();
      for (const g of r.value.items) { await apply(g, calendar); if (typeof g.recurringEventId === 'string') exceptions.push(g); }
      if (r.value.nextPageToken) { page = r.value.nextPageToken; continue; }
      if (typeof r.value.nextSyncToken !== 'string') throw new CalendarError();
      for (const g of exceptions) await skipDay(g, calendar);   // last: a series can arrive after its own exceptions
      return r.value.nextSyncToken as string;
    }
  }
  const sync = (options: { signal?: AbortSignal } = {}) => serial(async () => {
    const { note, calendars } = await config();
    if (!calendars.length) return;
    // Event notes gained attendee emails in Phase 4; one full pull refills them for events already synced.
    // The same goes for repeat rules (Dec 24).
    const backfill = note?.fm.attendeesStored !== true || note.fm.rulesStored !== true;
    const state: Record<string, string> = backfill ? {} : { ...(note?.fm.syncState as Record<string, string> ?? {}) };
    for (const calendar of calendars) state[calendar.googleId] = await syncCalendar(calendar, state, options.signal);
    // The cursor is committed only after every page was applied.
    await o.vault.write(CONFIG, { ...note!.fm, syncState: state, attendeesStored: true, rulesStored: true } as any, note!.body);
  });

  // Google's own calendar list; only calendars in it can be chosen, under the names Google gives them.
  async function googleCalendars(): Promise<{ googleId: string; name: string; primary: boolean }[]> {
    const r = await call('users/me/calendarList?maxResults=250').catch(e => { if (e instanceof NeedsSignIn) throw new CalendarError(409, 'Sign in to Google first'); throw e; });
    if (r.status === 403) throw new CalendarError(409, 'Sign in to Google again to choose calendars');
    if (r.status !== 200 || !Array.isArray(r.value?.items)) throw new CalendarError();
    return r.value.items.filter((c: any) => typeof c?.id === 'string' && c.id && c.id.length <= 300)
      .map((c: any) => ({ googleId: c.id, name: String(c.summaryOverride || c.summary || c.id).slice(0, 200), primary: c.primary === true }));
  }
  const calendars = async () => {
    const [list, { calendars: chosen }] = await Promise.all([googleCalendars(), config()]);
    return list.map(g => ({ ...g, cal: chosen.find(c => c.googleId === g.googleId || (c.googleId === 'primary' && g.primary))?.cal ?? null }));
  };
  // Daniel's picks: a dropped calendar takes its notes with it; a new or re-kinded one pulls in full on the next sync.
  const choose = (input: unknown) => serial(async () => {
    if (!Array.isArray(input) || input.length > 50 || !input.every((c: any) => c && typeof c.googleId === 'string' && CALS.includes(c.cal))) throw new CalendarError(400, 'Invalid calendars');
    if (new Set(input.map((c: any) => c.googleId)).size !== input.length) throw new CalendarError(400, 'Invalid calendars');
    const list = await googleCalendars();
    const picked: CalendarConfig[] = input.map((c: any) => {
      const g = list.find(x => x.googleId === c.googleId); if (!g) throw new CalendarError(400, 'Invalid calendars');
      return { googleId: g.googleId, name: g.name, cal: c.cal };
    });
    const { note, calendars: before } = await config();
    const same = (id: unknown) => picked.some(p => p.googleId === id);
    await dropNotes(id => !same(id));
    const kept = Object.entries((note?.fm.syncState ?? {}) as Record<string, string>).filter(([id]) => picked.some(p => p.googleId === id && before.some(b => b.googleId === id && b.cal === p.cal)));
    const fm = note?.fm ?? { id: 'calendars', type: 'calendars', sensitivity: 'local', source: { kind: 'user', ref: 'calendars' }, attendeesStored: true, rulesStored: true };
    await o.vault.write(CONFIG, { ...fm, calendars: picked, syncState: Object.fromEntries(kept) } as any, note?.body ?? '');
  });

  async function calendarFor(cal: CalendarEvent['cal']): Promise<CalendarConfig> {
    const c = (await config()).calendars.find(x => x.cal === cal);
    if (!c) throw new CalendarError(409, `No Google calendar is set up for ${cal} events`);
    return c;
  }
  async function noteFor(id: string): Promise<Note> {
    const path = existing(id); if (!path) throw new CalendarError(404, 'Event not found');
    return o.vault.read(path);
  }
  // Daniel's own edits: straight to Google, then the note is rewritten from Google's reply.
  const create = (ev: unknown) => serial(async () => {
    if (!validEvent(ev)) throw new CalendarError(400, 'Invalid event');
    const calendar = await calendarFor(ev.cal);
    const r = await call(`calendars/${encodeURIComponent(calendar.googleId)}/events`, { method: 'POST', body: toGoogle(ev) });
    if (r.status !== 200) throw new CalendarError();
    return eventRecord((await apply(r.value, calendar))!);
  });
  const update = (id: string, ev: unknown) => serial(async () => {
    if (!validEvent(ev)) throw new CalendarError(400, 'Invalid event');
    const note = await noteFor(id), calendar = (await config()).calendars.find(c => c.googleId === note.fm.calendarId);
    if (!calendar) throw new CalendarError(409, 'That calendar is no longer synced');
    const target = ev.cal === calendar.cal ? undefined : await calendarFor(ev.cal);   // checked before anything changes
    const path = `calendars/${encodeURIComponent(calendar.googleId)}/events/${encodeURIComponent(String(note.fm.googleId))}`, attemptAt = now();
    let r = await call(path, { method: 'PATCH', body: patchFor(note.fm, { ...ev, cal: calendar.cal }), etag: String(note.fm.etag) });
    if (r.status === 412) {
      // Changed in Google since our copy: the newer change wins and the other is logged.
      const remote = await call(path);
      if (remote.status !== 200) throw new CalendarError();
      if (Date.parse(remote.value.updated) > attemptAt) {
        // Your version is kept in the log, so it can be re-entered by hand.
        const mine = ev as CalendarEvent, when = mine.allDay ? mine.date : `${mine.date} ${Math.floor(mine.s! / 60)}:${String(mine.s! % 60).padStart(2, '0')}`;
        await o.log.append({ type: 'warn', title: 'Calendar edit lost to a newer change in Google', detail: `Your version: "${mine.title}" on ${when}. Google's newer one was kept.`, lost: mine, event: id });
        return eventRecord((await apply(remote.value, calendar))!);
      }
      r = await call(path, { method: 'PATCH', body: patchFor(note.fm, { ...ev, cal: calendar.cal }), etag: String(remote.value.etag) });
      await o.log.append({ type: 'warn', title: 'Calendar edit replaced an older change in Google', detail: `event ${id}` });
    }
    if (r.status !== 200) throw new CalendarError();
    const saved = (await apply(r.value, calendar))!;
    if (!target) return eventRecord(saved);
    const m = await call(`${path}/move?destination=${encodeURIComponent(target.googleId)}`, { method: 'POST' }).catch(() => null);
    if (m?.status !== 200) throw new CalendarError(409, `your other changes were saved, but Google didn’t move it to the ${ev.cal} calendar`);
    // A note's id includes its calendar, so the event gets a new note; the old one goes once that is safe.
    const moved = (await apply(m.value, target, saved.fm.moved))!;
    await o.vault.remove(saved.path); o.index.remove('events', id);
    return eventRecord(moved);
  });
  const remove = (id: string) => serial(async () => {
    const note = await noteFor(id);
    const r = await call(`calendars/${encodeURIComponent(String(note.fm.calendarId))}/events/${encodeURIComponent(String(note.fm.googleId))}`, { method: 'DELETE', etag: String(note.fm.etag) });
    if (![200, 204, 404, 410].includes(r.status)) throw new CalendarError(r.status === 412 ? 409 : 503, r.status === 412 ? 'Event changed in Google; refresh and try again' : 'Calendar unavailable');
    await o.vault.remove(note.path); o.index.remove('events', id);
  });
  // Agent proposals reach Google only through policy with a fresh passkey approval.
  const approve = (id: string, approve: (detail: string, agent: string) => Promise<Approval>) => serial(async () => {
    if (!/^[A-Za-z0-9-]{1,80}$/.test(id)) throw new CalendarError(404, 'Proposal not found');
    const note = await o.vault.read(`Calendar/Proposals/${id}.md`).catch(() => { throw new CalendarError(404, 'Proposal not found'); });
    if (note.fm.type !== 'proposal' || note.fm.status === 'approved' || note.fm.status === 'dismissed' || typeof note.fm.agent !== 'string' || !validEvent(note.fm.ev)) throw new CalendarError(409, 'Proposal unavailable');
    const ev = note.fm.ev as CalendarEvent, calendar = await calendarFor(ev.cal);
    const detail = createHash('sha256').update(JSON.stringify([id, ev])).digest('hex');
    const result = await o.policy.execute(note.fm.agent, 'calendar.write', { detail, approval: await approve(detail, note.fm.agent) }, async () => {
      // A fixed Google id per proposal: a retry after a failed note write finds the first insert instead of adding another.
      const googleId = 'hp' + createHash('sha256').update(id).digest('hex').slice(0, 40), events = `calendars/${encodeURIComponent(calendar.googleId)}/events`;
      let r = await call(events, { method: 'POST', body: { ...toGoogle(ev), id: googleId } });
      if (r.status === 409) r = await call(`${events}/${googleId}`);
      if (r.status !== 200) throw new CalendarError();
      const saved = await apply(r.value, calendar);
      await o.vault.write(note.path, { ...note.fm, status: 'approved', eventId: saved?.fm.id } as any, note.body);
      o.index.remove('proposals', id);
      return eventRecord(saved!);
    });
    if (!result.ok) throw new CalendarError(403, 'Approval required');
    return result.value;
  });
  const definition: ConnectorDef = { id: 'gcal', name: 'Google Calendar', logo: 'calendar', what: 'Events, both ways', pillars: ['Briefing', 'Social', 'Professional'], tier: 'summary', access: 'Read · your edits · approved proposals', every: 'every 5m', sync: c => sync({ signal: c.signal }) };
  return { sync, create, update, remove, approve, calendars, choose, definition };
}
export type Gcal = ReturnType<typeof createGcal>;
