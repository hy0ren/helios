import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Note, Vault } from './vault.ts';
import { DAY, localMidnight } from './dates.ts';

export interface Grade { item: string; weight: number; score: number }
export interface Class { name: string; credits: number; grades: Grade[] }

const ROOT = 'Pillars/Professional';
const CUTOFFS: [number, string, number][] = [[93, 'A', 4], [90, 'A-', 3.7], [87, 'B+', 3.3], [83, 'B', 3], [80, 'B-', 2.7], [77, 'C+', 2.3], [73, 'C', 2], [70, 'C-', 1.7], [60, 'D', 1], [0, 'F', 0]];
const OPEN = new Set(['applied', 'interview', 'offer']);
const STAGES = new Set([...OPEN, 'accepted', 'rejected']);
const ANSWER_DAYS = 14;

// Weighted average of the graded items so far; null until something is graded.
export function percent(grades: Grade[]): number | null {
  const ok = grades.filter(g => Number.isFinite(g?.weight) && g.weight > 0 && Number.isFinite(g?.score));
  const w = ok.reduce((s, g) => s + g.weight, 0);
  return w ? Math.round(ok.reduce((s, g) => s + g.weight * g.score, 0) / w * 10) / 10 : null;
}
const letter = (pct: number) => CUTOFFS.find(([min]) => pct >= min) ?? CUTOFFS.at(-1)!;

// Projected term GPA on the 4.0 scale, credit-weighted, over classes with at least one grade.
export function gpa(classes: Class[]): { projected: number; lowest: string } {
  const graded = classes.map(c => ({ c, pct: percent(c.grades) })).filter((x): x is { c: Class; pct: number } => x.pct !== null && x.c.credits > 0);
  const credits = graded.reduce((s, x) => s + x.c.credits, 0);
  if (!credits) return { projected: 0, lowest: '' };
  const projected = Math.round(graded.reduce((s, x) => s + x.c.credits * letter(x.pct)[2], 0) / credits * 100) / 100;
  return { projected, lowest: graded.reduce((lo, x) => (x.pct < lo.pct ? x : lo)).c.name };
}

// Daniel's notes; one he broke in Obsidian is skipped, not fatal.
async function notes(vault: Vault, folder: string, type: string): Promise<Note[]> {
  const files = await readdir(await vault.resolve(`${ROOT}/${folder}`)).catch(() => [] as string[]);
  const all = await Promise.all(files.filter(f => f.endsWith('.md')).sort().map(f => vault.read(`${ROOT}/${folder}/${f}`).catch(() => null)));
  return all.filter((n): n is Note => n !== null && n.fm.type === type);
}
const nameOf = (n: Note) => typeof n.fm.title === 'string' ? n.fm.title : basename(n.path, '.md');
const day = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
const daysUntil = (date: string, now: Date) => Math.round((Date.parse(`${date}T00:00:00`) - localMidnight(now)) / DAY);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : 0;

export async function professionalView(vault: Vault, now = new Date()) {
  const roles = (await notes(vault, 'Career/Roles', 'role')).map(n => ({ id: n.fm.id, name: nameOf(n), stage: String(n.fm.stage ?? 'applied'), deadline: day(n.fm.deadline),
    contact: typeof n.fm.contact === 'string' ? n.fm.contact : '', path: n.path }));
  const answerBy = roles.filter(r => r.deadline && OPEN.has(r.stage)).map(r => ({ ...r, days: daysUntil(r.deadline, now) }))
    .filter(r => r.days >= 0 && r.days <= ANSWER_DAYS).sort((a, b) => a.days - b.days);
  const classList = (await notes(vault, 'Academic/Classes', 'class')).map(n => ({ name: nameOf(n), credits: num(n.fm.credits), grades: Array.isArray(n.fm.grades) ? n.fm.grades as Grade[] : [] }));
  const classes = classList.map(c => { const pct = percent(c.grades); return { ...c, pct, letter: pct === null ? '' : letter(pct)[1] }; });
  const clubs = (await notes(vault, 'Clubs', 'club')).map(n => ({ name: nameOf(n), role: String(n.fm.role ?? ''), hoursPerWeek: num(n.fm.hoursPerWeek) }));
  const papers = await Promise.all((await notes(vault, 'Research', 'paper')).map(async n => {
    const draft = typeof n.fm.draftPath === 'string' ? await vault.read(n.fm.draftPath).catch(() => null) : null;
    return { name: nameOf(n), due: day(n.fm.due), days: day(n.fm.due) ? daysUntil(day(n.fm.due), now) : null, targetWords: num(n.fm.targetWords), words: draft ? (draft.body.match(/\S+/g) ?? []).length : 0 };
  }));
  const repos = (await notes(vault, 'Projects', 'repo')).map(n => ({ name: nameOf(n), url: String(n.fm.url ?? ''), lastPush: String(n.fm.lastPush ?? ''), openPRs: num(n.fm.openPRs), description: String(n.fm.description ?? '') }))
    .sort((a, b) => b.lastPush.localeCompare(a.lastPush));
  return { roles, answerBy, classes, gpa: gpa(classList), clubs, papers, repos };
}

const stageWrites = new WeakMap<Vault, Promise<unknown>>();
export async function moveRole(vault: Vault, value: unknown) {
  if (!value || typeof value !== 'object') return 'invalid';
  const { id, from, stage } = value as Record<string, unknown>;
  if (typeof id !== 'string' || !id || id.length > 1024 || typeof from !== 'string' ||
    typeof stage !== 'string' || !STAGES.has(stage)) return 'invalid';
  const run = (stageWrites.get(vault) ?? Promise.resolve()).then(async () => {
    const matches = (await notes(vault, 'Career/Roles', 'role')).filter(n => n.fm.id === id);
    if (!matches.length) return 'missing' as const;
    if (matches.length !== 1) return 'conflict' as const;
    const [role] = matches;
    const current = String(role.fm.stage ?? 'applied');
    if (current !== stage && current !== from) return 'conflict' as const;
    if (current !== stage) await vault.write(role.path, { ...role.fm, stage }, role.body);
    return { path: role.path, stage };
  });
  stageWrites.set(vault, run.catch(() => {}));
  return run;
}

// One template per kind of note Daniel keeps, written once; his edits stay.
const TEMPLATES: Record<string, [Record<string, unknown>, string]> = {
  Role: [{ stage: 'applied', deadline: '2026-11-06', contact: '' }, 'Copy to Career/Roles/<Company - Role>.md. stage: applied, interview, offer, rejected or accepted.\n'],
  Class: [{ credits: 3, grades: [{ item: 'Midterm', weight: 30, score: 90 }] }, 'Copy to Academic/Classes/<Course>.md. Weights are relative; scores are percentages.\n'],
  Club: [{ role: 'Member', hoursPerWeek: 2 }, 'Copy to Clubs/<Club>.md.\n'],
  Paper: [{ due: '2026-11-15', targetWords: 6000, draftPath: 'Pillars/Professional/Research/Draft.md' }, 'Copy to Research/<Paper>.md. draftPath is the vault note that holds the draft.\n'],
};
export async function seedProfessional(vault: Vault) {
  for (const [name, [fm, body]] of Object.entries(TEMPLATES)) {
    const rel = `${ROOT}/Templates/${name}.md`;
    if (await vault.read(rel).then(() => true, () => false)) continue;
    await vault.write(rel, { id: `template-${name.toLowerCase()}`, type: 'template', sensitivity: 'cloud', source: { kind: 'vault', ref: 'seed:professional' }, of: name.toLowerCase(), ...fm } as never, body);
  }
}
