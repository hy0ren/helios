import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HttpError } from './auth.ts';
import { findNote } from './spaces.ts';
import type { Note, Sensitivity, Vault } from './vault.ts';

// Earlier text of what Daniel writes himself: page notes, meeting notes, memories and custom instructions. Each save that changes the
// words keeps the ones it replaces for 30 days. Copies live in brain data, not the vault: no backup, search, index, model or agent
// tool reads them. Forgetting a memory or deleting a note for good erases its copies too.
export const KEEP_DAYS = 30, KEEP_MAX = 50;
const DAY = 86_400_000, STRICT: Sensitivity[] = ['local', 'summary', 'cloud'];
const FIELDS: Record<string, string[]> = { 'page-note': [], meeting: ['agenda'], memory: ['topic'], settings: [] };
const ID = /^(?:(?:note|meeting|memory)-[0-9a-f-]{36}|instructions)$/;
interface Copy { at: string; level: Sensitivity; cloudOk: boolean; fields: Record<string, string>; text: string }
const missing = (e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; return null; };
type Words = Pick<Note, 'body'> & { fm: { [key: string]: unknown } };
const words = (n: Words) => ({ fields: Object.fromEntries(FIELDS[String(n.fm.type)].map(k => [k, typeof n.fm[k] === 'string' ? n.fm[k] as string : ''])), text: n.body.trim() });
const same = (a: Pick<Copy, 'fields' | 'text'>, b: Pick<Copy, 'fields' | 'text'>) => JSON.stringify([a.fields, a.text]) === JSON.stringify([b.fields, b.text]);

export function createVersions(vault: Vault, dataDir: string, now = Date.now) {
  const root = join(dataDir, 'versions'), dir = (id: string) => join(root, id);
  const mine = (fm: { [key: string]: unknown }) => typeof fm.id === 'string' && ID.test(fm.id) && Object.hasOwn(FIELDS, String(fm.type));
  const checked = (id: string) => { if (!ID.test(id)) throw new HttpError(404, 'No history for this'); return id; };
  const fresh = (ms: number) => now() - ms < KEEP_DAYS * DAY;
  const read = async (id: string, ms: number): Promise<Copy | null> => {
    const raw = await readFile(join(dir(id), ms + '.json'), 'utf8').catch(missing);
    try { return raw ? JSON.parse(raw) : null; } catch { return null; }
  };
  /** When each copy was made, newest first. */
  const times = async (id: string) => ((await readdir(dir(id)).catch(missing)) ?? []).flatMap(f => /^\d{13}\.json$/.test(f) ? [Number(f.slice(0, 13))] : []).sort((a, b) => b - a);
  async function trim(id: string) {
    const all = await times(id), old = all.filter((ms, i) => i >= KEEP_MAX || !fresh(ms));
    await Promise.all(old.map(ms => unlink(join(dir(id), ms + '.json')).catch(missing)));
    if (all.length === old.length) await rm(dir(id), { recursive: true, force: true });
  }

  /** Keeps a note's words before `next` replaces them. Unchanged or empty words make no copy. */
  async function keep(prev: Note, next?: Words): Promise<void> {
    if (!mine(prev.fm)) return;
    const id = String(prev.fm.id), was = words(prev);
    if (next && mine(next.fm) && same(was, words(next)) || ![was.text, ...Object.values(was.fields)].some(Boolean)) return;
    const [last] = await times(id), newest = last && await read(id, last);
    if (newest && same(newest, was)) return;
    await mkdir(dir(id), { recursive: true, mode: 0o700 });
    await chmod(root, 0o700);
    const ms = Math.max(now(), (last ?? 0) + 1), path = join(dir(id), ms + '.json'), tmp = `${path}.${randomUUID()}.tmp`;
    const copy: Copy = { at: new Date(ms).toISOString(), level: prev.fm.sensitivity, cloudOk: prev.fm.cloudOk === true, ...was };
    try { await writeFile(tmp, JSON.stringify(copy), { flag: 'wx', mode: 0o600 }); await rename(tmp, path); }
    catch (e) { await rm(tmp, { force: true }); throw e; }
    await trim(id);
  }

  async function current(id: string): Promise<Note> {
    const path = id === 'instructions' ? 'System/Instructions.md' : id.startsWith('meeting-') ? `System/Meetings/${id}.md` : id.startsWith('memory-') ? `System/Memory/${id}.md` : '';
    const n = path ? await vault.read(path).catch(missing) : await findNote(vault, id);
    if (!n || n.fm.id !== id || !mine(n.fm)) throw new HttpError(404, 'This was moved or deleted. Look in the trash first.');
    return n;
  }
  async function list(id: string) {
    checked(id);
    const copies = await Promise.all((await times(id)).filter(fresh).map(ms => read(id, ms)));
    return { days: KEEP_DAYS, versions: copies.filter(c => c !== null).map(({ at, fields, text }) => ({ at, fields, text: text.slice(0, 200), length: text.length })) };
  }
  async function get(id: string, at: string) {
    const ms = Date.parse(at), copy = Number.isFinite(ms) && fresh(ms) ? await read(checked(id), ms) : null;
    if (!copy) throw new HttpError(404, 'That version is no longer kept.');
    return copy;
  }
  /** Puts a version's words back. The words it replaces are kept first, and if that fails nothing changes. */
  async function restore(id: string, at: string): Promise<string> {
    const copy = await get(id, at), n = await current(id);
    await keep(n);
    // Words written as private stay private, even if the note was opened up after they were taken out.
    const level = STRICT[Math.min(STRICT.indexOf(copy.level), STRICT.indexOf(n.fm.sensitivity))] ?? 'local';
    const { cloudOk, ...fm } = n.fm as Note['fm'] & { cloudOk?: boolean };
    await vault.write(n.path, { ...fm, ...copy.fields, sensitivity: level, ...(cloudOk && copy.cloudOk ? { cloudOk } : {}) }, copy.text + (copy.text && n.fm.type !== 'page-note' ? '\n' : ''));
    return n.path;
  }
  const erase = async (ids: string[]) => { for (const id of ids) if (ID.test(id)) await rm(dir(id), { recursive: true, force: true }); };
  const sweep = async () => { for (const id of (await readdir(root).catch(missing)) ?? []) if (ID.test(id)) await trim(id); };
  return { keep, list, get, restore, erase, sweep };
}
export type Versions = ReturnType<typeof createVersions>;
