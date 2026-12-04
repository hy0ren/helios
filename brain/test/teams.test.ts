// Task 10: teams. A team note names an orchestrator model and members (role, model, tools, mode, review).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { Vault } from '../src/vault.ts';
import { createTeams, teamPrompt } from '../src/harness/teams.ts';
import { createTaskTool } from '../src/harness/tools/task.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';
import type { Tool } from '../src/harness/tools/index.ts';
import type { Backend, HarnessConfig } from '../src/harness/session.ts';

const NAMES = ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search', 'task'];
async function teams(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'teams-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  return { vault, teams: createTeams({ vault, tools: () => NAMES }) };
}

test('the starter teams are seeded once and web-build loads with its members', async t => {
  const { vault, teams: tm } = await teams(t);
  assert.equal(await tm.seed(), 4);
  const web = await tm.get('web-build');
  assert.equal(web.orchestrator.model, 'Claude');
  assert.deepEqual(web.members.map(m => [m.role, m.model, m.review]), [['builder', 'Local coder', 'full'], ['tester', 'Local coder', 'light']]);
  assert.deepEqual((await tm.list()).map(x => x.name), ['code-review', 'paper-draft', 'research', 'web-build']);
  const { rm: remove } = await import('node:fs/promises'); await remove(await vault.resolve('Teams/research.md'));
  assert.equal(await tm.seed(), 0, 'a deleted starter stays deleted');
  await assert.rejects(tm.get('nope'), /No team called nope/);
  assert.match(teamPrompt(web), /builder[\s\S]*Local coder[\s\S]*review: full/);
});

test('a team note naming an unknown tool fails validation with the member and the tool named', async t => {
  const { vault, teams: tm } = await teams(t);
  await vault.write('Teams/broken.md', { id: 'team-broken', type: 'team', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' }, when: 'x', orchestrator: { model: 'Claude' },
    members: [{ role: 'deployer', model: 'Local coder', tools: ['read_file', 'deploy'], mode: 'default', review: 'none' }] } as never, '');
  await assert.rejects(tm.get('broken'), /Team broken: deployer has no tool "deploy"/);
  assert.match(JSON.stringify(await tm.list()), /deployer has no tool/);
  await vault.write('Teams/bad-model.md', { id: 'team-bad', type: 'team', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' }, when: 'x', orchestrator: { model: 'GPT-9' }, members: [] } as never, '');
  await assert.rejects(tm.get('bad-model'), /orchestrator model/);
});

// A fake backend per child; records each child's config and answers with a script.
function harness(tm: ReturnType<typeof createTeams>, answer: (config: Readonly<HarnessConfig>, text: string, ctx: any) => Promise<string>, backendEvents: any[] = [], team = 'web-build') {
  const configs: HarnessConfig[] = [];
  const fake = (n: string, risk: Tool['risk']): Tool => ({ name: n, description: n, risk, schema: { type: 'object' }, preflight: async () => {}, run: async () => ({ ok: true, output: 'ok' }) });
  const tools: Tool[] = NAMES.filter(n => n !== 'task').map(n => fake(n, n === 'bash' ? 'exec' : /write|edit/.test(n) ? 'write' : 'read'));
  let runTool!: ReturnType<typeof createDispatcher>;
  const factory = (config: Readonly<HarnessConfig>): Backend => ({ async *turn(_h, text, ctx) { configs.push(config as HarnessConfig); for (const e of backendEvents) yield e; yield { t: 'text', v: await answer(config, text, ctx) }; }, close() {} });
  const task = createTaskTool({ backendFactory: () => factory, runTool: (n, i, c) => runTool(n, i, c), tools: () => [...tools, task], teams: tm });
  runTool = createDispatcher({ tools: [...tools, task], permissions: { check: async () => 'allow' as const } });
  const ctx = { signal: new AbortController().signal, session: { id: 'chat-t', cwd: '/w', dirs: [], backend: 'Claude', mode: 'default', sensitivity: 'cloud', team },
    history: [], emit: async () => {}, getSensitivity: () => 'cloud', updateSensitivity: async () => {}, waitPermission: async () => 'allow', readNote: async () => { throw new Error('x'); }, denied: () => {}, runTool: async () => ({}) } as any;
  return { configs, call: (input: object) => runTool('task', input, ctx) as Promise<{ ok: boolean; output: string }> };
}

test('a member role brings its model, tools and mode; full review runs a fresh read-only reviewer on its work', async t => {
  const { teams: tm } = await teams(t); await tm.seed();
  const h = harness(tm, async (config, text, ctx) => {
    if (/^Review/.test(text)) return 'Looks right';
    const w = await ctx.runTool('write_file', { path: 'a.ts', content: 'x' });
    return `built (${w.ok ? 'wrote' : w.output})`;
  });
  const tester = await h.call({ role: 'tester', prompt: 'run the checks', mode: 'acceptEdits' });
  assert.match(tester.output, /write_file is not available to this subagent/, 'the tester has no write tool');
  assert.deepEqual([h.configs[0].backend, h.configs[0].mode], ['Local coder', 'default']);
  const builder = await h.call({ role: 'builder', prompt: 'add a form' });
  assert.match(builder.output, /built \(wrote\)[\s\S]*Files touched: a\.ts[\s\S]*Review: Looks right/);
  const reviewer = h.configs.at(-1)!;
  assert.equal(reviewer.mode, 'plan', 'the reviewer only reads');
});

test('a member whose local model is not loaded falls back and the answer says so', async t => {
  const { teams: tm } = await teams(t); await tm.seed();
  const h = harness(tm, async () => 'tests pass', [{ t: 'backend', target: 'local-general', reason: "Local coder isn't loaded; using Local general" }]);
  assert.match((await h.call({ role: 'tester', prompt: 'x' })).output, /tests pass[\s\S]*Local coder isn't loaded; using Local general/);
});

test('the backend says when it falls back from an unloaded local model, and an orchestrator sees its team', async t => {
  const server = createServer((req, res) => { req.resume(); res.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n'); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  const { teams: tm } = await teams(t); await tm.seed();
  const prompts: string[] = [];
  const factory = createBackendFactory({ models: { url: role => role === 'general' ? url : null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true, teams: tm,
    claude: async function* (o) { prompts.push(o.prompt); yield { kind: 'text' as const, text: '{"final":"ok"}' }; yield { kind: 'done' as const }; } });
  const ctx = (backend: string, team?: string) => ({ signal: new AbortController().signal, session: { id: 'c', cwd: '/w', dirs: [], backend, mode: 'default', sensitivity: 'cloud', ...(team ? { team } : {}) },
    history: [], emit: async () => {}, getSensitivity: () => 'cloud', updateSensitivity: async () => {}, waitPermission: async () => 'allow', readNote: async () => { throw new Error('x'); }, denied: () => {}, runTool: async () => ({}) }) as any;
  const run = async (config: any) => { const out: any[] = []; for await (const e of (await factory(config)).turn([], 'go', ctx(config.backend, config.team))) out.push(e); return out; };
  const events = await run({ id: 'c', cwd: '/w', dirs: [], backend: 'Local coder', mode: 'default', sensitivity: 'cloud' });
  assert.ok(events.some(e => e.t === 'backend' && e.target === 'local-general' && /Local coder isn't loaded/.test(e.reason)));
  await run({ id: 'c', cwd: '/w', dirs: [], backend: 'Claude', mode: 'default', sensitivity: 'cloud', team: 'web-build' });
  assert.match(prompts[0], /You lead the web-build team[\s\S]*builder/);
});

test('a session can use a team: it is saved with the session, an unknown team is refused, and teams are listed', async t => {
  const { createHarness } = await import('../src/harness/session.ts');
  const { Index } = await import('../src/index-db.ts');
  const { EventLog } = await import('../src/log.ts');
  const { vault, teams: tm } = await teams(t); await tm.seed();
  const dir = await mkdtemp(join(tmpdir(), 'team-session-'));
  const h = await createHarness({ vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: dir, teams: tm });
  t.after(async () => { await h.close(); await rm(dir, { recursive: true, force: true }); });
  const { id } = await h.create({ cwd: dir, backend: 'Claude', mode: 'default', team: 'web-build' } as never);
  assert.equal(h.get(id).team, 'web-build');
  await assert.rejects(h.create({ cwd: dir, backend: 'Claude', mode: 'default', team: 'nope' } as never), /No team called nope/);
  assert.equal((await h.update(id, { team: '' } as never)).team, undefined);
  assert.deepEqual((await h.teams()).map((x: any) => x.name), ['code-review', 'paper-draft', 'research', 'web-build']);
});

test('team definitions accept review, auto, and turbo member modes and clamp to the parent mode', async t => {
  const { vault, teams: tm } = await teams(t);
  await vault.write('Teams/modes.md', {
    id: 'team-modes', type: 'team', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' },
    when: 'testing modes', orchestrator: { model: 'Claude' },
    members: [
      { role: 'reviewer', model: 'Local coder', tools: ['read_file'], mode: 'review', review: 'none' },
      { role: 'builder', model: 'Local coder', tools: ['read_file', 'write_file'], mode: 'auto', review: 'none' },
      { role: 'runner', model: 'Local coder', tools: ['read_file', 'bash'], mode: 'turbo', review: 'none' },
    ],
  } as never, '');
  const loaded = await tm.get('modes');
  assert.deepEqual(loaded.members.map(m => m.mode), ['review', 'auto', 'turbo']);

  await vault.write('Teams/bad-mode.md', {
    id: 'team-bad-mode', type: 'team', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' },
    when: 'bad', orchestrator: { model: 'Claude' },
    members: [{ role: 'x', model: 'Local coder', tools: ['read_file'], mode: 'invalid', review: 'none' }],
  } as never, '');
  await assert.rejects(tm.get('bad-mode'), /mode is one of/);

  // Parent session in 'default' clamps 'auto' -> 'default' and keeps 'review' -> 'review'
  const h = harness(tm, async () => 'ok', [], 'modes');
  await h.call({ role: 'builder', prompt: 'try', mode: 'turbo' });
  await h.call({ role: 'reviewer', prompt: 'inspect' });
  assert.deepEqual(h.configs.map(c => c.mode), ['default', 'review']);
});
