// The crew (spec 2026-12-24-crew-design.md): Hermes hands work to the orchestrator, the orchestrator to a lead, the lead to
// agents, and an agent to its helpers. This file holds who may hand work to whom and how big one request can get;
// comms.ts runs the jobs.
export type Rank = 'front' | 'orchestrator' | 'lead' | 'agent' | 'helper';
export const LIMITS = { agents: 30, helpers: 4, running: 12, jobs: 160 };
export const NEXT: Partial<Record<Rank, Rank>> = { front: 'orchestrator', orchestrator: 'lead', lead: 'agent', agent: 'helper' };
export interface Tree { jobs: number; agents: number }
export interface CrewTask { role: string; task: string; tool?: 'claude' | 'codex' }

// Only these three start a tree, by the job Daniel's message woke. Everyone else's rank comes from the job that started them.
export const startRank = (agentId: string): Rank | undefined => agentId === 'hermes' ? 'front' : agentId === 'orchestrator' ? 'orchestrator' : agentId === 'lead' ? 'lead' : undefined;

export function crewTasks(v: unknown): CrewTask[] | string {
  if (!Array.isArray(v) || !v.length || v.length > LIMITS.agents) return `Give 1 to ${LIMITS.agents} tasks, each with a role and a task`;
  const out: CrewTask[] = [];
  for (const t of v) {
    const role = typeof t?.role === 'string' ? t.role.trim().slice(0, 60) : '';
    if (!role || typeof t.task !== 'string' || !t.task.trim() || t.task.length > 50_000) return 'Each task needs a role and a task';
    if (t.tool !== undefined && t.tool !== 'claude' && t.tool !== 'codex') return 'An agent runs on claude or codex';
    out.push({ role, task: t.task, ...(t.tool ? { tool: t.tool } : {}) });
  }
  return out;
}

// Why this hand-off would be too big, or null.
export function crewProblem(next: Rank, count: number, tree: Tree, helpers: number): string | null {
  if ((next === 'orchestrator' || next === 'lead') && count > 1) return `Hand the ${next} one task at a time`;
  if (next === 'agent' && tree.agents + count > LIMITS.agents) return `At most ${LIMITS.agents} agents per request, and ${tree.agents} have been used`;
  if (next === 'helper' && helpers + count > LIMITS.helpers) return `At most ${LIMITS.helpers} subagents per agent, and ${helpers} have been used`;
  if (tree.jobs + count > LIMITS.jobs) return `At most ${LIMITS.jobs} jobs per request, and ${tree.jobs} have been used`;
  return null;
}

// How many crew jobs run at once. A job waiting for its own crew gives its place back, or thirty waiting agents would
// leave no room for their helpers; it takes one again, ahead of new work, before it reads their answers.
export function createSlots(max: number | (() => number) = LIMITS.running) {
  let used = 0, last = '';
  let queue: { ok: (got: boolean) => void; live: () => boolean; first: boolean; group: string }[] = [];
  const pump = () => {
    queue = queue.filter(q => q.live() || (q.ok(false), false));
    const cap = Math.max(1, Math.min(LIMITS.running, typeof max === 'function' ? max() : max));
    while (used < cap && queue.length) {
      const waiting = queue.findIndex(q => q.first);
      const other = queue.findIndex(q => q.group !== last);
      const [next] = queue.splice(waiting >= 0 ? waiting : Math.max(0, other), 1);
      last = next.group;
      used++;
      next.ok(true);
    }
  };
  return {
    // false: the job this place was for has stopped meanwhile.
    take: (live: () => boolean, first = false, group = '') => new Promise<boolean>(ok => { queue.push({ ok, live, first, group }); pump(); }),
    give() { used--; pump(); },
    sweep: pump,
  };
}

// The answers go back into one model's context, so a big crew's are trimmed evenly.
export function trimAnswer(text: string, count: number): string {
  const max = Math.max(4_000, Math.floor(120_000 / count));
  return text.length <= max ? text : `${text.slice(0, max)}\n[Cut here: ${text.length - max} more characters]`;
}
