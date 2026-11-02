import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import { FOLDERS, type Vault, type Note } from './vault.ts';
import type { EventLog, Action } from './log.ts';
import { decision, type Verdict } from './policy.ts';
import { isSchedule } from './scheduler.ts';

export type AgentTool = 'claude' | 'codex' | 'local-coder' | 'local-general' | 'hermes';
export interface Realm { workspace: string; folders: string[]; tools: string[] }
export interface AgentDef {
  id: string; n: string; b: string; fl: number; role: string; tool: AgentTool; realm: Realm; cadence: string;
  grp: 'always' | 'sched' | 'ask'; builtin: boolean; limits: Partial<Record<Action, Verdict>>; paused: boolean; brief: string; path: string;
}

const TOOLS = new Set<string>(['claude', 'codex', 'local-coder', 'local-general', 'hermes']);
const ACTIONS = new Set<string>(['read', 'draft', 'local.write', 'send', 'calendar.write', 'install', 'purchase', 'money.move', 'delete', 'publish']);
const VERDICTS = new Set<string>(['allow', 'ask', 'deny']);
const SEEDS = fileURLToPath(new URL('../seed/agents/', import.meta.url));
const LABEL: Record<AgentTool, string> = { claude: 'Claude Code', codex: 'Codex', 'local-coder': 'Helios Coder', 'local-general': 'Helios General', hermes: 'Hermes Agent' };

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
    cadence: f.cadence, grp: f.grp, builtin: f.builtin === true, limits: validLimits(f.limits) ? f.limits : {}, paused: f.paused === true, brief: n.body.trim(), path: n.path };
}

const pad = (s: string) => s.padStart(2, '0');
function clock(hh: string, mm: string) { const h = +hh; return `${h % 12 || 12}:${pad(mm)} ${h < 12 ? 'AM' : 'PM'}`; }
const DAYS: Record<string, string> = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
export function describeCadence(c: string): string {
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
  return { id: d.id, n: d.n, b: d.b, fl: d.fl, role: d.role, s: d.paused ? 'off' : 'sched', tool: LABEL[d.tool], read: d.paused ? 'Paused' : '',
    task: d.brief.split('\n')[0], cadence: describeCadence(d.cadence), perms: Object.fromEntries([...ACTIONS].map(a => [a, decision(d, a as Action)])), grp: d.grp, next: '', last: ['', ''], uses: d.realm.tools.join(', '), paused: d.paused,
    createdAt: n.fm.created, updatedAt: n.fm.updated, provenance: { kind: 'vault', ref: n.path } };
}
export const agentRecords = (n: Note): object[] => typeof toDef(n) === 'string' ? [] : [agentRecord(n)];

// Only these change over PATCH; the tool, identity and builtin flag are fixed by the note.
export function agentPatch(input: unknown): Partial<Pick<AgentDef, 'paused' | 'limits' | 'realm' | 'cadence'>> & { brief?: string } | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>, keys = Object.keys(o);
  if (!keys.length || keys.some(k => !['paused', 'limits', 'realm', 'cadence', 'brief'].includes(k))) return null;
  if ('paused' in o && typeof o.paused !== 'boolean') return null;
  if ('limits' in o && !validLimits(o.limits)) return null;
  if ('realm' in o && !validRealm(o.realm)) return null;
  if ('cadence' in o && !validCadence(o.cadence)) return null;
  if ('brief' in o && (typeof o.brief !== 'string' || o.brief.length > 20_000)) return null;
  return o as never;
}

export function createAgents(d: { vault: Vault; log: EventLog; seedDir?: string }) {
  let byId = new Map<string, AgentDef>();
  const seedDir = d.seedDir ?? SEEDS;

  // Creates each canon agent only if its note is missing; Daniel's edits are never overwritten.
  async function seed(): Promise<number> {
    let created = 0;
    for (const name of (await readdir(seedDir)).filter(f => f.endsWith('.md')).sort()) {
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

  async function load(): Promise<AgentDef[]> {
    const next = new Map<string, AgentDef>();
    for (const n of await d.vault.list('Agents')) {
      const def = toDef(n);
      if (typeof def === 'string') { await d.log.append({ type: 'warn', title: `Skipped agent note ${n.path}: ${def}` }); continue; }
      next.set(def.id, def);
    }
    byId = next;
    return [...byId.values()];
  }

  async function patch(id: string, input: unknown): Promise<AgentDef | null | 'invalid' | 'local-folder' | 'workspace'> {
    const p = agentPatch(input);
    if (!p) return 'invalid';
    const cur = byId.get(id);
    if (!cur) return null;
    if (p.realm && p.realm.workspace !== cur.realm.workspace && workspaceProblem(p.realm.workspace, [...byId.values()].filter(a => a.id !== id))) return 'workspace';
    // §7e: Hermes never gets a local-only (or summarize-first) folder in its realm, nor a folder holding one.
    if (cur.tool === 'hermes' && p.realm) for (const f of p.realm.folders) if (!(await cloudOnly(f))) return 'local-folder';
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

  return { seed, load, patch, get: (id: string) => byId.get(id), list: () => [...byId.values()], note: (id: string) => byId.get(id)?.path };
}
export type Agents = ReturnType<typeof createAgents>;
