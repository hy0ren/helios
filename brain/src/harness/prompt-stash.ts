import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

type StashedPrompt = { id: string; text: string; createdAt: string };
const MAX_ENTRIES = 20;
const MAX_BYTES = 4 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isText = (text: unknown): text is string => typeof text === 'string' && text.length <= 200_000 && !!text.trim();

export function promptStashStore(dataDir: string) {
  function path(session: string) {
    if (!session.startsWith('chat-') || !uuid.test(session.slice(5))) throw Error('Invalid project session');
    return join(dataDir, `prompt-stash-${session}.json`);
  }
  async function list(session: string): Promise<StashedPrompt[]> {
    const file = await open(path(session), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw Error('Could not read saved prompts');
    });
    if (!file) return [];
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_BYTES) throw Error('Invalid saved prompts file');
      const value = JSON.parse(await file.readFile('utf8'));
      if (!Array.isArray(value) || value.length > MAX_ENTRIES || !value.every(e => e && typeof e.id === 'string' && uuid.test(e.id)
        && isText(e.text) && typeof e.createdAt === 'string' && Number.isFinite(Date.parse(e.createdAt)))
        || new Set(value.map(e => e.id)).size !== value.length) throw Error('Invalid saved prompts');
      return value.map(({ id, text, createdAt }) => ({ id, text, createdAt }));
    } catch { throw Error('Could not read saved prompts'); }
    finally { await file.close(); }
  }
  async function write(session: string, entries: StashedPrompt[]) {
    const file = path(session), temp = file + '.' + randomUUID() + '.tmp';
    const contents = JSON.stringify(entries);
    if (Buffer.byteLength(contents) > MAX_BYTES) throw Error('Saved prompts are full. Restore one before saving another.');
    try {
      await writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
      await rename(temp, file);
    } catch {
      await unlink(temp).catch(() => {});
      throw Error('Could not save prompts');
    }
  }
  return {
    list,
    async add(session: string, text: unknown) {
      if (!isText(text)) throw Error('Invalid prompt draft');
      const entries = await list(session);
      if (entries.length >= MAX_ENTRIES) throw Error('Saved prompts are full. Restore one before saving another.');
      const entry = { id: randomUUID(), text, createdAt: new Date().toISOString() };
      await write(session, [entry, ...entries]);
      return entry;
    },
    async remove(session: string, id: unknown) {
      if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid saved prompt');
      const entries = await list(session), remaining = entries.filter(e => e.id !== id);
      if (remaining.length !== entries.length) await write(session, remaining);
      return { ok: true };
    },
  };
}
