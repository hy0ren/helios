import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createAgents } from '../src/agents.ts';
import { createRunner, type RunnerDeps } from '../src/jobs/runner.ts';
import { foldJobs } from '../src/jobs/store.ts';
import { launchSpec } from '../src/jobs/launch.ts';
import { localDay } from '../src/dates.ts';
import { chmod, mkdir, writeFile } from 'node:fs/promises';

const FAKE = fileURLToPath(new URL('./fixtures/jobs/fake-cli.mjs', import.meta.url));

async function setup(o: { scenario?: string; capped?: { claude: boolean }; guard?: string[]; claudeToken?: string; localEndpoint?: RunnerDeps['localEndpoint'] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'jobs-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  const calls: { cmd: string; args: string[]; env: NodeJS.ProcessEnv; input: string }[] = [], execs: string[][] = [];
  const children: ReturnType<typeof spawn>[] = [];
  const caps = { capped: (t: 'claude' | 'codex') => !!o.capped?.[t as 'claude'], hit() {} };
  const events: HeliosEvent[] = [];
  log.on(e => events.push(e));
  const runner = createRunner({
    log, agents, caps, jobsDir: join(dir, 'jobs'), url: 'http://127.0.0.1:4100', mcp: { command: '/node', args: ['/mcp.ts'] }, localEndpoint: o.localEndpoint,
    spawn: (cmd, args, opts) => {
      const call = { cmd, args, env: opts.env ?? {}, input: '' }; calls.push(call);
      if (o.scenario === 'spawn-fails') throw Error('test spawn failure');
      const child = spawn(process.execPath, [FAKE, o.scenario ?? 'ok', '/ws'], { stdio: ['pipe', 'pipe', 'pipe'] });
      const end = child.stdin.end.bind(child.stdin);
      child.stdin.end = ((chunk: any) => { call.input += chunk ?? ''; return end(chunk); }) as never;
      children.push(child);
      return child;
    },
    exec: async args => { execs.push(args); }, guard: o.guard, claudeToken: async () => o.claudeToken ?? null,
  });
  const until = async (fn: () => boolean) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(fn(), 'timed out'); };
  const job = (id: string) => foldJobs(events).jobs.get(id);
  return { dir, vault, log, agents, runner, calls, execs, children, events, until, job, caps };
}

test('a job runs as helios-agent with the Helios approval tool, records steps and finishes', async () => {
  const f = await setup();
  const created = await f.runner.createJob({ agent: 'scout', task: 'Price 3 streetwear brands' });
  await f.until(() => f.job(created.id)?.st === 'done');
  const [call] = f.calls;
  assert.equal(call.cmd, 'sudo');
  assert.deepEqual(call.args.slice(0, 3), ['-n', '-u', 'helios-agent']);
  assert.ok(call.args.join(' ').includes('--permission-prompt-tool mcp__helios__approve'));
  assert.ok(!call.args.join(' ').includes(f.runner.token(created.id) ?? 'none'), 'the job token never appears in argv');
  assert.match(call.input, /Price 3 streetwear brands/);
  const job = f.job(created.id)!, run = foldJobs(f.events).runs.get(created.id)!;
  assert.equal(job.steps, 2);
  assert.equal(job.agent, 'Scout');
  assert.deepEqual(run.touched, ['/ws/notes/prices.md']);
  assert.equal(run.out, 'done');
  assert.equal(f.runner.token(created.id), undefined, 'tokens die with the job');
  // A finished job is a notification (pushed to the phone as "done").
  await f.until(() => f.events.some(e => e.type === 'notify' && e.tone === 'done'));
  const done = f.events.find(e => e.type === 'notify' && e.tone === 'done');
  assert.equal(done?.title, 'Scout finished: Price 3 streetwear brands');
  assert.deepEqual(done?.link, ['command', 'jobs']);
});

test('job history records the selected CLI model only when the runner uses it', async () => {
  const capped = { claude: false };
  const f = await setup({ capped });
  await f.agents.patch('scout', { model: 'sonnet' });
  for (const limited of [false, true]) {
    capped.claude = limited;
    const job = await f.runner.createJob({ agent: 'scout', task: 'Review changes' });
    await f.runner.waitEnd(job.id);
    const start = f.events.find(e => e.jobId === job.id && e.outcome === 'run');
    assert.equal(start?.tool, limited ? 'local-coder' : 'claude');
    assert.equal(start?.model, limited ? undefined : 'sonnet');
    assert.equal(f.calls.at(-1)!.args.includes('sonnet'), !limited);
  }
});

test('a final result line with no trailing newline still ends the job as done', async () => {
  const f = await setup({ scenario: 'unterminated' });
  const created = await f.runner.createJob({ agent: 'scout', task: 'Price 3 streetwear brands' });
  await f.until(() => f.job(created.id)?.st === 'done' || f.job(created.id)?.st === 'fail');
  assert.equal(f.job(created.id)?.st, 'done');
});

test('a job whose CLI the agent user lacks says which one', async () => {
  const f = await setup({ scenario: 'missing' });
  for (const [agent, detail] of [['scout', 'claude isn\'t installed for helios-agent'], ['ledger', 'opencode isn\'t installed for helios-agent-local']]) {
    const created = await f.runner.createJob({ agent, task: 'x' });
    await f.until(() => f.job(created.id)?.st === 'fail');
    assert.equal(foldJobs(f.events).runs.get(created.id)!.x, detail);
  }
});

test('the Claude token from .env reaches only Claude jobs of the cloud user, in the environment', async () => {
  const f = await setup({ claudeToken: 'sk-test-token' });
  for (const agent of ['scout', 'ledger', 'recruiter']) {
    const created = await f.runner.createJob({ agent, task: 'x' });
    await f.until(() => ['done', 'fail'].includes(f.job(created.id)?.st ?? '')); // the fake speaks Claude's stream only
  }
  const [claude, ...others] = f.calls;
  assert.equal(others.length, 2);
  assert.equal(claude.env.CLAUDE_CODE_OAUTH_TOKEN, 'sk-test-token');
  assert.ok(claude.args.includes('--preserve-env=HELIOS_JOB_TOKEN,HELIOS_URL,MCP_TOOL_TIMEOUT,CLAUDE_CODE_OAUTH_TOKEN'));
  assert.ok(!claude.args.join(' ').includes('sk-test-token'), 'never in argv');
  for (const c of others) assert.ok(!('CLAUDE_CODE_OAUTH_TOKEN' in c.env) && !c.args.join(' ').includes('CLAUDE_CODE'));
  // A team of local models runs as the other user, even for a Claude fallback.
  const local = launchSpec(f.agents.get('scout')!, 'claude', 'x', { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] }, user: 'helios-agent-local', claudeToken: 'sk-test-token' });
  assert.ok(!('CLAUDE_CODE_OAUTH_TOKEN' in local.env));
});

test('an agent that prints the Claude token doesn\'t get it into the log', async () => {
  const f = await setup({ scenario: 'leak', claudeToken: 'sk-test-token' });
  const created = await f.runner.createJob({ agent: 'scout', task: 'x' });
  const end = f.runner.waitEnd(created.id);
  assert.equal((await end).text, 'It is [token]');
  assert.ok(!JSON.stringify(f.events).includes('sk-test-token'));
});

test('cancel kills the child and records cancel', async () => {
  const f = await setup({ scenario: 'hang' });
  const created = await f.runner.createJob({ agent: 'scout', task: 'Hang around' });
  await f.until(() => (f.job(created.id)?.steps ?? 0) >= 1);
  await f.runner.cancelJob(created.id);
  await f.until(() => f.children[0].exitCode !== null || f.children[0].signalCode !== null);
  assert.equal(foldJobs(f.events).runs.get(created.id)!.out, 'cancel');
});

test('cancel during launch preparation prevents a child from starting', async t => {
  const f = await setup({ scenario: 'hang' });
  t.after(() => f.children.forEach(child => child.kill()));
  let cancelled: Promise<boolean> | undefined;
  f.log.on(event => {
    if (event.type === 'run' && event.outcome === 'run') cancelled ??= f.runner.cancelJob(event.jobId!);
  });
  const created = await f.runner.createJob({ agent: 'scout', task: 'Cancel during launch' });
  assert.equal(await cancelled, true);
  assert.equal(f.job(created.id)?.out, 'cancel');
  assert.equal(f.calls.length, 0);
  assert.equal(f.runner.token(created.id), undefined);
});

test('overlapping Resume requests launch only one attempt', async t => {
  const f = await setup({ scenario: 'hang' });
  t.after(() => f.children.forEach(child => child.kill()));
  const id = 'job-11111111-1111-1111-1111-111111111111';
  await f.log.append({ type: 'run', jobId: id, agent: 'scout', outcome: 'fail', title: 'Retry me' });
  const results = await Promise.all([f.runner.resumeJob(id), f.runner.resumeJob(id)]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(f.calls.length, 1);
});

test('synchronous launch failure records a failed job and releases it for resume', async () => {
  const f = await setup({ scenario: 'spawn-fails' });
  const created = await f.runner.createJob({ agent: 'scout', task: 'Fail to launch' });
  assert.equal(created.out, 'fail');
  assert.equal(f.runner.token(created.id), undefined);
  assert.equal(await f.runner.resumeJob(created.id), true);
  assert.equal(f.job(created.id)?.out, 'fail');
});

test('progress while a job needs an answer retains the pending state and detail', async t => {
  const f = await setup({ scenario: 'hang' });
  t.after(() => f.children.forEach(child => child.kill()));
  let marked: Promise<void> | undefined;
  f.log.on(event => {
    if (event.type === 'run' && event.outcome === 'run' && !event.steps) {
      marked ??= f.runner.mark(event.jobId!, 'need', 'Answer the question');
    }
  });
  const created = await f.runner.createJob({ agent: 'scout', task: 'Ask while working' });
  await marked;
  await f.until(() => f.job(created.id)?.steps === 1);
  assert.equal(f.job(created.id)?.st, 'need');
  assert.equal(f.job(created.id)?.appr, 'Answer the question');
});

test('a capped needs:claude job waits on the limit, then runs when it clears', async () => {
  const capped = { claude: true };
  const f = await setup({ capped });
  const created = await f.runner.createJob({ agent: 'ledger', task: 'Needs Claude', needs: 'claude' });
  assert.equal(f.job(created.id)!.st, 'sched');
  assert.equal(f.job(created.id)!.prog, 'Waiting on limit');
  assert.equal(f.calls.length, 0);
  await f.runner.tick();
  assert.equal(f.calls.length, 0);
  capped.claude = false;
  await f.runner.tick();
  await f.until(() => f.job(created.id)?.st === 'done');
  assert.ok(f.calls[0].args.includes('claude'), 'needs overrides the agent\'s own tool');
});

test('on start, an open job becomes Interrupted and leftover agent processes are killed', async () => {
  const f = await setup();
  await f.log.append({ type: 'run', jobId: 'job-11111111-1111-1111-1111-111111111111', agent: 'scout', tool: 'claude', outcome: 'run', title: 'Old task' });
  await f.runner.recover();
  const run = foldJobs(f.events).runs.get('job-11111111-1111-1111-1111-111111111111')!;
  assert.equal(run.out, 'fail');
  assert.equal(run.x, 'Interrupted when Helios restarted');
  assert.deepEqual(f.execs, ['helios-agent', 'helios-agent-local'].map(u => ['sudo', '-n', '-u', u, '/usr/bin/pkill', '-u', u]));
  await f.runner.resumeJob('job-11111111-1111-1111-1111-111111111111');
  await f.until(() => f.job('job-11111111-1111-1111-1111-111111111111')?.st === 'done');
  assert.match(f.calls[0].input, /Old task/);
});

test('recovery and Resume use the durable history for jobs older than two days', async t => {
  const f = await setup({ scenario: 'hang' });
  t.after(() => f.children.forEach(child => child.kill()));
  const old = new Date();
  old.setDate(old.getDate() - 3);
  const id = 'job-11111111-1111-1111-1111-111111111111';
  const file = await f.vault.resolve(`System/Log/${localDay(old)}.jsonl`);
  await mkdir(await f.vault.resolve('System/Log'), { recursive: true });
  await writeFile(file, JSON.stringify({
    id: 'old-event', at: old.toISOString(), type: 'run', jobId: id, agent: 'scout',
    outcome: 'run', title: 'Old task', proj: 'Example',
  }) + '\n');
  await f.runner.recover(false);
  assert.equal(f.job(id)?.out, 'fail');
  assert.equal(await f.runner.resumeJob(id), true);
  assert.equal(f.job(id)?.proj, 'Example');
});

test('the index folds a job\'s events into one jobs record and one runs record', async () => {
  const f = await setup();
  const index = new Index(join(f.dir, 'index.db'));
  f.log.on(e => index.apply(e));
  const created = await f.runner.createJob({ agent: 'scout', task: 'Fold me' });
  await f.until(() => f.job(created.id)?.st === 'done');
  const jobs = (index.list('jobs') as any[]).filter(j => j.id === created.id), runs = (index.list('runs') as any[]).filter(r => r.key === created.id);
  assert.equal(jobs.length, 1); assert.equal(jobs[0].st, 'done'); assert.equal(jobs[0].steps, 2);
  assert.equal(runs.length, 1); assert.equal(runs[0].steps.length, 2);
  await index.rebuild(f.vault, f.log);
  assert.deepEqual((index.list('jobs') as any[]).find(j => j.id === created.id).st, 'done');
  assert.equal((index.list('runs') as any[]).filter(r => r.key === created.id).length, 1);
});

test('approvals can mark a running job as needing Daniel, and an unanswered one fails and ends its questions', async () => {
  const f = await setup({ scenario: 'hang' });
  const ended: string[] = [];
  f.runner.onEnd(id => ended.push(id));
  const created = await f.runner.createJob({ agent: 'scout', task: 'Ask first' });
  assert.equal(f.runner.isRunning(created.id), true);
  await f.runner.mark(created.id, 'need', 'send: Email to Atlas Knit');
  assert.equal(f.job(created.id)!.st, 'need');
  assert.equal(f.job(created.id)!.appr, 'send: Email to Atlas Knit');
  await f.runner.mark(created.id, 'run');
  assert.equal(f.job(created.id)!.st, 'run');
  await f.runner.fail(created.id, 'No answer in 12 hours');
  await f.until(() => f.children[0].exitCode !== null || f.children[0].signalCode !== null);
  assert.equal(foldJobs(f.events).runs.get(created.id)!.x, 'No answer in 12 hours');
  assert.equal(f.runner.isRunning(created.id), false);
  assert.deepEqual(ended, [created.id]);
});

test('local-model agents run as helios-agent-local, so cloud agents can\'t read their workspaces or tokens', async () => {
  const f = await setup();
  const local = await f.runner.createJob({ agent: 'ledger', task: 'Compare quotes' });
  await f.until(() => f.job(local.id)?.st === 'done');
  const cloud = await f.runner.createJob({ agent: 'scout', task: 'Scan brands' });
  await f.until(() => f.job(cloud.id)?.st === 'done');
  assert.deepEqual(f.calls.map(c => c.args.slice(0, 3)), [['-n', '-u', 'helios-agent-local'], ['-n', '-u', 'helios-agent']]);
});

test('background jobs with potentially private inputs only launch on llama.cpp', async () => {
  const unavailable = { runtime: 'omlx' as const, baseUrl: 'http://127.0.0.1:8000', modelId: 'test-mlx', key: async () => null };
  let endpoint: typeof unavailable | string = unavailable;
  const f = await setup({ localEndpoint: () => endpoint });
  const blocked = await f.runner.createJob({ agent: 'ledger', task: 'Check my figures' });
  assert.equal(blocked.st, 'fail');
  assert.match(foldJobs(f.events).runs.get(blocked.id)!.x!, /Background jobs need a loaded llama\.cpp model/);
  assert.equal(f.calls.length, 0);

  endpoint = 'http://127.0.0.1:4111';
  const allowed = await f.runner.createJob({ agent: 'ledger', task: 'Check my figures' });
  await f.until(() => f.job(allowed.id)?.st === 'done');
  assert.equal(JSON.parse(f.calls[0].env.OPENCODE_CONFIG_CONTENT!).provider.helios.options.baseURL, `${endpoint}/v1`);
});

test('Claude ignores project settings, and tool calls may wait as long as an approval', async () => {
  const f = await setup();
  const created = await f.runner.createJob({ agent: 'scout', task: 'x' });
  await f.until(() => f.job(created.id)?.st === 'done');
  const args = f.calls[0].args, at = args.indexOf('--setting-sources');
  assert.ok(at > 0 && args[at + 1] === '', 'only --settings applies; a workspace .claude/settings.json is ignored');
  assert.equal(f.calls[0].env.MCP_TOOL_TIMEOUT, String(12 * 3_600_000));
});

test('OpenCode agents get no shell, no web and nothing outside their workspace', async () => {
  const f = await setup();
  const spec = launchSpec(f.agents.get('ledger')!, 'local-coder', 'x', { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] } });
  // Inline config, and the workspace's own opencode.json (which the agent can write) switched off; no config file.
  assert.deepEqual(JSON.parse(spec.env.OPENCODE_CONFIG_CONTENT!).permission, { edit: 'allow', bash: 'deny', webfetch: 'deny', external_directory: 'deny' });
  assert.equal(spec.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1'); assert.equal(spec.env.OPENCODE_CONFIG, undefined); assert.deepEqual(spec.files, {});
  assert.ok(spec.args.includes('--preserve-env=HELIOS_JOB_TOKEN,HELIOS_URL,OPENCODE_CONFIG_CONTENT,OPENCODE_DISABLE_PROJECT_CONFIG'));
  assert.ok(!spec.args.some(a => a.includes('deny')), 'the config travels in the environment, never in argv');
  assert.equal(spec.args[2], 'helios-agent-local');
  const own = launchSpec({ ...f.agents.get('ledger')!, tool: 'opencode' } as any, 'opencode', 'x', { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] } });
  assert.deepEqual(JSON.parse(own.env.OPENCODE_CONFIG_CONTENT!).disabled_providers, ['anthropic', 'openai']); assert.equal(own.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1');
  const codex = launchSpec(f.agents.get('recruiter')!, 'codex', 'x', { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] } });
  assert.ok(codex.args.includes(`mcp_servers.helios.tool_timeout_sec=${12 * 3600}`));
});

// A workspace is private to its agent user, so the brain can't start a process inside it: the agent user moves there.
test('a job starts where the brain can, and moves into the workspace as the agent user', async () => {
  const ws = await realpath(await mkdtemp(join(tmpdir(), 'jobs-ws ')));
  const f = await setup();
  for (const tool of ['claude', 'codex', 'cursor', 'opencode', 'hermes'] as const) {
    const agent = { ...f.agents.get('scout')!, tool, realm: { workspace: ws, folders: [], tools: [] } };
    const spec = launchSpec(agent, tool, 'x', { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] } });
    assert.equal(spec.cwd, '/', tool);
    // Everything sudo runs, with /bin/pwd standing in for the agent's CLI.
    const [shell, ...rest] = spec.args.slice(spec.args.indexOf('/bin/sh'));
    assert.equal(shell, '/bin/sh', tool);
    const cli = rest.indexOf(ws) + 1;
    assert.match(rest[cli], /^(claude|codex|cursor-agent|opencode|hermes)$/);
    assert.equal(execFileSync(shell, [...rest.slice(0, cli), '/bin/pwd'], { cwd: spec.cwd, encoding: 'utf8' }).trim(), ws, tool);
  }
});

// ops/agent-user.sh makes /Users/Shared/Helios root's; /usr (root, 755) and /private/tmp (root, world-writable) stand in.
test('a job launches from a root-owned folder only root can write', async () => {
  const f = await setup({ guard: ['/usr'] });
  const created = await f.runner.createJob({ agent: 'scout', task: 'x' });
  await f.until(() => ['done', 'fail'].includes(f.job(created.id)?.st ?? ''));
  assert.equal(f.job(created.id)!.st, 'done');
  const open = await setup({ guard: ['/private/tmp'] });
  const refused = await open.runner.createJob({ agent: 'scout', task: 'x' });
  await open.until(() => open.job(refused.id)?.st === 'fail');
  assert.equal(open.calls.length, 0);
});

test('a job won\'t launch from a folder another user could write', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jobs-guard-')), open = join(dir, 'Helios');
  await mkdir(open); await chmod(open, 0o777);
  const f = await setup({ guard: [open] });
  const created = await f.runner.createJob({ agent: 'scout', task: 'x' });
  await f.until(() => f.job(created.id)?.st === 'fail');
  assert.equal(f.calls.length, 0);
  assert.match(foldJobs(f.events).runs.get(created.id)!.x, /not safe/);
});

test('a watch job leaves its question out of the log, sends no notification and can’t be resumed', async () => {
  for (const scenario of ['ok', 'missing']) {
    const f = await setup({ scenario }); let ended!: Promise<{ outcome: string }>;
    const id = await f.runner.startDef(f.agents.get('scout')!, 'Has SECRET_QUESTION changed?', { watch: true, onCreate: id => { ended = f.runner.waitEnd(id); } });
    const end = await ended; assert.equal(end.outcome, scenario === 'ok' ? 'done' : 'fail');
    await new Promise(r => setTimeout(r, 50));
    assert.match(f.calls[0].input, /SECRET_QUESTION/);
    assert.doesNotMatch(JSON.stringify(f.events), /SECRET_QUESTION|prices\.md|isn't installed/); assert.equal(f.events.filter(e => e.type === 'notify').length, 0);
    const job = f.job(id)!; assert.deepEqual([job.t, job.watch, job.steps, job.overnight], ['Watch check', true, 0, undefined]);
    assert.deepEqual(foldJobs(f.events).runs.get(id)!.go, ['Open watches', '#/briefing/watches']); assert.equal(await f.runner.resumeJob(id), false);
  }
});

test('a watch job starts with nothing that can write, and other jobs start as before', async () => {
  const f = await setup(), o = { jobDir: '/j', token: 't', url: 'http://u', mcp: { command: 'n', args: [] } }, scout = f.agents.get('scout')!;
  const args = (tool: 'claude' | 'codex' | 'local-general', watch?: boolean) => launchSpec({ ...scout, tool }, tool, 'x', { ...o, watch });
  assert.equal(args('claude', true).args[args('claude', true).args.indexOf('--tools') + 1], 'WebSearch,WebFetch'); assert.ok(!args('claude').args.includes('--tools'));
  assert.equal(args('codex', true).args[args('codex', true).args.indexOf('--sandbox') + 1], 'read-only'); assert.equal(args('codex').args[args('codex').args.indexOf('--sandbox') + 1], 'workspace-write');
  const permission = (watch?: boolean) => JSON.parse(args('local-general', watch).env.OPENCODE_CONFIG_CONTENT!).permission;
  assert.deepEqual(permission(true), { edit: 'deny', bash: 'deny', webfetch: 'deny', external_directory: 'deny' }); assert.equal(permission().edit, 'allow');
});

test('a watch job waits for its own agent’s limit instead of moving to another model', async () => {
  const capped = { claude: true }, f = await setup({ capped }); let ended!: Promise<{ outcome: string }>;
  await f.runner.startDef(f.agents.get('scout')!, 'x', { watch: true, onCreate: id => { ended = f.runner.waitEnd(id); } }); assert.equal(f.calls.length, 0);
  capped.claude = false; await f.runner.tick(); assert.equal((await ended).outcome, 'done'); assert.ok(f.calls[0].args.includes('claude'));
});
