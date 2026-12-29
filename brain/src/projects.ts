import { readdir, rename, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Note, Vault } from './vault.ts';
import { moveToTrash } from './trash.ts';
import { SEED_BUILDINGS } from './city.ts';

// A project is a folder under Projects/ with a Project.md; its other notes are the project's notes, other files its files.
export interface ProjectFm { name: string; icon: string; stage: string; status: 'active' | 'past'; line: string; next: string; steps: [string, boolean][]; building?: string; metrics?: Record<string, unknown> }
const ROOT = 'Projects';
const edited = (d: Date) => `Edited ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
const size = (b: number) => (b >= 1024 * 1024 ? `${Math.round(b / 1024 / 1024 * 10) / 10} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export const safeFolder = (s: string) => s.replace(/[/\\:*?"<>|\x00-\x1f]/g, ' - ').replace(/\s+/g, ' ').replace(/^[\s.-]+/, '').trim().slice(0, 80);
const steps = (v: unknown): v is [string, boolean][] => Array.isArray(v) && v.length <= 200 && v.every(s => Array.isArray(s) && s.length === 2 && typeof s[0] === 'string' && s[0].length <= 500 && typeof s[1] === 'boolean');
const text = (v: unknown, max = 500) => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const mutations = new WeakMap<Vault, Promise<unknown>>();
function mutate<T>(vault: Vault, work: () => Promise<T>): Promise<T> {
  const next = (mutations.get(vault) ?? Promise.resolve()).then(work);
  const tail = next.catch(() => {});
  mutations.set(vault, tail);
  return next.finally(() => { if (mutations.get(vault) === tail) mutations.delete(vault); });
}

async function folders(vault: Vault): Promise<{ folder: string; note: Note }[]> {
  const dirs = await readdir(await vault.resolve(ROOT), { withFileTypes: true }).catch(() => []);
  const out: { folder: string; note: Note }[] = [];
  for (const d of dirs.filter(d => d.isDirectory() && !d.name.startsWith('.'))) {
    const note = await vault.read(`${ROOT}/${d.name}/Project.md`).catch(() => null);
    if (note?.fm.type === 'project' && typeof note.fm.id === 'string') out.push({ folder: d.name, note });
  }
  return out;
}

async function buildingNames(vault: Vault): Promise<Map<string, string>> {
  const list = (await vault.read('System/Buildings.md').catch(() => null))?.fm.buildings;
  return new Map((Array.isArray(list) ? list : SEED_BUILDINGS).map((b: any) => [String(b.id), String(b.name)]));
}

// The `projects` collection: active ones first (by name), then past ones.
export async function projectRecords(vault: Vault): Promise<object[]> {
  const names = await buildingNames(vault), out: any[] = [];
  for (const { folder, note } of await folders(vault)) {
    const f = note.fm as unknown as ProjectFm & { id: string; created: string; updated: string };
    const dir = await vault.resolve(`${ROOT}/${folder}`), entries = await readdir(dir, { withFileTypes: true });
    const notes: string[][] = [], files: string[][] = [];
    for (const e of entries.filter(e => e.isFile() && !e.name.startsWith('.') && !e.name.includes('.tmp-') && e.name !== 'Project.md').sort((a, b) => a.name.localeCompare(b.name))) {
      const st = await stat(`${dir}/${e.name}`).catch(() => null); // gone since readdir (a vault write's tmp file)
      if (!st) continue;
      if (e.name.endsWith('.md')) { const n = await vault.read(`${ROOT}/${folder}/${e.name}`).catch(() => null); notes.push([basename(e.name, '.md'), edited(st.mtime), (n?.body.trim().split('\n')[0] ?? '').slice(0, 200)]); }
      else files.push([e.name, size(st.size), edited(st.mtime), 'note']);
    }
    const past = f.status === 'past', line = String(f.line ?? ''), next = String(f.next ?? ''), name = String(f.name ?? folder);
    out.push({ id: f.id, name, icon: String(f.icon ?? 'folder'), stage: String(f.stage ?? ''), status: [String(f.stage || (past ? 'Ended' : 'Active')), past ? 'sched' : 'run'], past,
      line, next, ctx: `${name}. ${line}${next ? ` Next: ${next}.` : ''}`, building: f.building && names.has(f.building) ? [f.building, names.get(f.building)!] : null,
      agents: [], steps: steps(f.steps) ? f.steps : [], notes, files, ...(f.metrics && typeof f.metrics === 'object' ? { metrics: f.metrics } : {}),
      createdAt: f.created, updatedAt: f.updated, provenance: { kind: 'vault', ref: note.path } });
  }
  return out.sort((a, b) => Number(a.past) - Number(b.past) || a.name.localeCompare(b.name));
}

const STARTERS: [string, string, string, string, string, string, Partial<ProjectFm>?][] = [
  ['p-clothing', 'VYCE / Solace', 'shirt', 'Brand direction', 'A clothing line taking shape: compare VYCE and Solace, explore the names, and build the first collection.', 'Choose a brand direction and shortlist a name', { building: 'b-clothing' }],
  ['p-tutor', 'Ivy West', 'book', 'Intake', 'A tutoring service built around clear learning plans, focused sessions and steady student progress.', 'Finalize the student intake and lesson format'],
  ['p-roblox', 'Roblox Games', 'grid', 'Prototype', 'Game ideas, playable loops and feedback from the next playtest.', 'Make the first core loop playable'],
  ['p-drone', 'Drone', 'plane', 'Flight plan', 'Flight practice, shot planning and an organized library of aerial footage.', 'Prepare the next practice flight'],
  ['p-brand', 'Personal Brand', 'user', 'Positioning', 'Your voice, public presence and the work you choose to share, including the running channel.', 'Write the positioning statement', { metrics: { source: 'youtube' } }],
  ['p-faceless', 'Faceless Reels + Instagram', 'video', 'Production', 'Two faceless content channels sharing a production workflow.', 'Finish the first batch of short-form content'],
  ['p-books', 'Amazon AI Books', 'book', 'Outline', 'Book research, manuscripts, editorial review and release preparation.', 'Finish the first book outline'],
  ['p-photo', 'Photography Business', 'camera', 'Portfolio', 'Inquiries, shoots, client galleries, delivery, and the print shop.', 'Build the portfolio and define the first packages', { building: 'b-print', metrics: { source: 'etsy' } }],
  ['p-posting', 'Posting', 'pen', 'Setup', 'Long-form writing published to Medium, Substack and LinkedIn from one draft, adapted for each platform.', 'Pick the first three topics and set the cadence'],
  ['p-helios', 'Project HELIOS', 'command', 'Building', 'Your personal AI hub and second brain on the Mac Studio.', 'Finish Phase 6', { building: 'b-hq' }],
  ['p-resale', 'Sneaker resale', 'archive', 'Ended April 2024', 'Resold running and lifestyle sneakers for 14 months.', '', { status: 'past' }],
  ['p-tutor-past', 'Calc tutoring', 'archive', 'Ended December 2024', 'Tutored Calculus I and II for three semesters.', '', { status: 'past' }],
];
const write = (vault: Vault, folder: string, id: string, fm: ProjectFm, body = '') =>
  vault.write(`${ROOT}/${folder}/Project.md`, { id, type: 'project', sensitivity: 'cloud', source: { kind: 'user', ref: `${ROOT}/${folder}` }, ...fm } as never, body);

// The prototype's projects, as starter notes, on the first run only (System/Seeded.md records it), and never over a
// folder or project id that already exists: a starter Daniel renamed or deleted stays that way.
const SEEDED = 'System/Seeded.md';
export async function seedProjects(vault: Vault): Promise<number> {
  const marker = await vault.read(SEEDED).catch(() => null);
  if (marker?.fm.projects === true) return 0;
  const have = new Set((await readdir(await vault.resolve(ROOT)).catch(() => [] as string[])).map(n => n.toLowerCase()));
  const ids = new Set((await folders(vault)).map(p => p.note.fm.id));
  let n = 0;
  for (const [id, name, icon, stage, line, next, extra] of STARTERS) {
    const folder = safeFolder(name);
    if (have.has(folder.toLowerCase()) || ids.has(id)) continue;
    await write(vault, folder, id, { name, icon, stage, status: 'active', line, next, steps: [], ...extra });
    n++;
  }
  await vault.write(SEEDED, { ...marker?.fm, id: 'seeded', type: 'seeded', sensitivity: 'cloud', source: { kind: 'vault', ref: SEEDED }, projects: true } as never, 'What Helios has seeded once, so it never seeds it again.\n');
  return n;
}

export function createProject(vault: Vault, input: any): Promise<{ project: object } | { error: string; status: number }> {
  return mutate(vault, () => addProject(vault, input));
}

async function addProject(vault: Vault, input: any): Promise<{ project: object } | { error: string; status: number }> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['name', 'line', 'icon'].includes(k)) || !text(input.name, 80)
    || ('line' in input && typeof input.line !== 'string') || ('icon' in input && !/^[a-z-]{1,30}$/.test(input.icon))) return { error: 'Give the project a name', status: 400 };
  const name = input.name.trim(), folder = safeFolder(name);
  if (!slug(name) || !folder || folder !== name.replace(/\s+/g, ' ')) return { error: 'Give the project a name with letters or numbers', status: 400 };
  const all = await folders(vault), taken = new Set((await readdir(await vault.resolve(ROOT)).catch(() => [] as string[])).map(n => n.toLowerCase()));
  if (taken.has(folder.toLowerCase())) return { error: `You already have a project called ${name}`, status: 409 };
  // A renamed project keeps its id, so its old name may need another.
  let id = `p-${slug(name)}`;
  for (let n = 2; all.some(p => p.note.fm.id === id); n++) id = `p-${slug(name)}-${n}`;
  await write(vault, folder, id, { name, icon: input.icon ?? 'folder', stage: 'Planning', status: 'active', line: (input.line ?? '').trim().slice(0, 500), next: 'Set the first milestone', steps: [] });
  return { project: (await projectRecords(vault) as any[]).find(p => p.id === id) };
}

// Daniel's edits from the page: steps, stage, next step, active/past, the one-liner.
type ProjectPatch = object | null | 'invalid' | 'taken' | 'stale-step';
export function patchProject(vault: Vault, id: string, input: any): Promise<ProjectPatch> {
  return mutate(vault, () => editProject(vault, id, input));
}

async function editProject(vault: Vault, id: string, input: any): Promise<ProjectPatch> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length || Object.keys(input).some(k => !['name', 'steps', 'step', 'stage', 'next', 'status', 'line'].includes(k))
    || ('name' in input && (!text(input.name, 80) || !slug(input.name) || !safeFolder(input.name)))
    || ('steps' in input && !steps(input.steps)) || ('stage' in input && !text(input.stage, 80)) || ('next' in input && typeof input.next !== 'string')
    || ('step' in input && ('steps' in input || !Array.isArray(input.step) || input.step.length !== 3
      || !Number.isInteger(input.step[0]) || input.step[0] < 0 || !steps([input.step.slice(1)])))
    || ('status' in input && !['active', 'past'].includes(input.status)) || ('line' in input && typeof input.line !== 'string')) return 'invalid';
  const hit = (await folders(vault)).find(p => p.note.fm.id === id);
  if (!hit) return null;
  if ('step' in input) {
    const { step: [at, label, done], ...patch } = input;
    const current = hit.note.fm.steps;
    if (!steps(current) || current[at]?.[0] !== label) return 'stale-step';
    input = { ...patch, steps: current.map((step, i) => i === at ? [label, done] : step) };
  }
  let path = hit.note.path;
  if (input.name) {
    const folder = safeFolder(input.name.trim());
    if (folder.toLowerCase() !== hit.folder.toLowerCase()) {
      const taken = (await readdir(await vault.resolve(ROOT))).map(n => n.toLowerCase());
      if (taken.includes(folder.toLowerCase())) return 'taken';
    }
    if (folder !== hit.folder) { await rename(await vault.resolve(`${ROOT}/${hit.folder}`), await vault.resolve(`${ROOT}/${folder}`)); path = `${ROOT}/${folder}/Project.md`; }
    input = { ...input, name: input.name.trim(), source: { kind: 'user', ref: `${ROOT}/${folder}` } };
  }
  await vault.write(path, { ...hit.note.fm, ...input } as never, hit.note.body);
  return (await projectRecords(vault) as any[]).find(p => p.id === id);
}

// Delete from the page: the whole folder goes to the vault's trash. Returns its notes' paths.
export function trashProject(vault: Vault, id: string): Promise<string[] | null> {
  return mutate(vault, async () => {
    const hit = (await folders(vault)).find(p => p.note.fm.id === id);
    return hit ? moveToTrash(vault, `${ROOT}/${hit.folder}`, String(hit.note.fm.name ?? hit.folder)) : null;
  });
}

// A connector's daily figures onto every project whose metrics name it as their source; nothing else changes.
export function writeMetrics(vault: Vault, source: string, figures: Record<string, number>) {
  return mutate(vault, async () => {
    for (const { note } of await folders(vault)) {
      if ((note.fm.metrics as any)?.source !== source) continue;
      await vault.write(note.path, { ...note.fm, metrics: { source, ...figures, at: new Date().toISOString() } } as never, note.body);
    }
  });
}
