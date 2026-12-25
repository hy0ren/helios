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
    [[0, 'Inbox & briefing', ['herald', 'triage']], [1, 'Tool configuration', ['lead', 'orchestrator', 'sync']], [2, 'Knowledge vault', ['librarian']]]);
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

test('a new agent can open a new building in a rendered style, with a new floor', async () => {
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
  const layout = { buildings: [], agents: { courier: { b: 'b-print', fl: 1 } }, links: [] };
  assert.equal((await mac.req('POST', '/api/city', layout, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await new Client(srv.url, host).req('POST', '/api/city', layout, { origin: `http://${host}` })).status, 401);
  assert.equal((await mac.req('POST', '/api/city', layout, { origin: `http://${host}` })).status, 200);
  assert.equal((index.list('agents') as any[]).find(a => a.id === 'courier').fl, 1, 'the index follows a move');
});

test('agent records carry the brain policy decision for every action (the permissions page)', async () => {
  const { vault, agents } = await setup();
  await agents.patch('scout', { limits: { send: 'allow', 'money.move': 'allow' } });
  const { agentRecord } = await import('../src/agents.ts');
  const perms = async (id: string) => (agentRecord(await vault.read(`Agents/${id}.md`)) as any).perms;
  assert.deepEqual(await perms('scout'), { read: 'allow', draft: 'allow', 'local.write': 'allow', send: 'allow', 'calendar.write': 'ask', install: 'ask', purchase: 'deny', 'money.move': 'deny', delete: 'ask', publish: 'ask' });
  assert.equal((await perms('recruiter')).send, 'deny');
});

test('every agent gets its workspace, built-in ones too, and one failure doesn\'t stop the rest', async () => {
  const { vault, log, agents } = await setup();
  const made: string[][] = [];
  const city = createCity({ vault, log, agents, jobs: () => [], nextRun: () => null,
    makeWorkspace: async (id, ws, tool) => { if (id === 'scout') throw Error('refused'); made.push([id, ws, tool]); } });
  assert.deepEqual(await city.workspaces(), ['scout: refused']);
  assert.equal(made.length, agents.list().length - 1);
  assert.deepEqual(made.find(m => m[0] === 'ledger'), ['ledger', '/Users/Shared/Helios/Workspaces/ledger', agents.get('ledger')!.tool]);
});

test('a new agent can run on any tool the dialog offers', async () => {
  const { city } = await setup();
  for (const tool of ['claude', 'codex', 'cursor', 'opencode', 'hermes', 'local-coder', 'local-general']) {
    const r = await city.create({ n: `Agent ${tool}`, role: 'Help', tool, b: 'b-hq', fl: 0 }) as any;
    assert.equal(r.error, undefined, tool);
  }
});

const layoutOf = async (city: any, agents: any) => ({ buildings: (await city.buildings()).map((b: any) => ({ id: b.id, style: b.style, floors: b.floors.map((f: any) => ({ task: f.task, project: f.project })) })),
  agents: Object.fromEntries(agents.list().map((a: any) => [a.id, { b: a.b, fl: a.fl }])), links: [] as any[] });

test('Agent city edits save: style, floors, moves and connections, and a new agent keeps the connections', async () => {
  const { city, agents, vault } = await setup();
  const l = await layoutOf(city, agents), print = l.buildings.find((b: any) => b.id === 'b-print')!;
  print.style = 'spire'; print.floors.push({ task: 'Darkroom', project: 'Photography' });
  const who = agents.list()[0].id; l.agents[who] = { b: 'b-print', fl: 2 };
  l.links = [{ f: who, t: agents.list()[1].id, what: 'Print orders' }];
  assert.deepEqual(await city.layout(l), { moved: [who] });
  const saved = (await city.buildings()).find(b => b.id === 'b-print')!;
  assert.equal(saved.style, 'spire'); assert.deepEqual(saved.floors[2], { fl: 2, task: 'Darkroom', project: 'Photography' });
  assert.deepEqual([agents.get(who)!.b, agents.get(who)!.fl], ['b-print', 2]);
  assert.equal((await vault.read(agents.get(who)!.path)).fm.fl, 2);
  await city.create({ n: 'Later', role: 'x', b: 'b-hq', fl: 0 });
  assert.equal((await city.links()).length, 1, 'adding an agent keeps connections');
});

test('a layout can\'t strand an agent, invent a style, or wipe what it doesn\'t mention', async () => {
  const { city, agents } = await setup();
  const base = await layoutOf(city, agents), who = agents.list()[0];
  const noFloor = structuredClone(base); noFloor.agents[who.id] = { b: who.b, fl: 99 };
  assert.equal(((await city.layout(noFloor)) as any).status, 409);
  const unmentioned = structuredClone(base); unmentioned.agents = {}; unmentioned.buildings.find((b: any) => b.id === who.b)!.floors = [{ task: 'Only' }];
  if (who.fl > 0) assert.equal(((await city.layout(unmentioned)) as any).status, 409, 'an unlisted agent still counts');
  const style = structuredClone(base); style.buildings[0].style = 'castle';
  assert.equal(((await city.layout(style)) as any).error, 'Unknown building style');
  const partial = structuredClone(base); partial.buildings = [partial.buildings[0]]; partial.agents = {};
  await city.layout(partial);
  assert.equal((await city.buildings()).length, base.buildings.length, 'a building this device hasn\'t seen survives');
});

test('a building can be built on its own and deleted once empty; HQ stays', async () => {
  const { city } = await setup();
  assert.equal(((await city.addBuilding({ name: 'Annex', style: 'castle', floor: { task: 'Desk' } })) as any).error, 'Unknown building style');
  assert.equal(((await city.addBuilding({ name: 'Annex', style: 'slab' })) as any).status, 400);
  const r = await city.addBuilding({ name: 'Annex', style: 'slab', floor: { task: 'Desk', project: 'Side work' } }) as any;
  assert.equal(r.id, 'b-annex'); assert.deepEqual((await city.buildings()).find(b => b.id === r.id)!.floors, [{ fl: 0, task: 'Desk', project: 'Side work' }]);
  assert.equal(((await city.addBuilding({ name: 'annex', style: 'slab', floor: { task: 'x' } })) as any).status, 409);
  assert.match(((await city.removeBuilding('b-print')) as any).error, /Move or delete/);
  assert.equal(((await city.removeBuilding('b-hq')) as any).status, 409);
  assert.deepEqual(await city.removeBuilding(r.id), { ok: true });
  assert.equal((await city.buildings()).some(b => b.id === r.id), false);
});

test('an agent already off the map can\'t block edits, and its missing built-in building comes back', async () => {
  const { city, agents, vault } = await setup();
  const note = await vault.read('System/Buildings.md');
  await vault.write(note.path, { ...note.fm, buildings: (note.fm.buildings as any[]).filter(b => b.id !== 'b-hermes') } as never, note.body);
  const l = await layoutOf(city, agents); delete l.agents.hermes;
  l.buildings.find((b: any) => b.id === 'b-print')!.floors.push({ task: 'Darkroom' });
  assert.deepEqual(await city.layout(l), { moved: [] }, 'this used to refuse every edit');
  await city.seed();
  assert.ok((await city.buildings()).some(b => b.id === 'b-hermes'), 'hermes is back on the map');
});

test('a building with an empty floor entry is dropped instead of crashing the city', async () => {
  const { vault, city } = await setup();
  const n = await vault.read('System/Buildings.md');
  await vault.write('System/Buildings.md', { ...n.fm, buildings: [...(n.fm.buildings as any[]), { id: 'b-broken', name: 'Broken', style: 'clothing', floors: [null] }] } as never, n.body);
  const view = await city.view();
  assert.ok(!view.some(b => b.id === 'b-broken'));
  assert.ok(view.some(b => b.id === 'b-hq'));
});
