import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { route, type RouteRequest } from '../src/router.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';
import { createContext } from '../src/harness/backends/context.ts';
import type { HarnessConfig, HarnessContext } from '../src/harness/session.ts';
import type { Provider } from '../src/harness/backends/cloud.ts';
import { tool, pathSchema } from '../src/harness/tools/types.ts';

const caps = { capped: () => false, hit() {} };
const cases: [string, Partial<RouteRequest>, string, boolean][] = [
  ['ordinary question', {}, 'claude', false],
  ['project edit', { kind: 'code' }, 'codex', false],
  ['private note overrides Free', { choice: 'Free', sensitivity: 'local' }, 'local-general', false],
  ['calendar needs local summary', { sensitivity: 'summary' }, 'claude', true],
  ['offline code', { internet: false, kind: 'code' }, 'local-coder', false],
  ['limit with no local model', { caps: { capped: () => true }, localReady: false }, 'free', false],
];
for (const [task, options, target, summarize] of cases) test('Routing · ' + task, () => {
  const result = route({ kind: 'chat', sensitivity: 'cloud', internet: true, choice: 'Auto', caps, ...options });
  assert.ok('target' in result);
  assert.equal(result.target, target);
  assert.equal(result.summarizeFirst, summarize);
});

// The same read-only tasks run against deterministic protocol replays or an explicitly chosen subscription CLI.
const model = process.env.HELIOS_EVAL_MODEL ?? 'replay';
assert.ok(['replay', 'Claude', 'Codex'].includes(model), 'HELIOS_EVAL_MODEL must be replay, Claude or Codex');
for (const needsRead of [false, true]) test(`${model} · ${needsRead ? 'find the current release using one relevant tool' : 'answer from a named note without tools'}`, async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'helios-eval-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault'));
  await vault.ensureLayout();
  await writeFile(join(dir, 'HELIOS.md'), 'The current release file is releases/current.txt.');
  for (const [name, body] of [['Launch', 'The launch city is Daegu.'], ['Archive', 'Old plan: Edinburgh.']]) {
    await vault.write('Knowledge/' + name + '.md', { id: name.toLowerCase(), type: 'note', source: { kind: 'user', ref: 'eval' }, sensitivity: 'cloud' }, body);
  }
  const prompt = needsRead ? 'Read the current release file once and answer with only its version, no commentary.' :
    'Use @note:Launch to answer with only the launch city. No tools or commentary.';
  const read = { name: 'read_file', input: { path: 'releases/current.txt' } };
  const expected = needsRead ? 'v4.7.2' : 'Daegu';
  const calls: unknown[] = [], prompts: string[] = [];
  const replay: Provider = async function* (options) {
    prompts.push(options.prompt);
    assert.ok(prompts.length <= 2);
    const action = needsRead && prompts.length === 1 ? { tools: [read] } : { final: expected };
    yield { kind: 'text', text: JSON.stringify(action) };
    yield { kind: 'done' };
  };
  const tools = ['read_file', 'list_directory'].map(name => tool(name, 'read', { properties: pathSchema, required: ['path'] },
    async () => {}, async () => { throw Error('Only synthetic tool results are allowed'); }));
  const config: HarnessConfig = { id: 'eval', cwd: dir, dirs: [], mode: 'plan', sensitivity: 'cloud', backend: model === 'replay' ? 'Auto' : model };
  const backend = createBackendFactory({ models: { url: () => null }, context: createContext({ vault }), caps, tools,
    internet: async () => true, ...(model === 'replay' ? { claude: replay, codex: replay } : {}) })(config);
  t.after(() => backend.close());
  const ctx: HarnessContext = {
    session: config, history: [], signal: AbortSignal.timeout(90_000), getSensitivity: () => 'cloud',
    updateSensitivity: async level => assert.equal(level, 'cloud'), readNote: path => vault.read(path),
    waitPermission: async () => assert.fail('unexpected permission'), denied: () => assert.fail('unexpected refusal'), emit: async () => {},
    async runTool(name, input) {
      calls.push({ name, input });
      assert.deepEqual(calls, needsRead ? [read] : []);
      return { ok: true, output: 'v4.7.2' };
    },
  };
  let answer = '';
  for await (const e of backend.turn([], prompt, ctx)) {
    if (e.t === 'text') answer += e.v;
    if (e.t === 'error') assert.fail(e.message);
    if (e.t === 'backend') assert.equal(e.target, model === 'Claude' ? 'claude' : 'codex');
  }
  if (model === 'replay') {
    assert.match(prompts[0], /releases\/current\.txt/);
    assert.doesNotMatch(prompts.join(''), /Edinburgh/);
    if (needsRead) {
      assert.doesNotMatch(prompts[0], /v4\.7\.2|Daegu/);
      assert.match(prompts[1], /Tool result \(ok\): v4\.7\.2/);
    } else assert.match(prompts[0], /The launch city is Daegu/);
  }
  assert.deepEqual(calls, needsRead ? [read] : []);
  assert.equal(answer.trim(), expected);
});
