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
const projectScope = /^project:[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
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
    if (n.fm.scope !== undefined) return 'local';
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
        scope: typeof n.fm.scope === 'string' ? n.fm.scope : 'personal',
        source: source?.kind === 'user' && chatId.test(source.ref) ? source.ref : 'settings',
        mergedSources: Array.isArray(n.fm.mergedSources) ? [...new Set(n.fm.mergedSources.flatMap((s: any) => s?.kind === 'user' && chatId.test(s.ref) ? [s.ref as string] : []))] : [],
        pinned: pinned === true, sensitivity: open === 'local' ? 'local' : 'cloud', claudeCodex: open === 'claude-codex',
        // Confidence measures how recently the owner confirmed it, never factual certainty.
        confidence: Number.isFinite(checked) ? Math.max(0, Math.min(100, Math.round(100 * (1 - (now() - checked) / (180 * 86400000))))) : 0,
        stale: !Number.isFinite(checked) || checked < now() - 180 * 86400000, conflict: false,
        reviewed: Number.isFinite(checked) ? String(reviewed) : '', until, expired: !!until && until < localDay(new Date(now())), off: n.fm.off === true, duplicate: '' };
    }));
    // One that has expired or is turned off is never used, so it can't contradict or repeat one that is.
    const live = items.filter(m => !m.expired && !m.off);
    for (const m of live) {
      m.conflict = live.some(x => x.scope === m.scope && normalize(x.topic) === normalize(m.topic) && normalize(x.text) !== normalize(m.text));
      m.duplicate = m.conflict ? '' : live.find(x => x !== m && x.scope === m.scope && same(x.text, m.text))?.topic ?? '';
    }
    return items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.updated).localeCompare(String(a.updated)));
  }

  const suggestedNotes = async () => (await vault.list(waiting, () => {})).filter(n => n.fm.type === 'memory-suggestion'
    && /^suggestion-[a-f0-9-]{36}$/.test(n.fm.id) && n.path === waiting + '/' + n.fm.id + '.md');
  async function suppress(n: Note) {
    const key = 'suggestion-' + randomUUID();
    await vault.write(`${waiting}/${key}.md`, { id: key, type: 'memory-suggestion', topic: '', dismissed: digest(n.body), sensitivity: 'local', source: n.fm.source }, '');
  }
  async function suggestions(): Promise<Suggestion[]> {
    const notes = (await suggestedNotes()).filter(n => valid(n.fm.topic, 80) && valid(n.body.trim(), 1000)), saved = notes.length ? await list() : [];
    const items = await Promise.all(notes.map(async n => {
      const topic = String(n.fm.topic), text = n.body.trim(), source = String(n.fm.source?.ref);
      return { id: n.fm.id, topic, text, created: n.fm.created, revision: revision(n), source, canShare: await cloudChat(vault, n.fm.chat, source) !== null,
        conflict: saved.some(m => m.scope === 'personal' && normalize(m.topic) === normalize(topic) && normalize(m.text) !== normalize(text)) };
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
    const { action, id, revision: expected, topic, text, cloud, chatId: chat, until, scope, otherId, otherRevision, source: sourceId } = input as Record<string, unknown>;
    const fields = action === 'add' ? ['topic', 'text', 'cloud', 'chatId', 'until', 'scope'] : action === 'forget-source' ? ['source'] : action === 'merge' ? ['id', 'revision', 'otherId', 'otherRevision', 'topic', 'text'] : action === 'edit' || action === 'accept' ? ['id', 'revision', 'topic', 'text', 'cloud', 'until'] : ['id', 'revision'];
    if (Object.keys(input).some(k => k !== 'action' && !fields.includes(k)) || (cloud !== undefined && typeof cloud !== 'boolean') ||
        (chat !== undefined && (typeof chat !== 'string' || !chatId.test(chat) || cloud)) ||
        (scope !== undefined && (typeof scope !== 'string' || !projectScope.test(scope) || cloud))) throw new HttpError(400, 'Invalid memory');
    if (until !== undefined && until !== '' && !(typeof until === 'string' && day.test(until) && Number.isFinite(Date.parse(until)) && until >= localDay(new Date(now())))) throw new HttpError(400, 'Choose today or a later date.');
    const reviewed = new Date(now()).toISOString(), ends = until ? { until } : {};
    if (action === 'forget-source') {
      if (typeof sourceId !== 'string' || !chatId.test(sourceId)) throw new HttpError(400, 'Invalid memory source');
      const related = (n: Note) => n.fm.source?.ref === sourceId || (Array.isArray(n.fm.mergedSources) && n.fm.mergedSources.some((s: any) => s?.ref === sourceId));
      for (const m of await list()) {
        const path = folder + '/' + m.id + '.md', n = await vault.read(path);
        if (related(n)) await mutate({ action: 'forget', id: m.id, revision: m.revision });
      }
      for (const n of await suggestedNotes()) if (related(n) && n.fm.dismissed === undefined)
        await vault.write(n.path, { ...n.fm, topic: '', dismissed: digest(n.body) }, '');
      return list();
    }
    if (action === 'add' || action === 'edit' || action === 'accept') {
      if (!valid(topic, 80) || /[\r\n]/.test(topic) || !valid(text, 1000)) throw new HttpError(400, 'Enter a topic and a memory of up to 1,000 characters.');
      if (action !== 'edit' && (await list()).length >= 128) throw new HttpError(409, 'Review your 128 memories before adding another.');
      if (action === 'add') {
        if (chat && !(await vault.list('Chats', () => {})).some(n => n.fm.id === chat && n.fm.type === 'chat')) throw new HttpError(404, 'Chat unavailable');
        const key = 'memory-' + randomUUID();
        await vault.write(folder + '/' + key + '.md', { id: key, type: 'memory', topic: topic.trim(), reviewed, ...ends, ...(scope ? { scope } : {}),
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
    if (action === 'merge') {
      if (!valid(topic, 80) || /[\r\n]/.test(topic) || !valid(text, 1000) || typeof otherId !== 'string' || !/^memory-[a-f0-9-]{36}$/.test(otherId) || otherId === id || typeof otherRevision !== 'string') throw new HttpError(400, 'Invalid memory');
      const otherPath = folder + '/' + otherId + '.md', other = await vault.read(otherPath).catch(() => null);
      if (!other || other.fm.type !== 'memory' || other.fm.id !== otherId || revision(other) !== otherRevision) throw new HttpError(409, 'Memory changed. Refresh before merging.');
      if ((n.fm.scope ?? 'personal') !== (other.fm.scope ?? 'personal')) throw new HttpError(400, 'Memories must have the same scope.');
      await suppress(n); await suppress(other);
      const fm: typeof n.fm = { ...n.fm, topic: topic.trim(), reviewed, sensitivity: 'local', mergedSources: [n.fm.source, other.fm.source,
        ...(Array.isArray(n.fm.mergedSources) ? n.fm.mergedSources : []), ...(Array.isArray(other.fm.mergedSources) ? other.fm.mergedSources : [])] };
      delete fm.cloudOk;
      await vault.write(path, fm, text.trim() + '\n');
      await vault.remove(otherPath);
      await vault.versions?.erase([otherId]);
    } else if (action === 'forget') {
      await suppress(n);
      await vault.remove(path);
      await vault.versions?.erase([id]);
    }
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
  async function command(text: string, scope?: string, previousOwnerText?: string): Promise<string | null> {
    if (scope !== undefined && !projectScope.test(scope)) throw new HttpError(400, 'Invalid memory scope');
    const save = /^remember\s+([^:\n]+):\s*(.+)$/is.exec(text.trim());
    const correct = /^correct\s+([^:\n]+):\s*(.+)$/is.exec(text.trim());
    const forget = /^forget\s+(.+?)\s*[?.!]*$/is.exec(text.trim());
    const ask = /^what do you remember about\s+(.+?)\s*[?.!]*$/is.exec(text.trim());
    if (/^remember\s+(?:this|that)[?.!]*$/i.test(text.trim())) {
      if (!valid(previousOwnerText, 1000) || /^(?:remember|correct|forget)\b/i.test(previousOwnerText.trim()))
        return 'There is no previous owner message to remember in this scope.';
      return serial(async () => {
        await mutate({ action: 'add', topic: plain(previousOwnerText).slice(0, 80), text: previousOwnerText.trim(), ...(scope ? { scope } : {}) });
        return 'Memory saved locally. Review it in Memory.';
      });
    }
    if (/^(?:correct|forget)\s+(?:this|that)[?.!]*$/i.test(text.trim()))
      return 'Please name the memory topic and, to remember or correct it, include the text after a colon.';
    if (!save && !correct && !forget && !ask) return null;
    return serial(async () => {
      const own = (await list()).filter(m => m.scope === (scope ?? 'personal'));
      if (ask) {
        const terms = words(ask[1]);
        const matches = own.filter(m => !m.off && !m.expired && [...words(m.topic + ' ' + m.text)].some(w => terms.has(w))).slice(0, 6);
        return matches.length ? matches.map(m => `${m.topic}: ${m.text}${m.conflict ? ' (conflicts with another memory)' : ''}`).join('\n') : 'I have no matching memories in this scope.';
      }
      if (save) {
        await mutate({ action: 'add', topic: save[1].trim(), text: save[2].trim(), ...(scope ? { scope } : {}) });
        return 'Memory saved locally. Review it in Memory.';
      }
      const match = correct ?? forget!;
      const found = own.filter(m => normalize(m.topic) === normalize(match[1]));
      if (found.length !== 1) return found.length ? 'More than one memory has that topic. Resolve it in Memory.' : 'No memory has that topic in this scope.';
      const m = found[0];
      if (correct) {
        await mutate({ action: 'edit', id: m.id, revision: m.revision, topic: m.topic, text: correct[2].trim() });
        return 'Memory updated.';
      }
      await mutate({ action: 'forget', id: m.id, revision: m.revision });
      return 'Memory forgotten. Source messages and backups may still contain it.';
    });
  }
  return {
    list,
    command,
    suggestions,
    suggest: (chat: { id: string; path: string }, items: unknown) => serial(() => suggest(chat, items)),
    update: (input: unknown) => serial(() => mutate(input)),
    // `claudeOrCodex`: every model this turn reaches is one of those two, so memories ticked for them may go too.
    async recall(query: string, local: boolean, claudeOrCodex = false, scope?: string) {
      const terms = words(query);
      const eligible = (await list()).filter(m => (m.scope === 'personal' || (projectScope.test(m.scope) && m.scope === scope)) && !m.stale && !m.conflict && !m.expired && !m.off &&
        (local || (m.sensitivity === 'cloud' && (!m.claudeCodex || claudeOrCodex))));
      const ranked = eligible.filter(m => m.scope !== 'personal' || !eligible.some(x => x.scope === scope && normalize(x.topic) === normalize(m.topic)))
        .map(m => ({ m, hits: [...words(m.topic)].filter(w => terms.has(w)).length }))
        .filter(({m,hits}) => m.pinned || hits > 0)
        .sort((a,b) => Number(b.m.pinned) - Number(a.m.pinned) || b.hits - a.hits || b.m.confidence - a.m.confidence);
      const selected: typeof ranked = [];
      for (const item of ranked) {
        if (!selected.some(({m}) => normalize(m.topic) === normalize(item.m.topic) || same(m.text,item.m.text))) selected.push(item);
        if (selected.length === 6) break;
      }
      return selected.map(({m}) => m);
    },
  };
}
export type Memory = ReturnType<typeof createMemory>;
