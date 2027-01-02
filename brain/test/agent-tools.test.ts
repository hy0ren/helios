import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchSpec, parseEvent } from '../src/jobs/launch.ts';
import { Vault, vaultProblem } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { createAgents, modelOptions, WALLED } from '../src/agents.ts';

const agent = { n: 'A', brief: 'SECRET BRIEF', realm: { workspace: '/w', folders: [], tools: [] } } as never;
const o = { jobDir: '/j', token: 'TOKEN', url: 'http://u', mcp: { command: 'node', args: ['m'] } };

test('Cursor runs sandboxed as helios-agent, with the brief and token out of argv', () => {
  const s = launchSpec(agent, 'cursor', 'do it', o), line = s.args.join(' ');
  assert.equal(s.cmd, 'sudo');
  assert.ok(line.includes('-u helios-agent'));
  assert.ok(line.includes('--sandbox enabled'));
  assert.ok(!line.includes('SECRET BRIEF') && !line.includes('do it'));
  assert.match(s.files['task.md'], /SECRET BRIEF[\s\S]*do it/);
});

test('OpenCode on its own models: no Claude or OpenAI providers, no shell, and never the local model URL', () => {
  const s = launchSpec(agent, 'opencode', 'x', o), cfg = JSON.parse(s.env.OPENCODE_CONFIG_CONTENT!);
  assert.deepEqual(cfg.disabled_providers, ['anthropic', 'openai']);
  assert.equal(cfg.provider, undefined);
  assert.equal(cfg.permission.bash, 'deny');
  assert.ok(!s.args.includes('--model'));
  const local = launchSpec(agent, 'local-coder', 'x', { ...o, localUrl: 'http://l' });
  assert.ok(local.args.includes('helios/local-coder'), 'local agents are unchanged');
});

test('Cursor output becomes steps and a result', () => {
  assert.deepEqual(parseEvent('cursor', { type: 'tool_call', subtype: 'started', tool_call: { readToolCall: { args: { path: '/w/a.md' } } } } as never).steps, [['read /w/a.md', []]]);
  assert.deepEqual(parseEvent('cursor', { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as never), { steps: [], end: { ok: true }, text: 'Done' });
  assert.equal(parseEvent('cursor', { type: 'result', subtype: 'error', is_error: true, result: 'No' } as never).end?.ok, false);
});

test('third-party agents can’t be given a local-only folder', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'walled-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const agents = createAgents({ vault, log: new EventLog(vault) }); await agents.seed();
  const note = await vault.read('Agents/herald.md');
  await vault.write('Agents/mine.md', { ...note.fm, id: 'mine', n: 'Mine', tool: 'cursor', source: { kind: 'user', ref: 'city' } } as never, note.body);
  await agents.load();
  assert.ok(WALLED.has(agents.get('mine')!.tool));
  const realm = { ...agents.get('mine')!.realm, folders: ['People'] };
  assert.equal(await agents.patch('mine', { realm }), 'local-folder');
});

test('the vault may not sit inside a git repository or a cloud folder', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'where-'));
  assert.equal(vaultProblem(join(dir, 'Vault')), null);
  await mkdir(join(dir, 'repo/.git'), { recursive: true });
  assert.match(vaultProblem(join(dir, 'repo/sub/Vault'))!, /inside the git repository/);
  assert.match(vaultProblem('/Users/x/Library/Mobile Documents/com~apple~CloudDocs/Vault')!, /cloud-synced/);
  assert.match(vaultProblem('/Users/x/Library/CloudStorage/Dropbox/Vault')!, /cloud-synced/);
});

test('an agent\'s model and thinking level reach its own tool\'s flags, and only that tool', () => {
  const on = (tool: any, model?: string, effort?: string) => ({ ...agent, tool, model, effort });
  const claude = launchSpec(on('claude', 'claude-opus-5-5', 'xhigh'), 'claude', 'x', o).args;
  assert.equal(claude[claude.indexOf('--model') + 1], 'claude-opus-5-5'); assert.equal(claude[claude.indexOf('--effort') + 1], 'xhigh');
  const codex = launchSpec(on('codex', 'gpt-6.1-sol', 'ultra'), 'codex', 'x', o).args;
  assert.equal(codex[codex.indexOf('-m') + 1], 'gpt-6.1-sol'); assert.ok(codex.includes('model_reasoning_effort="ultra"'));
  const cursor = launchSpec(on('cursor', 'sonnet-4-thinking'), 'cursor', 'x', o).args;
  assert.equal(cursor[cursor.indexOf('--model') + 1], 'sonnet-4-thinking');
  const open = launchSpec(on('opencode', 'groq/kimi', 'high'), 'opencode', 'x', o).args;
  assert.equal(open[open.indexOf('--model') + 1], 'groq/kimi'); assert.equal(open[open.indexOf('--variant') + 1], 'high');
  const fellBack = launchSpec(on('claude', 'claude-opus-5-5', 'max'), 'local-coder', 'x', { ...o, localUrl: 'http://l' }).args;
  assert.ok(fellBack.includes('helios/local-coder') && !fellBack.includes('claude-opus-5-5') && !fellBack.includes('--effort'), 'a fallback tool never gets the other tool\'s model');
  const plain = launchSpec(on('claude'), 'claude', 'x', o).args;
  assert.ok(!plain.includes('--model') && !plain.includes('--effort'), 'unset means the tool default');
});

test('model and thinking are checked against the tool, and a hand-edited note can\'t inject flags', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-agent-model-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'v/Helios'), { recursive: true });
  const vault = new Vault(join(dir, 'v')), log = new EventLog(vault);
  const note = (id: string, tool: string, extra = {}) => vault.write(`Agents/${id}.md`, { id, type: 'agent', tool, n: id, realm: { workspace: `/Users/Shared/Helios/Workspaces/${id}`, folders: [], tools: [] }, cadence: 'ask', grp: 'ask', sensitivity: 'cloud', source: { kind: 'user', ref: 't' }, ...extra } as never, 'Do it.\n');
  await note('a1', 'claude'); await note('a2', 'cursor'); await note('a3', 'local-coder'); await note('a4', 'claude', { model: '--dangerously-skip-permissions', effort: 'ultra' });
  const agents = createAgents({ vault, log }); await agents.load();
  assert.equal(((await agents.patch('a1', { model: 'claude-sonnet-5-5', effort: 'max' })) as any).effort, 'max');
  assert.equal(await agents.patch('a1', { effort: 'ultra' }), 'model', 'Claude has no ultra');
  assert.equal(await agents.patch('a1', { model: '--evil' }), 'model');
  assert.equal(await agents.patch('a2', { effort: 'high' }), 'model', 'Cursor has no thinking flag');
  assert.equal(await agents.patch('a3', { model: 'claude-opus-5-5' }), 'model', 'local agents stay on local models');
  assert.equal(agents.get('a4')!.model, undefined); assert.equal(agents.get('a4')!.effort, undefined);
  const cleared = await agents.patch('a1', { model: '', effort: '' }) as any;
  assert.equal(cleared.model, undefined); assert.equal(cleared.effort, undefined);
});

test('the Model dialog offers Claude\'s models and the ones Codex says this account has, with each one\'s levels', async t => {
  const home = await mkdtemp(join(tmpdir(), 'helios-home-')); t.after(() => rm(home, { recursive: true, force: true }));
  assert.deepEqual((await modelOptions(home)).codex.models, [], 'no Codex cache is fine');
  await mkdir(join(home, '.codex'));
  await writeFile(join(home, '.codex/models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-a', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'ultra' }] }, { slug: 'gpt-hidden', visibility: 'hide', supported_reasoning_levels: [] }] }));
  const o2 = await modelOptions(home);
  assert.deepEqual(o2.codex.models, [{ id: 'gpt-a', label: 'gpt-a', efforts: ['low', 'ultra'] }]);
  assert.ok(o2.claude.models.some(m => m.id === 'claude-opus-5-6' && m.label === 'Opus 5.6'));
});

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
test('the Model dialog builds from the capabilities when given, keeping ultra on Codex models that have it', async () => {
  const caps = { all: async () => ({ claude: { opus: { levels: ['low', 'high'], fast: null, ultra: false } }, codex: { 'gpt-a': { levels: ['low'], fast: null, ultra: true }, 'gpt-b': { levels: ['medium'], fast: null, ultra: false } }, codexDefault: 'gpt-a' }) };
  const o = await modelOptions('/nonexistent', caps as never);
  assert.deepEqual(o.claude.models.map(m => [m.id, m.label, m.efforts]), [['claude-fable-5-2', 'Fable 5.2', LEVELS], ['claude-opus-5-6', 'Opus 5.6', ['low', 'high']], ['claude-sonnet-5-6', 'Sonnet 5.6', LEVELS], ['claude-haiku-5-5', 'Haiku 5.5', LEVELS]]);
  assert.deepEqual(o.codex.models, [{ id: 'gpt-a', label: 'gpt-a', efforts: ['low', 'ultra'] }, { id: 'gpt-b', label: 'gpt-b', efforts: ['medium'] }]);
  const empty = await modelOptions('/nonexistent', { all: async () => ({ claude: {}, codex: {}, codexDefault: '' }) } as never);
  assert.ok(empty.claude.models.some(m => m.id === 'claude-opus-5-6' && m.efforts.join() === LEVELS.join()), 'an empty probe keeps the table with every level');
});

test('provider completion usage is validated and never invents costs', () => {
  assert.deepEqual((parseEvent('claude', { type: 'result', subtype: 'success', usage: { input_tokens: 120, output_tokens: 35 }, total_cost_usd: 0.24 } as never) as any).usage,
    { input: 120, output: 35, costUsd: 0.24 });
  assert.deepEqual((parseEvent('codex', { type: 'turn.completed', usage: { input_tokens: 90, output_tokens: 12 } } as never) as any).usage,
    { input: 90, output: 12 });
  for (const usage of [{ input_tokens: -1, output_tokens: 2 }, { input_tokens: '4', output_tokens: 2 }, { input_tokens: 1.5, output_tokens: 2 }, { input_tokens: 1, output_tokens: Infinity }]) {
    assert.equal((parseEvent('claude', { type: 'result', subtype: 'success', usage } as never) as any).usage, undefined);
    assert.equal((parseEvent('codex', { type: 'turn.completed', usage } as never) as any).usage, undefined);
  }
  assert.deepEqual((parseEvent('claude', { type: 'result', subtype: 'success', usage: { input_tokens: 1, output_tokens: 2 }, total_cost_usd: -1 } as never) as any).usage, { input: 1, output: 2 });
  assert.equal((parseEvent('codex', { type: 'turn.completed' } as never) as any).usage, undefined);
});
