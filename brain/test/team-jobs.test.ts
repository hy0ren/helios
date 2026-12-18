// CLI Task 12: background team runs. The team runs as an agent user in its own workspace; the project goes in as a tar,
// the result comes back as a patch, and the original folder is never written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, readFile, readdir, stat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { createAgents } from '../src/agents.ts';
import { createRunner } from '../src/jobs/runner.ts';
import { foldJobs } from '../src/jobs/store.ts';
import { createTeamRuns } from '../src/jobs/team-run.ts';
import { createTeams } from '../src/harness/teams.ts';
import { createApprovals } from '../src/approvals.ts';
import { createPolicy } from '../src/policy.ts';
import { createAgentApi } from '../src/agent-api.ts';

const FAKE = fileURLToPath(new URL('./fixtures/jobs/fake-cli.mjs', import.meta.url));
const PATCH = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one\n+two\n';

async function setup(t: any, scenario: (i: number) => string = () => 'ok', o: { sensitivity?: 'cloud' | 'local'; failDiff?: boolean } = {}) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'team-jobs-')));   // git reports real paths
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log }); await agents.seed(); await agents.load();
  const events: HeliosEvent[] = []; log.on(e => events.push(e));
  const repo = join(dir, 'project'); execFileSync('git', ['init', '-q', repo]);
  await writeFile(join(repo, 'a.txt'), 'one\n'); await writeFile(join(repo, '.gitignore'), 'secret.env\n'); await writeFile(join(repo, 'secret.env'), 'TOKEN=x\n');
  execFileSync('git', ['-C', repo, 'add', '-A']); execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one']);
  await writeFile(join(repo, 'new.txt'), 'untracked\n');
  const calls: { args: string[] }[] = [], children: ReturnType<typeof spawn>[] = [], execs: string[][] = [], made: string[][] = [], tarListings: string[][] = [];
  t.after(() => children.forEach(c => c.kill('SIGKILL')));   // a failed test never leaves a fake agent running
  const runner = createRunner({ log, agents, caps: { capped: () => false, hit() {} }, jobsDir: join(dir, 'jobs'), url: 'http://127.0.0.1:4100', mcp: { command: '/node', args: ['/mcp.ts'] },
    spawn: (_cmd, args) => { calls.push({ args }); const c = spawn(process.execPath, [FAKE, scenario(calls.length - 1), '/ws'], { stdio: ['pipe', 'pipe', 'pipe'] }); children.push(c); return c; },
    exec: async args => { execs.push(args); } });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id) ?? teamRuns.agent(id));
  const approvals = createApprovals({ log, agents, jobs: runner });
  const teams = createTeams({ vault, tools: () => ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search'] }); await teams.seed();
  const makeTeamRuns = () => createTeamRuns({ runner, teams, log, jobsDir: join(dir, 'jobs'), dataDir: join(dir, 'data'),
    makeWorkspace: async (id, path, user) => { made.push([id, path, user]); },
    exec: async argv => {
      execs.push(argv);
      if (argv.includes('/usr/bin/tar')) tarListings.push(execFileSync('tar', ['-tf', argv[argv.indexOf('-xf') + 1]], { encoding: 'utf8' }).split('\n').filter(Boolean).sort());
    },
    execOut: async argv => { execs.push(argv); if (o.failDiff && argv.includes('diff')) throw new Error('diff failed'); return argv.includes('diff') ? PATCH : ''; },
    sensitivityOf: async () => o.sensitivity ?? 'cloud' });
  const teamRuns = makeTeamRuns();
  const until = async (fn: () => boolean | Promise<boolean>) => { for (let i = 0; i < 300 && !await fn(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(await fn(), 'timed out'); };
  const job = (id: string) => foldJobs(events).jobs.get(id);
  const api = createAgentApi({ vault, log, policy, approvals, delegate: teamRuns.delegate });
  const snapshot = async () => JSON.stringify(await Promise.all((await readdir(repo)).sort().map(async f => [f, f === '.git' ? (await stat(join(repo, f))).mtimeMs : await readFile(join(repo, f), 'utf8')])));
  return { dir, repo, runner, teamRuns, makeTeamRuns, calls, children, execs, made, tarListings, events, until, job, approvals, api, snapshot };
}

test('a background team run is a job owned by helios-agent in its own workspace, and never touches the original folder', async t => {
  const f = await setup(t); const before = await f.snapshot();
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'add a booking form', cwd: f.repo });
  const [, ws, user] = f.made[0];
  assert.match(ws, /^\/Users\/Shared\/Helios\/Workspaces\/team-[0-9a-f]{8}$/); assert.equal(user, 'helios-agent');
  assert.deepEqual(f.calls[0].args.slice(0, 3), ['-n', '-u', 'helios-agent']);
  const tar = f.execs.find(a => a.includes('/usr/bin/tar'))!;
  assert.deepEqual(tar.slice(0, 4), ['sudo', '-n', '-u', 'helios-agent']); assert.equal(tar[tar.indexOf('-C') + 1], ws);
  assert.deepEqual(f.tarListings[0], ['.gitignore', 'a.txt', 'new.txt'], 'tracked and untracked files go in; ignored ones (secrets) never do');
  await assert.rejects(stat(tar[tar.indexOf('-xf') + 1]), { code: 'ENOENT' }, 'staging tarball is cleaned up after unpack');
  assert.ok(f.execs.some(a => a.join(' ').includes('/usr/bin/git -C ' + ws + ' -c user.name=Helios')), 'the agent commits the base');
  await f.until(() => f.job(jobId)?.st === 'done');
  assert.equal(await f.snapshot(), before);
});

test('when the run ends its patch is saved for Daniel, and the finish notice says how to apply it', async t => {
  const f = await setup(t);
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'add a booking form', cwd: f.repo });
  await f.until(() => f.events.some(e => e.type === 'notify' && /git -C/.test(String(e.detail))));
  const saved = join(f.dir, 'data', 'team-runs', `${jobId}.patch`);
  assert.equal(await readFile(saved, 'utf8'), PATCH);
  assert.equal((await stat(saved)).mode & 0o777, 0o600);
  assert.ok(f.execs.some(a => a.slice(0, 4).join(' ') === 'sudo -n -u helios-agent' && a.includes('diff') && a.includes('--binary')), 'the diff is read as the agent user');
  assert.ok(f.events.some(e => e.type === 'notify' && String(e.detail).includes(`git -C ${f.repo} apply ${saved}`)));
});

test('once its patch is saved the run\'s workspace is removed as the agent user, and a run with no changes is cleaned too', async t => {
  const f = await setup(t);
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'add a booking form', cwd: f.repo });
  const ws = f.made[0][1];
  await f.until(() => f.execs.some(a => a.join(' ') === `sudo -n -u helios-agent /bin/rm -rf ${ws}`));
  assert.ok(f.execs.findIndex(a => a.includes('diff')) < f.execs.findIndex(a => a.includes('/bin/rm')), 'the patch is read before the workspace goes');
  // The mocked workspace removal is recorded before the async restart-record removal.
  await f.until(async () => !(await readdir(join(f.dir, 'data', 'team-runs'))).includes(`${jobId}.run.json`));
});

test('a patch that could not be collected keeps the workspace', async t => {
  const f = await setup(t, () => 'ok', { failDiff: true });
  await f.teamRuns.start({ team: 'web-build', task: 'x', cwd: f.repo });
  await f.until(() => f.events.some(e => e.type === 'warn' && /couldn't collect/.test(String(e.title))));
  assert.ok(!f.execs.some(a => a.includes('/bin/rm')), 'Daniel can still recover the files by hand');
});

test('after a brain restart, a run left behind has its patch collected and its workspace removed', async t => {
  const f = await setup(t, () => 'hang');
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'add a booking form', cwd: f.repo });
  await f.until(() => f.calls.length === 1);
  const ws = f.made[0][1];
  // The restarted brain: a new team-run service over the same data folder; the old process is gone.
  const again = f.makeTeamRuns(); f.execs.length = 0;
  await again.recover();
  const saved = join(f.dir, 'data', 'team-runs', `${jobId}.patch`);
  assert.equal(await readFile(saved, 'utf8'), PATCH);
  assert.ok(f.execs.some(a => a.join(' ') === `sudo -n -u helios-agent /bin/rm -rf ${ws}`));
  assert.ok(f.events.some(e => e.type === 'notify' && String(e.detail).includes(`git -C ${f.repo} apply ${saved}`)));
  f.execs.length = 0; await again.recover(); assert.equal(f.execs.length, 0, 'nothing is collected twice');
  await f.runner.cancelJob(jobId);   // the fake agent the old process left running
});

test('a member started with delegate runs in the same workspace as the same user and answers the orchestrator', async t => {
  const f = await setup(t, i => (i === 0 ? 'hang' : 'ok'));   // code-review's reviewer is on Claude, like the fake's output
  const { jobId } = await f.teamRuns.start({ team: 'code-review', task: 'add a booking form', cwd: f.repo });
  await f.until(() => f.calls.length === 1);
  const ctx = f.runner.byToken(f.runner.token(jobId)!)!;
  const r = await f.api.handle('delegate', { role: 'reviewer', prompt: 'review the form' }, ctx) as any;
  assert.deepEqual([r.status, r.answer], ['ok', 'Priced 3 brands.']);
  assert.deepEqual(f.calls[1].args.slice(0, 3), ['-n', '-u', 'helios-agent']);
  assert.equal((await f.api.handle('delegate', { role: 'nobody', prompt: 'x' }, ctx) as any).status, 'error');
  await f.runner.cancelJob(jobId);
});

test('a permission inside the run becomes a pending approval, and cancelling the run kills every member process', async t => {
  const f = await setup(t, () => 'hang');
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'add a booking form', cwd: f.repo });
  await f.until(() => f.calls.length === 1);
  const ctx = f.runner.byToken(f.runner.token(jobId)!)!;
  void f.api.handle('approve', { tool_name: 'Bash', input: { command: 'npm install left-pad' } }, ctx);
  await f.until(() => f.approvals.pending().length === 1);
  assert.equal(f.approvals.pending()[0].jobId, jobId);
  void f.api.handle('delegate', { role: 'tester', prompt: 'run the tests' }, ctx);
  await f.until(() => f.calls.length === 2);
  await f.runner.cancelJob(jobId);
  await f.until(() => f.children.every(c => c.exitCode !== null || c.signalCode !== null));
});

test('an exited orchestrator ends outstanding delegates', async t => {
  const f = await setup(t, () => 'hang');
  const { jobId } = await f.teamRuns.start({ team: 'web-build', task: 'build a form', cwd: f.repo });
  const ctx = f.runner.byToken(f.runner.token(jobId)!)!;
  const delegated = f.teamRuns.delegate(ctx, { role: 'tester', prompt: 'run tests' });
  await f.until(() => f.calls.length === 2);
  f.children[0].kill();
  await f.until(() => f.children[1].signalCode !== null);
  assert.equal((await delegated).status, 'error');
  await f.until(() => f.job(jobId)?.out === 'fail');
});

test('local-only data never goes to a cloud team; a cloud-led team runs as helios-agent; the folder must be a git repo', async t => {
  const local = await setup(t, () => 'ok', { sensitivity: 'local' });
  await assert.rejects(local.teamRuns.start({ team: 'web-build', task: 'x', cwd: local.repo }), /local-only data/);
  const f = await setup(t);
  await f.teamRuns.start({ team: 'web-build', task: 'x', cwd: f.repo }); // web-build is led by Claude: helios-agent
  assert.equal(f.made[0][2], 'helios-agent');
  await assert.rejects(f.teamRuns.start({ team: 'web-build', task: 'x', cwd: f.dir }), /git repository/);
  await assert.rejects(f.teamRuns.start({ team: 'nope', task: 'x', cwd: f.repo }), /No team called nope/);
});

test('POST /api/team-jobs starts a run for a signed-in session and says why when it can’t', async t => {
  const { startServer } = await import('../src/server.ts');
  const { Index } = await import('../src/index-db.ts');
  const { Client, Authenticator } = await import('./helpers/authenticator.ts');
  const dir = await mkdtemp(join(tmpdir(), 'team-route-')); const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), appDir = join(dir, 'app'); await (await import('node:fs/promises')).mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'x');
  const started: any[] = [];
  const teamRuns = { start: async (o: any) => { started.push(o); if (o.team === 'nope') throw new Error('No team called nope'); return { jobId: 'job-1' }; }, delegate: async () => ({}) };
  const srv = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, log, index: new Index(join(dir, 'i.db')), policy: createPolicy(log), appDir, teamRuns } as never);
  t.after(() => srv.close());
  const c = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
  const body = { team: 'web-build', task: 'add a form', cwd: '/w' };
  assert.equal((await c.post('/api/team-jobs', body)).status, 401);
  await c.register(new Authenticator());
  const ok = await c.post('/api/team-jobs', body); assert.deepEqual([ok.status, ok.body.jobId], [201, 'job-1']); assert.deepEqual(started[0], body);
  const bad = await c.post('/api/team-jobs', { ...body, team: 'nope' }); assert.deepEqual([bad.status, bad.body.error], [400, 'No team called nope']);
  assert.equal((await c.post('/api/team-jobs', { ...body, extra: 1 })).status, 400);
});
