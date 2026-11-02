import type { Vault } from './vault.ts';
import type { EventLog } from './log.ts';
import { WORKSPACES, workspaceProblem, type Agents, type AgentTool } from './agents.ts';
import type { Approvals } from './approvals.ts';

// Buildings reuse one of the five rendered styles: the city art is fixed Blender work, never generated at runtime.
export const STYLES = ['clothing', 'print', 'career', 'research', 'hq'] as const;
export interface Floor { fl: number; task: string; project?: string }
export interface Building { id: string; name: string; style: typeof STYLES[number]; floors: Floor[] }
interface JobRow { agentId: string; st: string; t: string; updatedAt?: string }

const FILE = 'System/Buildings.md';
const TOOLS = new Set<string>(['claude', 'codex', 'local-coder', 'local-general']);
const floors = (...f: [string, string][]) => f.map(([task, project], fl) => ({ fl, task, project }));
export const SEED_BUILDINGS: Building[] = [
  { id: 'b-clothing', name: 'VYCE / Solace', style: 'clothing', floors: floors(['Design studio', 'VYCE / Solace'], ['Market & suppliers', 'VYCE / Solace']) },
  { id: 'b-print', name: 'Photography', style: 'print', floors: floors(['Gallery discovery', 'Photography'], ['Portfolio & booking', 'Photography']) },
  { id: 'b-career', name: 'Career office', style: 'career', floors: floors(['Applications', 'Summer 2027 internships']) },
  { id: 'b-research', name: 'Research lab', style: 'research', floors: floors(['Lactate threshold paper', 'Research with Dr. Ana Reyes']) },
  { id: 'b-hq', name: 'Helios HQ', style: 'hq', floors: floors(['Inbox & briefing', 'Helios'], ['Tool configuration', 'Helios'], ['Knowledge vault', 'Helios']) },
  { id: 'b-hermes', name: 'Hermes', style: 'research', floors: floors(['Open research', 'Hermes Agent']) },
];
// Herald's and Sync's schedules are native scheduler jobs (main.ts); every other agent's is agent-<id>.
const SCHEDULE_ID: Record<string, string> = { herald: 'herald-daily', sync: 'sync-check' };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
const text = (v: unknown, max = 200): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;

export function createCity(d: { vault: Vault; log: EventLog; agents: Agents; approvals?: Pick<Approvals, 'pending'>; jobs: () => JobRow[];
  nextRun: (id: string) => string | null; makeWorkspace?: (id: string, workspace: string, tool: AgentTool) => Promise<void> }) {
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  async function buildings(): Promise<Building[]> {
    const n = await d.vault.read(FILE).catch(() => null);
    const list = n?.fm.buildings;
    return Array.isArray(list) ? list.filter((b: any) => b && text(b.id) && text(b.name) && STYLES.includes(b.style) && Array.isArray(b.floors)) : [];
  }
  const save = (list: Building[]) => d.vault.write(FILE, { id: 'buildings', type: 'buildings', sensitivity: 'cloud', source: { kind: 'vault', ref: 'seed:buildings' }, buildings: list } as never,
    'Agent city buildings. Each floor is a shared task; agents name their building (`b`) and floor (`fl`).\n');

  // Written once; Daniel's edits are never overwritten.
  async function seed() { if (!(await d.vault.read(FILE).catch(() => null))) await save(SEED_BUILDINGS); }

  async function view() {
    const jobs = d.jobs(), pending = d.approvals?.pending() ?? [];
    return (await buildings()).map(b => ({ ...b, floors: b.floors.map(f => ({ ...f, agents: d.agents.list().filter(a => a.b === b.id && a.fl === f.fl).map(a => {
      const active = jobs.filter(j => j.agentId === a.id && ['run', 'need', 'sched'].includes(j.st)).at(-1);
      const s = a.paused ? 'off' : pending.some(p => p.agent === a.id) || active?.st === 'need' ? 'need' : active?.st === 'run' ? 'run' : 'sched';
      return { id: a.id, n: a.n, role: a.role, s, paused: a.paused, task: active?.t ?? a.brief.split('\n')[0], pct: null, next: d.nextRun(SCHEDULE_ID[a.id] ?? `agent-${a.id}`) };
    }) })) }));
  }

  type Err = { error: string; status: number };
  async function create(input: any): Promise<{ agent: { id: string; b: string; fl: number } } | Err> {
    const bad = (error: string, status = 400): Err => ({ error, status });
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !['n', 'role', 'b', 'fl', 'building', 'floor', 'tool', 'workspace'].includes(k))) return bad('Invalid agent');
    if (!text(input.n, 60) || !text(input.role)) return bad('Give the agent a name and a job');
    if ('tool' in input && !TOOLS.has(input.tool)) return bad('Unknown tool');
    const id = slug(input.n);
    if (!/^[a-z0-9-]{1,40}$/.test(id)) return bad('Give the agent a name with letters or numbers');
    const workspace = input.workspace ?? `${WORKSPACES}/${id}`;
    return serial(async () => {
      if (d.agents.get(id)) return bad(`An agent called ${id} exists`, 409);
      const problem = workspaceProblem(workspace, d.agents.list());
      if (problem) return bad(problem);
      const list = await buildings();
      let b: Building | undefined;
      if (input.building !== undefined) {
        if (!input.building || !text(input.building.name, 60) || Object.keys(input.building).some(k => !['name', 'style'].includes(k))) return bad('Give the new building a name');
        if (!STYLES.includes(input.building.style)) return bad('Unknown building style');
        if (list.some(x => x.name.toLowerCase() === input.building.name.trim().toLowerCase())) return bad(`You already have a building called ${input.building.name.trim()}`, 409);
        let bid = `b-${slug(input.building.name)}`;
        for (let i = 2; list.some(x => x.id === bid); i++) bid = `b-${slug(input.building.name)}-${i}`;
        b = { id: bid, name: input.building.name.trim(), style: input.building.style, floors: [] };
      } else if (!(b = list.find(x => x.id === input.b))) return bad('Unknown building');
      let fl = input.fl;
      if (input.floor !== undefined) {
        if (!input.floor || !text(input.floor.task) || Object.keys(input.floor).some(k => !['task', 'project'].includes(k)) || ('project' in input.floor && !text(input.floor.project))) return bad('Give the new floor a task');
        fl = b.floors.length;
        b = { ...b, floors: [...b.floors, { fl, task: input.floor.task.trim(), ...(input.floor.project ? { project: input.floor.project.trim() } : {}) }] };
      } else if (!Number.isInteger(fl) || !b.floors.some(f => f.fl === fl)) return bad('Unknown floor');
      const tool: AgentTool = input.tool ?? 'claude';
      // Before the note: an agent never exists without its workspace.
      try { await d.makeWorkspace?.(id, workspace, tool); } catch { return bad('Couldn’t create the workspace. Run ops/agent-user.sh once to set up agent users', 409); }
      if (!list.includes(b)) await save(list.some(x => x.id === b!.id) ? list.map(x => x.id === b!.id ? b! : x) : [...list, b]);
      await d.vault.write(`Agents/${id}.md`, { id, type: 'agent', sensitivity: 'cloud', source: { kind: 'user', ref: `Agents/${id}.md` }, n: input.n.trim(), b: b.id, fl,
        role: input.role.trim(), tool, realm: { workspace, folders: [], tools: ['vault_read', 'notify', 'ask_daniel'] }, cadence: 'ask', grp: 'ask', builtin: false, limits: {}, paused: false } as never,
        `${input.role.trim()}\n`);
      await d.agents.load();
      await d.log.append({ type: 'system', agent: id, title: `Added ${input.n.trim()} to ${b.name}` });
      return { agent: { id, b: b.id, fl } };
    });
  }

  return { seed, buildings, view, create };
}
export type City = ReturnType<typeof createCity>;
