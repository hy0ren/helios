import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { Caps } from '../src/caps.ts';
import { createPolicy, decision } from '../src/policy.ts';
import { createApprovals } from '../src/approvals.ts';
import { createAgentApi } from '../src/agent-api.ts';
import { createAgents, type AgentDef } from '../src/agents.ts';
import { createComms } from '../src/comms.ts';
import { createRunner, type JobEnd } from '../src/jobs/runner.ts';
import { createTeamRuns } from '../src/jobs/team-run.ts';
import { createTeams } from '../src/harness/teams.ts';
import { createChatService } from '../src/chat.ts';
import { notesText } from '../src/connectors/apple-notes.ts';
import { timeoutSignal } from '../src/connectors/base.ts';
import { startServer } from '../src/server.ts';

const FAKE = fileURLToPath(new URL('./fixtures/jobs/fake-cli.mjs', import.meta.url));
const agentDef = (id: string, n: string, tool: AgentDef['tool'] = 'claude', extra: Partial<AgentDef> = {}): AgentDef => ({
  id, n, b: 'b-hq', fl: 0, role: `${n} role`, tool,
  realm: { workspace: '/w', folders: [], tools: [] },
  cadence: 'ask', grp: 'ask', builtin: false, limits: {}, paused: false, brief: `${n} brief`, path: `Agents/${id}.md`, ...extra,
});

test('policy: recruiter subagents preserve the send: deny ceiling', () => {
  const sub = { id: 'recruiter-sub-helper-abc123', builtin: false, limits: { send: 'allow' as const } };
  assert.equal(decision(sub, 'send'), 'deny');
});

test('comms: local DM/thread sensitivity, subagent/DM/archived guards, and spawn failure cleanup', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'audit-comms-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const list = [agentDef('scout', 'Scout', 'claude'), agentDef('coder', 'Coder', 'local-coder')];
  const agents = { list: () => list, get: (id: string) => list.find(a => a.id === id), load: async () => {} };
  const started: { id: string; agent: AgentDef }[] = [], ends = new Map<string, (e: JobEnd) => void>(), waits = new Map<string, Promise<JobEnd>>();
  let failNext = false, n = 0;
  const runner = {
    async startDef(agent: AgentDef, _task: string, o: { onCreate?: (id: string) => void } = {}) {
      const id = `job-00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
      waits.set(id, new Promise(ok => ends.set(id, ok)));
      o.onCreate?.(id);
      if (failNext) { failNext = false; throw new Error('boom'); }
      started.push({ id, agent });
      return id;
    },
    waitEnd: (id: string) => waits.get(id)!,
    cancelJob: async () => true,
  };
  const comms = createComms({ vault, agents: agents as never, runner: runner as never });
  const settle = () => new Promise(r => setTimeout(r, 25));

  // Daniel's post to a local-only agent DM is tagged local.
  const dmMsg = await comms.post('dm-coder', { text: 'private finances' });
  assert.equal(dmMsg.level, 'local');
  await settle();
  const coderJob = started[0];

  // Subagent spawned by local agent logs notice as local.
  const subPromise = comms.spawn({ jobId: coderJob.id, agent: list[1], target: 'local-coder' }, { role: 'analyst', task: 'check' });
  await settle();
  const subJob = started[1];
  const startNotice = (await comms.messages('dm-coder')).find(m => m.text === 'Started a subagent: analyst')!;
  assert.equal(startNotice.level, 'local');

  // Subagent cannot read/post via comms or agent-api.
  const subCtx = { jobId: subJob.id, agent: subJob.agent, target: subJob.agent.tool };
  assert.equal((await comms.agentPost(subCtx, { channel: 'general', text: 'hi' })).status, 'error');
  assert.equal((await comms.agentRead(subCtx, { channel: 'general' })).status, 'error');
  const log = new EventLog(vault), policy = createPolicy(log);
  const api = createAgentApi({ vault, log, policy, approvals: createApprovals({ log, agents: agents as never, jobs: runner as never }), comms });
  assert.equal((await api.handle('comms_post', { channel: 'general', text: 'hi' }, subCtx))?.status, 'denied');
  assert.equal((await api.handle('comms_read', { channel: 'general' }, subCtx))?.status, 'denied');
  assert.equal((await api.handle('comms_spawn', { role: 'x', task: 'y' }, subCtx))?.status, 'denied');

  // Normal agent cannot read/post another agent's DM, nor post to archived channel.
  const scoutCtx = { jobId: 'job-scout', agent: list[0], target: 'claude' as const };
  assert.equal((await comms.agentRead(scoutCtx, { channel: 'dm-coder' })).status, 'error');
  assert.equal((await comms.agentPost(scoutCtx, { channel: 'dm-coder', text: 'snoop' })).status, 'error');
  await comms.createChannel({ name: 'old' });
  await comms.archiveChannel('old');
  assert.equal((await comms.agentPost(scoutCtx, { channel: 'old', text: 'late' })).status, 'error');

  // Daniel replying in a thread containing a local message gets level: 'local'.
  const root = await comms.post('general', { text: '@coder check' });
  await settle();
  ends.get(started[2].id)!({ outcome: 'done', text: 'local answer' });
  await settle();
  const followUp = await comms.post('general', { text: 'thanks', thread: root.id });
  assert.equal(followUp.level, 'local');

  // Failed spawn cleans up work map (no ghost entry).
  ends.get(subJob.id)!({ outcome: 'done', text: 'done' });
  await subPromise;
  failNext = true;
  const failed = await comms.spawn({ jobId: coderJob.id, agent: list[1], target: 'local-coder' }, { role: 'bad', task: 'fail' });
  assert.equal(failed.status, 'error');
  assert.equal((await comms.overview()).working.filter(w => w.sub).length, 0);
});

test('agent-api: approve catches case-insensitive config and symlink escapes; vault_write consumes approval', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'audit-api-'))); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const ws = join(dir, 'ws'), outside = join(dir, 'outside');
  await mkdir(ws, { recursive: true }); await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'secret.txt'), 'x');
  await symlink(join(outside, 'secret.txt'), join(ws, 'escape.txt'));
  await symlink(outside, join(ws, 'out-dir'));
  await symlink(join(outside, 'missing.txt'), join(ws, 'dangling.txt'));

  const log = new EventLog(vault), policy = createPolicy(log);
  const agent = agentDef('scout', 'Scout', 'claude', { realm: { workspace: ws, folders: ['Projects'], tools: ['vault_write'] } });
  policy.setAgentLookup(id => id === agent.id ? agent : undefined);
  let asks = 0;
  const approvals = {
    async request(r: any) {
      asks++;
      return { approval: { id: `ap-${asks}`, agent: r.agent, action: r.action, detail: r.detail, at: new Date().toISOString(), by: 'passkey' as const } };
    },
    ask: async () => ({ result: Promise.resolve('denied') }),
  };
  const api = createAgentApi({ vault, log, policy, approvals: approvals as never });
  const ctx = { jobId: 'job-1', agent, target: 'claude' as const };

  // Normal file inside workspace auto-allows without asking.
  assert.equal((await api.handle('approve', { tool_name: 'Write', input: { file_path: join(ws, 'ok.txt') } }, ctx))?.behavior, 'allow');
  assert.equal(asks, 0);

  // Case-insensitive config names and symlinks escaping workspace all trigger ask().
  for (const p of [join(ws, 'claude.md'), join(ws, '.GIT/hooks/pre-commit'), join(ws, 'escape.txt'), join(ws, 'out-dir/new.txt'), join(ws, 'dangling.txt')]) {
    const before = asks;
    await api.handle('approve', { tool_name: 'Write', input: { file_path: p } }, ctx);
    assert.equal(asks, before + 1, `expected approval prompt for ${p}`);
  }

  // vault_write outside realm asks once (not twice) and passes approval into policy.execute.
  const beforeWrite = asks;
  const res = await api.handle('vault_write', { path: 'Notes/out.md', body: 'hello' }, ctx);
  assert.equal(res?.status, 'ok');
  assert.equal(asks, beforeWrite + 1, 'approval from realm check is passed to act()');
});

test('chat: Free second meta preserves follow() subscribers and title prompt is truncated', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'audit-chat-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'index.db')), caps = new Caps(dir);
  let titlePrompt = '';
  const chat = createChatService({
    dataDir: dir, vault, index, caps, internet: async () => true,
    models: { url: () => 'http://127.0.0.1:1' },
    local: (async function* (_url: string, msgs: { role: string; content: string }[]) {
      titlePrompt = msgs.at(-1)?.content ?? '';
      yield { kind: 'text', text: 'Short Title' };
      yield { kind: 'done' };
    }) as never,
    free: {
      async *stream(_run, onProvider) {
        onProvider('Groq');
        yield { kind: 'text', text: 'hello from free' };
        yield { kind: 'done' };
      },
    },
  });
  const ac = new AbortController();
  const it = chat.stream({ text: 'A'.repeat(2500), choice: 'Free', effort: 'Low', context: [] }, ac.signal)[Symbol.asyncIterator]();
  const first = await it.next();
  assert.equal(first.value?.event, 'meta');
  const chatId = first.value!.data.chatId as string;
  const followed: string[] = [];
  const off = chat.follow(chatId, 1, e => followed.push(e.event));
  assert.ok(off);
  for (;;) { const n = await it.next(); if (n.done) break; }
  off();
  assert.ok(followed.includes('meta'), 'second meta from Free reaches existing subscriber');
  assert.ok(followed.includes('text'), 'text reaches existing subscriber');
  assert.ok(followed.includes('done'), 'done reaches existing subscriber');
  assert.equal(titlePrompt.length, 1000, 'title prompt is truncated to 1000 chars');
});

test('apple-notes: out-of-range numeric entities do not throw', () => {
  assert.equal(notesText('ok &#99999999; &#x110000; &#65;'), 'ok &#99999999; &#x110000; A\n');
});

test('connectors: timeoutSignal combines caller abort with timeout', () => {
  const c = new AbortController();
  const combined = timeoutSignal(c.signal, 5_000);
  assert.equal(combined.aborted, false);
  c.abort();
  assert.equal(combined.aborted, true);
  assert.equal(timeoutSignal(undefined, 5_000).aborted, false);
});

test('runner & team-run: jobDir cleaned up after exit; summary sensitivity blocks cloud team; defs pruned on end', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'audit-run-'))); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log }); await agents.seed(); await agents.load();
  const jobsDir = join(dir, 'jobs');
  const runner = createRunner({
    log, agents, caps: { capped: () => false, hit() {} }, jobsDir, url: 'http://127.0.0.1:4100', mcp: { command: '/node', args: ['/mcp.ts'] },
    spawn: () => spawn(process.execPath, [FAKE, 'ok', '/ws'], { stdio: ['pipe', 'pipe', 'pipe'] }),
    exec: async () => {},
  });
  const job = await runner.createJob({ agent: 'scout', task: 'check cleanup' });
  for (let i = 0; i < 200 && runner.isRunning(job.id); i++) await new Promise(r => setTimeout(r, 10));
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(await readdir(jobsDir).catch(() => []), [], 'jobDir is removed after job exit');

  const repo = join(dir, 'repo'); execFileSync('git', ['init', '-q', repo]);
  await writeFile(join(repo, 'a.txt'), 'one\n');
  execFileSync('git', ['-C', repo, 'add', '-A']);
  execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init']);
  const teams = createTeams({ vault, tools: () => ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search'] }); await teams.seed();

  const summaryRuns = createTeamRuns({
    runner, teams, log, jobsDir, dataDir: join(dir, 'data'),
    makeWorkspace: async () => {}, exec: async () => {}, execOut: async () => '',
    sensitivityOf: async () => 'summary',
  });
  await assert.rejects(summaryRuns.start({ team: 'web-build', task: 'x', cwd: repo }), /local-only data/);

  const cloudRuns = createTeamRuns({
    runner, teams, log, jobsDir, dataDir: join(dir, 'data'),
    makeWorkspace: async () => {}, exec: async () => {}, execOut: async () => '',
    sensitivityOf: async () => 'cloud',
  });
  const { jobId } = await cloudRuns.start({ team: 'web-build', task: 'x', cwd: repo });
  const ctx = runner.byToken(runner.token(jobId)!)!;
  assert.ok(cloudRuns.agent(ctx.agent.id));
  for (let i = 0; i < 200 && runner.isRunning(jobId); i++) await new Promise(r => setTimeout(r, 10));
  await new Promise(r => setTimeout(r, 30));
  assert.equal(cloudRuns.agent(ctx.agent.id), undefined, 'team defs are pruned when run ends');
});

test('proposals: POST /api/proposals/:id/dismiss and restore persist across index rebuild', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'audit-prop-'))); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(':memory:');
  const appDir = join(dir, 'app'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'ok');
  await vault.write('Calendar/Proposals/prop-1.md', {
    id: 'prop-1', type: 'proposal', status: 'pending', agent: 'Pacer', why: 'Suggested run',
    ev: { id: 'ev-1', title: 'Long run', date: '2026-10-24', s: 480, e: 540, cal: 'training' },
    sensitivity: 'summary', source: { kind: 'agent', ref: 'pacer' }, created: '2026-10-20T00:00:00Z', updated: '2026-10-20T00:00:00Z',
  } as any, '');
  await index.rebuild(vault, log);
  assert.equal(index.list('proposals').length, 1);
  const socket = join(dir, 'b.sock');
  const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket } as never, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true });
  t.after(() => server.close());
  const post = (path: string) => new Promise<{ status: number; body: any }>((ok, bad) => {
    const req = request({ socketPath: socket, path, method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json' } }, res => {
      let s = ''; res.on('data', c => s += c); res.on('end', () => ok({ status: res.statusCode!, body: JSON.parse(s) }));
    });
    req.on('error', bad); req.end('{}');
  });
  assert.equal((await post('/api/proposals/prop-1/dismiss')).status, 200);
  assert.equal(index.list('proposals').length, 0);
  await index.rebuild(vault, log);
  assert.equal(index.list('proposals').length, 0, 'dismissed proposal stays excluded after rebuild');
  assert.equal((await post('/api/proposals/prop-1/restore')).status, 200);
  assert.equal(index.list('proposals').length, 1, 'restored proposal reappears');
  assert.equal((await post('/api/proposals/missing/dismiss')).status, 404);
});
