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
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'agents-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault);
  return { dir, vault, log, agents: createAgents({ vault, log }) };
}
const today = async (log: EventLog) => log.all(); // every day's file, so a midnight crossing can't hide an event

test('seeding twice creates the 13 canon agents, Hermes, the orchestrator and the lead once', async () => {
  const { vault, agents } = await setup();
  assert.equal(await agents.seed(), 16);
  const first = await vault.read('Agents/herald.md');
  assert.equal(await agents.seed(), 0);
  assert.equal((await vault.list('Agents')).length, 16);
  assert.equal((await vault.read('Agents/herald.md')).fm.updated, first.fm.updated);
  await agents.load();
  assert.equal(agents.get('herald')?.cadence, 'daily 05:30');
  assert.equal(agents.list().length, 16);
  // Floors index the building's floor list in the Agent city (app/sections/agents.js FLOORS), from 0.
  const floors = Object.fromEntries(agents.list().map(a => [a.id, `${a.b}/${a.fl}`]));
  assert.deepEqual(floors, { sketch: 'b-clothing/0', scout: 'b-clothing/1', ledger: 'b-clothing/1', lister: 'b-print/0', builder: 'b-print/1',
    tailor: 'b-career/0', recruiter: 'b-career/0', reader: 'b-research/0', scribe: 'b-research/0',
    triage: 'b-hq/0', herald: 'b-hq/0', sync: 'b-hq/1', librarian: 'b-hq/2', hermes: 'b-hermes/0', orchestrator: 'b-hq/1', lead: 'b-hq/1' });
});

test('Ledger reads Financial in its realm, but a saved money.move limit is ignored', async () => {
  const { log, agents } = await setup();
  await agents.seed(); await agents.load();
  assert.ok(agents.get('ledger')!.realm.folders.includes('Pillars/Financial'));
  await agents.patch('ledger', { limits: { 'money.move': 'allow', 'local.write': 'ask' } });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  assert.equal(policy.decision(agents.get('ledger'), 'money.move'), 'deny');
  assert.equal(policy.decision(agents.get('ledger'), 'local.write'), 'ask');
});

test('a reload that read the notes before a save never puts the old limits back', async () => {
  const { vault, agents } = await setup();
  await agents.seed(); await agents.load();
  let release!: () => void; const gate = new Promise<void>(r => { release = r; });
  const list = vault.list.bind(vault);
  vault.list = (async (...a: Parameters<typeof list>) => { const notes = await list(...a); await gate; return notes; }) as typeof vault.list;
  const reloading = agents.load();
  await new Promise(r => setTimeout(r, 50));   // the reload has read every note and waits
  const saving = agents.patch('scout', { limits: { 'local.write': 'allow' } });
  await new Promise(r => setTimeout(r, 50));
  release(); await Promise.all([reloading, saving]);
  assert.equal(agents.get('scout')?.limits['local.write'], 'allow', 'Allow from now on survives a reload that overlapped it');
});

test('an agent note with an unknown tool is skipped with a warn event', async () => {
  const { vault, log, agents } = await setup();
  await vault.write('Agents/rogue.md', { id: 'rogue', type: 'agent', sensitivity: 'cloud', source: { kind: 'user', ref: 'Agents/rogue.md' },
    n: 'Rogue', b: 'b-hq', fl: 1, role: 'x', tool: 'gpt-api', realm: { workspace: '/tmp/x', folders: [], tools: [] }, cadence: 'ask', grp: 'ask',
    builtin: false, limits: {}, paused: false } as never, 'Brief.\n');
  await agents.load();
  assert.equal(agents.get('rogue'), undefined);
  assert.ok((await today(log)).some(e => e.type === 'warn' && /rogue/i.test(e.title)));
});

test('PATCH /api/agents/:id pauses an agent and logs a pause run', async t => {
  const { dir, vault, log, agents } = await setup();
  await agents.seed(); await agents.load();
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), agents, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  const patch = (body: unknown) => mac.req('PATCH', '/api/agents/scout', body, { origin: `http://${host}` });

  assert.equal((await patch({ tool: 'codex' })).status, 400);
  assert.equal((await patch({ cadence: 'whenever' })).status, 400);
  const r = await patch({ paused: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.paused, true);
  assert.equal((await vault.read('Agents/scout.md')).fm.paused, true);
  assert.equal(agents.get('scout')?.paused, true);
  assert.ok((await today(log)).some(e => e.type === 'run' && e.agent === 'scout' && e.outcome === 'pause'));
  assert.equal((index.list('agents') as any[]).find(a => a.id === 'scout').paused, true);
});
