import { createHash, randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Note, Vault } from './vault.ts';
import { moveToTrash } from './trash.ts';
import type { Index } from './index-db.ts';
import { normalizeEmail, normalizePhone, type Contact } from './connectors/contacts.ts';
import type { LastContact } from './connectors/imessage.ts';
import { occurrences } from './calendar.ts';

type Via = 'imessage' | 'calendar' | 'manual';
interface Deps { vault: Vault; index: Index; contacts: () => Promise<Contact[]>; lastContacts: () => Promise<Map<string, LastContact> | null> }

export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const safeName = (name: string) => name.replace(/[/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '').trim().slice(0, 100) || 'Person';
const newer = (a: unknown, b: string) => {
  const t = Date.parse(b);
  return !Number.isNaN(t) && !(Date.parse(String((a as { at?: unknown } | undefined)?.at)) >= t);
};

// Every note under People, subfolders included like the index; unreadable notes are skipped (Daniel edits this folder in Obsidian).
// `paths` lists every .md file, readable or not, so a new note never lands on one.
export async function peopleNotes(vault: Vault): Promise<{ notes: Note[]; paths: string[] }> {
  const dir = await vault.resolve('People');
  const names = await readdir(dir, { recursive: true }).catch(e => { if (e.code === 'ENOENT') return [] as string[]; throw e; });
  const paths = names.filter(f => /\.md$/i.test(f)).sort().map(f => relative(vault.root, join(dir, f)));
  const notes = (await Promise.all(paths.map(p => vault.read(p).catch(() => null)))).filter((n): n is Note => n !== null);
  return { notes, paths };
}

// R1/R2: imported fields are refreshed; Daniel's fields and the note path never change after creation.
// Deleting someone who came from Contacts remembers them here, or the next sync would bring them back.
const DISMISSED = 'System/Dismissed.md';
const dismissed = async (vault: Vault) => ((await vault.read(DISMISSED).catch(() => null))?.fm.contactIds ?? []) as string[];
const dismiss = (vault: Vault, contactIds: string[]) =>
  vault.write(DISMISSED, { id: 'dismissed', type: 'dismissed', sensitivity: 'local', source: { kind: 'vault', ref: DISMISSED }, contactIds } as never, 'Contacts deleted in Helios, so they are not imported again.\n');
export async function trashPerson(vault: Vault, id: string): Promise<string[] | null> {
  const n = (await peopleNotes(vault)).notes.find(x => x.fm.type === 'person' && x.fm.id === id);
  if (!n) return null;
  const contactId = typeof n.fm.contactId === 'string' ? n.fm.contactId : undefined;
  const paths = await moveToTrash(vault, n.path, String(n.fm.name ?? id), contactId ? { contactId } : undefined);
  if (contactId) await dismiss(vault, [...new Set([...await dismissed(vault), contactId])]);
  return paths;
}

export async function syncPeople(d: Deps): Promise<{ created: number; updated: number }> {
  const contacts = await d.contacts(), last = await d.lastContacts();
  const all = await peopleNotes(d.vault), notes = all.notes.filter(n => n.fm.type === 'person');
  const byId = new Map(notes.filter(n => typeof n.fm.contactId === 'string').map(n => [n.fm.contactId as string, n]));
  const taken = new Set(all.paths.map(p => p.toLowerCase()));
  const seen = new Set<string>(await dismissed(d.vault));
  let created = 0, updated = 0;
  const save = async (n: Note | undefined, rel: string, fm: Record<string, unknown>) => {
    if (n && JSON.stringify(Object.keys(fm).map(k => n.fm[k])) === JSON.stringify(Object.values(fm))) return;
    const base = n?.fm ?? { id: `person-${hash(String(fm.contactId)).slice(0, 16)}`, type: 'person', circle: 'Friendship', cadence: 30, bring: [], log: [], updates: [], line: '' };
    const note = await d.vault.write(rel, { ...base, ...fm, sensitivity: 'local', source: { kind: 'service', ref: `contacts:${fm.contactId}` } } as never, n?.body ?? '');
    d.index.upsert('people', personRecord(note), note);
    if (n) updated++; else created++;
  };
  for (const c of contacts) {
    if (seen.has(c.contactId)) continue;
    seen.add(c.contactId);
    const handles = [...new Set([...c.phones.map(normalizePhone), ...c.emails.map(normalizeEmail)].filter(Boolean))];
    const n = byId.get(c.contactId);
    let lastContact = n?.fm.lastContact;
    for (const h of last ? handles : []) {
      const m = last!.get(h);
      if (m && newer(lastContact, m.at)) lastContact = { at: m.at, via: 'imessage' };
    }
    let rel = n?.path;
    if (!rel) {
      const base = `People/${safeName(c.name)}`, suffix = hash(c.contactId).slice(0, 6);
      rel = `${base}.md`;
      for (let attempt = 1; taken.has(rel.toLowerCase()); attempt++)
        rel = `${base} (${suffix}${attempt === 1 ? '' : `-${attempt}`}).md`;
      taken.add(rel.toLowerCase());
    }
    await save(n, rel, { contactId: c.contactId, name: c.name, bday: c.birthday, groups: c.groups, handles, inContacts: true,
      ...(lastContact ? { lastContact } : {}) });
  }
  for (const n of notes) {
    if (typeof n.fm.contactId === 'string' && !seen.has(n.fm.contactId) && n.fm.inContacts !== false)
      await save(n, n.path, { contactId: n.fm.contactId, inContacts: false });
  }
  return { created, updated };
}

const arr = (v: unknown) => Array.isArray(v) ? v : [];
const WHAT: Record<Via, string> = { imessage: 'Message', calendar: 'Hangout', manual: 'Manual' };

// R3: the Person wire shape.
export function personRecord(n: Note): object {
  const f = n.fm, name = typeof f.name === 'string' ? f.name : '';
  const lc = f.lastContact as { at?: unknown; via?: Via } | undefined;
  const at = typeof lc?.at === 'string' && !Number.isNaN(Date.parse(lc.at)) ? new Date(lc.at) : null;
  return { id: f.id, name, ini: name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0].toUpperCase()).join(''),
    circle: typeof f.circle === 'string' ? f.circle : 'Friendship', groups: arr(f.groups), verb: lc?.via === 'calendar' ? 'saw' : 'talked',
    line: typeof f.line === 'string' ? f.line : '', last: at ? at.toLocaleDateString('sv') : '', lastWhat: at && lc?.via ? WHAT[lc.via] ?? '' : '',
    cadence: typeof f.cadence === 'number' ? f.cadence : 30, bday: typeof f.bday === 'string' ? f.bday : null,
    bring: arr(f.bring), updates: arr(f.updates), log: arr(f.log), romantic: f.romantic === true, inContacts: f.inContacts !== false,
    relation: typeof f.relation === 'string' ? f.relation : '', since: typeof f.since === 'string' ? f.since : null,
    createdAt: f.created, updatedAt: f.updated, provenance: { kind: f.source?.kind, ref: n.path } };
}

// The circles a person can be in; Romantic is a partner's (the Romantic pillar).
export const CIRCLES = ['Friendship', 'Family', 'Professional network', 'Mentorship', 'Romantic'];
const CADENCE: Record<string, number> = { Romantic: 7, Family: 14 };
// A birthday: MM-DD, or YYYY-MM-DD with the birth year; a real date either way.
export const validBday = (v: unknown) => { const m = typeof v === 'string' ? /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(v) : null; if (!m) return false;
  const y = Number(m[1] ?? 2000), d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3]))); return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]); };
export const validSince = (v: unknown) => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const validEmail = (v: unknown) => typeof v === 'string' && v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

// Daniel adds someone himself (not from Contacts): a friend, family member, contact, mentor or partner, with how he's
// related to them. A name already in People is that person: they move into the circle instead of being duplicated
// (Contacts keeps owning a contact's name and birthday).
export async function addPerson(vault: Vault, input: any): Promise<{ record: object; created: boolean } | string> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['name', 'circle', 'relation', 'cadence', 'bday', 'since', 'email'].includes(k)))
    return 'Give a name and a circle';
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 100) return 'Give their name';
  if (!CIRCLES.includes(input.circle)) return `The circle is one of ${CIRCLES.join(', ')}`;
  if (input.relation !== undefined && !(typeof input.relation === 'string' && input.relation.length <= 40)) return 'Keep the relationship under 40 characters';
  if (input.cadence !== undefined && ![7, 14, 21, 30, 60].includes(input.cadence)) return 'How often is every 7, 14, 21, 30 or 60 days';
  if (input.bday !== undefined && !validBday(input.bday)) return 'Give the birthday as a real date';
  if (input.since !== undefined && !validSince(input.since)) return 'Give when you got together as a month';
  if (input.email !== undefined && !validEmail(input.email)) return 'That email doesn’t look right';
  const fields: Record<string, unknown> = { circle: input.circle, ...(input.relation !== undefined ? { relation: input.relation.trim() } : {}),
    ...(input.cadence ? { cadence: input.cadence } : {}), ...(input.since ? { since: input.since } : {}), romantic: input.circle === 'Romantic' ? true : undefined }; // undefined drops a stale flag on a re-circle
  const email = input.email ? normalizeEmail(input.email) : '';
  const { notes, paths } = await peopleNotes(vault);
  const same = notes.find(n => n.fm.type === 'person' && typeof n.fm.name === 'string' && n.fm.name.trim().toLowerCase() === name.toLowerCase());
  if (same) {
    const handles = [...new Set([...arr(same.fm.handles), ...(email ? [email] : [])])];
    const note = await vault.write(same.path, { ...same.fm, ...fields, handles, ...(input.bday && !same.fm.contactId ? { bday: input.bday } : {}) } as never, same.body);
    return { record: personRecord(note), created: false };
  }
  const taken = new Set(paths.map(p => p.toLowerCase()));
  let rel = `People/${safeName(name)}.md`;
  for (let i = 2; taken.has(rel.toLowerCase()); i++) rel = `People/${safeName(name)} ${i}.md`;
  const note = await vault.write(rel, { id: `person-${randomUUID()}`, type: 'person', name, cadence: CADENCE[input.circle] ?? 30, ...fields,
    bday: input.bday ?? null, groups: [], handles: email ? [email] : [], bring: [], log: [], updates: [], line: '', inContacts: false,
    sensitivity: 'local', source: { kind: 'user', ref: rel } } as never, '');
  return { record: personRecord(note), created: true };
}

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inTitle = (title: string, name: string, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])${esc(name)}(?![\\p{L}\\p{N}])`, flags).test(title);
// Everyday-word names need an explicit social context ("Coffee with Will").
const COMMON = new Set(['will', 'may', 'june', 'april', 'august', 'grace', 'rose', 'mark', 'bill', 'frank', 'joy', 'hope', 'faith', 'art', 'max', 'pat',
  'ray', 'rich', 'sue', 'dawn', 'drew', 'ivy', 'jack', 'jay', 'chase', 'hunter', 'summer', 'autumn', 'sky', 'holly', 'iris', 'lily', 'penny', 'sunny', 'gene', 'don', 'rob']);
const firstNameHit = (title: string, first: string) => {
  if (!inTitle(title, first, 'u')) return false;
  if (!COMMON.has(first.toLowerCase())) return true;
  const social = '(?:coffee|dinner|lunch|breakfast|brunch|drinks|walk|run|hike|hangout|catch[- ]up|meetup|climbing|tennis|movie)';
  return new RegExp(`(?<![\\p{L}\\p{N}])${social}\\s+(?:with|w/)\\s+${esc(first)}(?![\\p{L}\\p{N}])`, 'iu').test(title);
};
// Exclusive end instant; legacy midnight clipping cannot establish a true end.
function endOf(fm: Record<string, any>): Date | null {
  if (!fm.allDay && fm.endAt !== undefined) {
    const end = typeof fm.endAt === 'string' ? new Date(fm.endAt) : null;
    return end && Number.isFinite(end.getTime()) && end.toISOString() === fm.endAt ? end : null;
  }
  const day = (value: unknown): Date | null => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [y, m, d] = value.split('-').map(Number), date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
  };
  const start = day(fm.date);
  if (!start) return null;
  if (fm.allDay) {
    if (fm.endDate !== undefined) {
      const end = day(fm.endDate);
      return end && end > start ? end : null;
    }
    start.setDate(start.getDate() + 1);
    return start;
  }
  if (!Number.isInteger(fm.s) || !Number.isInteger(fm.e) || fm.s < 0 || fm.s >= fm.e || fm.e >= 1440) return null;
  start.setMinutes(fm.e);
  return start;
}

// R11: past calendar events with a person (attendee email, full name or unique first name in the title) count as contact.
// ponytail: rescans every past event each pull; window it by date if the calendar grows large.
// The same local time, as many calendar days later.
const shift = (end: Date, from: string, to: string) => { const d = new Date(end); d.setDate(d.getDate() + Math.round((Date.parse(to) - Date.parse(from)) / 864e5)); return d; };
export async function hangoutsFromCalendar(d: { vault: Vault; index: Index; now?: () => number }): Promise<{ updated: number }> {
  const now = d.now?.() ?? Date.now(), today = new Date(now).toLocaleDateString('sv');
  const events: Record<string, any>[] = [];
  for (const r of d.index.list('events') as any[]) {
    if (!(r.date <= today) || typeof r.provenance?.ref !== 'string') continue;
    const fm = await d.vault.read(r.provenance.ref).then(n => n.fm, () => null);
    const end = fm && endOf(fm);
    if (!end || end.getTime() > now) continue;
    events.push({ ...fm, end });
    // A series counts again each time: its latest finished day, under its own id.
    const last = occurrences(fm, String(fm.date), today).map(date => ({ date, end: shift(end, String(fm.date), date) })).findLast(o => o.end.getTime() <= now);
    if (last && last.date !== fm.date) events.push({ ...fm, id: `${fm.id}@${last.date}`, ...last });
  }
  // Read after the events, so an edit Daniel makes meanwhile isn't written over.
  const people = (await peopleNotes(d.vault)).notes.filter(n => n.fm.type === 'person' && typeof n.fm.name === 'string');
  const firsts = new Map<string, number>();
  for (const p of people) { const f = words(typeof p.fm.name === 'string' ? p.fm.name : '')[0]; if (f) firsts.set(f, (firsts.get(f) ?? 0) + 1); }
  let updated = 0;
  for (const p of people) {
    const handles = new Set(arr(p.fm.handles)), name = words(typeof p.fm.name === 'string' ? p.fm.name : ''), seen = arr(p.fm.hangouts) as string[];
    const log = [...arr(p.fm.log)], hangouts = [...seen];
    let lastContact = p.fm.lastContact;
    for (const ev of events) {
      if (hangouts.includes(ev.id)) continue;
      const title = String(ev.title ?? '');
      const hit = arr(ev.attendees).some(a => handles.has(a)) || (name.length > 1 && inTitle(title, name.join(' ')))
        || (firsts.get(name[0]) === 1 && firstNameHit(title, String(p.fm.name).trim().split(/\s+/)[0]));
      if (!hit) continue;
      hangouts.push(ev.id);
      log.push([ev.date, 'hangout', title]);
      const at = ev.end.toISOString();
      if (newer(lastContact, at)) lastContact = { at, via: 'calendar' };
    }
    if (hangouts.length === seen.length) continue;
    const note = await d.vault.write(p.path, { ...p.fm, log, hangouts, lastContact } as never, p.body);
    d.index.upsert('people', personRecord(note), note);
    updated++;
  }
  return { updated };
}
