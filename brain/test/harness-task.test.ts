// Task 9: subagents. A child runs in the parent's folder with the parent's rules; tools and mode only narrow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskTool } from '../src/harness/tools/task.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import type { Tool } from '../src/harness/tools/index.ts';
import type { Backend, HarnessConfig, HarnessContext } from '../src/harness/session.ts';

const fake = (name: string, risk: Tool['risk'], output = 'ok'): Tool => ({ name, description: name, risk, schema: { type: 'object' }, preflight: async () => {}, run: async () => ({ ok: true, output }) });
const TOOLS = [fake('read_file', 'read', 'file text'), fake('grep', 'read'), fake('bash', 'exec'), fake('write_file', 'write')];
const allow = { check: async () => 'allow' as const };
type Script = (ctx: HarnessContext, text: string, config: Readonly<HarnessConfig>) => Promise<string>;
function setup(script: Script, o: { permissions?: any } = {}) {
  const configs: HarnessConfig[] = [];
  const factory = (config: Readonly<HarnessConfig>): Backend => ({
    async *turn(_h, text, ctx) { configs.push(config as HarnessConfig); yield { t: 'text', v: await script(ctx, text, config) }; }, close() {},
  });
  // The task tool and the dispatcher refer to each other, so the dispatcher is bound late (as in main.ts).
  let runTool!: ReturnType<typeof createDispatcher>;
  const task = createTaskTool({ backendFactory: () => factory, runTool: (n, i, c) => runTool(n, i, c), tools: () => [...TOOLS, task] });
  runTool = createDispatcher({ tools: [...TOOLS, task], permissions: o.permissions ?? allow });
  return { task, runTool, configs };
}
function parent(over: Partial<HarnessConfig> = {}, extra: Partial<HarnessContext> & { depth?: number } = {}) {
  const emitted: any[] = []; let level = over.sensitivity ?? 'cloud';
  const ctx = { signal: new AbortController().signal, session: { id: 'chat-p', cwd: '/w', dirs: [], backend: 'Auto', mode: 'default', sensitivity: 'cloud', effort: 'medium', ...over },
    history: [], emit: async (e: any) => { emitted.push(e); }, getSensitivity: () => level, updateSensitivity: async (l: any) => { level = l; },
    waitPermission: async () => 'allow', readNote: async () => { throw new Error('no'); }, denied: () => {}, runTool: async () => ({}), ...extra } as any;
  return { ctx, emitted, level: () => level };
}
const call = (s: ReturnType<typeof setup>, p: ReturnType<typeof parent>, input: object) => s.runTool('task', input, p.ctx) as Promise<{ ok: boolean; output: string }>;

test('only the parent turn can consume its steering request', async () => {
  let consumed = 0;
  const p = parent({}, {takeSteering:async()=>{consumed++;return 'Parent-only follow-up';}});
  const s = setup(async ctx=>await ctx.takeSteering?.(true) ?? 'Child has no parent steering');
  const result = await call(s,p,{role:'reader',prompt:'Read the fixture'});
  assert.equal(result.ok,true);
  assert.match(result.output,/Child has no parent steering/);
  assert.equal(consumed,0);
});

test('a fresh project context cannot continue a subagent from the earlier session', async ()=>{
  const s = setup(async ctx=>ctx.history.map(row=>row.text).join(' ') || 'Fresh answer');
  const original = parent(), fresh = parent({}, {contextGeneration:'01234567-1234-4123-8123-0123456789ab'});
  await call(s,original,{role:'reader',prompt:'Old task'});
  assert.deepEqual(s.task.subs.roles(original.ctx.session.id),['reader']);
  assert.deepEqual(s.task.subs.roles(fresh.ctx.session.id,fresh.ctx.contextGeneration),[]);
  await assert.rejects(s.task.subs.followUp(fresh.ctx,'reader','new task'),/isn't running/);
  await call(s,fresh,{role:'reader',prompt:'Fresh task'});
  const restored = setup(async ctx=>ctx.history.map(row=>row.text).join(' '));
  restored.task.subs.restore(fresh.ctx.session.id,s.task.subs.saved(fresh.ctx.session.id));
  await restored.task.subs.followUp(fresh.ctx,'reader','more');
  assert.equal(fresh.emitted.at(-1).v,'Fresh task Fresh answer');
});

test('a child refused a tool its parent did not give it; allowed tools run and the child reports back', async () => {
  const s = setup(async ctx => {
    const bash = await ctx.runTool('bash', { command: 'ls' }) as any, read = await ctx.runTool('read_file', { path: 'a' }) as any;
    return `bash ${bash.ok ? 'ran' : 'refused: ' + bash.output}; read ${read.output}`;
  });
  const p = parent();
  const r = await call(s, p, { role: 'reader', prompt: 'look', tools: ['read_file', 'grep'] });
  assert.equal(r.ok, true);
  assert.match(r.output, /bash refused: bash is not available to this subagent; read file text/);
  assert.ok(p.emitted.some(e => e.t === 'tool_call' && e.name === 'read_file' && e.sub === 'reader'), 'child steps show under the parent, tagged with the role');
});

test('a child of a local parent cannot use Claude, and a child that reads local data makes its parent local', async () => {
  const s = setup(async ctx => { await ctx.updateSensitivity('local'); return 'read a private note'; });
  const local = parent({ sensitivity: 'local' });
  const refused = await call(s, local, { role: 'r', prompt: 'x', model: 'Claude' });
  assert.equal(refused.ok, false); assert.match(refused.output, /local/i);
  const free = await call(s, local, { role: 'f', prompt: 'x', model: 'Free' });
  assert.equal(free.ok, false); assert.match(free.output, /local/i);
  const p = parent();
  await call(s, p, { role: 'r', prompt: 'x' });
  assert.equal(p.level(), 'local');
});

test('mode and tools only narrow: a plan parent makes a plan child, and acceptEdits under default stays default', async () => {
  const s = setup(async () => 'done');
  await call(s, parent({ mode: 'plan' }), { role: 'a', prompt: 'x', mode: 'acceptEdits' });
  await call(s, parent({ mode: 'default' }), { role: 'b', prompt: 'x', mode: 'acceptEdits' });
  await call(s, parent({ mode: 'acceptEdits' }), { role: 'c', prompt: 'x', mode: 'plan' });
  assert.deepEqual(s.configs.map(c => c.mode), ['plan', 'default', 'plan']);
  assert.equal((await call(s, parent(), { role: 'd', prompt: 'x', tools: ['nope'] })).ok, false);
});

test('a child never inherits Fast or Ultra; effort and thinking carry over', async () => {
  const s = setup(async () => 'done');
  await call(s, parent({ backend: 'Codex', effort: 'high', fast: true, ultra: true, thinking: false }), { role: 'a', prompt: 'x' });
  const c = s.configs[0];
  assert.equal('fast' in c, false); assert.equal('ultra' in c, false);
  assert.equal(c.effort, 'high'); assert.equal(c.thinking, false);
});

test('five tasks at once run four at a time', async () => {
  let running = 0, most = 0;
  const s = setup(async () => { running++; most = Math.max(most, running); await new Promise(r => setTimeout(r, 30)); running--; return 'ok'; });
  const p = parent();
  const results = await Promise.all(Array.from({ length: 5 }, (_, i) => call(s, p, { role: `r${i}`, prompt: 'x' })));
  assert.ok(results.every(r => r.ok)); assert.equal(most, 4);
});

test('depth two is the limit: a grandchild may not start another task', async () => {
  const s = setup(async ctx => { const r = await ctx.runTool('task', { role: 'deeper', prompt: 'x' }) as any; return r.ok ? 'went deeper' : r.output; });
  assert.match((await call(s, parent({}, { depth: 2 } as never), { role: 'r', prompt: 'x' })).output, /Subagents can't go deeper than two levels/);
  assert.match((await call(s, parent(), { role: 'r', prompt: 'x' })).output, /went deeper/, 'a child (depth 1) may start a grandchild (depth 2)');
});

test('a child’s edits are listed as files touched, and its permission prompts go to the parent', async () => {
  const asked: any[] = [];
  const s = setup(async ctx => { await ctx.runTool('write_file', { path: 'src/a.ts', content: 'x' }); return 'edited'; }, { permissions: { check: async (t: Tool) => t.risk === 'write' ? 'ask' as const : 'allow' as const } });
  const p = parent({}, { waitPermission: async (c: any) => { asked.push(c); return 'allow'; } });
  const r = await call(s, p, { role: 'editor', prompt: 'x' });
  assert.equal(asked.length, 1); assert.equal(asked[0].name, 'write_file');
  assert.match(r.output, /edited[\s\S]*Files touched: src\/a\.ts/);
});

test('four children that each start a grandchild finish: each level has its own four slots', async () => {
  const s = setup(async (ctx, text) => { if (text === 'leaf') return 'leaf done'; const r = await ctx.runTool('task', { role: 'leaf', prompt: 'leaf' }) as any; return r.output; });
  const p = parent();
  const all = Promise.all(Array.from({ length: 4 }, (_, i) => call(s, p, { role: `c${i}`, prompt: 'x' })));
  const r = await Promise.race([all, new Promise<'stuck'>(ok => setTimeout(() => ok('stuck'), 2000))]);
  assert.notEqual(r, 'stuck'); assert.ok((r as any[]).every(x => /leaf done/.test(x.output)));
});
