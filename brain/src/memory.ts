import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from './auth.ts';
import { localDay } from './dates.ts';
import { createQueue } from './queue.ts';
import type { Note, Vault } from './vault.ts';

const folder = 'System/Memory', waiting = folder + '/Suggested';
const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const chatId = /^chat-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const valid = (s: unknown, max: number): s is string => typeof s === 'string' && !!s.trim() && s.length <= max && !s.includes('\0');
const words = (s: string) => new Set(normalize(s).match(/[\p{L}\p{N}]{2,}/gu) ?? []);
const digest = (s: string) => createHash('sha256').update(normalize(s)).digest('hex');
/* One line, with nothing Daniel can't see: hidden characters could carry orders to a model. */
const plain = (s: unknown) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '';
const hidden = /[\p{Cc}\p{Cf}]/u;
const day = /^\d{4}-\d\d-\d\d$/;
/* The same thing saved twice: the same words, or nearly all of them in memories long enough to compare. */
function same(a: string, b: string) {
  if (normalize(a) === normalize(b)) return true;
  const x = words(a), y = words(b), both = [...x].filter(w => y.has(w)).length;
  return Math.min(x.size, y.size) >= 5 && both / (x.size + y.size - both) >= 0.8;
}
const revision = (n: Note) => createHash('sha256').update(JSON.stringify(n)).digest('hex');

/** The chat as just read, only if it is certainly cloud. Null for anything private, missing, moved or unreadable: `sensitivityFor` alone
 *  answers with the folder's level for a file that is gone. */
export async function cloudChat(vault: Vault, path: unknown, id: string): Promise<Note | null> {
  if (typeof path !== 'string' || !/^Chats\/[^/\\]+\.md$/.test(path)) return null;
  try {
    const n = await vault.read(path);
    return n.fm.type === 'chat' && n.fm.id === id && n.fm.sensitivity === 'cloud' && await vault.sensitivityFor(path) === 'cloud' ? n : null;
  } catch { return null; }
}
export interface Suggestion { id: string; topic: string; text: string; created: string; revision: string; source: string; canShare: boolean; conflict: boolean }

export function createMemory(vault: Vault, now = Date.now) {
  // Who may see it besides local models. A memory from a chat (accepted with "Use with Claude and Codex") is private on disk, and
  // open to those two only while its chat is still cloud: checked on every read.
  async function audience(n: Note): Promise<'local' | 'cloud' | 'claude-codex'> {
    const { source, sensitivity, cloudOk, chat } = n.fm;
    if (source?.kind !== 'user') return 'local';
    if (source.ref === 'settings') return sensitivity === 'cloud' && await vault.sensitivityFor(n.path) === 'cloud' ? 'cloud' : 'local';
    return cloudOk === true && await vault.sensitivityFor(folder + '/.level.md') === 'cloud' && await cloudChat(vault, chat, source.ref) ? 'claude-codex' : 'local';
  }
  async function list() {
    const notes = (await vault.list(folder, () => {})).filter(n => n.fm.type === 'memory' && /^memory-[a-f0-9-]{36}$/.test(n.fm.id)
      && n.path === folder + '/' + n.fm.id + '.md' && valid(n.fm.topic, 80) && valid(n.body.trim(), 1000));
    const items = await Promise.all(notes.map(async n => {
      const { id, created, updated, reviewed, pinned, source } = n.fm;
      const open = await audience(n);
      const checked = typeof reviewed === 'string' ? Date.parse(reviewed) : NaN, until = typeof n.fm.until === 'string' && day.test(n.fm.until) ? n.fm.until : '';
      return { id, topic: String(n.fm.topic), text: n.body.trim(), created, updated, revision: revision(n),
        source: source?.kind === 'user' && chatId.test(source.ref) ? source.ref : 'settings',
        pinned: pinned === true, sensitivity: open === 'local' ? 'local' : 'cloud', claudeCodex: open === 'claude-codex',
        stale: !Number.isFinite(checked) || checked < now() - 180 * 86400000, conflict: false,
        reviewed: Number.isFinite(checked) ? String(reviewed) : '', until, expired: !!until && until < localDay(new Date(now())), off: n.fm.off === true, duplicate: '' };
    }));
    // One that has expired or is turned off is never used, so it can't contradict or repeat one that is.
    const live = items.filter(m => !m.expired && !m.off);
    for (const m of live) {
      m.conflict = live.some(x => normalize(x.topic) === normalize(m.topic) && normalize(x.text) !== normalize(m.text));
      m.duplicate = m.conflict ? '' : live.find(x => x !== m && same(x.text, m.text))?.topic ?? '';
    }
    return items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.updated).localeCompare(String(a.updated)));
  }

  const suggestedNotes = async () => (await vault.list(waiting, () => {})).filter(n => n.fm.type === 'memory-suggestion'
    && /^suggestion-[a-f0-9-]{36}$/.test(n.fm.id) && n.path === waiting + '/' + n.fm.id + '.md');
  async function suggestions(): Promise<Suggestion[]> {
    const notes = (await suggestedNotes()).filter(n => valid(n.fm.topic, 80) && valid(n.body.trim(), 1000)), saved = notes.length ? await list() : [];
    const items = await Promise.all(notes.map(async n => {
      const topic = String(n.fm.topic), text = n.body.trim(), source = String(n.fm.source?.ref);
      return { id: n.fm.id, topic, text, created: n.fm.created, revision: revision(n), source, canShare: await cloudChat(vault, n.fm.chat, source) !== null,
        conflict: saved.some(m => normalize(m.topic) === normalize(topic) && normalize(m.text) !== normalize(text)) };
    }));
    return items.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  }
  /** `items` is a model's raw answer: anything malformed, hidden or already known (dismissed included) is dropped. */
  async function suggest(chat: { id: string; path: string }, items: unknown): Promise<number> {
    if (!Array.isArray(items) || !chatId.test(chat.id)) return 0;
    const known = new Set([...(await list()).map(m => digest(m.text)), ...(await suggestedNotes()).map(n => typeof n.fm.dismissed === 'string' ? n.fm.dismissed : digest(n.body))]);
    let added = 0;
    for (const item of items) {
      if (added === 5) break;
      const topic = plain(item?.topic), text = plain(item?.text);
      if (!valid(topic, 80) || !valid(text, 1000) || hidden.test(topic + text) || known.has(digest(text))) continue;
      const key = 'suggestion-' + randomUUID();
      await vault.write(`${waiting}/${key}.md`, { id: key, type: 'memory-suggestion', topic, sensitivity: 'local', source: { kind: 'user', ref: chat.id }, chat: chat.path }, text + '\n');
      known.add(digest(text)); added++;
    }
    return added;
  }

  async function mutate(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid memory');
    const { action, id, revision: expected, topic, text, cloud, chatId: chat, until } = input as Record<string, unknown>;
    const fields = action === 'add' ? ['topic', 'text', 'cloud', 'chatId', 'until'] : action === 'edit' || action === 'accept' ? ['id', 'revision', 'topic', 'text', 'cloud', 'until'] : ['id', 'revision'];
    if (Object.keys(input).some(k => k !== 'action' && !fields.includes(k)) || (cloud !== undefined && typeof cloud !== 'boolean') ||
        (chat !== undefined && (typeof chat !== 'string' || !chatId.test(chat) || cloud))) throw new HttpError(400, 'Invalid memory');
    if (until !== undefined && until !== '' && !(typeof until === 'string' && day.test(until) && Number.isFinite(Date.parse(until)) && until >= localDay(new Date(now())))) throw new HttpError(400, 'Choose today or a later date.');
    const reviewed = new Date(now()).toISOString(), ends = until ? { until } : {};
    if (action === 'add' || action === 'edit' || action === 'accept') {
      if (!valid(topic, 80) || /[\r\n]/.test(topic) || !valid(text, 1000)) throw new HttpError(400, 'Enter a topic and a memory of up to 1,000 characters.');
      if (action !== 'edit' && (await list()).length >= 128) throw new HttpError(409, 'Review your 128 memories before adding another.');
      if (action === 'add') {
        if (chat && !(await vault.list('Chats', () => {})).some(n => n.fm.id === chat && n.fm.type === 'chat')) throw new HttpError(404, 'Chat unavailable');
        const key = 'memory-' + randomUUID();
        await vault.write(folder + '/' + key + '.md', { id: key, type: 'memory', topic: topic.trim(), reviewed, ...ends,
          sensitivity: cloud ? 'cloud' : 'local', source: { kind: 'user', ref: typeof chat === 'string' ? chat : 'settings' } }, text.trim() + '\n');
        return list();
      }
    }
    if (action === 'accept' || action === 'dismiss') {
      if (typeof id !== 'string' || !/^suggestion-[a-f0-9-]{36}$/.test(id) || typeof expected !== 'string') throw new HttpError(400, 'Invalid memory');
      const n = (await suggestedNotes()).find(n => n.fm.id === id && n.fm.dismissed === undefined);
      if (!n || revision(n) !== expected) throw new HttpError(409, 'Suggestion changed. Refresh before reviewing.');
      const { source, chat: from } = n.fm;
      if (action === 'dismiss') {   // only a fingerprint stays, so it isn't suggested again
        await vault.write(n.path, { ...n.fm, topic: '', dismissed: digest(n.body) }, '');
        return list();
      }
      if (cloud && (await vault.sensitivityFor(folder + '/.level.md') !== 'cloud' || !await cloudChat(vault, from, source.ref))) throw new HttpError(400, 'This memory stays local.');
      const key = 'memory-' + randomUUID();
      await vault.write(folder + '/' + key + '.md', { id: key, type: 'memory', topic: String(topic).trim(), reviewed, ...ends, sensitivity: 'local', source, chat: from, ...(cloud ? { cloudOk: true } : {}) }, String(text).trim() + '\n');
      await vault.remove(n.path);
      return list();
    }
    if (typeof id !== 'string' || !/^memory-[a-f0-9-]{36}$/.test(id) || typeof expected !== 'string') throw new HttpError(400, 'Invalid memory');
    const path = folder + '/' + id + '.md';
    const n = await vault.read(path).catch(() => null);
    if (!n || n.fm.type !== 'memory' || n.fm.id !== id || revision(n) !== expected) throw new HttpError(409, 'Memory changed. Refresh before editing.');
    if (action === 'forget') await vault.remove(path);
    else if (action === 'pin') await vault.write(path, { ...n.fm, pinned: n.fm.pinned !== true }, n.body);
    else if (action === 'use') await vault.write(path, { ...n.fm, off: n.fm.off !== true }, n.body);
    else if (action === 'confirm') await vault.write(path, { ...n.fm, reviewed }, n.body);   // still right: the date starts again, the words stay
    else if (action === 'edit' && valid(topic, 80) && valid(text, 1000)) {
      if (cloud && await audience(n) === 'local') throw new HttpError(400, 'This memory stays local.');
      if (cloud === false) delete n.fm.cloudOk;
      if (until !== undefined) delete n.fm.until;
      await vault.write(path, { ...n.fm, ...ends, topic: topic.trim(), reviewed, sensitivity: cloud === false ? 'local' : n.fm.sensitivity }, text.trim() + '\n');
    } else throw new HttpError(400, 'Invalid memory action');
    return list();
  }
  const serial = createQueue();
  return {
    list,
    suggestions,
    suggest: (chat: { id: string; path: string }, items: unknown) => serial(() => suggest(chat, items)),
    update: (input: unknown) => serial(() => mutate(input)),
    // `claudeOrCodex`: every model this turn reaches is one of those two, so memories ticked for them may go too.
    async recall(query: string, local: boolean, claudeOrCodex = false) {
      const terms = words(query);
      const selected = new Set<string>();
      return (await list()).filter(m => {
        if (m.stale || m.conflict || m.expired || m.off || (!local && (m.sensitivity !== 'cloud' || (m.claudeCodex && !claudeOrCodex)))) return false;
        const key = normalize(m.topic);
        if (selected.has(key) || (!m.pinned && ![...words(key)].some(word => terms.has(word)))) return false;
        selected.add(key);
        return true;
      }).slice(0, 6);
    },
  };
}
export type Memory = ReturnType<typeof createMemory>;
