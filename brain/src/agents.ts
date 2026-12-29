import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { parse } from 'yaml';
import { FOLDERS, type Vault, type Note } from './vault.ts';
import { moveToTrash } from './trash.ts';
import { createQueue } from './queue.ts';
import type { EventLog, Action } from './log.ts';
import { decision, type Verdict } from './policy.ts';
import { isSchedule } from './scheduler.ts';
import { CLAUDE_FALLBACK, type createCapabilities } from './capabilities.ts';

export type AgentTool = 'claude' | 'codex' | 'local-coder' | 'local-general' | 'hermes' | 'cursor' | 'opencode';
// Third-party agents: no local-only folder in their realm, no reading or writing one, whatever their limits say (§7e).
export const WALLED = new Set<string>(['hermes', 'cursor', 'opencode']);
export interface Realm { workspace: string; folders: string[]; tools: string[] }
export interface AgentDef {
  id: string; n: string; b: string; fl: number; role: string; tool: AgentTool; realm: Realm; cadence: string;
  grp: 'always' | 'sched' | 'ask'; builtin: boolean; limits: Partial<Record<Action, Verdict>>; paused: boolean; brief: string; path: string;
  model?: string; effort?: string;   // handed to the tool's own flags; unset means the tool's default
}

export const TOOLS = new Set<string>(['claude', 'codex', 'local-coder', 'local-general', 'hermes', 'cursor', 'opencode']);
const ACTIONS = new Set<string>(['read', 'draft', 'local.write', 'send', 'calendar.write', 'install', 'purchase', 'money.move', 'delete', 'publish']);
const VERDICTS = new Set<string>(['allow', 'ask', 'deny']);
// These reach a command line, so they are allowlisted here and again on every read of the note. Cursor has no level: thinking is part of its model name.
const MODEL = /^[A-Za-z0-9][\w.:\/-]{0,99}$/;
const CLAUDE_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'], CODEX_LEVELS = ['none', 'minimal', ...CLAUDE_LEVELS, 'ultra'];
const LEVELS: Partial<Record<AgentTool, string[]>> = { claude: CLAUDE_LEVELS, codex: CODEX_LEVELS, opencode: CODEX_LEVELS, cursor: [] };
const CLAUDE_MODELS = [['claude-fable-5-2', 'Fable 5.2'], ['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5']];
export const GEMINI_MODELS = [
  ['gemini-4-neon-high', 'Gemini 4 Neon (High)'],
  ['gemini-4-neon-xhigh', 'Gemini 4 Neon (XHigh)'],
  ['gemini-4-neon-medium', 'Gemini 4 Neon (Medium)'],
  ['gemini-4-neon-low', 'Gemini 4 Neon (Low)'],
  ['gemini-4-carbon-high', 'Gemini 4 Carbon (High)'],
  ['gemini-4-carbon-medium', 'Gemini 4 Carbon (Medium)'],
  ['gemini-4-carbon-low', 'Gemini 4 Carbon (Low)'],
  ['gemini-4-hydrogen-high', 'Gemini 4 Hydrogen (High)'],
  ['gemini-4-hydrogen-xhigh', 'Gemini 4 Hydrogen (XHigh)'],
  ['gemini-4-hydrogen-medium', 'Gemini 4 Hydrogen (Medium)'],
  ['gemini-4-hydrogen-low', 'Gemini 4 Hydrogen (Low)'],
  ['gemini-pro-orchestrator-neon', 'Orchestrator (Neon)'],
  ['gemini-pro-orchestrator', 'Orchestrator (Carbon)'],
  ['gemini-pro-orchestrator-argon', 'Orchestrator (Argon)'],
] as const;
const validModel = (tool: AgentTool, m: unknown): m is string => tool in LEVELS && typeof m === 'string' && MODEL.test(m);
const validEffort = (tool: AgentTool, e: unknown): e is string => typeof e === 'string' && !!LEVELS[tool]?.includes(e);

// What the Model dialog offers. Codex's own cache says which models this account has and the levels each takes.
export async function modelOptions(home = homedir(), caps?: Pick<ReturnType<typeof createCapabilities>, 'all'>) {
  const live = caps ? await caps.all() : undefined, claudeCaps = live?.claude ?? {};
  const codex = live ? Object.entries(live.codex).map(([id, m]) => ({ id, label: id, efforts: [...m.levels, ...(m.ultra ? ['ultra'] : [])] })) : await readFile(join(home, '.codex/models_cache.json'), 'utf8').then(s => (JSON.parse(s).models as any[]).filter(m => m.visibility === 'list')
    .map(m => ({ id: String(m.slug), label: String(m.slug), efforts: (m.supported_reasoning_levels as any[]).map(x => x.effort).filter(e => CODEX_LEVELS.includes(e)) }))).catch(() => []);
  return {
    claude: { models: CLAUDE_MODELS.map(([id, label]) => ({ id, label, efforts: (claudeCaps[id] ?? claudeCaps[id.split('-')[1]])?.levels as string[] ?? (live ? CLAUDE_FALLBACK.levels : CLAUDE_LEVELS) })), efforts: CLAUDE_LEVELS },
    codex: { models: codex, efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
    antigravity: { models: (live?.antigravity?.length ? live.antigravity : GEMINI_MODELS.map(([id, label]) => ({ id, label }))).map(m => ({ ...m, efforts: CLAUDE_LEVELS })), efforts: CLAUDE_LEVELS },
    cursor: { models: [], efforts: [] },   // the names depend on the Cursor plan: typed exactly as `cursor-agent models` lists them
    opencode: { models: [], efforts: ['low', 'medium', 'high', 'max'] },   // provider/model, with a provider-specific variant
  };
}

const SEEDS = fileURLToPath(new URL('../seed/agents/', import.meta.url));
const LABEL: Record<AgentTool, string> = { claude: 'Claude Code', codex: 'Codex', 'local-coder': 'Local model', 'local-general': 'Local model', hermes: 'Hermes Agent', cursor: 'Cursor', opencode: 'OpenCode' };

// Every workspace is its own folder in the shared Workspaces folder: the agent users can't reach Daniel's home, and
// ops/agent-user.sh (run as root) is only ever handed a path in here. APFS is case-insensitive, so overlap is too.
export const WORKSPACES = '/Users/Shared/Helios/Workspaces';
export function workspaceProblem(ws: unknown, others: Pick<AgentDef, 'n' | 'realm'>[]): string | null {
  if (typeof ws !== 'string' || !ws.startsWith('/') || resolve(ws) !== ws) return 'Give the workspace as a full path';
  const lc = ws.toLowerCase(), root = WORKSPACES.toLowerCase() + '/';
  if (!lc.startsWith(root) || lc.length === root.length) return `Workspaces are folders inside ${WORKSPACES}`;
  const clash = others.find(a => { const o = a.realm.workspace.toLowerCase(); return o === lc || lc.startsWith(o + '/') || o.startsWith(lc + '/'); });
  if (clash) return `Workspace overlaps ${clash.n}`;
  // ops/agent-user.sh makes only these (a nested one could sit inside a folder an agent owns, and so be a link).
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(ws.slice(root.length)) ? null : `Workspaces are one folder directly inside ${WORKSPACES}, named with letters, numbers, dots, dashes and underscores`;
}
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
const validCadence = (v: unknown): v is string => typeof v === 'string' && (v === 'ask' || v === 'always' || isSchedule(v));
const validRealm = (v: any): v is Realm => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.workspace === 'string' && v.workspace.startsWith('/')
  && strings(v.folders) && strings(v.tools) && Object.keys(v).every(k => ['workspace', 'folders', 'tools'].includes(k));
const validLimits = (v: any): v is AgentDef['limits'] => !!v && typeof v === 'object' && !Array.isArray(v)
  && Object.entries(v).every(([k, x]) => ACTIONS.has(k) && VERDICTS.has(x as string));

function toDef(n: Note): AgentDef | string {
  const f = n.fm as any;
  if (f.type !== 'agent') return 'not an agent note';
  if (!TOOLS.has(f.tool)) return `unknown tool ${JSON.stringify(f.tool)}`;
  if (!validRealm(f.realm)) return 'invalid realm';
  if (!validCadence(f.cadence)) return `invalid cadence ${JSON.stringify(f.cadence)}`;
  if (!['always', 'sched', 'ask'].includes(f.grp)) return 'invalid grp';
  return { id: f.id, n: String(f.n ?? f.id), b: String(f.b ?? 'b-hq'), fl: Number.isInteger(f.fl) && f.fl >= 0 ? f.fl : 0, role: String(f.role ?? ''), tool: f.tool, realm: f.realm,
    cadence: f.cadence, grp: f.grp, builtin: f.builtin === true, limits: validLimits(f.limits) ? f.limits : {}, paused: f.paused === true, brief: n.body.trim(), path: n.path,
    ...(validModel(f.tool, f.model) ? { model: f.model } : {}), ...(validEffort(f.tool, f.effort) ? { effort: f.effort } : {}) };
}

const pad = (s: string) => s.padStart(2, '0');
function clock(hh: string, mm: string) { const h = +hh; return `${h % 12 || 12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`; }
const DAYS: Record<string, string> = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
function describeCadence(c: string): string {
  if (c === 'ask') return 'When you ask';
  if (c === 'always') return 'Always on';
  let m = /^every (\d+)(m|h)$/.exec(c);
  if (m) return m[1] === '1' ? `Every ${m[2] === 'm' ? 'minute' : 'hour'}` : `Every ${m[1]} ${m[2] === 'm' ? 'minutes' : 'hours'}`;
  m = /^daily (\d\d):(\d\d)$/.exec(c);
  if (m) return `Every day at ${clock(m[1], m[2])}`;
  m = /^weekly (\w+) (\d\d):(\d\d)$/.exec(c);
  return m ? `Every ${DAYS[m[1]]} at ${clock(m[2], m[3])}` : c;
}

// The `agents` collection record (the prototype's Agent shape). Run state comes from jobs (Task 3); until then it's scheduled or off.
export function agentRecord(n: Note): object {
  const d = toDef(n);
  if (typeof d === 'string') return {};
  return { id: d.id, n: d.n, b: d.b, fl: d.fl, role: d.role, s: d.paused ? 'off' : 'sched', tool: LABEL[d.tool], toolId: d.tool, model: d.model ?? '', effort: d.effort ?? '', read: d.paused ? 'Paused' : '',
    task: d.brief.split('\n')[0], cadence: describeCadence(d.cadence), perms: Object.fromEntries([...ACTIONS].map(a => [a, decision(d, a as Action)])), grp: d.grp, next: '', last: ['', ''], uses: d.realm.tools.join(', '), paused: d.paused,
    createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'vault', ref: n.path } };
}
export const agentRecords = (n: Note): object[] => typeof toDef(n) === 'string' ? [] : [agentRecord(n)];

// Only these change over PATCH; the tool, identity and builtin flag are fixed by the note.
function agentPatch(input: unknown): Partial<Pick<AgentDef, 'paused' | 'limits' | 'realm' | 'cadence' | 'model' | 'effort'>> & { brief?: string } | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>, keys = Object.keys(o);
  if (!keys.length || keys.some(k => !['paused', 'limits', 'realm', 'cadence', 'brief', 'model', 'effort'].includes(k))) return null;
  if ('paused' in o && typeof o.paused !== 'boolean') return null;
  if ('limits' in o && !validLimits(o.limits)) return null;
  if ('realm' in o && !validRealm(o.realm)) return null;
  if ('cadence' in o && !validCadence(o.cadence)) return null;
  if ('brief' in o && (typeof o.brief !== 'string' || o.brief.length > 20_000)) return null;
  if (('model' in o && typeof o.model !== 'string') || ('effort' in o && typeof o.effort !== 'string')) return null;
  return o as never;
}

export function createAgents(d: { vault: Vault; log: EventLog; seedDir?: string }) {
  let byId = new Map<string, AgentDef>();
  // One at a time: a reload that read the notes before a save would otherwise put the old limits back.
  const serial = createQueue();
  const seedDir = d.seedDir ?? SEEDS;

  const REMOVED = 'System/RemovedAgents.md';
  const removed = async (): Promise<string[]> => { const ids = (await d.vault.read(REMOVED).catch(() => null))?.fm.ids; return Array.isArray(ids) ? ids.filter(i => typeof i === 'string') : []; };

  // Creates each canon agent only if its note is missing; Daniel's edits are never overwritten.
  async function seed(): Promise<number> {
    let created = 0;
    const gone = await removed();
    for (const name of (await readdir(seedDir)).filter(f => f.endsWith('.md')).sort()) {
      if (gone.includes(name.slice(0, -3))) continue;
      const rel = `Agents/${name}`;
      if (await d.vault.read(rel).then(() => true, (e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return false; throw e; })) continue;
      const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(await readFile(join(seedDir, name), 'utf8'));
      if (!m) throw new Error(`Invalid agent seed: ${name}`);
      await d.vault.write(rel, parse(m[1]), m[2]);
      created++;
    }
    return created;
  }

  // A folder whose notes, and every folder under it with its own level, are all cloud.
  async function cloudOnly(folder: string): Promise<boolean> {
    const f = folder.replace(/\/+$/, '');
    if (!f || f.split('/').some(s => s === '' || s === '.' || s === '..')) return false;
    const over = (await d.vault.read('System/Sensitivity.md').catch(() => null))?.fm.folders;
    const below = [...Object.keys(FOLDERS), ...Object.keys(over && typeof over === 'object' ? over : {})].filter(k => k.toLowerCase().startsWith(f.toLowerCase() + '/'));
    for (const k of [f, ...below]) if (await d.vault.sensitivityFor(`${k}/x.md`) !== 'cloud') return false;
    return true;
  }

  // Comms reloads on every read, so a broken note is logged when it breaks, not each time.
  let skipped = new Set<string>();
  async function load(): Promise<AgentDef[]> {
    const next = new Map<string, AgentDef>(), now = new Set<string>();
    const skip = async (title: string) => { now.add(title); if (!skipped.has(title)) await d.log.append({ type: 'warn', title }); };
    const bad: string[] = [], notes = await d.vault.list('Agents', p => bad.push(p));
    for (const p of bad) await skip(`Skipped agent note ${p}: unreadable`);
    for (const n of notes) {
      const def = toDef(n);
      if (typeof def === 'string') { await skip(`Skipped agent note ${n.path}: ${def}`); continue; }
      next.set(def.id, def);
    }
    byId = next; skipped = now;
    return [...byId.values()];
  }

  async function patch(id: string, input: unknown): Promise<AgentDef | null | 'invalid' | 'local-folder' | 'workspace' | 'model'> {
    const p = agentPatch(input);
    if (!p) return 'invalid';
    const cur = byId.get(id);
    if (!cur) return null;
    if ((p.model && !validModel(cur.tool, p.model)) || (p.effort && !validEffort(cur.tool, p.effort))) return 'model';   // '' goes back to the tool's default
    if (p.realm && p.realm.workspace !== cur.realm.workspace && workspaceProblem(p.realm.workspace, [...byId.values()].filter(a => a.id !== id))) return 'workspace';
    // §7e: Hermes never gets a local-only (or summarize-first) folder in its realm, nor a folder holding one.
    if (WALLED.has(cur.tool) && p.realm) for (const f of p.realm.folders) if (!(await cloudOnly(f))) return 'local-folder';
    const note = await d.vault.read(cur.path);
    const { brief, ...fm } = p;
    const written = await d.vault.write(cur.path, { ...note.fm, ...fm } as never, brief === undefined ? note.body : brief.trimEnd() + '\n');
    const def = toDef(written) as AgentDef;
    byId.set(id, def);
    if ('paused' in p && p.paused !== cur.paused) {
      await d.log.append(p.paused ? { type: 'run', agent: id, outcome: 'pause', title: `Paused ${def.n}` } : { type: 'system', agent: id, title: `Resumed ${def.n}` });
    }
    return def;
  }

  // Where the agent sits in Agent city: its building and floor, and nothing about what it may do.
  async function place(id: string, b: string, fl: number): Promise<boolean> {
    const cur = byId.get(id);
    if (!cur || (cur.b === b && cur.fl === fl)) return false;
    const note = await d.vault.read(cur.path);
    byId.set(id, toDef(await d.vault.write(cur.path, { ...note.fm, b, fl } as never, note.body)) as AgentDef);
    return true;
  }

  // A canon agent Daniel deletes is remembered, so the next start doesn't seed it straight back. Trash restores its note.
  async function remove(id: string): Promise<string[] | null> {
    const cur = byId.get(id);
    if (!cur) return null;
    if (String((await d.vault.read(cur.path)).fm.source?.ref ?? '').startsWith('seed:'))
      await d.vault.write(REMOVED, { id: 'removed-agents', type: 'settings', sensitivity: 'cloud', source: { kind: 'user', ref: REMOVED }, ids: [...new Set([...await removed(), id])] } as never, 'Built-in agents Daniel deleted. Helios does not recreate these.\n');
    const paths = await moveToTrash(d.vault, cur.path, cur.n);
    byId.delete(id);
    await d.log.append({ type: 'system', agent: id, title: `Deleted ${cur.n}` });
    return paths;
  }

  return { seed, load: () => serial(load), patch: (id: string, input: unknown) => serial(() => patch(id, input)),
    place: (id: string, b: string, fl: number) => serial(() => place(id, b, fl)), remove: (id: string) => serial(() => remove(id)), get: (id: string) => byId.get(id), list: () => [...byId.values()] };
}
export type Agents = ReturnType<typeof createAgents>;
