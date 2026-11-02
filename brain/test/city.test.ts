import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { createCity } from '../src/city.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup(o: { jobs?: object[]; nextRun?: (id: string) => string | null; made?: string[] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'city-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  const approvals = createApprovals({ log, agents });
  const city = createCity({ vault, log, agents, approvals, jobs: () => o.jobs ?? [], nextRun: o.nextRun ?? (() => null),
    makeWorkspace: async id => { o.made?.push(id); } });
  await city.seed();
  return { dir, vault, log, agents, approvals, city };
}

const job = (agentId: string, st: string, t: string) => ({ id: `job-${agentId}`, agentId, st, t, prog: 'Step 2', steps: 2 });

test('the city groups the seeded agents by building and floor', async () => {
  const { city } = await setup();
  const view = await city.view();
  assert.deepEqual(view.map(b => [b.id, b.style]), [['b-clothing', 'clothing'], ['b-print', 'print'], ['b-career', 'career'], ['b-research', 'research'], ['b-hq', 'hq'], ['b-hermes', 'research']]);
  const hq = view.find(b => b.id === 'b-hq')!;
  assert.deepEqual(hq.floors.map(f => [f.fl, f.task, f.agents.map(a => a.id).sort()]),
    [[0, 'Inbox & briefing', ['herald', 'triage']], [1, 'Tool configuration', ['sync']], [2, 'Knowledge vault', ['librarian']]]);
  assert.equal(hq.floors[0].agents[0].s, 'sched');
});

test('an agent waiting on an approval is need; a running job is run with its task; paused is off', async () => {
  const { city, approvals, agents } = await setup({ jobs: [job('scout', 'run', 'Price 14 brands'), job('builder', 'done', 'Old work')] });
  await approvals.ask({ agent: 'ledger', action: 'send', detail: 'supplier email', why: 'Ask for a quote' });
  await agents.patch('reader', { paused: true });
  const all = (await city.view()).flatMap(b => b.floors.flatMap(f => f.agents));
  const by = (id: string) => all.find(a => a.id === id)!;
  assert.equal(by('ledger').s, 'need');
  assert.equal(by('scout').s, 'run');
  assert.equal(by('scout').task, 'Price 14 brands');
  assert.equal(by('builder').s, 'sched');
  assert.equal(by('reader').s, 'off');
  assert.equal(by('reader').paused, true);
});

test('Schedules: each agent carries its next run from the scheduler', async () => {
  const { city } = await setup({ nextRun: id => id === 'agent-scribe' ? '2026-11-01T02:00:00.000Z' : id === 'herald-daily' ? '2026-11-01T10:30:00.000Z' : null });
  const all = (await city.view()).flatMap(b => b.floors.flatMap(f => f.agents));
  assert.equal(all.find(a => a.id === 'scribe')!.next, '2026-11-01T02:00:00.000Z');
  assert.equal(all.find(a => a.id === 'herald')!.next, '2026-11-01T10:30:00.000Z');
  assert.equal(all.find(a => a.id === 'builder')!.next, null);
});

test('creating an agent writes its note and workspace; overlaps, duplicates and unknown buildings are refused', async () => {
  const made: string[] = [];
  const { city, agents, vault } = await setup({ made });
  const base = { n: 'Courier', role: 'Ship the print orders', b: 'b-print', fl: 0 };

  assert.deepEqual(await city.create({ ...base, workspace: '/Users/Shared/Helios/Workspaces/builder/site' }), { error: 'Workspace overlaps Builder', status: 400 });
  assert.deepEqual(await city.create({ ...base, workspace: '/Users/Shared/Helios/Workspaces' }), { error: 'Workspaces are folders inside /Users/Shared/Helios/Workspaces', status: 400 });
  assert.deepEqual(await city.create({ ...base, n: 'Scout' }), { error: 'An agent called scout exists', status: 409 });
  assert.deepEqual(await city.create({ ...base, b: 'b-nowhere' }), { error: 'Unknown building', status: 400 });
  assert.deepEqual(await city.create({ ...base, fl: 7 }), { error: 'Unknown floor', status: 400 });
  assert.deepEqual(made, []);

  const r = await city.create(base) as { agent: { id: string } };
  assert.equal(r.agent.id, 'courier');
  assert.deepEqual(made, ['courier']);
  const def = agents.get('courier')!;
  assert.equal(def.realm.workspace, '/Users/Shared/Helios/Workspaces/courier');
  assert.equal(def.builtin, false);
  assert.equal(def.tool, 'claude');
  assert.equal((await vault.read('Agents/courier.md')).fm.b, 'b-print');
});

test('a new agent can open a new building in one of the five styles, with a new floor', async () => {
  const { city } = await setup();
  assert.deepEqual(await city.create({ n: 'Tutor', role: 'Tutoring prices', building: { name: 'Ivy West', style: 'castle' }, floor: { task: 'Pricing' } }),
    { error: 'Unknown building style', status: 400 });
  const r = await city.create({ n: 'Tutor', role: 'Tutoring prices', building: { name: 'Ivy West', style: 'career' }, floor: { task: 'Pricing' } }) as any;
  assert.equal(r.agent.b, 'b-ivy-west');
  const b = (await city.view()).find(x => x.id === 'b-ivy-west')!;
  assert.equal(b.style, 'career');
  assert.deepEqual(b.floors.map(f => [f.fl, f.task, f.agents.map(a => a.id)]), [[0, 'Pricing', ['tutor']]]);
});

test('GET /api/city and POST /api/agents over a passkey session', async t => {
  const { dir, vault, log, agents, approvals, city } = await setup();
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), agents, approvals, city, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());

  const got = await mac.req('GET', '/api/city');
  assert.equal(got.status, 200);
  assert.equal(got.body.length, 6);
  const post = (body: unknown) => mac.req('POST', '/api/agents', body, { origin: `http://${host}` });
  assert.equal((await post({ n: 'Courier', role: 'x', b: 'b-print', fl: 0, workspace: '/Users/Shared/Helios/Workspaces/scout/x' })).body.error, 'Workspace overlaps Scout');
  assert.equal((await post({ n: 'Courier', role: 'x', b: 'b-print', fl: 0, tool: 'gpt-api' })).status, 400);
  const ok = await post({ n: 'Courier', role: 'Ship orders', b: 'b-print', fl: 0 });
  assert.equal(ok.status, 201);
  assert.ok((index.list('agents') as any[]).some(a => a.id === 'courier'));
});

test('agent records carry the brain policy decision for every action (the permissions page)', async () => {
  const { vault, agents } = await setup();
  await agents.patch('scout', { limits: { send: 'allow', 'money.move': 'allow' } });
  const { agentRecord } = await import('../src/agents.ts');
  const perms = async (id: string) => (agentRecord(await vault.read(`Agents/${id}.md`)) as any).perms;
  assert.deepEqual(await perms('scout'), { read: 'allow', draft: 'allow', 'local.write': 'allow', send: 'allow', 'calendar.write': 'ask', install: 'ask', purchase: 'deny', 'money.move': 'deny', delete: 'ask', publish: 'ask' });
  assert.equal((await perms('recruiter')).send, 'deny');
});
