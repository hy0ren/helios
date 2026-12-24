import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from './auth.ts';
import type { Note, Vault } from './vault.ts';

const folder = 'System/Memory';
const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const chatId = /^chat-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const valid = (s: unknown, max: number): s is string => typeof s === 'string' && !!s.trim() && s.length <= max && !s.includes('\0');
const words = (s: string) => new Set(normalize(s).match(/[\p{L}\p{N}]{2,}/gu) ?? []);
const revision = (n: Note) => createHash('sha256').update(JSON.stringify(n)).digest('hex');

export function createMemory(vault: Vault, now = Date.now) {
  async function list() {
    const notes = (await vault.list(folder, () => {})).filter(n => n.fm.type === 'memory' && /^memory-[a-f0-9-]{36}$/.test(n.fm.id)
      && n.path === folder + '/' + n.fm.id + '.md' && valid(n.fm.topic, 80) && valid(n.body.trim(), 1000));
    const items = await Promise.all(notes.map(async n => {
      const { id, created, updated, reviewed, pinned, source } = n.fm;
      const shared = source?.kind === 'user' && source.ref === 'settings' && n.fm.sensitivity === 'cloud' &&
        await vault.sensitivityFor(n.path) === 'cloud';
      const checked = typeof reviewed === 'string' ? Date.parse(reviewed) : NaN;
      return { id, topic: String(n.fm.topic), text: n.body.trim(), created, updated, revision: revision(n),
        source: source?.kind === 'user' && chatId.test(source.ref) ? source.ref : 'settings',
        pinned: pinned === true, sensitivity: shared ? 'cloud' : 'local',
        stale: !Number.isFinite(checked) || checked < now() - 180 * 86400000, conflict: false };
    }));
    for (const m of items) m.conflict = items.some(x => normalize(x.topic) === normalize(m.topic) && normalize(x.text) !== normalize(m.text));
    return items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.updated).localeCompare(String(a.updated)));
  }

  async function mutate(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid memory');
    const { action, id, revision: expected, topic, text, cloud, chatId: chat } = input as Record<string, unknown>;
    const fields = action === 'add' ? ['topic', 'text', 'cloud', 'chatId'] : action === 'edit' ? ['id', 'revision', 'topic', 'text', 'cloud'] : ['id', 'revision'];
    if (Object.keys(input).some(k => k !== 'action' && !fields.includes(k)) || (cloud !== undefined && typeof cloud !== 'boolean') ||
        (chat !== undefined && (typeof chat !== 'string' || !chatId.test(chat) || cloud))) throw new HttpError(400, 'Invalid memory');
    const reviewed = new Date(now()).toISOString();
    if (action === 'add' || action === 'edit') {
      if (!valid(topic, 80) || /[\r\n]/.test(topic) || !valid(text, 1000)) throw new HttpError(400, 'Enter a topic and a memory of up to 1,000 characters.');
      if (action === 'add') {
        if ((await list()).length >= 128) throw new HttpError(409, 'Review your 128 memories before adding another.');
        if (chat && !(await vault.list('Chats', () => {})).some(n => n.fm.id === chat && n.fm.type === 'chat')) throw new HttpError(404, 'Chat unavailable');
        const key = 'memory-' + randomUUID();
        await vault.write(folder + '/' + key + '.md', { id: key, type: 'memory', topic: topic.trim(), reviewed,
          sensitivity: cloud ? 'cloud' : 'local', source: { kind: 'user', ref: typeof chat === 'string' ? chat : 'settings' } }, text.trim() + '\n');
        return list();
      }
    }
    if (typeof id !== 'string' || !/^memory-[a-f0-9-]{36}$/.test(id) || typeof expected !== 'string') throw new HttpError(400, 'Invalid memory');
    const path = folder + '/' + id + '.md';
    const n = await vault.read(path).catch(() => null);
    if (!n || n.fm.type !== 'memory' || n.fm.id !== id || revision(n) !== expected) throw new HttpError(409, 'Memory changed. Refresh before editing.');
    if (action === 'forget') await vault.remove(path);
    else if (action === 'pin') await vault.write(path, { ...n.fm, pinned: n.fm.pinned !== true }, n.body);
    else if (action === 'edit' && valid(topic, 80) && valid(text, 1000)) {
      if (cloud && (n.fm.source.ref !== 'settings' || await vault.sensitivityFor(path) !== 'cloud')) throw new HttpError(400, 'This memory stays local.');
      await vault.write(path, { ...n.fm, topic: topic.trim(), reviewed, sensitivity: cloud === false ? 'local' : n.fm.sensitivity }, text.trim() + '\n');
    } else throw new HttpError(400, 'Invalid memory action');
    return list();
  }
  let saving: Promise<unknown> = Promise.resolve();
  return {
    list,
    update(input: unknown) {
      const next = saving.then(() => mutate(input));
      saving = next.catch(() => {});
      return next;
    },
    async recall(query: string, local: boolean) {
      const terms = words(query);
      const selected = new Set<string>();
      return (await list()).filter(m => {
        if (m.stale || m.conflict || (!local && m.sensitivity !== 'cloud')) return false;
        const key = normalize(m.topic);
        if (selected.has(key) || (!m.pinned && ![...words(key)].some(word => terms.has(word)))) return false;
        selected.add(key);
        return true;
      }).slice(0, 6);
    },
  };
}
export type Memory = ReturnType<typeof createMemory>;
