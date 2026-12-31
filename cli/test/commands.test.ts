import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement as h } from 'react';
import { render } from 'ink-testing-library';
import { runCommand, pickSession, value, inlineTask, runTask, runShell, type CommandContext } from '../src/commands.ts';
import { completeFiles, branchOf } from '../src/interactive.ts';
import { latestFor, sessions } from '../src/session.ts';
import { App } from '../src/tui/App.ts';
import { createTheme } from '../src/tui/theme.ts';

function context(api: any = {}) {
  const said: [string, string][] = [], sent: string[] = [];
  const c: CommandContext = { api, id: 'chat-1', cwd: '/w', say: (t, tone = 'info') => { said.push([t, tone]); }, switchTo: () => {}, exit: () => {}, lastReply: () => 'last', send: async t => { sent.push(t); } };
  return { c, said, sent };
}

test('/model Claude on a local session is refused with the brain reason', async () => {
  const { c, said } = context({ config: async () => { throw new Error('Local session cannot use cloud backend'); } });
  await runCommand('/model claude', c); assert.deepEqual(said.at(-1), ['Local session cannot use cloud backend', 'error']);
  await runCommand('/model gpt', c); assert.equal(said.at(-1)![1], 'error');
});

test('-c picks the newest session for this folder', async () => {
  const list = [{ id: 'old', cwd: '/w', updatedAt: '2026-10-01' }, { id: 'new', cwd: '/w', updatedAt: '2026-10-27' }, { id: 'other', cwd: '/x', updatedAt: '2026-10-28' }] as any;
  assert.equal(latestFor(list, '/w')?.id, 'new');
  let created = false; const api = { list: async () => list, create: async () => { created = true; return { id: 'fresh' }; } } as any;
  assert.equal((await pickSession(api, '/w', { continue: true, backend: 'Auto', mode: 'default' })).id, 'new'); assert.equal(created, false);
  assert.equal((await pickSession(api, '/empty', { continue: true, backend: 'Auto', mode: 'default' })).id, 'fresh');
});

test('!command runs without a model call; /init asks the session to draft HELIOS.md', async () => {
  const { c, said, sent } = context(); c.shell = async (cmd, cwd) => `ran ${cmd} in ${cwd}`;
  await runCommand('!ls', c); assert.deepEqual(sent, []); assert.match(said.at(-1)![0], /ran ls in \/w/);
  await runCommand('/init', c); assert.match(sent[0], /HELIOS\.md/);
  let copied = ''; c.copy = async t => { copied = t; }; await runCommand('/copy', c); assert.equal(copied, 'last');
});

test('attach replays a session with a pending permission and shows the prompt', async t => {
  const events = [{ seq: 1, turnId: 't', t: 'user', v: 'go' }, { seq: 2, turnId: 't', t: 'permission', id: 'p', name: 'bash', input: { command: 'npm test' }, reason: 'Run: bash' }, { seq: 3, turnId: 't', t: 'status', state: 'waiting' }];
  let after = -1;
  const api = { async *events(_id: string, a: number, signal: AbortSignal) { after = a; for (const e of events) yield e; await new Promise(r => signal.addEventListener('abort', r)); }, context: async () => ({ percent: 0 }) } as any;
  const r = render(h(App, { api, id: 'chat-1', cwd: '/w', theme: createTheme(['--plain'], {}), first: false, files: async () => [], columns: 80 }));
  t.after(() => r.unmount());
  for (const end = Date.now() + 10_000; !r.lastFrame()?.includes('Run  npm test') && Date.now() < end;) await new Promise(res => setTimeout(res, 10));
  assert.equal(after, 0); assert.match(r.lastFrame()!, /Needs you/); assert.match(r.lastFrame()!, /Run  npm test/);
});

test('a repeated event from replay and live stream is delivered once', async () => {
  const brain = { async *stream() { for (const seq of [1, 2, 2, 3, 1]) yield { event: 'data', data: { seq, turnId: 't', t: 'text', v: String(seq) } }; } } as any;
  const got = []; for await (const e of sessions(brain).events('chat-1')) got.push(e.seq);
  assert.deepEqual(got, [1, 2, 3]);
});

test('a live context reading gets through with a seq already seen, and hides no saved event', async () => {
  const brain = { async *stream() { for (const [seq, t] of [[1, 'text'], [1, 'context'], [1, 'thinking'], [2, 'context'], [2, 'text']]) yield { event: 'data', data: { seq, turnId: 't', t } }; } } as any;
  const got = []; for await (const e of sessions(brain).events('chat-1')) got.push(`${e.seq} ${e.t}`);
  assert.deepEqual(got, ['1 text', '1 context', '2 context', '2 text']);
});

test('/model takes short names, reports the current model, and updates the strip at once', async () => {
  const patches: any[] = []; let configured: any;
  const api = { config: async (_id: string, p: any) => { patches.push(p); return { backend: p.backend, mode: 'default' }; }, get: async () => ({ backend: 'Claude', state: 'running' }),
    choices: async () => ({ choices: { claude: 'sonnet', codex: '', general: 'local-general', coder: 'local-coder' }, claude: [], codex: [], local: [] }) };
  const { c, said } = context(api); c.configured = s => { configured = s; };
  await runCommand('/model codex', c); assert.deepEqual(patches.at(-1), { backend: 'Codex' }); assert.equal(configured.backend, 'Codex'); assert.match(said.at(-1)![0], /Codex, from the next turn/);
  await runCommand('/model local', c); assert.deepEqual(patches.at(-1), { backend: 'Local coder' });
  await runCommand('/model Local General', c); assert.deepEqual(patches.at(-1), { backend: 'Local general' });
  await runCommand('/model', c); assert.match(said.at(-1)![0], /^Model: Claude\nClaude: sonnet/);
  await runCommand('/model gpt-9000', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(patches.length, 3);
});

test('/model names the model each provider uses, and /model claude haiku saves it and switches', async () => {
  let choices = { claude: 'sonnet', codex: '', general: 'local-general', coder: 'local-coder' }, backend = 'Auto';
  const local = [{ id: 'local-general', name: 'Qwen3.8 Flash Next', role: 'general', loaded: true }, { id: 'qwen-small', name: 'Qwen small', role: 'coder', loaded: false }];
  const api = { get: async () => ({ backend, state: 'idle' }), config: async (_: string, p: any) => { backend = p.backend ?? backend; return { backend }; },
    choices: async () => ({ choices, claude: ['opus', 'sonnet', 'haiku'], codex: [], local }),
    choose: async (p: any) => { choices = { ...choices, ...p }; return { choices, claude: [], codex: [], local }; } };
  const { c, said } = context(api);
  await runCommand('/model', c); assert.match(said.at(-1)![0], /Claude: sonnet[\s\S]*Codex: Codex default[\s\S]*Local: Qwen3\.8 Flash Next/);
  const coder = local.pop()!; await runCommand('/model', c); assert.doesNotMatch(said.at(-1)![0], /Local coder/, 'one local model, one line'); local.push(coder);
  await runCommand('/model claude haiku', c); assert.equal(choices.claude, 'haiku'); assert.equal(backend, 'Claude'); assert.match(said.at(-1)![0], /Claude \(haiku\)/);
  await runCommand('/model codex gpt-5.5-codex', c); assert.equal(choices.codex, 'gpt-5.5-codex'); assert.equal(backend, 'Codex');
  await runCommand('/model local qwen-small', c); assert.equal(choices.coder, 'qwen-small'); assert.equal(backend, 'Local coder');
  await runCommand('/model local nope', c); assert.equal(said.at(-1)![1], 'error');
  await runCommand('/model claude', c); assert.equal(backend, 'Claude'); assert.equal(choices.claude, 'haiku', 'no name: the saved one stays');
});

test('/effort sets the session effort; anything else is refused', async () => {
  let effort = 'medium';
  const { c, said } = context({ config: async (_: string, p: any) => { effort = p.effort; return { effort }; } });
  await runCommand('/effort high', c); assert.equal(effort, 'high'); assert.match(said.at(-1)![0], /Effort: high/);
  await runCommand('/effort max', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(effort, 'high');
});

test('/model add sends the repo, file, role and name, and shows the brain’s reason when it can’t', async () => {
  const bodies: any[] = [];
  const { c, said } = context({ addModel: async (b: any) => { bodies.push(b); if (b.file === 'missing.gguf') throw new Error("missing.gguf isn't in owner/x"); return { ...b, id: 'local-small', state: 'downloading' }; } });
  await runCommand('/model add owner/small-GGUF small.gguf coder Small coder', c);
  assert.deepEqual(bodies[0], { repo: 'owner/small-GGUF', file: 'small.gguf', role: 'coder', name: 'Small coder' });
  assert.match(said.at(-1)![0], /Downloading Small coder.*\/model local local-small/);
  await runCommand('/model add owner/x missing.gguf general', c); assert.deepEqual(said.at(-1), ["missing.gguf isn't in owner/x", 'error']);
  assert.equal(bodies[1].name, 'missing', 'no name: the file name without .gguf');
  await runCommand('/model add owner/x', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(bodies.length, 2);
});

test('/model omlx discovers reported models and adds one without changing the active role', async () => {
  const calls: unknown[] = [], endpoint = 'http://127.0.0.1:8000';
  const { c, said } = context({
    discoverOmlx: async (baseUrl: string) => { calls.push(baseUrl); return { models: [{ id: 'owner/flash', ctx: 65536 }, { id: 'owner/small' }] }; },
    addModel: async (body: object) => { calls.push(body); return { id: 'flash-coder', name: 'Flash coder' }; },
  });
  await runCommand('/model omlx list', c);
  assert.match(said.at(-1)![0], /owner\/flash[\s\S]*owner\/small/);
  await runCommand('/model omlx add default owner/flash coder 65536 Flash coder', c);
  assert.deepEqual(calls, [endpoint, { runtime: 'omlx', baseUrl: endpoint, modelId: 'owner/flash', role: 'coder', ctx: 65536, name: 'Flash coder' }]);
  assert.match(said.at(-1)![0], /Added Flash coder.*\/model local flash-coder/);
});

test('/model antigravity and /model gemini select Antigravity and save Gemini model choices', async () => {
  const chosen: any[] = [], configs: any[] = [];
  const { c, said } = context({
    choose: async (p: any) => { chosen.push(p); return { choices: { claude: 'sonnet', codex: '', antigravity: p.antigravity ?? '', general: 'local-general', coder: 'local-coder' }, claude: [], codex: [], antigravity: ['gemini-3.5-pro'], local: [] }; },
    config: async (_: string, p: any) => { configs.push(p); return { backend: p.backend }; },
    get: async () => ({ backend: 'Antigravity', state: 'idle' }),
  });
  await runCommand('/model antigravity gemini-3.5-pro', c);
  assert.deepEqual(chosen[0], { antigravity: 'gemini-3.5-pro' });
  assert.deepEqual(configs[0], { backend: 'Antigravity' });
  assert.match(said.at(-1)![0], /Antigravity \(gemini-3\.5-pro\)/);
  await runCommand('/model gemini', c);
  assert.deepEqual(configs[1], { backend: 'Antigravity' });
});

test('/team lists teams; /team <name> uses one with its orchestrator model; /team off stops', async () => {
  const patches: any[] = [];
  const list = [{ name: 'web-build', when: 'Building a website', orchestrator: { model: 'Claude' }, members: [{ role: 'builder' }, { role: 'tester' }] }, { name: 'broken', error: 'Team broken: deployer has no tool "deploy"' }];
  const { c, said } = context({ teams: async () => list, config: async (_: string, p: any) => { patches.push(p); return { backend: p.backend ?? 'Claude', team: p.team || undefined }; }, get: async () => ({ backend: 'Claude', state: 'idle' }) });
  await runCommand('/team', c); assert.match(said.at(-1)![0], /web-build: Building a website \(builder, tester\)[\s\S]*broken: Team broken: deployer has no tool/);
  await runCommand('/team web-build', c); assert.deepEqual(patches.at(-1), { team: 'web-build', backend: 'Claude' }); assert.match(said.at(-1)![0], /Team: web-build/);
  await runCommand('/team broken', c); assert.equal(said.at(-1)![1], 'error');
  await runCommand('/team nope', c); assert.equal(said.at(-1)![1], 'error');
  await runCommand('/team off', c); assert.deepEqual(patches.at(-1), { team: '' }); assert.equal(patches.length, 2);
});

test('/team propose shows the proposed team and why; /team set changes a member model before running', async () => {
  const calls: any[] = [];
  const team = { name: 'proposal', when: 'Building a website', orchestrator: { model: 'Claude' }, members: [{ role: 'builder', model: 'Local coder', tools: ['write_file'], review: 'full' }] };
  const { c, said } = context({
    propose: async (task: string, cwd: string) => { calls.push(['propose', task, cwd]); return { team, why: ['Code task: web-build fits', 'Codex is at its limit: tester moves to Local coder'] }; },
    setTeamModel: async (name: string, who: string, model: string) => { calls.push(['set', name, who, model]); return { ...team, members: [{ ...team.members[0], model }] }; } });
  await runCommand('/team propose add a booking form', c);
  assert.deepEqual(calls[0], ['propose', 'add a booking form', '/w']);
  assert.match(said.at(-1)![0], /Led by Claude[\s\S]*builder: Local coder[\s\S]*Code task: web-build fits[\s\S]*\/team proposal/);
  await runCommand('/team set builder claude', c); assert.deepEqual(calls[1], ['set', 'proposal', 'builder', 'Claude']); assert.match(said.at(-1)![0], /builder: Claude/);
  await runCommand('/team set builder gpt-9', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(calls.length, 2);
});

test('/skill <name> asks the session to load and follow that skill', async () => {
  const { c, said, sent } = context();
  await runCommand('/skill release-notes', c); assert.match(sent[0], /load_skill[\s\S]*release-notes/);
  await runCommand('/skill', c); assert.equal(said.at(-1)![1], 'error'); assert.equal(sent.length, 1);
});

test('value() throws for a trailing or flag-shaped value and is undefined when absent', () => {
  assert.equal(value(['--mode', 'plan'], '--mode'), 'plan');
  assert.equal(value(['--x'], '--mode'), undefined);
  assert.throws(() => value(['--mode'], '--mode'), /--mode needs a value/);
  assert.throws(() => value(['--mode', '--model', 'claude'], '--mode'), /--mode needs a value/);
});

test('-p followed by --mode keeps the real task; a flag is never the task', () => {
  assert.equal(inlineTask(['-p', 'fix the bug', '--mode', 'plan']), 'fix the bug');
  assert.equal(inlineTask(['--mode', 'plan', '-p', 'fix the bug']), 'fix the bug');
  assert.equal(inlineTask(['-p', '--mode', 'plan']), '');
  assert.equal(inlineTask(['--mode', 'plan']), '');
});

test('helios run keeps a task that starts with --dry-run', () => {
  assert.equal(runTask(['run', '--team', 'review', '--dry-run the tests']), '--dry-run the tests');
  assert.equal(runTask(['run', '--bg', '--team', 'review', 'check', '--model', 'claude', 'the', 'build', '--output', 'json']), 'check the build');
  assert.equal(runTask(['run', '--team', 'review']), '');
});

test('sessions() rejects path traversal session IDs and URL-encodes valid IDs', async () => {
  const paths: string[] = [];
  const fake = { get: async (p: string) => { paths.push(p); return {}; }, post: async (p: string) => { paths.push(p); return {}; }, patch: async () => ({}), async *stream(p: string) { paths.push(p); } } as any;
  const api = sessions(fake);
  for (const bad of ['', '..', '../health', 'a/b', 'a\\b', 'chat\n1', 'a?b']) {
    assert.throws(() => api.get(bad), /Invalid session id/);
    assert.throws(() => api.send(bad, 'hi'), /Invalid session id/);
  }
  await api.get('chat #1');
  assert.equal(paths.at(-1), '/api/harness/sessions/chat%20%231');
});

test('runShell enforces timeout', async () => {
  const out = await runShell('sleep 5', tmpdir(), 80);
  assert.match(out, /\(timed out\)/);
});

test('completeFiles keeps symlinks inside cwd and branchOf supports Git worktrees', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-int-'));
  const outside = await mkdtemp(join(tmpdir(), 'helios-out-'));
  t.after(async () => { await rm(dir, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); });
  await writeFile(join(outside, 'secret.txt'), 'secret');
  await symlink(outside, join(dir, 'escape'));
  await mkdir(join(dir, 'sub'));
  await writeFile(join(dir, 'sub', 'ok.txt'), 'ok');
  assert.deepEqual(await completeFiles(dir, 'escape/'), []);
  assert.deepEqual(await completeFiles(dir, 'sub/'), ['sub/ok.txt']);

  const gitdir = join(dir, 'real-git');
  await mkdir(gitdir);
  await writeFile(join(gitdir, 'HEAD'), 'ref: refs/heads/worktree-branch\n');
  const wt = join(dir, 'wt');
  await mkdir(wt);
  await writeFile(join(wt, '.git'), `gitdir: ${gitdir}\n`);
  assert.equal(await branchOf(wt), 'worktree-branch');
});

test('/mode accepts all six Local Permissions modes and refuses unknown ones', async () => {
  const patches: string[] = []; let configured: any;
  const { c, said } = context({ config: async (_id: string, p: any) => { patches.push(p.mode); return { mode: p.mode, backend: 'Auto' }; } });
  c.configured = s => { configured = s; };
  for (const mode of ['review', 'default', 'acceptEdits', 'auto', 'turbo', 'plan']) {
    await runCommand(`/mode ${mode}`, c);
    assert.equal(patches.at(-1), mode);
    assert.equal(configured.mode, mode);
    assert.deepEqual(said.at(-1), [`Mode: ${mode}`, 'info']);
  }
  await runCommand('/mode bogus', c);
  assert.equal(said.at(-1)![1], 'error');
  assert.equal(patches.length, 6);
});


test('/resume queue resumes the current queue without switching chats', async () => {
  const calls: string[] = [];
  const { c, said } = context({ resumeQueue: async (id: string) => { calls.push(id); return {}; } });
  await runCommand('/resume queue', c);
  assert.deepEqual(calls, ['chat-1']);
  assert.equal(said.at(-1)![0], 'Queued messages resumed.');
});

test('resumeQueue posts to the current session endpoint', async () => {
  const calls: unknown[] = [];
  const api = sessions({ post: async (...args: unknown[]) => { calls.push(args); return {}; } } as any);
  await api.resumeQueue('chat-1');
  assert.deepEqual(calls, [['/api/harness/sessions/chat-1/resume-queue', {}]]);
});

test('/context prints what fills the context, and /compact asks the brain without a model call', async () => {
  const report = { used: 33_710, limit: 64_000, window: 200_000, percent: 53, estimated: true, autoCompact: { value: null, auto: 64_000, options: [] },
    categories: [{ id: 'messages', label: 'Messages', tokens: 19_570 }, { id: 'memory_files', label: 'Memory files', tokens: 12 }], deferred: [{ id: 'skill_bodies', label: 'Skill instructions (deferred)', tokens: 1_200_000 }],
    lists: [{ id: 'memory_files', label: 'Memory files', items: [{ name: 'AGENTS.md', tokens: 12 }] }], compacting: false, canCompact: true, soon: true };
  let answer: any = report; const compacted: string[] = [];
  const { c, said, sent } = context({ context: async () => answer, compact: async (id: string) => { compacted.push(id); return { ok: true, before: 16_000, after: 2_000 }; } });
  await runCommand('/context', c);
  assert.equal(said.at(-1)![0], ['Context: 53% used, 33.7K of 64K tokens (estimated until the next reply)',
    'Messages                       19.6K  30.6%', 'Memory files (1)                  12  <0.1%', 'Skill instructions (deferred)   1.2M  not counted',
    'Auto-compacts at 64K (auto), soon. Summarize older messages now with /compact.'].join('\n'));
  answer = { ...report, estimated: false, soon: false, autoCompact: { ...report.autoCompact, value: 32_000 }, limit: 32_000, canCompact: false, why: 'There is no conversation to compact yet.' };
  await runCommand('/context', c); assert.match(said.at(-1)![0], /of 32K tokens\n/); assert.match(said.at(-1)![0], /\nAuto-compacts at 32K\. There is no conversation to compact yet\.$/);
  answer = { ...report, managed: 'Cursor', categories: [], deferred: [], lists: [] };
  await runCommand('/context', c); assert.deepEqual(said.at(-1), ['Cursor keeps its own context.', 'info']);
  await runCommand('/compact', c); assert.deepEqual(compacted, ['chat-1']); assert.match(said.at(-1)![0], /^Summarizing older messages/);
  await runCommand('/compact keep the API', c); assert.deepEqual(said.at(-1), ['/compact takes no options', 'error']); assert.equal(compacted.length, 1);
  c.api.compact = async () => { throw new Error('There is no conversation to compact yet.'); };
  await runCommand('/compact', c); assert.deepEqual(said.at(-1), ['There is no conversation to compact yet.', 'error']); assert.deepEqual(sent, []);
});
