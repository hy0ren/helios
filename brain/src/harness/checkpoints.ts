import { isAbsolute, join } from 'node:path';
import type { GitCheckpoint } from './git-review.ts';
import { readPrivateJson, writePrivateJson } from './private-json.ts';
import { projectChatId } from './project-references.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maxCount = 20, maxBytes = 16 * 1024 * 1024, recentAutomatic = 5;
export type ProjectCheckpoint = GitCheckpoint & { companions?: { path: string; snapshot: GitCheckpoint }[] };
type Entry = ProjectCheckpoint & { id: string; turnId: string; label: string; createdAt: string; automatic?: true; before?: string };
const summary = ({ id, turnId, label, createdAt, commit, automatic, before, companions }: Entry) =>
  ({ id, turnId, label, createdAt, commit, ...(automatic ? { automatic } : {}), ...(before ? { before } : {}), ...(companions ? { repositories: companions.length + 1 } : {}) });
const patch = (s: unknown) => typeof s === 'string' && s.length <= 1_333_336 && s.length % 4 === 0 && /^[a-z0-9+/]*={0,2}$/i.test(s);
export const checkpointLabel = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && s.length <= 100 && !/[\r\n\0]/.test(s);

function validSnapshot(e: any): boolean {
  return !!e && typeof e.common === 'string' && isAbsolute(e.common) && e.common.length <= 4096 && !e.common.includes('\0')
    && typeof e.repository === 'string' && /^\d+:\d+$/.test(e.repository)
    && typeof e.commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(e.commit)
    && patch(e.staged) && patch(e.working) && (e.newFiles === undefined || patch(e.newFiles));
}

function valid(e: any): e is Entry {
  return !!e && typeof e.id === 'string' && uuid.test(e.id) && typeof e.turnId === 'string' && uuid.test(e.turnId)
    && checkpointLabel(e.label) && typeof e.createdAt === 'string' && Number.isFinite(Date.parse(e.createdAt))
    && validSnapshot(e)
    && (e.automatic === undefined || e.automatic === true)
    && (e.before === undefined || e.automatic === true && typeof e.before === 'string' && isAbsolute(e.before) && e.before.length <= 4096 && !e.before.includes('\0'))
    && (e.companions === undefined || Array.isArray(e.companions) && e.companions.length <= 32
      && e.companions.every((c: any) => c && typeof c.path === 'string' && isAbsolute(c.path) && c.path.length <= 4096
        && !/[\r\n\0]/.test(c.path) && validSnapshot(c.snapshot))
      && new Set(e.companions.map((c: any) => c.path)).size === e.companions.length
      && new Set([e.common, ...e.companions.map((c: any) => c.snapshot.common)]).size === e.companions.length + 1
      && new Set([e.repository, ...e.companions.map((c: any) => c.snapshot.repository)]).size === e.companions.length + 1);
}

export function checkpointStore(dataDir: string) {
  function path(session: string) {
    if (!projectChatId.test(session)) throw Error('Invalid project session');
    return join(dataDir, `checkpoints-${session}.json`);
  }
  async function read(session: string): Promise<Entry[]> {
    return await readPrivateJson(path(session), maxBytes, 'Could not read saved checkpoints', entries => {
      if (!Array.isArray(entries) || entries.length > maxCount || !entries.every(valid)
        || new Set(entries.map(e => e.id)).size !== entries.length) throw Error('Invalid checkpoints');
      return entries;
    }) ?? [];
  }
  async function write(session: string, entries: Entry[]) {
    const file = path(session);
    const contents = JSON.stringify(entries);
    if (entries.length > maxCount || Buffer.byteLength(contents) > maxBytes) throw Error('Checkpoint storage is full. Delete an older checkpoint to continue.');
    await writePrivateJson(file, contents, 'Could not save checkpoints');
  }
  return {
    async list(session: string) { return (await read(session)).map(summary); },
    async get(session: string, id: string) {
      if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid checkpoint');
      const entry = (await read(session)).find(e => e.id === id);
      if (!entry) throw Error('Checkpoint not found');
      return entry;
    },
    async add(session: string, id: string, turnId: string, label: string, snapshot: ProjectCheckpoint, automatic?: true, before?: string) {
      const entry = { ...snapshot, id, turnId, label:label.trim(), createdAt:new Date().toISOString(), ...(automatic ? { automatic } : {}), ...(before ? { before } : {}) };
      if (!valid(entry)) throw Error('Invalid saved checkpoint');
      const entries = await read(session), expired: Entry[] = [];
      if (automatic) {
        const older = entries.filter(e => e.automatic).reverse();
        const samePhase = older.filter(e => Boolean(e.before) === Boolean(before));
        let bytes = Buffer.byteLength(JSON.stringify([entry, ...entries]));
        while (older.length && (samePhase.length >= recentAutomatic || entries.length >= maxCount || bytes > maxBytes)) {
          const oldest = samePhase.length >= recentAutomatic ? samePhase[0] : older[0];
          older.splice(older.indexOf(oldest),1);
          if (samePhase.includes(oldest)) samePhase.splice(samePhase.indexOf(oldest),1);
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
