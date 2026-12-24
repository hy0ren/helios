import type { AgentDef, Agents } from './agents.ts';
import { isSchedule, type Scheduler } from './scheduler.ts';

const NATIVE = new Set(['herald', 'sync']);   // the briefing and the tool hub check are the brain's own jobs

// Brings the scheduler in line with the agent notes. Run at startup and again whenever an agent changes.
export function syncAgentSchedules(d: { scheduler: Pick<Scheduler, 'add' | 'remove' | 'list'>; agents: Pick<Agents, 'list' | 'get'>; run(agent: AgentDef): Promise<void> }, catchUp = false): void {
  const want = new Map(d.agents.list().filter(a => !NATIVE.has(a.id) && isSchedule(a.cadence)).map(a => [`agent-${a.id}`, a]));
  const have = new Map(d.scheduler.list().filter(j => j.id.startsWith('agent-')).map(j => [j.id, j.when]));
  for (const [id, when] of have) if (want.get(id)?.cadence !== when) { d.scheduler.remove(id); have.delete(id); }
  for (const [id, { id: agent, cadence }] of want) if (!have.has(id)) d.scheduler.add({ id, when: cadence, catchUp, run: async () => {
    const now = d.agents.get(agent);
    if (now && !now.paused) await d.run(now);
  } });
}
