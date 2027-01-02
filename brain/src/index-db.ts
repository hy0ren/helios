import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { readdir } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { TRASH, type Vault, type Note } from './vault.ts';
import type { EventLog, HeliosEvent } from './log.ts';
import { COLLECTIONS } from './collections.ts';
import { isAgentJob, foldJob, foldJobs } from './jobs/store.ts';
import { localDay, localClock, localMidnight } from './dates.ts';
import { linksIn, type NoteLink } from './map.ts';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const OUTCOMES = ['run', 'done', 'fail', 'need', 'cancel', 'pause'];
const NOTE_READ_BATCH = 16;
const SHOWN = "path NOT LIKE 'System/%' AND path NOT LIKE 'Tools/%' AND path NOT LIKE 'Agents/%'";
const pick = <T>(v: unknown, ok: readonly T[], dflt: T): T => (ok.includes(v as T) ? (v as T) : dflt);
const str = (v: unknown, dflt: string) => (typeof v === 'string' ? v : dflt);
const pair = (v: unknown) => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string') ? v as [string, string] : undefined);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

const daysAgo = (at: Date, now: Date) => Math.round((localMidnight(now) - localMidnight(at)) / 86_400_000);
const dayLabel = (at: Date, now: Date) => daysAgo(at, now) === 0 ? 'Today' : WEEKDAY[at.getDay()];
/** The one mapping from a log event to the app's wire record (app/models.d.ts AgentRun / Notification), or null.
    `d` and `day` are relative to `now`, so list() works them out again on every read. */
function eventToRecord(e: HeliosEvent, now = new Date()): [string, Record<string, unknown>] | null {
  if (e === null || typeof e !== 'object' || typeof e.id !== 'string' || !e.id) return null;
  const at = new Date(e.at);
  if (Number.isNaN(at.getTime())) return null;
  const base = { createdAt: at.toISOString(), updatedAt: at.toISOString(), provenance: { kind: 'vault', ref: `System/Log/${localDay(at)}.jsonl#${e.id}` } };
  if (e.type === 'run' && !isAgentJob(e)) {
    const link = pair(e.link);
    return ['runs', {
      key: e.id, id: str(e.agent, 'helios'), d: -daysAgo(at, now), t: localClock(at), tool: str(e.tool, 'gen'), out: pick(e.outcome, OUTCOMES, 'done'),
      x: str(e.title, '') || str(e.detail, ''), steps: arr(e.steps), touched: arr(e.touched),
      go: link && /^[a-z0-9-]+$/.test(link[0]) ? ['Open', `#/${link[0]}/${encodeURIComponent(link[1])}`] : ['Open activity log', '#/command/log'],
      ...base,
    }];
  }
  if (e.type === 'notify') {
    const link = pair(e.link);
    return ['notifications', {
      id: e.id, day: dayLabel(at, now), time: localClock(at),
      tone: pick(e.tone, ['need', 'done', 'warn', 'info'], 'info'), source: pick(e.source, ['agent', 'job', 'connector', 'system'], 'system'),
      by: str(e.by, 'Helios'), title: str(e.title, ''), ...(typeof e.detail === 'string' ? { detail: e.detail } : {}), ...(link ? { link } : {}),
      read: false, ...base,
    }];
  }
  return null;
}

export const noteTitle = (note: Note): string =>
  typeof note.fm.title === 'string' ? note.fm.title : typeof note.fm.name === 'string' ? note.fm.name : basename(note.path, '.md');

// Cache only: everything here is rebuildable from the vault + log.
export class Index {
  #db: DatabaseSync;
  #listeners: ((type: string) => void)[] = [];
  #heldEvents: HeliosEvent[] | undefined;
  #emit(type: string): void { for (const fn of this.#listeners) { try { fn(type); } catch { /* listener errors never fail the index */ } } }
  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.function('folded', { deterministic: true }, (s) => String(s).toLowerCase()); // SQLite's lower() is ASCII only
    this.#db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(path UNINDEXED, title, body)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS note_links(source TEXT, kind TEXT, target TEXT, wiki INTEGER); CREATE INDEX IF NOT EXISTS note_links_source ON note_links(source)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS records(type TEXT, id TEXT, json TEXT, updated TEXT, PRIMARY KEY(type,id))');
  }

  onChange(fn: (type: string) => void): void { this.#listeners.push(fn); }

  #put(type: string, rec: { id?: unknown; key?: unknown; updatedAt?: unknown }): void {
    const id = type === 'runs' ? rec.key : rec.id; // runs: `id` is the agent, `key` the run (app keyOf)
    if (typeof id !== 'string' || !id) throw new Error('Record needs an id');
    this.#db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?,?)')
      .run(type, id, JSON.stringify(rec), rec.updatedAt == null ? null : String(rec.updatedAt));
  }

  /** Runtime log listener (main.ts): notify/run upsert, notify.read marks read. Sync; never throws. */
  apply(e: HeliosEvent): void {
    if (this.#heldEvents) { this.#heldEvents.push(e); return; }
    try {
      if (e?.type === 'notify.read') {
        const get = this.#db.prepare("SELECT json FROM records WHERE type='notifications' AND id=?");
        let hit = false;
        for (const id of arr(e.ids)) {
          const row = typeof id === 'string' ? get.get(id) : undefined;
          if (row) { this.#put('notifications', { ...JSON.parse(row.json as string), read: true }); hit = true; }
        }
        if (hit) this.#emit('notifications');
        return;
      }
      if (isAgentJob(e)) {
        const get = (type: string) => this.#db.prepare('SELECT json FROM records WHERE type=? AND id=?').get(type, e.jobId!);
        const job = get('jobs'), run = get('runs');
        const next = foldJob(job && run ? { job: JSON.parse(String(job.json)), run: JSON.parse(String(run.json)) } : undefined, e);
        this.#put('jobs', next.job); this.#put('runs', next.run);
        this.#emit('jobs'); this.#emit('runs');
        return;
      }
      const r = eventToRecord(e);
      if (r) this.upsert(...r);
    } catch (err) { console.error('helios: log event not indexed', e?.id, err); }
  }

  upsert(type: string, rec: object, note?: Note): void {
    if (!Object.hasOwn(COLLECTIONS, type)) throw new Error(`Unknown collection: ${type}`);
    this.#put(type, rec);
    if (note) this.upsertNote(note);
    this.#emit(type);
  }

  remove(type: string, id: string): void {
    const row = this.#db.prepare('SELECT json FROM records WHERE type=? AND id=?').get(type, id);
    if (row) {
      const ref = JSON.parse(String(row.json)).provenance?.ref;
      if (typeof ref === 'string') this.removeNote(ref);
    }
    this.#db.prepare('DELETE FROM records WHERE type=? AND id=?').run(type, id);
    this.#emit(type);
  }

  upsertNote(note: Note): void {
    this.#db.prepare('DELETE FROM notes_fts WHERE path=?').run(note.path);
    this.#db.prepare('DELETE FROM note_links WHERE source=?').run(note.path);
    this.#insertNote(note, this.#noteInserts());
    this.#emit('notes');
  }

  #noteInserts(): { text: StatementSync; link: StatementSync } {
    return { text: this.#db.prepare('INSERT INTO notes_fts(path,title,body) VALUES (?,?,?)'), link: this.#db.prepare('INSERT INTO note_links VALUES (?,?,?,?)') };
  }
  #insertNote(note: Note, insert: { text: StatementSync; link: StatementSync }): void {
    // Only the memory service knows whether an entry is paused, expired or scoped to a project.
    if (/^system\/memory\//i.test(note.path)) return;
    insert.text.run(note.path, noteTitle(note), note.body);
    for (const l of linksIn(note)) insert.link.run(note.path, l.kind, l.target, Number(l.wiki));
  }

  removeNote(path: string): void {
    this.#db.prepare('DELETE FROM note_links WHERE source=?').run(path);
    if (this.#db.prepare('DELETE FROM notes_fts WHERE path=?').run(path).changes) this.#emit('notes');
  }

  search(q: string, limit = 8): { path: string; title: string; folder: string; snippet: string }[] {
    if (q.trim().length < 2) return [];
    const terms = q.slice(0, 2000).match(/[\p{L}\p{N}]+/gu) ?? [];
    if (!terms.length) return [];
    const match = terms.slice(0, 32).map(t => '"' + t + '"*').join(' AND ');
    return this.#db.prepare("SELECT path,title,snippet(notes_fts,2,'','',' … ',32) AS snippet FROM notes_fts WHERE notes_fts MATCH ? ORDER BY rank,path LIMIT ?").all(match, limit)
      .map(r => ({ path: String(r.path), title: String(r.title), folder: dirname(String(r.path)), snippet: String(r.snippet) }));
  }

  /** Notes holding any of the terms (by word prefix), best first. search() wants every word; a question can't. */
  matches(terms: string[], limit = 30, folders?: string[]): { path: string; title: string; body: string }[] {
    if (!terms.length || folders?.length === 0) return [];
    const match = terms.map(t => '"' + t.replaceAll('"', '""') + '"*').join(' OR ');
    const prefixes = (folders ?? []).map(f => `${f.replace(/\/+$/, '').toLowerCase()}/`);
    const within = prefixes.length ? ` AND (${prefixes.map(() => 'instr(folded(path),?)=1').join(' OR ')})` : '';
    return this.#db.prepare(`SELECT path,title,body FROM notes_fts WHERE notes_fts MATCH ? AND ${SHOWN}${within} ORDER BY bm25(notes_fts,0,5,1),path LIMIT ?`).all(match, ...prefixes, limit)
      .map(r => ({ path: String(r.path), title: String(r.title), body: String(r.body) }));
  }

  /** What buildMap (map.ts) needs: titles, links as written, and the records whose notes have pages of their own. */
  mapRows(): { notes: { path: string; title: string }[]; links: (NoteLink & { source: string })[]; records: { type: 'people' | 'projects' | 'chats'; id: string; name: string; ref: string }[] } {
    return {
      notes: this.#db.prepare(`SELECT path,title FROM notes_fts WHERE ${SHOWN}`).all().map(r => ({ path: String(r.path), title: String(r.title) })),
      links: this.#db.prepare('SELECT source,kind,target,wiki FROM note_links').all().map(r => ({ source: String(r.source), kind: r.kind as NoteLink['kind'], target: String(r.target), wiki: r.wiki === 1 })),
      records: this.#db.prepare("SELECT type,id,coalesce(json_extract(json,'$.name'),json_extract(json,'$.title'),'') AS name,json_extract(json,'$.provenance.ref') AS ref FROM records WHERE type IN ('people','projects','chats') ORDER BY type,id").all()
        .map(r => ({ type: r.type as 'people' | 'projects' | 'chats', id: String(r.id), name: String(r.name), ref: String(r.ref) })),
    };
  }

  /** Paths of the notes whose text holds this name as whole words. A one-word name must be written with the same capitals. */
  mentioning(name: string): string[] {
    const words = name.trim().split(/\s+/), one = words.length === 1;
    if (!/[\p{L}\p{N}]/u.test(name) || (one && /^(daniel|helios)$/i.test(words[0]))) return [];   // both head every chat message
    const match = `body : "${name.replaceAll('"', '""')}"`;
    if (!one) return this.#db.prepare('SELECT path FROM notes_fts WHERE notes_fts MATCH ?').all(match).map(r => String(r.path));
    const exact = new RegExp(`(?<![\\p{L}\\p{N}])${words[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u');
    return this.#db.prepare('SELECT path,body FROM notes_fts WHERE notes_fts MATCH ? AND instr(body,?)>0').all(match, words[0]).filter(r => exact.test(String(r.body))).map(r => String(r.path));
  }

  list(type: string): object[] {
    if (!Object.hasOwn(COLLECTIONS, type)) throw new Error(`Unknown collection: ${type}`);
    return this.#db.prepare('SELECT json FROM records WHERE type=? ORDER BY updated, id').all(type)
      .map((r) => {
        const rec = JSON.parse(r.json as string), at = new Date(rec.createdAt);
        if (type === 'notifications' && rec.day) rec.day = dayLabel(at, new Date());
        else if (type === 'runs' && typeof rec.d === 'number') rec.d = -daysAgo(at, new Date()) || 0;
        return rec;
      });
  }

  notePath(type: string, id: string): string | undefined {
    if (!Object.hasOwn(COLLECTIONS, type)) throw new Error(`Unknown collection: ${type}`);
    const row = this.#db.prepare("SELECT json_extract(json, '$.provenance.ref') AS ref FROM records WHERE type=? AND id=?").get(type, id);
    return typeof row?.ref === 'string' ? row.ref : undefined;
  }

  async rebuild(vault: Vault, log: EventLog, days = 30): Promise<{ records: number; skipped: string[] }> {
    if (this.#heldEvents) throw new Error('Index rebuild already running');
    const held: HeliosEvent[] = [];
    this.#heldEvents = held;
    let included: Set<string> | undefined;
    try {
      const { records, skipped, eventIds } = await this.#rebuild(vault, log, days);
      included = eventIds;
      return { records, skipped };
    } finally {
      this.#heldEvents = undefined;
      for (const event of held) if (!included?.has(event?.id)) this.apply(event);
    }
  }

  async #rebuild(vault: Vault, log: EventLog, days: number) {
    const skipped: string[] = [];
    const rows: [string, { id?: unknown; key?: unknown; updatedAt?: unknown }][] = [];
    const notes: Note[] = [];
    const fileCols = Object.entries(COLLECTIONS).filter(([, col]) => col.file && col.toRecords).map(([type, col]) => [type, col, col.file!.toLowerCase()] as const);
    const folderCols = Object.entries(COLLECTIONS).filter(([, col]) => col.folder).map(([type, col]) => [type, col, `${col.folder!.toLowerCase()}/`] as const);
    const collectNotes = async (paths: string[]) => {
      const batch = await Promise.allSettled(paths.map(path => vault.read(path)));
      for (const [i, result] of batch.entries()) {
        if (result.status === 'rejected') {
          const path = paths[i];
          if (!skipped.includes(path)) {
            skipped.push(path);
            await log.append({ type: 'warn', title: `Skipped unreadable note ${path}`, detail: (result.reason as Error).message });
          }
          continue;
        }
        const note = result.value;
        notes.push(note);
        const lower = note.path.toLowerCase();
        for (const [type, col, target] of fileCols) {
          if (lower !== target) continue;
          for (const rec of col.toRecords!(note)) rows.push([type, rec as { id?: unknown }]);
        }
        for (const [type, col, prefix] of folderCols) {
          if (!lower.startsWith(prefix)) continue;
          try {
            for (const rec of (col.toRecords ? col.toRecords(note) : [col.toRecord(note)]) as { id?: unknown }[]) {
              if (typeof rec.id !== 'string' || !rec.id) throw new Error('Missing id');
              rows.push([type, rec]);
            }
          } catch (e) {
            if (!skipped.includes(note.path)) {
              skipped.push(note.path);
              await log.append({ type: 'warn', title: `Skipped unreadable note ${note.path}`, detail: (e as Error).message });
            }
          }
        }
      }
    };
    // Walk through resolved directories once, processing each batch in traversal order.
    const walk = async (folder: string) => {
      const dir = await vault.resolve(folder);
      const entries = await readdir(dir, { withFileTypes: true });
      const paths: string[] = [];
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (path === TRASH) continue;
          if (paths.length) await collectNotes(paths.splice(0));
          await walk(path);
        } else if (entry.name.toLowerCase().endsWith('.md')) {
          paths.push(path);
          if (paths.length === NOTE_READ_BATCH) await collectNotes(paths.splice(0));
        }
      }
      if (paths.length) await collectNotes(paths);
    };
    await walk('');
    const events: HeliosEvent[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      events.push(...await log.day(localDay(d)));
    }
    const ok = events.filter((e) => e !== null && typeof e === 'object'); // log lines may be hand-edited
    const read = new Set(ok.filter((e) => e.type === 'notify.read').flatMap((e) => (Array.isArray(e.ids) ? e.ids : [])));
    const folded = foldJobs(ok);
    for (const job of folded.jobs.values()) rows.push(['jobs', job as never]);
    for (const run of folded.runs.values()) rows.push(['runs', run as never]);
    for (const e of ok) {
      const r = eventToRecord(e);
      if (r && r[0] === 'notifications') r[1].read = read.has(e.id);
      if (r) rows.push(r);
    }
    this.#db.exec('BEGIN');
    try {
      this.#db.exec('DELETE FROM records; DELETE FROM notes_fts; DELETE FROM note_links');
      const insertNote = this.#noteInserts();
      for (const note of notes) this.#insertNote(note, insertNote);
      for (const [t, r] of rows) this.#put(t, r);
      this.#db.exec('COMMIT');
    } catch (e) { this.#db.exec('ROLLBACK'); throw e; }
    Object.keys(COLLECTIONS).forEach((t) => this.#emit(t));
    return { records: rows.length, skipped, eventIds: new Set(ok.map(event => event.id)) };
  }
}
