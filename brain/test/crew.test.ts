import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createComms } from '../src/comms.ts';
import { createSlots, crewProblem, LIMITS, trimAnswer } from '../src/crew.ts';
import type { AgentDef } from '../src/agents.ts';
import type { JobEnd } from '../src/jobs/runner.ts';

const def = (id: string, tool: AgentDef['tool'] = 'claude', extra: Partial<AgentDef> = {}): AgentDef => ({ id, n: id[0].toUpperCase() + id.slice(1), b: 'b-hq', fl: 0, role: id, tool,
  realm: { workspace: `/w/${id}`, folders: ['Projects'], tools: ['vault_read', 'comms_post'] }, cadence: 'ask', grp: 'ask', builtin: true, limits: {}, paused: false, brief: `${id} brief`, path: `Agents/${id}.md`, ...extra });

// Like the real runner where it matters: a child needs a running parent, and stopping a job stops what is under it.
function fakeRunner() {
  const jobs = new Map<string, { id: string; agent: AgentDef; task: string; parent?: string; end: (e: JobEnd) => void; ended: Promise<JobEnd>; over: boolean }>();
  let n = 0;
  const finish = (id: string, e: JobEnd) => { const j = jobs.get(id)!; if (j.over) return; j.over = true; for (const k of jobs.values()) if (k.parent === id) finish(k.id, { outcome: 'cancel' }); j.end(e); };
  return {
    jobs, running: () => [...jobs.values()].filter(j => !j.over), find: (role: string) => [...jobs.values()].filter(j => j.agent.role === role).at(-1)!,
    async startDef(agent: AgentDef, task: string, o: { parent?: string; onCreate?: (id: string) => void } = {}) {
      if (o.parent && jobs.get(o.parent)?.over !== false) throw Error('The orchestrator has stopped');
      const id = `job-00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
      let end!: (e: JobEnd) => void; const ended = new Promise<JobEnd>(ok => { end = ok; });
      jobs.set(id, { id, agent, task, parent: o.parent, end, ended, over: false }); o.onCreate?.(id); return id;
    },
    waitEnd: (id: string) => jobs.get(id)!.ended,
    async cancelJob(id: string) { finish(id, { outcome: 'cancel' }); return true; },
    done: (id: string, text: string) => finish(id, { outcome: 'done', text }),
  };
}
const beat = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 2)); };
async function setup(list = [def('hermes', 'hermes', { builtin: false }), def('orchestrator'), def('lead', 'claude', { model: 'opus' }), def('scout')]) {
  const dir = await mkdtemp(join(tmpdir(), 'crew-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const runner = fakeRunner(), agents = { list: () => list, get: (id: string) => list.find(a => a.id === id), load: async () => {} };
  const comms = createComms({ vault, agents: agents as never, runner: runner as never });
  const crew = (job: { id: string; agent: AgentDef }, tasks: unknown) => comms.crew({ jobId: job.id, agent: job.agent, target: job.agent.tool }, { tasks });
  return { comms, runner, crew };
}
const one = (role: string, extra = {}) => ({ role, task: `do ${role}`, ...extra });
async function toLead(f: Awaited<ReturnType<typeof setup>>) {
  await f.comms.post('dm-hermes', { text: 'Build it' }); await beat();
  const hermes = f.runner.find('hermes'), top = f.crew(hermes, [one('Plan')]); await beat();
  const orch = f.runner.find('orchestrator'), mid = f.crew(orch, [one('Run')]); await beat();
  return { hermes, orch, lead: f.runner.find('lead'), top, mid };
}

test('Hermes to orchestrator to lead to agents to subagents, and the answers come back up', async () => {
  const f = await setup(), { hermes, orch, lead, top, mid } = await toLead(f);
  assert.match(hermes.task, /comms_crew/);
  assert.equal(orch.parent, hermes.id); assert.equal(lead.parent, orch.id);
  const work = f.crew(lead, [one('Page'), one('Copy', { tool: 'codex' })]); await beat();
  const page = f.runner.find('Page'), copy = f.runner.find('Copy');
  assert.equal(page.parent, lead.id);
  assert.deepEqual([page.agent.tool, page.agent.model, copy.agent.tool, copy.agent.model], ['claude', 'opus', 'codex', undefined], 'a model never follows an agent to another tool');
  assert.deepEqual(page.agent.realm, { workspace: '/w/lead', folders: ['Projects'], tools: ['vault_read'] });
  assert.ok(f.comms.agent(page.agent.id), 'the policy can find it while it runs');
  const help = f.crew(page, [one('Icons')]); await beat();
  const icons = f.runner.find('Icons');
  assert.match(String((await f.crew(icons, [one('x')])).reason), /can't start its own/);
  f.runner.done(icons.id, 'icons done');
  assert.deepEqual(await help, { status: 'ok', answers: [{ role: 'Icons', status: 'ok', answer: 'icons done' }] });
  f.runner.done(page.id, 'page done'); f.runner.done(copy.id, 'copy done');
  assert.deepEqual((await work as any).answers.map((a: any) => a.answer), ['page done', 'copy done']);
  f.runner.done(lead.id, 'built'); assert.equal((await mid as any).answers[0].answer, 'built');
  f.runner.done(orch.id, 'checked'); assert.equal((await top as any).answers[0].answer, 'checked');
  assert.equal(f.comms.agent(page.agent.id), undefined);
  const posts = (await f.comms.messages('dm-hermes')).map(m => m.text);
  assert.deepEqual(posts, ['Build it', 'Handed this to the orchestrator: Plan', 'Handed this to the lead: Run', 'Started 2 agents: Page, Copy', 'built', 'checked'], 'agents answer the lead, not the chat');
});

test('thirty agents: twelve run, the rest wait, and waiting parents leave room for their subagents', async () => {
  const f = await setup(), { lead } = await toLead(f);
  const work = f.crew(lead, Array.from({ length: 30 }, (_, i) => one(`A${i}`))); await beat();
  const agents = () => f.runner.running().filter(j => /^A\d+$/.test(j.agent.role));
  assert.equal(agents().length, LIMITS.running);
  assert.match(String((await f.crew(lead, [one('more')])).reason), /At most 30 agents/);
  const waits = agents().map(a => f.crew(a, [one(`h-${a.agent.role}`)])); await beat();
  assert.match(String((await f.crew(agents()[0], Array.from({ length: 4 }, (_, i) => one(`z${i}`)))).reason), /At most 4 subagents/);
  for (let i = 0; i < 400 && f.runner.running().some(j => /^(A|h-)/.test(j.agent.role)); i++) {
    const kids = f.runner.running().filter(j => j.agent.role.startsWith('h-')), ready = kids.length ? kids : agents();
    f.runner.done(ready[0].id, 'ok'); await new Promise(r => setTimeout(r, 2));
  }
  assert.equal((await Promise.all(waits)).length, 12);
  const { answers } = await work as any;
  assert.equal(answers.length, 30); assert.ok(answers.every((a: any) => a.status === 'ok'), JSON.stringify(answers.find((a: any) => a.status !== 'ok')));
});

test('one Stop ends the whole tree and drops what was still queued', async () => {
  const f = await setup(), { hermes, lead } = await toLead(f);
  void f.crew(lead, Array.from({ length: 30 }, (_, i) => one(`A${i}`))); await beat();
  const before = f.runner.jobs.size;
  assert.equal(await f.comms.stop(hermes.id), true); await beat();
  assert.equal(f.runner.running().length, 0);
  assert.equal(f.runner.jobs.size, before, 'nothing queued starts after a stop');
  assert.equal((await f.comms.overview()).working.length, 0);
  // The places it held are free again.
  const g = await toLead(f); void f.crew(g.lead, Array.from({ length: 30 }, (_, i) => one(`B${i}`))); await beat();
  assert.equal(f.runner.running().filter(j => /^B/.test(j.agent.role)).length, LIMITS.running);
});

test('who may use it: only the crew, one task to the orchestrator and lead, never a local one', async () => {
  const f = await setup();
  await f.comms.post('dm-scout', { text: 'hi' }); await beat();
  assert.match(String((await f.crew(f.runner.find('scout'), [one('x')])).reason), /Use comms_spawn/);
  assert.match(String((await f.crew({ id: 'job-x', agent: def('hermes') }, [one('x')])).reason), /only in a Comms/);
  await f.comms.post('dm-hermes', { text: 'go' }); await beat();
  const hermes = f.runner.find('hermes');
  assert.match(String((await f.crew(hermes, [one('a'), one('b')])).reason), /one task at a time/);
  for (const bad of [undefined, [], [{ role: 'a' }], [one('a', { tool: 'local-general' })], [null]]) assert.equal((await f.crew(hermes, bad)).status, 'error');
  const g = await setup([def('hermes', 'hermes'), def('orchestrator', 'local-general')]);
  await g.comms.post('dm-hermes', { text: 'go' }); await beat();
  assert.match((await g.crew(g.runner.find('hermes'), [one('a')]) as any).answers[0].reason, /stay with Daniel/);
  // The other way round: a local orchestrator or lead may have read local-only notes, and its crew runs in the cloud.
  for (const id of ['orchestrator', 'lead']) {
    const l = await setup([def('orchestrator', id === 'orchestrator' ? 'local-general' : 'claude'), def('lead', id === 'lead' ? 'local-coder' : 'claude')]);
    await l.comms.post(`dm-${id}`, { text: 'go' }); await beat();
    // Raced: without the refusal this waits for the job it wrongly started.
    const r = await Promise.race([l.crew(l.runner.find(id), [one('x')]), beat().then(() => ({ reason: 'started' }))]);
    assert.match(String(r.reason), /local model/, id);
    assert.equal(l.runner.jobs.size, 1);
  }
});

test('limits and trimming', async () => {
  assert.match(crewProblem('helper', 1, { jobs: 160, agents: 30 }, 0)!, /160 jobs/);
  assert.equal(crewProblem('agent', 30, { jobs: 2, agents: 0 }, 0), null);
  assert.match(trimAnswer('x'.repeat(5000), 30), /^x{4000}\n\[Cut here: 1000 more/);
  const s = createSlots(1), got: string[] = [];
  assert.equal(await s.take(() => true), true);
  void s.take(() => true).then(() => got.push('new')); void s.take(() => true, true).then(() => got.push('back')); const dead = s.take(() => false);
  assert.equal(await dead, false);
  s.give(); await beat(); assert.deepEqual(got, ['back']);
});
