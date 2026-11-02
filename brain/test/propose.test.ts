// Task 11: team proposals. A scored heuristic over the task's kind, sensitivity, connectivity, caps and past runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proposeTeam, taskKind, type TeamRun } from '../src/harness/propose.ts';
import type { Team } from '../src/harness/teams.ts';

const member = (role: string, model: any, tools = ['read_file'], review: any = 'none') => ({ role, model, tools, mode: 'default' as const, review });
const TEAMS: Team[] = [
  { name: 'web-build', when: 'Building or changing a website or web app: pages, components, forms, styling, tests.', orchestrator: { model: 'Claude' },
    members: [member('builder', 'Local coder', ['read_file', 'write_file', 'bash'], 'full'), member('tester', 'Codex', ['read_file', 'bash'])] },
  { name: 'code-fix', when: 'Fixing bugs in code and adding tests.', orchestrator: { model: 'Codex' }, members: [member('fixer', 'Claude', ['read_file', 'edit_file'])] },
  { name: 'research', when: 'Finding out about a topic from the offline libraries, then writing it up.', orchestrator: { model: 'Claude' },
    members: [member('researcher', 'Auto', ['knowledge_search']), member('writer', 'Claude', ['write_file'])] },
];
const ctx = { cwd: '/w', sensitivity: 'cloud' as const, internet: true, caps: { capped: () => false } };
const now = new Date('2026-11-02T12:00:00Z');
const models = (t: Team) => [t.orchestrator.model, ...t.members.map(m => m.model)];

test('the task kind comes from its words and file types', () => {
  assert.equal(taskKind('fix the null check in src/api.ts and add a test'), 'code');
  assert.equal(taskKind('review the auth changes for risky code'), 'review');
  assert.equal(taskKind('find out how solid-state batteries compare'), 'research');
  assert.equal(taskKind('draft a report on the season'), 'writing');
});

test('a code task proposes a code team and says why', () => {
  const p = proposeTeam('add a booking form component to the site', ctx, TEAMS, [], now);
  assert.equal(p.team.name, 'web-build'); assert.ok(p.why.some(w => /code task/i.test(w)));
});

test('offline, every member runs on a local model, and the proposal says so', () => {
  const p = proposeTeam('add a booking form component to the site', { ...ctx, internet: false }, TEAMS, [], now);
  assert.ok(models(p.team).every(m => m.startsWith('Local')), models(p.team).join());
  assert.equal(p.team.members.find(m => m.role === 'tester')!.model, 'Local coder', 'a member with bash or edits gets the coder');
  assert.ok(p.why.some(w => /offline/i.test(w)));
});

test('a local-sensitivity task never proposes Claude or Codex; a capped model moves to local', () => {
  const p = proposeTeam('fix the null check in src/api.ts', { ...ctx, sensitivity: 'local' }, TEAMS, [], now);
  assert.ok(!models(p.team).some(m => m === 'Claude' || m === 'Codex'));
  const capped = proposeTeam('add a booking form component', { ...ctx, caps: { capped: (t: string) => t === 'codex' } }, TEAMS, [], now);
  assert.equal(capped.team.members.find(m => m.role === 'tester')!.model, 'Local coder');
  assert.equal(capped.team.orchestrator.model, 'Claude');
  assert.ok(capped.why.some(w => /Codex is at its limit/.test(w)));
});

test('three recent failures on code tasks rank a team below one with none; old failures do not count', () => {
  const fail = (team: string, daysAgo: number): TeamRun => ({ team, kind: 'code', outcome: 'error', at: new Date(+now - daysAgo * 864e5).toISOString() });
  const runs = [fail('web-build', 1), fail('web-build', 2), fail('web-build', 3)];
  const p = proposeTeam('fix the null check in src/api.ts and add a test', ctx, TEAMS, runs, now);
  assert.equal(p.team.name, 'code-fix'); assert.ok(p.why.some(w => /web-build failed 3 times/.test(w)));
  const old = [fail('code-fix', 40), fail('code-fix', 41), fail('code-fix', 42)];
  assert.equal(proposeTeam('fix the null check in src/api.ts and add a test', ctx, TEAMS, [...runs, ...old], now).team.name, 'code-fix', 'counted, the old ones would tie it with web-build');
});

test('a team session records each turn as a team run; a proposal is saved as the proposal team, and a member’s model can be changed', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { Vault } = await import('../src/vault.ts'); const { EventLog } = await import('../src/log.ts'); const { Index } = await import('../src/index-db.ts');
  const { createHarness } = await import('../src/harness/session.ts'); const { createTeams } = await import('../src/harness/teams.ts');
  const dir = await mkdtemp(join(tmpdir(), 'propose-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), tm = createTeams({ vault, tools: () => ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search'] }); await tm.seed();
  const h = await createHarness({ vault, index: new Index(':memory:'), log, dataDir: dir, teams: tm,
    propose: async (task: string) => proposeTeam(task, ctx, (await tm.list()).filter((x): x is Team => !('error' in x)), [], now),
    backendFactory: () => ({ async *turn() { yield { t: 'text' as const, v: 'done' }; }, close() {} }) });
  t.after(async () => { await h.close(); await rm(dir, { recursive: true, force: true }); });
  const { id } = await h.create({ cwd: dir, backend: 'Claude', mode: 'default', team: 'web-build' } as never);
  await h.send(id, 'fix the bug in src/a.ts');
  for (let i = 0; i < 200 && !(await log.all()).some(e => e.type === 'team-run'); i++) await new Promise(r => setTimeout(r, 10));
  const run = (await log.all()).find(e => e.type === 'team-run') as any;
  assert.deepEqual([run.team, run.kind, run.outcome], ['web-build', 'code', 'success']);
  const p = await h.propose('add a booking form component to the site', dir);
  assert.equal(p.team.name, 'proposal'); assert.ok(p.why.length);
  assert.equal((await tm.get('proposal')).members[0].role, 'builder');
  const edited = await h.setTeamModel('proposal', 'builder', 'Claude');
  assert.equal(edited.members[0].model, 'Claude');
  await assert.rejects(h.setTeamModel('proposal', 'builder', 'GPT-9'), /model is one of/);
  await assert.rejects(h.setTeamModel('proposal', 'nobody', 'Claude'), /No member nobody/);
});
