// Phase 6 final review: one regression test per finding fixed in the fix pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { createPolicy } from '../src/policy.ts';
import { createAgentApi } from '../src/agent-api.ts';
import { createCity } from '../src/city.ts';
import { checkRoutine, setMood } from '../src/routines.ts';
import { ingestHealth } from '../src/connectors/health.ts';
import { seedProjects, projectRecords } from '../src/projects.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parse } from 'yaml';
import { fileURLToPath } from 'node:url';

async function vaultWithAgents() {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'review-')), 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  return { vault, log, agents };
}

test('C1: routine checks, mood and a Health push to the same day at once all land', async () => {
  const { vault } = await vaultWithAgents();
  await vault.write('Pillars/Wellness/Appearance/Routines.md', { id: 'r', type: 'routines', sensitivity: 'local', source: { kind: 'user', ref: 'r' }, morning: ['Cleanser', 'Sunscreen'], night: [] } as never, '');
  await Promise.all([
    checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Cleanser', done: true }),
    checkRoutine(vault, '2026-10-20', { routine: 'morning', step: 'Sunscreen', done: true }),
    setMood(vault, '2026-10-20', { score: 4 }),
    ingestHealth(vault, { data: { metrics: [{ name: 'step_count', units: 'count', data: [{ date: '2026-10-20 00:00:00 -0500', qty: 900 }] }] } }),
  ]);
  const fm = (await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm as any;
  assert.deepEqual([fm.routines.sort(), fm.mood, fm.steps], [['morning:Cleanser', 'morning:Sunscreen'], 4, 900]);
});

test('I2: workspaces live in their own folder under /Users/Shared/Helios/Workspaces, overlap is case-insensitive, and PATCH checks it too', async () => {
  const { vault, log, agents } = await vaultWithAgents();
  const city = createCity({ vault, log, agents, jobs: () => [], nextRun: () => null });
  await city.seed();
  const base = { n: 'Courier', role: 'x', b: 'b-print', fl: 0 };
  for (const ws of ['/', '/Users/danielmastick', '/Users/Shared/Helios', '/Users/Shared/Helios/Workspaces', '/tmp/x'])
    assert.equal((await city.create({ ...base, workspace: ws }) as any).status, 400, ws);
  assert.deepEqual(await city.create({ ...base, workspace: '/users/shared/helios/workspaces/SCOUT/sub' }), { error: 'Workspace overlaps Scout', status: 400 });
  assert.equal(await agents.patch('builder', { realm: { ...agents.get('builder')!.realm, workspace: '/Users/Shared/Helios/Workspaces/scout/x' } }), 'workspace');
  assert.equal(await agents.patch('builder', { realm: { ...agents.get('builder')!.realm, workspace: '/' } }), 'workspace');
  assert.notEqual(await agents.patch('builder', { realm: { ...agents.get('builder')!.realm, workspace: '/Users/Shared/Helios/Workspaces/builder-site' } }), 'workspace');
});

test('I3: Hermes gets no terminal toolset (no CLI skill installs or downloads from a shell)', async () => {
  const { stdout } = await promisify(execFile)('bash', [fileURLToPath(new URL('../../ops/hermes.sh', import.meta.url)), 'config']);
  const toolsets = Object.values(parse(stdout).platform_toolsets).flat() as string[];
  assert.ok(!toolsets.includes('terminal') && !toolsets.includes('skills_hub'));
});

test('I4: Hermes realm folders can’t contain a local folder, and Hermes can’t write a local note', async () => {
  const { vault, log, agents } = await vaultWithAgents();
  const realm = agents.get('hermes')!.realm;
  for (const folders of [['Pillars'], ['.'], [''], ['Projects/../People']]) assert.equal(await agents.patch('hermes', { realm: { ...realm, folders } }), 'local-folder', folders[0]);
  await agents.patch('hermes', { limits: { 'local.write': 'allow' } });
  const events: HeliosEvent[] = []; log.on(e => events.push(e));
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const api = createAgentApi({ vault, log, policy, approvals: createApprovals({ log, agents }) });
  // As if Daniel had given Hermes vault_write and a local folder (hand-edited note): the write is still refused.
  const hermes = { ...agents.get('hermes')!, realm: { ...realm, folders: ['Projects', 'Pillars/Financial'], tools: [...realm.tools, 'vault_write'] } };
  const r = await api.handle('vault_write', { path: 'Pillars/Financial/Accounts/x.md', body: 'x' }, { jobId: 'job-1', agent: hermes, target: 'hermes' });
  assert.equal(r?.status, 'denied');
  await assert.rejects(vault.read('Pillars/Financial/Accounts/x.md'));
  assert.ok(events.some(e => e.type === 'action' && e.agent === 'hermes' && e.outcome === 'fail'));
});

test('allow from now on is offered only on a plain policy prompt', async () => {
  const { vault, log, agents } = await vaultWithAgents();
  await agents.patch('scout', { limits: { read: 'ask' } });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const approvals = createApprovals({ log, agents }), api = createAgentApi({ vault, log, policy, approvals });
  const scout = agents.get('scout')!, agent = { ...scout, tool: 'local-general' as const, realm: { ...scout.realm, folders: ['Projects'], tools: ['vault_read', 'ask_daniel'] } };
  const c = { jobId: 'job-1', agent, target: 'local-general' as const };
  const offered = async (tool: string, input: object) => {
    const answer = api.handle(tool, input, c);
    for (let i = 0; i < 500 && !approvals.pending().length; i++) await new Promise(r => setTimeout(r, 2));
    const p = approvals.pending()[0]; await approvals.decide(p.id, { decision: 'deny' }); await answer;
    return !!p.rememberable;
  };
  assert.equal(await offered('vault_read', { path: 'Projects/a.md' }), true, 'in-realm policy prompt');
  assert.equal(await offered('vault_read', { path: 'Knowledge/a.md' }), false, 'outside the realm');
  assert.equal(await offered('ask_daniel', { question: 'Which brand?' }), false, 'a question');
  assert.equal(await offered('approve', { tool_name: 'Bash', input: { command: 'ls' } }), false, 'Claude permission prompt');
});

test('I5: starter projects are seeded once; a renamed or deleted one doesn’t come back', async () => {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'review-p-')), 'Helios')); await vault.ensureLayout();
  assert.equal(await seedProjects(vault), 12);
  const drone = await vault.read('Projects/Drone/Project.md');
  await vault.write('Projects/Drone Footage/Project.md', drone.fm as never, drone.body);
  const { rm } = await import('node:fs/promises');   // Daniel renames or deletes the whole folder in Finder or Obsidian
  await rm(await vault.resolve('Projects/Drone'), { recursive: true });
  await rm(await vault.resolve('Projects/Sneaker resale'), { recursive: true });
  assert.equal(await seedProjects(vault), 0);
  const ids = (await projectRecords(vault) as any[]).map(p => p.id);
  assert.equal(ids.filter(id => id === 'p-drone').length, 1);
  assert.ok(!ids.includes('p-resale'));
});

test('I6: a staged Apple Watch night (asleep 0, totalSleep and stages) counts its total', async () => {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'review-h-')), 'Helios')); await vault.ensureLayout();
  const night = (p: object) => ({ data: { metrics: [{ name: 'sleep_analysis', units: 'hr', data: [{ date: '2026-10-19 00:00:00 -0500', sleepStart: '2026-10-19 23:00:00 -0500', sleepEnd: '2026-10-20 06:30:00 -0500', ...p }] }] } });
  await ingestHealth(vault, night({ asleep: 0, totalSleep: 7.2, core: 4, deep: 1.2, rem: 2 }));
  assert.equal((await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm.sleepMin, 432);
  await ingestHealth(vault, night({ asleep: 0, core: 4, deep: 1, rem: 2 }));
  assert.equal((await vault.read('Pillars/Wellness/Daily/2026-10-20.md')).fm.sleepMin, 420, 'stages only: their sum');
});

test('a workspace is one folder directly inside Workspaces, as ops/agent-user.sh creates it', async () => {
  const { workspaceProblem } = await import('../src/agents.ts');
  assert.match(String(workspaceProblem('/Users/Shared/Helios/Workspaces/courier/site', [])), /one folder directly inside/);
  assert.match(String(workspaceProblem('/Users/Shared/Helios/Workspaces/has space', [])), /one folder directly inside/);
  assert.equal(workspaceProblem('/Users/Shared/Helios/Workspaces/courier-2', []), null);
});
