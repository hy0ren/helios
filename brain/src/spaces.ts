import { lstat, mkdir, readdir, rename } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';

import type { Note, Vault } from './vault.ts';
import { safeFolder as safe, slug } from './projects.ts';
import { moveToTrash, notesUnder, restoreFromTrash } from './trash.ts';

// Sections and pillars Daniel adds in the app. System/Spaces.md lists them; each is a folder under Spaces/, each page a
// folder inside it, each note a markdown file there. Built-in pages keep their notes under Spaces/<section>/<page>/.
export interface Page { id: string; label: string; icon: string }
export interface Space { id: string; kind: 'section' | 'pillar'; label: string; icon: string; pages: Page[] }
type Fail = { error: string; status: number; now?: object };
type Done<T> = { result: T; paths: string[] };
const FILE = 'System/Spaces.md', ROOT = 'Spaces';
const named = (v: unknown, max = 80) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !!safe(v) && !!slug(v);
const icon = (v: unknown) => typeof v === 'string' && /^[a-z-]{1,30}$/.test(v);
const fail = (error: string, status = 400): Fail => ({ error, status });

export const spaceRecords = (n: Note): object[] => (Array.isArray(n.fm.spaces) ? n.fm.spaces as Space[] : [])
  .map(s => ({ ...s, createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'vault', ref: n.path } }));

// Names the exact words an editor opened, so a save can tell whether they changed since, even by hand in Obsidian.
const plain = (s: string) => s.replace(/\r\n/g, '\n').trimEnd();
const revision = (title: unknown, body: string) => createHash('sha256').update(JSON.stringify([title, plain(body)])).digest('hex');

export function noteRecord(n: Note): object {
  const d = new Date(n.fm.updated);
  return { id: n.fm.id, title: n.fm.title, folder: n.fm.folder, body: n.body, revision: revision(n.fm.title, n.body), when: `Edited ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
    createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'user', ref: n.path } };
}

const load = async (vault: Vault) => ((await vault.read(FILE).catch(() => null))?.fm.spaces ?? []) as Space[];
const save = (vault: Vault, spaces: Space[]) =>
  vault.write(FILE, { id: 'spaces', type: 'spaces', sensitivity: 'local', source: { kind: 'vault', ref: FILE }, spaces } as never, 'The sections and pillars added in Helios. Their pages and notes are the folders under Spaces.\n');
const dir = (s: Pick<Space, 'label'>) => `${ROOT}/${safe(s.label)}`;
const exists = async (vault: Vault, rel: string) => !!await lstat(await vault.resolve(rel)).catch(() => null);
const pageId = (taken: string[], label: string) => { let id = slug(label), i = 2; while (taken.includes(id)) id = `${slug(label)}-${i++}`; return id; };

export async function createSpace(vault: Vault, input: any): Promise<Done<Space> | Fail> {
  if (!input || typeof input !== 'object' || !['section', 'pillar'].includes(input.kind) || !named(input.label) || (input.icon !== undefined && !icon(input.icon))) return fail('Give it a name with letters or numbers');
  const list = Array.isArray(input.pages) ? input.pages : [];
  if (list.length > 40 || list.some((p: any) => !named(p?.label) || (p.icon !== undefined && !icon(p.icon)))) return fail('Page names need letters or numbers');
  const spaces = await load(vault), label = input.label.trim();
  if (spaces.some(s => safe(s.label).toLowerCase() === safe(label).toLowerCase()) || await exists(vault, dir({ label }))) return fail(`You already have something called ${label}`, 409);
  const pages: Page[] = [];
  for (const p of list) pages.push({ id: pageId(pages.map(x => x.id), p.label), label: p.label.trim(), icon: p.icon ?? 'note' });
  if (input.kind === 'section' && !pages.length) pages.push({ id: 'home', label: 'Home', icon: 'note' });
  const space: Space = { id: `u-${pageId(spaces.map(s => s.id.slice(2)), label)}`, kind: input.kind, label, icon: input.icon ?? (input.kind === 'pillar' ? 'pillars' : 'folder'), pages };
  await mkdir(await vault.resolve(dir(space)), { recursive: true });
  await save(vault, [...spaces, space]);
  return { result: space, paths: [FILE] };
}

export async function patchSpace(vault: Vault, id: string, input: any): Promise<Done<Space> | Fail> {
  if (!input || typeof input !== 'object' || Object.keys(input).some(k => !['label', 'icon'].includes(k)) || (input.label !== undefined && !named(input.label)) || (input.icon !== undefined && !icon(input.icon))) return fail('Only the name and icon can change');
  const spaces = await load(vault), space = spaces.find(s => s.id === id);
  if (!space) return fail('Unknown section', 404);
  const next = { ...space, ...input, ...(input.label ? { label: input.label.trim() } : {}) } as Space, from = dir(space), to = dir(next), paths = [FILE];
  if (from.toLowerCase() !== to.toLowerCase()) {
    if (spaces.some(s => s.id !== id && dir(s).toLowerCase() === to.toLowerCase()) || await exists(vault, to)) return fail(`You already have something called ${next.label}`, 409);
    if (await exists(vault, from)) { const old = await notesUnder(vault, from); await rename(await vault.resolve(from), await vault.resolve(to)); paths.push(...old, ...old.map(p => to + p.slice(from.length))); }
  }
  await save(vault, spaces.map(s => s.id === id ? next : s));
  return { result: next, paths };
}

export async function trashSpace(vault: Vault, id: string): Promise<Done<null> | Fail> {
  const spaces = await load(vault), space = spaces.find(s => s.id === id);
  if (!space) return fail('Unknown section', 404);
  await mkdir(await vault.resolve(dir(space)), { recursive: true });
  const paths = await moveToTrash(vault, dir(space), space.label, { space });
  await save(vault, spaces.filter(s => s.id !== id));
  return { result: null, paths: [FILE, ...paths] };
}

export async function addPage(vault: Vault, id: string, input: any): Promise<Done<Page> | Fail> {
  if (!named(input?.label) || (input.icon !== undefined && !icon(input.icon))) return fail('Give the page a name with letters or numbers');
  const spaces = await load(vault), space = spaces.find(s => s.id === id);
  if (!space) return fail('Unknown section', 404);
  const label = input.label.trim();
  if (space.pages.some(p => safe(p.label).toLowerCase() === safe(label).toLowerCase())) return fail(`${space.label} already has a page called ${label}`, 409);
  const page = { id: pageId(space.pages.map(p => p.id), label), label, icon: input.icon ?? 'note' };
  await save(vault, spaces.map(s => s.id === id ? { ...s, pages: [...s.pages, page] } : s));
  return { result: page, paths: [FILE] };
}

export async function renamePage(vault: Vault, id: string, page: string, input: any): Promise<Done<Page> | Fail> {
  if (!input || Object.keys(input).some(k => k !== 'label') || !named(input.label)) return fail('Give the page a name with letters or numbers');
  const spaces = await load(vault), space = spaces.find(s => s.id === id), hit = space?.pages.find(p => p.id === page);
  if (!space || !hit) return fail('Unknown page', 404);
  const label = input.label.trim(), from = `${dir(space)}/${safe(hit.label)}`, to = `${dir(space)}/${safe(label)}`, paths = [FILE];
  if (space.pages.some(p => p.id !== page && safe(p.label).toLowerCase() === safe(label).toLowerCase())) return fail(`${space.label} already has a page called ${label}`, 409);
  if (from.toLowerCase() !== to.toLowerCase() && await exists(vault, from)) {
    if (await exists(vault, to)) return fail(`${space.label} already has a folder called ${label}`, 409);
    const old = await notesUnder(vault, from); await rename(await vault.resolve(from), await vault.resolve(to)); paths.push(...old, ...old.map(p => to + p.slice(from.length)));
  }
  const next = { ...hit, label };
  await save(vault, spaces.map(s => s.id === id ? { ...s, pages: s.pages.map(p => p.id === page ? next : p) } : s));
  return { result: next, paths };
}

export async function trashPage(vault: Vault, id: string, page: string): Promise<Done<null> | Fail> {
  const spaces = await load(vault), space = spaces.find(s => s.id === id), hit = space?.pages.find(p => p.id === page);
  if (!space || !hit) return fail('Unknown page', 404);
  if (space.kind === 'section' && space.pages.length === 1) return fail('A section needs at least one page. Delete the section instead', 409);
  const folder = `${dir(space)}/${safe(hit.label)}`;
  await mkdir(await vault.resolve(folder), { recursive: true });
  const paths = await moveToTrash(vault, folder, `${space.label}: ${hit.label}`, { spaceId: id, page: hit });
  await save(vault, spaces.map(s => s.id === id ? { ...s, pages: s.pages.filter(p => p.id !== page) } : s));
  return { result: null, paths: [FILE, ...paths] };
}

// Undoes a trash move, and puts back whatever the sidecar says the move took out of System/Spaces.md.
export async function restoreItem(vault: Vault, id: string): Promise<Done<null> | Fail> {
  const r = await restoreFromTrash(vault, id);
  if (r === 'gone') return fail('That’s no longer in the trash', 404);
  if (r === 'taken') return fail('Something else is using that name now. Rename it, then restore', 409);
  const spaces = await load(vault), paths = [...r.paths];
  const space = r.extra?.space as Space | undefined, page = r.extra?.page as Page | undefined, owner = r.extra?.spaceId as string | undefined;
  if (space && !spaces.some(s => s.id === space.id)) { await save(vault, [...spaces, space]); paths.push(FILE); }
  if (page && owner) {
    const target = spaces.find(s => s.id === owner);
    if (target && !target.pages.some(p => p.id === page.id)) { await save(vault, spaces.map(s => s.id === owner ? { ...s, pages: [...s.pages, page] } : s)); paths.push(FILE); }
  }
  return { result: null, paths };
}

// sec/page → the folder its notes live in. An added pillar's pages are pillars/<id>:<page>.
function notesDir(spaces: Space[], key: string): string {
  const cut = key.indexOf('/'), sec = key.slice(0, cut), page = key.slice(cut + 1), [head, sub] = page.split(':');
  const section = spaces.find(s => s.id === sec), pillar = sec === 'pillars' ? spaces.find(s => s.id === head) : undefined, own = section ?? pillar;
  if (!own) return `${ROOT}/${safe(sec)}/${safe(page)}`;
  const hit = own.pages.find(p => p.id === (section ? page : sub));
  return hit ? `${dir(own)}/${safe(hit.label)}` : dir(own);
}

async function freePath(vault: Vault, folder: string, title: string): Promise<string> {
  const base = safe(title) || 'Untitled note';
  let rel = `${folder}/${base}.md`, i = 2;
  while (await exists(vault, rel)) rel = `${folder}/${base} ${i++}.md`;
  return rel;
}
const title = (v: unknown) => typeof v === 'string' && v.length <= 200;
const content = (v: unknown) => typeof v === 'string' && v.length <= 1024 * 1024;

export async function createNote(vault: Vault, input: any): Promise<Note | Fail> {
  if (!input || typeof input.folder !== 'string' || !/^[-a-z0-9]+\/.{1,160}$/.test(input.folder) || (input.title !== undefined && !title(input.title)) || (input.body !== undefined && !content(input.body))) return fail('Invalid note');
  const name = (input.title ?? '').trim() || 'Untitled note', rel = await freePath(vault, notesDir(await load(vault), input.folder), name);
  return vault.write(rel, { id: `note-${randomUUID()}`, type: 'page-note', sensitivity: 'local', source: { kind: 'user', ref: rel }, title: name, folder: input.folder } as never, input.body ?? '');
}

export async function findNote(vault: Vault, id: string): Promise<Note | null> {
  const root = await vault.resolve(ROOT), files = (await readdir(root, { recursive: true }).catch(() => [] as string[])).filter(f => f.endsWith('.md'));
  for (const f of files) { const n = await vault.read(`${ROOT}/${f}`).catch(() => null); if (n?.fm.type === 'page-note' && n.fm.id === id) return n; }
  return null;
}

export async function patchNote(vault: Vault, id: string, input: any): Promise<Done<Note> | Fail> {
  if (!input || Object.keys(input).some(k => !['title', 'body', 'revision'].includes(k)) || (input.title !== undefined && !title(input.title)) || (input.body !== undefined && !content(input.body))) return fail('Only the title and text can change');
  const n = await findNote(vault, id);
  if (!n) return fail('Unknown note', 404);
  const name = (input.title ?? n.fm.title as string).trim() || 'Untitled note', now = revision(n.fm.title, n.body);
  // Already holding these words is no clash: the answer to an earlier save got lost.
  if (input.revision !== undefined && input.revision !== now && now !== revision(name, input.body ?? n.body)) return { ...fail('This note changed somewhere else after you opened it.', 409), now: noteRecord(n) };
  const folder = n.path.slice(0, n.path.lastIndexOf('/'));
  const rel = safe(name).toLowerCase() === safe(n.fm.title as string).toLowerCase() ? n.path : await freePath(vault, folder, name);
  if (rel !== n.path) await vault.versions?.keep(n, { fm: n.fm, body: input.body ?? n.body }).catch(() => console.error('helios: earlier version not kept'));   // a new file: nothing there to keep
  const note = await vault.write(rel, { ...n.fm, title: name, source: { kind: 'user', ref: rel } } as never, input.body ?? n.body);
  if (rel !== n.path) await vault.remove(n.path);
  return { result: note, paths: rel === n.path ? [rel] : [n.path, rel] };
}

export async function trashNote(vault: Vault, id: string): Promise<Done<null> | Fail> {
  const n = await findNote(vault, id);
  if (!n) return fail('Unknown note', 404);
  return { result: null, paths: await moveToTrash(vault, n.path, n.fm.title as string) };
}
