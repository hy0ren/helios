import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from './auth.ts';
import { syncSchedules } from './agent-schedules.ts';
import type { EventLog } from './log.ts';
import { pageUrl } from './page-fetch.ts';
import { createQueue } from './queue.ts';
import { isSchedule, type Scheduler } from './scheduler.ts';
import { moveToTrash } from './trash.ts';
import type { Note, Vault } from './vault.ts';

export type Wait = 'internet' | 'claude' | 'codex' | 'local';
export interface Reply { changed: boolean; summary: string; finding: string }
export interface AskInput { kind: 'page' | 'question'; look: string; earlier: string[]; private: boolean; agent?: string; change?: { added: string; removed: string } }
export type Ask = (i: AskInput, signal: AbortSignal) => Promise<Reply | { wait: Wait }>;
export interface Watch { id: string; look: string; kind: 'page' | 'question'; url?: string; agent?: string; when: string; private: boolean; paused: boolean;
  checking: boolean; checked?: string; waiting?: Wait; error?: string; fails: number; seen?: string; past: { at: string; summary: string }[] }

const FOLDER = 'Watches', MOST = 20, PAST = 50, EARLIER = 5, ID = /^watch-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const WAITS = ['internet', 'claude', 'codex', 'local'];
interface News { at: string; summary: string; finding: string; page?: string }   // page: the fingerprint of the text it was found in
/* What the note holds. The body is only what to look for: everything found stays in the frontmatter, which isn't indexed, so a
   page's words never turn up in search or in a chat. */
interface Saved { id: string; look: string; kind: 'page' | 'question'; url?: string; agent?: string; when: string; paused: boolean;
  text?: string; textOf?: string; checked?: string; waiting?: Wait; error?: string; fails: number; past: News[]; tell?: 'found' | 'stuck' }

const path = (id: string) => `${FOLDER}/${id}.md`;
const text = (v: unknown): string | undefined => typeof v === 'string' && v ? v : undefined;
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const same = (a: string, b: string) => oneLine(a).toLowerCase() === oneLine(b).toLowerCase();
const fingerprint = (page: string) => createHash('sha256').update(page).digest('hex');
const goodLook = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.trim().length <= 1000;
const goodWhen = (v: unknown): v is string => typeof v === 'string' && isSchedule(v) && !/^every [1-5]?\dm$/.test(v);

/** The note as a watch, or null if it can't be run: Daniel edits these in Obsidian too. */
function parse(n: Note): Saved | null {
  const { id, type, kind, when, past, waiting, tell, fails } = n.fm, look = n.body.trim(), url = pageUrl(n.fm.url) ?? undefined, agent = text(n.fm.agent);
  if (type !== 'watch' || !ID.test(id) || n.path !== path(id) || !goodLook(look) || !goodWhen(when)) return null;
  if (kind === 'page' ? !url : kind !== 'question' || !agent) return null;
  return { id, look, kind: kind as Saved['kind'], ...(kind === 'page' ? { url } : { agent }), when, paused: n.fm.paused === true, text: text(n.fm.text), textOf: text(n.fm.textOf),
    checked: text(n.fm.checked), error: text(n.fm.error), waiting: WAITS.includes(waiting as string) ? waiting as Wait : undefined, tell: tell === 'found' || tell === 'stuck' ? tell : undefined,
    fails: Number.isSafeInteger(fails) && Number(fails) > 0 ? Number(fails) : 0,
    past: Array.isArray(past) ? past.filter(p => p && typeof p.at === 'string' && typeof p.summary === 'string' && typeof p.finding === 'string') : [] };
}

/** Lines that came and went. Order doesn't count: a page that only shuffles its list hasn't changed. */
function changes(before: string, after: string): { added: string; removed: string } | null {
  const old = new Set(before.split('\n')), now = new Set(after.split('\n'));
  const added = [...now].filter(l => !old.has(l)), removed = [...old].filter(l => !now.has(l));
  return added.length || removed.length ? { added: added.join('\n'), removed: removed.join('\n') } : null;
}

/** All a lock screen shows: what Daniel asked for if the watch isn't private, and never what was found, which a stranger may have written. */
const alertTitle = (tell: 'found' | 'stuck', look: string | null) => look === null ? tell === 'found' ? 'A watch found something' : 'A watch is stuck'
  : `${tell === 'found' ? 'Watch' : 'Watch stuck'}: ${[...oneLine(look)].slice(0, 80).join('')}`;

export function createWatches(d: { vault: Vault; log: Pick<EventLog, 'append'>; scheduler: Pick<Scheduler, 'add' | 'remove' | 'list'>;
  page(url: string, signal: AbortSignal): Promise<string>; ask: Ask; ready(w: Wait): Promise<boolean>;
  runsLocal(agent: string): boolean | undefined; now?: () => number }) {
  const notes = createQueue(), checks = createQueue(), closing = new AbortController();
  const active = new Map<string, Promise<void>>(), names = new Map<string, string>();
  const stamp = () => new Date((d.now ?? Date.now)()).toISOString();

  const read = (id: string) => d.vault.read(path(id)).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
  // Always from the disk, right before use: the folder's level is all `sensitivityFor` has for a note that is gone.
  const isPrivate = async (n: Note) => n.fm.sensitivity !== 'cloud' || await d.vault.sensitivityFor(n.path).catch(() => 'local') !== 'cloud';
  async function all(): Promise<{ good: { note: Note; w: Saved }[]; broken: string[] }> {
    const broken: string[] = [], good: { note: Note; w: Saved }[] = [];
    for (const note of await d.vault.list(FOLDER, p => broken.push(p))) { const w = parse(note); if (w) good.push({ note, w }); else broken.push(note.path); }
    names.clear(); for (const { w } of good) names.set(w.id, oneLine(w.look));
    return { good, broken: broken.map(p => p.slice(FOLDER.length + 1)).sort() };
  }
  /** Changes only the given fields of the note as it is now, so a pause or an edit made meanwhile stays. False: it's gone, or `still` says no. */
  const merge = (id: string, fields: Partial<Saved> & { sensitivity?: 'local' }, still: (w: Saved) => boolean = () => true) => notes(async () => {
    const n = await read(id), w = n && parse(n);
    if (!w || !still(w)) return false;
    const fm: Note['fm'] = { ...n!.fm, ...fields };
    for (const key of Object.keys(fields)) if (fm[key] === undefined) delete fm[key];
    await d.vault.write(n!.path, fm, n!.body);
    return true;
  });
  // ponytail: a crash between the two writes repeats one notification; losing one would be worse.
  const tell = (id: string) => notes(async () => {
    const n = await read(id), w = n && parse(n);
    if (!w?.tell) return;
    await d.log.append({ type: 'notify', source: 'job', by: 'Watches', link: ['briefing', 'watches'], tone: w.tell === 'found' ? 'done' : 'warn', title: alertTitle(w.tell, await isPrivate(n!) ? null : w.look) });
    const { tell: _, ...fm } = n!.fm;
    await d.vault.write(n!.path, fm, n!.body);
  }).catch(() => { console.error('helios: watch notification waits', id); });   // tick sends it

  async function look(id: string, scheduled: boolean, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const first = await read(id), w = first && parse(first);
    if (!w || (scheduled && w.paused)) return;
    const local = w.kind === 'question' ? d.runsLocal(w.agent!) : false;
    const still = (now: Saved) => now.url === w.url && now.agent === w.agent && now.look === w.look;   // changed meanwhile: this result is for the old one
    const wait = async (waiting: Wait) => { signal.throwIfAborted(); await merge(id, { waiting }, still); };
    try {
      if (local === undefined) throw new Error('This agent can’t run a watch. Choose another.');
      // A local agent may have read private notes, so what it finds is private from here on.
      if (local && !await isPrivate(first!)) await merge(id, { sensitivity: 'local' });
      if (!local && !await d.ready('internet')) return await wait('internet');
      const done: Partial<Saved> = { waiting: undefined, error: undefined, fails: 0 };
      let change: { added: string; removed: string } | undefined, page: string | undefined;
      if (w.kind === 'page') {
        const now = await d.page(w.url!, signal);
        if (!now) throw new Error('Helios can’t read any text on that page');
        Object.assign(done, { text: now, textOf: w.url }); page = fingerprint(now);
        change = w.text && w.textOf === w.url ? changes(w.text, now) ?? undefined : undefined;
        if (!change || w.past.some(p => p.page === page)) { signal.throwIfAborted(); await merge(id, { ...done, checked: stamp() }, still); return; }
      }
      const fresh = await read(id), current = fresh && parse(fresh);
      if (!current || !still(current)) return;
      const reply = await d.ask({ kind: w.kind, look: w.look, earlier: w.past.slice(0, EARLIER).map(p => p.finding), private: await isPrivate(fresh!), ...(w.agent ? { agent: w.agent } : {}), ...(change ? { change } : {}) }, signal);
      signal.throwIfAborted();
      if ('wait' in reply) return await wait(reply.wait);   // the old text stays, so the change is still there next time
      const at = stamp(), news = reply.changed && !w.past.some(p => same(p.finding, reply.finding));
      if (news) Object.assign(done, { tell: 'found', past: [{ at, summary: reply.summary, finding: reply.finding, ...(page ? { page } : {}) }, ...w.past].slice(0, PAST) });
      const kept = await merge(id, { ...done, checked: at, ...(local ? { sensitivity: 'local' as const } : {}) }, still);
      if (kept && news) await tell(id);
    } catch (error) {
      if (signal.aborted) throw error;   // stopped: nothing saved, nothing counted
      const fails = w.fails + 1;
      await merge(id, { error: oneLine((error as Error).message).slice(0, 300), fails, waiting: undefined, ...(fails === 3 ? { tell: 'stuck' as const } : {}) }, still);
      if (fails === 3) await tell(id);
      throw error;   // the Schedule page shows it
    }
  }
  /** One at a time, however many are due; a watch already waiting its turn isn't added again. */
  function check(id: string, scheduled = false, signal?: AbortSignal): Promise<void> {
    const running = active.get(id);
    if (running) return running;
    const run = checks(() => look(id, scheduled, signal ? AbortSignal.any([signal, closing.signal]) : closing.signal)).finally(() => { active.delete(id); });
    active.set(id, run);
    return run;
  }
  const quietly = (id: string) => { void check(id).catch(() => {}); };   // the note holds what went wrong

  async function sync(catchUp = false): Promise<void> {
    const { good } = await all();
    if (!closing.signal.aborted) syncSchedules(d.scheduler, 'watch-', new Map(good.map(({ w }) => [w.id, { when: w.when, run: c => check(w.id, true, c.signal) }])), catchUp);
  }
  async function view({ note, w }: { note: Note; w: Saved }): Promise<Watch> {
    const { text: page, textOf, tell: _, past, ...rest } = w;
    return { ...rest, private: await isPrivate(note), checking: active.has(w.id), ...(page && textOf === w.url ? { seen: page.slice(0, 300) } : {}), past: past.map(({ at, summary }) => ({ at, summary })) };
  }
  const room = async () => { const { good, broken } = await all(); if (good.length + broken.length >= MOST) throw new HttpError(400, `Helios keeps up to ${MOST} watches. Delete one first.`); };

  async function add(input: unknown): Promise<Watch> {
    const bad = (why: string) => new HttpError(400, why);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Invalid watch');
    const { kind, look, url, agent, when, private: hide } = input as Record<string, unknown>;
    if ((kind !== 'page' && kind !== 'question') || Object.keys(input).some(k => !['kind', 'look', 'when', 'private', kind === 'page' ? 'url' : 'agent'].includes(k)) || (hide !== undefined && typeof hide !== 'boolean')) throw bad('Invalid watch');
    if (!goodLook(look)) throw bad('Say what to look for, in up to 1,000 characters.');
    if (!goodWhen(when)) throw bad('A watch runs at most once an hour.');
    const address = pageUrl(url), local = kind === 'question' ? typeof agent === 'string' ? d.runsLocal(agent) : undefined : false;
    if (kind === 'page' && !address) throw bad('Give a page address that starts with https:// and has no name or password in it.');
    if (local === undefined) throw bad('Choose an agent that can run a watch.');
    if (kind === 'question' && hide && !local) throw bad('A private question needs an agent on a local model.');
    await room();
    const id = `watch-${randomUUID()}`, start: Partial<Saved> = {};
    if (kind === 'page') {
      if (await d.ready('internet')) {
        const now = await d.page(address!, closing.signal).catch((e: Error) => { throw bad(e.message); });
        if (!now) throw bad('Helios can’t read any text on that page. It may build itself with JavaScript.');
        Object.assign(start, { text: now, textOf: address, checked: stamp() });
      } else start.waiting = 'internet';
    }
    const saved = await notes(async () => {
      await room();
      return d.vault.write(path(id), { id, type: 'watch', kind, ...(kind === 'page' ? { url: address } : { agent }), when, paused: false, sensitivity: hide || local ? 'local' : 'cloud', source: { kind: 'user', ref: 'watches' }, fails: 0, past: [], ...start }, look.trim() + '\n');
    });
    await sync();
    if (kind === 'question') quietly(id);
    return view({ note: saved, w: parse(saved)! });
  }

  return {
    add, sync,
    list: async () => { const { good, broken } = await all(); return { items: (await Promise.all(good.map(view))).sort((a, b) => a.look.localeCompare(b.look)), broken }; },
    async act(id: string, action: 'pause' | 'resume' | 'check'): Promise<void> {
      const n = ID.test(id) ? await read(id) : null;
      if (!n || !parse(n)) throw new HttpError(404, 'Unknown watch');
      if (action === 'check') quietly(id);
      else if (!await merge(id, { paused: action === 'pause' })) throw new HttpError(404, 'Unknown watch');
    },
    async remove(id: string): Promise<string[] | null> {
      const gone = await notes(async () => { const n = ID.test(id) ? await read(id) : null; return n && moveToTrash(d.vault, n.path, [...oneLine(n.body)].slice(0, 80).join('') || 'Watch'); });
      if (gone) await sync();
      return gone;
    },
    /** Every minute: sends news a failed write held back, and runs what was waiting once its cause clears. */
    async tick(): Promise<void> {
      const asked = new Map<Wait, Promise<boolean>>(), ready = (w: Wait) => { if (!asked.has(w)) asked.set(w, d.ready(w)); return asked.get(w)!; };
      const due: Promise<void>[] = [];
      for (const { w } of (await all()).good) {
        if (w.tell) await tell(w.id);
        if (w.waiting && !w.paused && !active.has(w.id) && await ready(w.waiting)) due.push(check(w.id).catch(() => {}));
      }
      await Promise.all(due);
    },
    name: (id: string) => names.get(id),
    async close(): Promise<void> { closing.abort(); await Promise.allSettled(active.values()); await notes(async () => {}); },
  };
}
export type Watches = ReturnType<typeof createWatches>;
