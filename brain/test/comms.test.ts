import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { createComms, MAX_HOPS } from '../src/comms.ts';
import type { AgentDef } from '../src/agents.ts';
import type { JobEnd } from '../src/jobs/runner.ts';

const def = (id: string, n: string, tool: AgentDef['tool'] = 'claude'): AgentDef => ({ id, n, b: 'b-hq', fl: 0, role: `${n} role`, tool, realm: { workspace: '/w', folders: [], tools: [] },
  cadence: 'ask', grp: 'ask', builtin: false, limits: {}, paused: false, brief: `${n} brief`, path: `Agents/${id}.md` });

// A runner that records every start and lets the test end each job with an answer.
function fakeRunner() {
  const started: { id: string; agent: AgentDef; task: string; parent?: string }[] = [], ends = new Map<string, (e: JobEnd) => void>(), waits = new Map<string, Promise<JobEnd>>();
  let n = 0;
  return {
    started,
    async startDef(agent: AgentDef, task: string, o: { parent?: string; onCreate?: (id: string) => void } = {}) {
      const id = `job-00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
      waits.set(id, new Promise(ok => ends.set(id, ok)));
      o.onCreate?.(id); started.push({ id, agent, task, parent: o.parent }); return id;
    },
    waitEnd: (id: string) => waits.get(id)!,
    async cancelJob(id: string) { ends.get(id)?.({ outcome: 'cancel' }); return true; },
    end(id: string, text: string) { ends.get(id)!({ outcome: 'done', text }); },
  };
}
const settle = () => new Promise(r => setTimeout(r, 30));

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'comms-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const list = [def('scout', 'Scout'), def('ledger', 'Ledger'), def('coder', 'Coder', 'local-coder'), def('hermes', 'Hermes', 'hermes')];
  const agents = { list: () => list, get: (id: string) => list.find(a => a.id === id), load: async () => {} };
  const runner = fakeRunner();
  return { comms: createComms({ vault, agents: agents as never, runner: runner as never }), runner, list };
}
const ctx = (jobId: string, agent: AgentDef) => ({ jobId, agent, target: agent.tool });

test('channels: #general and a DM per agent exist; new channels are slugged and unique', async () => {
  const { comms } = await setup();
  const o = await comms.overview();
  assert.deepEqual(o.channels.map(c => c.id), ['general', 'dm-scout', 'dm-ledger', 'dm-coder', 'dm-hermes']);
  const c = await comms.createChannel({ name: 'VYCE Launch!', topic: 'Drop plan' });
  assert.equal(c.id, 'vyce-launch');
  await assert.rejects(comms.createChannel({ name: 'vyce launch' }), /already exists/);
  await assert.rejects(comms.createChannel({ name: 'dm-x' }), /name/);
  assert.ok((await comms.overview()).channels.some(x => x.id === 'vyce-launch'));
});

test('a DM wakes its agent and the answer posts back; a channel mention replies in a thread', async () => {
  const { comms, runner } = await setup();
  await comms.post('dm-scout', { text: 'Find three suppliers' });
  await settle();
  assert.equal(runner.started.length, 1);
  assert.equal(runner.started[0].agent.id, 'scout');
  assert.match(runner.started[0].task, /Find three suppliers/);
  assert.equal((await comms.overview()).working.length, 1);
  runner.end(runner.started[0].id, 'Here are three.');
  await settle();
  const dm = await comms.messages('dm-scout');
  assert.deepEqual(dm.map(m => [m.from, m.text, m.thread]), [['daniel', 'Find three suppliers', undefined], ['scout', 'Here are three.', undefined]]);
  assert.equal((await comms.overview()).working.length, 0);

  const root = await comms.post('general', { text: '@ledger what did we spend?' });
  await settle();
  runner.end(runner.started[1].id, 'About $40.');
  await settle();
  const reply = (await comms.messages('general')).at(-1)!;
  assert.equal(reply.from, 'ledger');
  assert.equal(reply.thread, root.id);
});

test('agent-to-agent mentions stop waking after MAX_HOPS', async () => {
  const { comms, runner } = await setup();
  await comms.post('general', { text: '@scout ask ledger' });
  for (let i = 0; i < MAX_HOPS + 1; i++) {
    await settle();
    const last = runner.started.at(-1)!;
    runner.end(last.id, last.agent.id === 'scout' ? '@ledger your turn' : '@scout your turn');
  }
  await settle();
  assert.equal(runner.started.length, MAX_HOPS, 'one wake per hop, then nobody');
});

test('cloud and walled agents never read a local-model agent’s messages', async () => {
  const { comms, runner, list } = await setup();
  await comms.post('general', { text: '@coder summarize my journal' });
  await settle();
  runner.end(runner.started[0].id, 'PRIVATE SUMMARY');
  await settle();
  const local = (await comms.messages('general')).at(-1)!;
  assert.equal(local.level, 'local');
  await comms.post('general', { text: '@hermes and you?', thread: local.thread });
  await settle();
  const hermes = runner.started.at(-1)!;
  assert.equal(hermes.agent.id, 'hermes');
  assert.ok(!hermes.task.includes('PRIVATE SUMMARY'));
  const read = await comms.agentRead(ctx('job-x', list[0]), { channel: 'general' }) as { messages: { text: string }[] };
  assert.ok(!read.messages.some(m => m.text === 'PRIVATE SUMMARY'));
  const coderRead = await comms.agentRead(ctx('job-y', list[2]), { channel: 'general' }) as { messages: { text: string }[] };
  assert.ok(coderRead.messages.some(m => m.text === 'PRIVATE SUMMARY'));
});

test('subagents: parent’s tool and realm, at most four, none of their own, answers posted in the thread', async () => {
  const { comms, runner } = await setup();
  await comms.post('dm-scout', { text: 'research' });
  await settle();
  const parent = runner.started[0];
  assert.deepEqual(await comms.spawn(ctx('job-unknown', parent.agent), { role: 'r', task: 't' }), { status: 'error', reason: 'comms_spawn works only in a Comms conversation' });
  const first = comms.spawn(ctx(parent.id, parent.agent), { role: 'researcher', task: 'look it up' });
  await settle();
  const sub = runner.started.at(-1)!;
  assert.equal(sub.parent, parent.id);
  const w = (await comms.overview()).working.find(x => x.job === sub.id)!;
  assert.equal(w.parent, parent.id);
  assert.ok(Date.parse(w.since) > 0);
  assert.equal(sub.agent.tool, 'claude');
  assert.equal(sub.agent.n, 'Scout › researcher');
  assert.ok(comms.agent(sub.agent.id), 'the policy can find the subagent while it runs');
  assert.match(String((await comms.spawn(ctx(sub.id, sub.agent), { role: 'x', task: 'y' })).reason), /can't start its own/);
  for (let i = 0; i < 3; i++) void comms.spawn(ctx(parent.id, parent.agent), { role: `r${i}`, task: 't' });
  await settle();
  assert.match(String((await comms.spawn(ctx(parent.id, parent.agent), { role: 'fifth', task: 't' })).reason), /At most 4/);
  runner.end(sub.id, 'found it');
  assert.deepEqual(await first, { status: 'ok', answer: 'found it' });
  const posted = (await comms.messages('dm-scout')).filter(m => m.sub === sub.agent.id).map(m => [m.name, m.text]);
  assert.deepEqual(posted, [['Scout', 'Started a subagent: researcher'], ['Scout › researcher', 'found it']]);
});

test('input is checked at the boundary', async () => {
  const { comms } = await setup();
  await assert.rejects(comms.post('nope', { text: 'x' }), /No such channel/);
  await assert.rejects(comms.post('../etc', { text: 'x' }), /No such channel/);
  await assert.rejects(comms.post('general', { text: '  ' }), /Write a message/);
  await assert.rejects(comms.post('general', { text: 'x', thread: 'm-00000000-0000-0000-0000-000000000000' }), /No such thread/);
  assert.equal((await comms.agentPost(ctx('job-z', def('scout', 'Scout')), { channel: 'general', text: '' })).status, 'error');
});

test('channels can be renamed, re-topiced and archived; #general and DMs can’t be archived', async () => {
  const { comms } = await setup();
  await comms.createChannel({ name: 'drops' });
  const c = await comms.updateChannel('drops', { name: 'Fall Drops', topic: 'Capsule two' });
  assert.deepEqual([c.id, c.name, c.topic], ['drops', 'fall-drops', 'Capsule two']);
  assert.equal((await comms.updateChannel('general', { topic: 'Everyone' })).topic, 'Everyone');
  assert.equal((await comms.overview()).channels.find(x => x.id === 'general')!.topic, 'Everyone', 'an edited seed channel is saved');
  await assert.rejects(comms.updateChannel('dm-scout', { name: 'x' }), /keeps its agent/);
  await assert.rejects(comms.archiveChannel('general'), /can’t be archived/);
  await assert.rejects(comms.archiveChannel('dm-scout'), /can’t be archived/);
  await comms.post('drops', { text: 'kept' });
  await comms.archiveChannel('drops');
  assert.ok(!(await comms.overview()).channels.some(x => x.id === 'drops'));
  assert.equal((await comms.messages('drops'))[0].text, 'kept', 'archiving loses nothing');
  await assert.rejects(comms.post('drops', { text: 'x' }), /archived/);
});

test('Daniel deletes only his own messages; agents and search never see them', async () => {
  const { comms, runner, list } = await setup();
  const mine = await comms.post('dm-scout', { text: 'secret plan alpha' });
  await settle();
  runner.end(runner.started[0].id, 'alpha noted');
  await settle();
  const reply = (await comms.messages('dm-scout')).at(-1)!;
  await assert.rejects(comms.deleteMessage('dm-scout', reply.id), /Only your own/);
  await comms.deleteMessage('dm-scout', mine.id);
  const gone = (await comms.messages('dm-scout')).find(m => m.id === mine.id)!;
  assert.deepEqual([gone.deleted, gone.text], [true, '']);
  assert.deepEqual((await comms.search('alpha')).map(m => m.text), ['alpha noted']);
  assert.equal((await comms.search('alpha'))[0].channelName, 'Scout');
  const read = await comms.agentRead(ctx('job-q', list[0]), { channel: 'dm-scout' }) as { messages: { id: string }[] };
  assert.ok(!read.messages.some(m => m.id === mine.id));
  assert.deepEqual(await comms.search('a'), [], 'one letter searches nothing');
});
