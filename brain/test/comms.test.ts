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
// Waits for the routing and posting a post or a job's end set off; jobs still running are left to the test.
let live: { idle(): Promise<void> };
const settle = () => live.idle();

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'comms-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const list = [def('scout', 'Scout'), def('ledger', 'Ledger'), def('coder', 'Coder', 'local-coder'), def('hermes', 'Hermes', 'hermes')];
  const agents = { list: () => list, get: (id: string) => list.find(a => a.id === id), load: async () => {} };
  const runner = fakeRunner();
  const comms = live = createComms({ vault, agents: agents as never, runner: runner as never });
  return { comms, runner, list };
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

test('members: a channel can hold a list of agents; checked at the boundary', async () => {
  const { comms } = await setup();
  const c = await comms.createChannel({ name: 'crew', members: ['scout', 'scout', 'ledger'] });
  assert.deepEqual(c.members, ['scout', 'ledger']);
  await assert.rejects(comms.createChannel({ name: 'ghosts', members: ['ghost'] }), /No agent named ghost/);
  await assert.rejects(comms.createChannel({ name: 'bad', members: 'scout' }), /agent ids/);
  assert.equal((await comms.createChannel({ name: 'open', members: [] })).members, undefined, 'an empty list is everyone');
  assert.deepEqual((await comms.updateChannel('crew', { members: ['coder'] })).members, ['coder']);
  assert.equal((await comms.updateChannel('crew', { members: [] })).members, undefined);
  await assert.rejects(comms.updateChannel('dm-scout', { members: ['scout'] }), /one agent/);
  await assert.rejects(comms.updateChannel('general', { members: ['scout'] }), /every agent/);
});

test('@channel and @here: Daniel wakes a channel’s members, skipping paused agents silently; agents never fan out', async () => {
  const { comms, runner, list } = await setup();
  await comms.createChannel({ name: 'crew', members: ['scout', 'ledger'] });
  await comms.post('crew', { text: '@channel status please' });
  await settle();
  assert.deepEqual(runner.started.map(s => s.agent.id), ['scout', 'ledger']);
  list[1].paused = true;
  await comms.post('crew', { text: 'Quick one @here' });
  await settle();
  assert.deepEqual(runner.started.slice(2).map(s => s.agent.id), ['scout']);
  assert.ok(!(await comms.messages('crew')).some(m => /paused/.test(m.text)), 'no paused notice for a broadcast');
  await comms.post('general', { text: '@HERE hello all' });
  await settle();
  assert.deepEqual(runner.started.slice(3).map(s => s.agent.id), ['scout', 'coder', 'hermes'], 'no list means every unpaused agent');
  await comms.post('general', { text: '@ledger @channel numbers?' });
  await settle();
  assert.ok((await comms.messages('general')).some(m => m.from === 'helios' && m.text === 'Ledger is paused.'), 'a paused agent named by hand still says so');
  const before = runner.started.length;
  await comms.agentPost(ctx('job-m', list[0]), { channel: 'general', text: '@channel update from scout' });
  await settle();
  assert.equal(runner.started.length, before, 'an agent’s @channel wakes nobody');
});

test('edit: Daniel changes only his own live messages; an edit wakes nobody', async () => {
  const { comms, runner } = await setup();
  const mine = await comms.post('dm-scout', { text: 'first draft' });
  await settle();
  runner.end(runner.started[0].id, 'noted');
  await settle();
  const reply = (await comms.messages('dm-scout')).at(-1)!;
  const before = runner.started.length;
  const edited = await comms.updateMessage('dm-scout', mine.id, { text: '  second draft ' });
  assert.equal(edited.text, 'second draft');
  assert.match(edited.edited!, /^\d{4}-/);
  await settle();
  assert.equal(runner.started.length, before, 'an edit wakes nobody');
  assert.equal((await comms.messages('dm-scout')).find(m => m.id === mine.id)!.text, 'second draft');
  await assert.rejects(comms.updateMessage('dm-scout', reply.id, { text: 'mine now' }), /Only your own/);
  await assert.rejects(comms.updateMessage('dm-scout', mine.id, { text: '  ' }), /Write a message/);
  await assert.rejects(comms.updateMessage('dm-scout', mine.id, { text: 'x', pinned: true }), /not both/);
  await assert.rejects(comms.updateMessage('dm-scout', mine.id, {}), /Send text or pinned/);
  await assert.rejects(comms.updateMessage('dm-scout', 'm-0', { text: 'x' }), /No such message/);
  await comms.deleteMessage('dm-scout', mine.id);
  await assert.rejects(comms.updateMessage('dm-scout', mine.id, { text: 'back' }), /was deleted/);
});

test('pins: any message can be pinned; agents read the readable pins first in their briefing', async () => {
  const { comms, runner } = await setup();
  const note = await comms.post('general', { text: 'Budget cap is 500 this month' });
  assert.equal((await comms.updateMessage('general', note.id, { pinned: true })).pinned, true);
  await comms.post('general', { text: '@scout start' });
  await settle();
  assert.match(runner.started.at(-1)!.task, /Pinned in this channel:\n\n\[Daniel\] Budget cap is 500 this month/);
  await comms.post('general', { text: '@coder summarize my journal' });
  await settle();
  runner.end(runner.started.at(-1)!.id, 'PRIVATE SUMMARY');
  await settle();
  const secret = (await comms.messages('general')).at(-1)!;
  await comms.updateMessage('general', secret.id, { pinned: true });
  await comms.post('general', { text: '@scout again' });
  await settle();
  assert.ok(!runner.started.at(-1)!.task.includes('PRIVATE SUMMARY'), 'a pin a cloud agent can’t read stays out');
  await comms.updateMessage('general', note.id, { pinned: false });
  await comms.post('general', { text: '@scout once more' });
  await settle();
  assert.ok(!runner.started.at(-1)!.task.includes('Pinned in this channel'), 'unpinned: no section');
});

test('reactions: Daniel toggles one of the fixed set on any live message', async () => {
  const { comms } = await setup();
  const m = await comms.post('general', { text: 'ship it' });
  assert.deepEqual((await comms.react('general', m.id, '👍')).reactions, { '👍': ['daniel'] });
  await comms.react('general', m.id, '🎉');
  assert.deepEqual((await comms.react('general', m.id, '👍')).reactions, { '🎉': ['daniel'] }, 'the second tap removes it; the other stays');
  assert.equal((await comms.react('general', m.id, '🎉')).reactions, undefined, 'an empty set goes');
  await assert.rejects(comms.react('general', m.id, '🔥'), /Pick a reaction/);
  await assert.rejects(comms.react('general', m.id, 42), /Pick a reaction/);
  assert.equal((await comms.messages('general')).find(x => x.id === m.id)!.reactions, undefined);
});

test('an archived channel’s name can be used again; agents reach the new one by name, and the old messages stay apart', async () => {
  const { comms } = await setup();
  await comms.createChannel({ name: 'drops' }); await comms.post('drops', { text: 'old' }); await comms.archiveChannel('drops');
  const c = await comms.createChannel({ name: 'drops' });
  assert.deepEqual([c.id, c.name], ['drops-2', 'drops']);
  await assert.rejects(comms.createChannel({ name: 'drops' }), /already exists/);
  const agent = def('scout', 'Scout');
  assert.equal((await comms.agentPost(ctx('job-x', agent), { channel: 'drops', text: 'new' })).status, 'ok');
  assert.deepEqual((await comms.agentRead(ctx('job-x', agent), { channel: 'drops' })).messages.map((m: any) => m.text), ['new']);
  assert.deepEqual((await comms.messages('drops')).map((m: any) => m.text), ['old']);
});

test('Helios DM routes only Daniel’s text and preserves sensitivity', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comms-helios-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const calls: unknown[] = [], runner = fakeRunner();
  const comms = createComms({ vault, agents: { list: () => [], get: () => undefined, load: async () => {} } as never, runner: runner as never,
    helios: async (text: string, channel: string, local: boolean) => { calls.push([text, channel, local]); return 'Hello from Helios'; } } as never);
  assert.ok((await comms.overview()).channels.some(c => c.id === 'dm-helios'));
  assert.ok((await comms.overview()).agents.some(a => a.id === 'duet' && !('ready' in a && a.ready)));
  await assert.rejects(comms.post('dm-duet', { text: 'Hello' }), /not connected/i);
  assert.deepEqual(await comms.messages('dm-duet'), []);
  await comms.post('dm-helios', { text: 'Plan this' }); await comms.idle();
  assert.deepEqual(calls, [['Plan this', 'dm-helios', true]]);
  assert.deepEqual((await comms.messages('dm-helios')).map(m => [m.from, m.text]), [['daniel', 'Plan this'], ['helios', 'Hello from Helios']]);
  await comms.agentPost(ctx('job-1', def('scout', 'Scout')), { channel: 'dm-helios', text: '@helios do this' }); await comms.idle();
  assert.equal(calls.length, 1);
});

test('Helios serializes turns and separates project context', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comms-scopes-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const calls: any[] = []; let release!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const comms = createComms({ vault, agents: { list: () => [], get: () => undefined, load: async () => {} } as never, runner: fakeRunner() as never,
    helios: async (text, _channel, _local, context) => { calls.push({ text, context }); if (text === 'first') await gate; return 'answer'; } });
  await comms.post('dm-helios', { text: 'first', scope: 'project:a' });
  await comms.post('dm-helios', { text: 'second', scope: 'project:a' });
  await new Promise(r => setTimeout(r, 10)); assert.equal(calls.length, 1);
  release(); await comms.idle();
  assert.equal(calls[1].context.previousOwnerText, 'first');
  await comms.post('dm-helios', { text: 'other', scope: 'project:b' }); await comms.idle();
  assert.equal(calls[2].context.previousOwnerText, undefined);
  assert.deepEqual(calls[2].context.history, []);
  await assert.rejects(comms.post('general', { text: 'x', scope: 'project:a' }), /scope/);
});

test('Helios reminders stay local and never enter conversation context', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comms-reminder-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const contexts: any[] = [];
  const comms = createComms({ vault, agents: { list: () => [], get: () => undefined, load: async () => {} } as never, runner: fakeRunner() as never,
    helios: async (_text, _channel, _local, context) => { contexts.push(context); return 'answer'; } });
  await comms.remind({ text: 'Review the plan' });
  const reminder = (await comms.messages('dm-helios'))[0];
  assert.deepEqual([reminder.from, reminder.level, reminder.text], ['helios', 'local', 'Review the plan']);
  await comms.post('dm-helios', { text: 'hello' }); await comms.idle();
  assert.deepEqual(contexts[0].history, []);
  await assert.rejects(comms.remind({ text: 'x', thread: 'bad' }), /thread/);
});

test('Helios excludes deleted, memory-derived and other-scope replies from history', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'comms-context-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const contexts: any[] = [];
  const comms = createComms({ vault, agents: { list: () => [], get: () => undefined, load: async () => {} } as never, runner: fakeRunner() as never,
    helios: async (text, _channel, _local, context) => { contexts.push(context); return text === 'private memory' ? 'Recall\n\nMemory supplied · item' : 'reply'; } });
  const gone = await comms.post('dm-helios', { text: 'deleted', scope: 'project:a' }); await comms.idle();
  await comms.deleteMessage('dm-helios', gone.id);
  await comms.post('dm-helios', { text: 'private memory', scope: 'project:a' }); await comms.idle();
  await comms.post('dm-helios', { text: 'correct Topic: fixed', scope: 'project:a' }); await comms.idle();
  await comms.post('dm-helios', { text: 'other project', scope: 'project:b' }); await comms.idle();
  await comms.post('dm-helios', { text: 'next', scope: 'project:a' }); await comms.idle();
  const history = JSON.stringify(contexts.at(-1));
  assert.doesNotMatch(history, /deleted|Recall|correct Topic|other project/);
});
