import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { GitCheckpoint } from './git-review.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maxCount = 20, maxBytes = 16 * 1024 * 1024, recentAutomatic = 5;
type Entry = GitCheckpoint & { id: string; turnId: string; label: string; createdAt: string; automatic?: true };
const summary = ({ id, turnId, label, createdAt, commit, automatic }: Entry) => ({ id, turnId, label, createdAt, commit, ...(automatic ? { automatic } : {}) });
const patch = (s: unknown) => typeof s === 'string' && s.length <= 1_333_336 && s.length % 4 === 0 && /^[a-z0-9+/]*={0,2}$/i.test(s);
export const checkpointLabel = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 100 && !/[\r\n\0]/.test(s);

function valid(e: any): e is Entry {
  return !!e && typeof e.id === 'string' && uuid.test(e.id) && typeof e.turnId === 'string' && uuid.test(e.turnId)
    && checkpointLabel(e.label) && typeof e.createdAt === 'string' && Number.isFinite(Date.parse(e.createdAt))
    && typeof e.common === 'string' && isAbsolute(e.common) && e.common.length <= 4096 && !e.common.includes('\0')
    && typeof e.repository === 'string' && /^\d+:\d+$/.test(e.repository)
    && typeof e.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(e.commit)
    && (e.automatic === undefined || e.automatic === true)
    && patch(e.staged) && patch(e.working) && (e.newFiles === undefined || patch(e.newFiles));
}

export function checkpointStore(dataDir: string) {
  function path(session: string) {
    if (!session.startsWith('chat-') || !uuid.test(session.slice(5))) throw Error('Invalid project session');
    return join(dataDir, `checkpoints-${session}.json`);
  }
  async function read(session: string): Promise<Entry[]> {
    const file = await open(path(session), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw Error('Could not open saved checkpoints');
    });
    if (!file) return [];
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > maxBytes) throw Error('Invalid checkpoint file');
      const entries = JSON.parse(await file.readFile('utf8'));
      if (!Array.isArray(entries) || entries.length > maxCount || !entries.every(valid)
        || new Set(entries.map(e => e.id)).size !== entries.length) throw Error('Invalid checkpoints');
      return entries;
    } catch { throw Error('Could not read saved checkpoints'); }
    finally { await file.close(); }
  }
  async function write(session: string, entries: Entry[]) {
    const file = path(session), temp = file + '.' + randomUUID() + '.tmp';
    const contents = JSON.stringify(entries);
    if (entries.length > maxCount || Buffer.byteLength(contents) > maxBytes) throw Error('Checkpoint storage is full. Delete an older checkpoint to continue.');
    try {
      await writeFile(temp, contents, { flag:'wx', mode:0o600 });
      await rename(temp, file);
    } catch {
      await unlink(temp).catch(() => {});
      throw Error('Could not save checkpoints');
    }
  }
  return {
    async list(session: string) { return (await read(session)).map(summary); },
    async get(session: string, id: string) {
      if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid checkpoint');
      const entry = (await read(session)).find(e => e.id === id);
      if (!entry) throw Error('Checkpoint not found');
      return entry;
    },
    async add(session: string, id: string, turnId: string, label: string, snapshot: GitCheckpoint, automatic?: true) {
      const entry = { ...snapshot, id, turnId, label:label.trim(), createdAt:new Date().toISOString(), ...(automatic ? { automatic } : {}) };
      if (!valid(entry)) throw Error('Invalid saved checkpoint');
      const entries = await read(session), expired: Entry[] = [];
      if (automatic) {
        const older = entries.filter(e => e.automatic).reverse();
        let bytes = Buffer.byteLength(JSON.stringify([entry, ...entries]));
        while (older.length && (older.length >= recentAutomatic || entries.length >= maxCount || bytes > maxBytes)) {
          const oldest = older.shift()!;
          entries.splice(entries.indexOf(oldest), 1);
          bytes -= Buffer.byteLength(JSON.stringify(oldest)) + 1;
          expired.push(oldest);
        }
      }
      await write(session, [entry, ...entries]);
      return { saved: summary(entry), expired };
    },
    async remove(session: string, id: string) {
      if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid checkpoint');
      const entries = await read(session), remaining = entries.filter(e => e.id !== id);
      if (remaining.length !== entries.length) await write(session, remaining);
      return { ok:true };
    },
  };
}
