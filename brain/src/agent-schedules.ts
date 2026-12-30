import type { AgentDef, Agents } from './agents.ts';
import { isSchedule, type JobContext, type Scheduler } from './scheduler.ts';

const NATIVE = new Set(['herald', 'sync']);   // the briefing and the tool hub check are the brain's own jobs

// Brings one family of scheduled jobs (their ids share a prefix) in line with the notes behind it. An unchanged schedule is left alone.
export function syncSchedules(scheduler: Pick<Scheduler, 'add' | 'remove' | 'list'>, prefix: string,
  want: Map<string, { when: string; run(c: JobContext): Promise<void> }>, catchUp = false): void {
  const have = new Map(scheduler.list().filter(j => j.id.startsWith(prefix)).map(j => [j.id, j.when]));
  for (const [id, when] of have) if (want.get(id)?.when !== when) { scheduler.remove(id); have.delete(id); }
  for (const [id, job] of want) if (!have.has(id)) scheduler.add({ id, ...job, catchUp });
}

// Run at startup and again whenever an agent changes.
export function syncAgentSchedules(d: { scheduler: Pick<Scheduler, 'add' | 'remove' | 'list'>; agents: Pick<Agents, 'list' | 'get'>; run(agent: AgentDef): Promise<void> }, catchUp = false): void {
  syncSchedules(d.scheduler, 'agent-', new Map(d.agents.list().filter(a => !NATIVE.has(a.id) && isSchedule(a.cadence)).map(({ id, cadence }) => [`agent-${id}`, { when: cadence, run: async () => {
    const now = d.agents.get(id);
    if (now && !now.paused) await d.run(now);
  } }])), catchUp);
}
