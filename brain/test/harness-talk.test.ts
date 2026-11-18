// Windows talk to each other (2026-11-17 spec): ask_session between project windows, and Daniel talking to a subagent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness, type Backend, type HarnessConfig, type HarnessContext, type HarnessEvent } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createTaskTool } from '../src/harness/tools/task.ts';
import { createSessionTools } from '../src/harness/tools/sessions.ts';
import { harnessHttp } from '../src/harness/http.ts';
import { check, rememberRule } from '../src/harness/permissions.ts';
import type { Tool } from '../src/harness/tools/index.ts';

type Script = (text: string, ctx: HarnessContext & { depth?: number }, config: Readonly<HarnessConfig>) => AsyncIterable<HarnessEvent>;
const fake = (name: string, risk: Tool['risk']): Tool => ({ name, description: name, risk, schema: { type: 'object' }, preflight: async () => {}, run: async () => ({ ok: true, output: 'ok' }) });
const tick = () => new Promise(r => setTimeout(r, 5));
async function until(fn: () => unknown, what = 'condition') { for (let i = 0; i < 400; i++) { if (fn()) return; await tick(); } throw Error(`timeout: ${what}`); }
// A promise the test opens by hand, or that opens when the turn is stopped.
function gate(signal?: AbortSignal) { let open!: () => void; const p = new Promise<void>(r => { open = r; signal?.addEventListener('abort', () => r(), { once: true }); }); return { p, open }; }

async function fixture(t: any, script: Script, o: { waitMs?: number } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'harness-talk-'));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const turns: { text: string; config: HarnessConfig; history: any[]; events: any[]; depth?: number }[] = [];
  const backendFactory = (config: Readonly<HarnessConfig>): Backend => ({
    async *turn(h, text, ctx) { turns.push({ text, config: config as HarnessConfig, history: [...ctx.history], events: [...h], depth: (ctx as any).depth }); yield* script(text, ctx, config); }, close() {},
  });
  // As in main.ts: the task and session tools reach the dispatcher and the harness late.
  let runTool!: ReturnType<typeof createDispatcher>; let harness!: Awaited<ReturnType<typeof createHarness>>;
  const tools: Tool[] = [];
  const task = createTaskTool({ backendFactory: () => backendFactory, runTool: (n, i, c) => runTool(n, i, c), tools: () => tools });
  tools.push(fake('read_file', 'read'), fake('bash', 'exec'), fake('write_file', 'write'), task, ...createSessionTools({ harness: () => harness, waitMs: o.waitMs }));
  runTool = createDispatcher({ tools, permissions: { check: async (tool, input, c) => check(tool, input, { mode: c.mode, rules: { allow: [], deny: [] } }) } });
  const deps = { vault, index: new Index(':memory:'), log, dataDir: dir, backendFactory, runTool, subs: task.subs };
  harness = await createHarness(deps);
  t.after(async () => { await harness.close(); await rm(dir, { recursive: true, force: true }); });
  const open = async (mode: HarnessConfig['mode'] = 'acceptEdits', backend: HarnessConfig['backend'] = 'Auto') => (await harness.create({ cwd: dir, backend, mode })).id;
  const idle = (id: string) => until(() => harness.get(id).state === 'idle', `${id} idle`);
  const say = async (id: string, text: string) => { await harness.send(id, text); await idle(id); };
  return { dir, vault, log, deps, turns, task, get harness() { return harness; }, set harness(h) { harness = h; }, open, idle, say };
}
const events = (f: any, id: string) => f.harness.events(id, 0) as any[];
const ask = async (ctx: HarnessContext, session: string, message: string) => await ctx.runTool('ask_session', { session, message }) as { ok: boolean; output: string };

test('ask_session round trip: the answer and touched files come back; both windows and the daily log show it', async t => {
  let a = '', b = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'go') { const r = await ask(ctx, b, 'please add x'); yield { t: 'text', v: `got: ${r.output}` }; }
    if (text === 'please add x') { await ctx.runTool('write_file', { path: 'x.ts', content: '1' }); yield { t: 'text', v: 'added x' }; }
  });
  a = await f.open(); b = await f.open();
  await f.say(b, 'hello b'); await f.say(a, 'hello a');   // titles
  await f.say(a, 'go'); await f.idle(b);
  const sent = events(f, a);
  const call = sent.find(e => e.t === 'tool_call' && e.name === 'ask_session');
  assert.deepEqual(call.input, { session: b, message: 'please add x' }); assert.equal(call.title, 'hello b');
  assert.match(sent.find(e => e.t === 'text' && e.v.startsWith('got:')).v, /added x[\s\S]*Files touched: x\.ts/);
  const got = events(f, b).find(e => e.t === 'user' && e.v === 'please add x');
  assert.deepEqual(got.from, { id: a, title: 'hello a' });
  const note = (await f.vault.list('Chats')).find(n => n.fm.id === b)!;
  assert.match(note.body, /From hello a: please add x/);
  await until(async () => (await f.log.all()).some(e => e.title === 'Window asked window'));
  const line = (await f.log.all()).find(e => e.title === 'Window asked window')!;
  assert.match(line.detail!, new RegExp(`${a}.*${b}.*success`)); assert.equal(line.outcome, 'done');
});

test('list_sessions lists the other windows and hides a higher-level window’s title and folder', async t => {
  let out = '';
  const f = await fixture(t, async function* (text, ctx) { if (text === 'list') out = (await ctx.runTool('list_sessions', {}) as any).output; if (text === 'secret') await ctx.updateSensitivity('local'); });
  const a = await f.open(), b = await f.open('default', 'Local general'), c = await f.open();
  await f.say(b, 'secret'); await f.say(c, 'plain c'); await f.say(a, 'list');
  const rows = JSON.parse(out);
  assert.deepEqual(rows.map((r: any) => r.id).sort(), [b, c].sort());
  assert.deepEqual(rows.find((r: any) => r.id === c), { id: c, title: 'plain c', folder: f.harness.get(c).cwd, model: 'Auto', busy: false });
  const hidden = rows.find((r: any) => r.id === b); assert.equal(hidden.title, '(local-only window)'); assert.equal(hidden.folder, undefined); assert.ok(!out.includes('secret'));
});

test('a window above the sender’s level keeps its title out of every line that reaches the sender’s model', async t => {
  const out: Record<string, string> = {}; let b = ''; const hold = gate(), slow = gate();
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'secret plan') await ctx.updateSensitivity('local');
    if (text === 'hold') await hold.p;
    if (text === 'slow') await slow.p;
    if (text === 'hang') await gate(ctx.signal).p;
    if (text === 'busy') out.busy = (await ask(ctx, b, 'x')).output;
    if (text === 'late') out.late = (await ask(ctx, b, 'slow')).output;
    if (text === 'stop') out.stopped = (await ask(ctx, b, 'hang')).output;
  }, { waitMs: 100 });
  const a = await f.open(); b = await f.open('acceptEdits', 'Local general');
  await f.say(b, 'secret plan');
  await f.harness.send(b, 'hold'); await until(() => f.harness.get(b).state !== 'idle');
  await f.say(a, 'busy'); hold.open(); await f.idle(b);
  await f.say(a, 'late'); slow.open(); await f.idle(b);
  await f.harness.send(a, 'stop'); await until(() => events(f, b).some(e => e.t === 'user' && e.v === 'hang'));
  await until(() => f.harness.get(b).state !== 'idle'); await f.harness.interrupt(b); await f.idle(a);
  assert.deepEqual(out, { busy: '(local-only window) is busy. Try again when it finishes.', late: "(local-only window) hasn't answered yet.", stopped: '(local-only window) was stopped.' });
  assert.equal(f.harness.get(a).sensitivity, 'cloud');
  // Daniel's rows keep the real title; the model's history (and the events a backend is handed) never carry it.
  assert.ok(events(f, a).filter(e => e.t === 'tool_call').every(e => e.title === 'secret plan'));
  await f.say(a, 'next');
  const last = f.turns.findLast(x => x.text === 'next')!;
  assert.ok(!JSON.stringify(last.history).includes('secret')); assert.ok(!JSON.stringify(last.events).includes('secret'));
});

test('the sender’s mode decides: a prompt in Ask first, none in Accept edits, refused in Plan', async t => {
  let b = '', result = '';
  const f = await fixture(t, async function* (text, ctx) { if (text === 'go') result = (await ask(ctx, b, 'hi')).output; if (text === 'hi') yield { t: 'text', v: 'hello' }; });
  b = await f.open();
  const asking = await f.open('default'); await f.harness.send(asking, 'go');
  await until(() => f.harness.get(asking).state === 'waiting');
  const prompt = events(f, asking).find(e => e.t === 'permission');
  assert.equal(prompt.name, 'ask_session'); assert.equal(prompt.title, f.harness.get(b).title);
  assert.equal(events(f, b).filter(e => e.t === 'user').length, 0, 'nothing is sent before Daniel answers');
  await f.harness.permission(asking, prompt.id, 'allow'); await f.idle(asking);
  assert.equal(result, 'hello');
  const accepting = await f.open('acceptEdits'); await f.idle(b); await f.say(accepting, 'go');
  assert.ok(!events(f, accepting).some(e => e.t === 'permission')); assert.equal(result, 'hello');
  const planning = await f.open('plan'); await f.say(planning, 'go');
  assert.equal(result, 'Permission denied: ask_session');
  assert.equal(events(f, b).filter(e => e.t === 'user').length, 2, 'plan sent nothing');
  // Always allow is remembered for that one target window.
  const rule = rememberRule({ name: 'ask_session', input: { session: b, message: 'x' } });
  assert.equal(rule, `ask_session(${b})`);
  assert.equal(check({ name: 'ask_session', risk: 'write' }, { session: b, message: 'y' }, { mode: 'default', rules: { allow: [rule], deny: [] } }), 'allow');
  assert.equal(check({ name: 'ask_session', risk: 'write' }, { session: 'chat-other', message: 'y' }, { mode: 'default', rules: { allow: [rule], deny: [] } }), 'ask');
});

test('refusals: itself, a busy window, a local-only sender to a cloud window, one hop only, and subagents', async t => {
  const out: Record<string, string> = {}; let a = '', b = '', c = '', local = ''; const hold = gate();
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'self') out.self = (await ask(ctx, a, 'x')).output;
    if (text === 'busy') out.busy = (await ask(ctx, b, 'x')).output;
    if (text === 'hold') await hold.p;
    if (text === 'private') { await ctx.updateSensitivity('summary'); out.cloud = (await ask(ctx, c, 'x')).output; out.local = (await ask(ctx, local, 'what now')).output; }
    if (text === 'pass it on') { out.hopAsk = (await ask(ctx, c, 'x')).output; out.hopTask = (await ctx.runTool('task', { role: 'r', prompt: 'x' }) as any).output; }
    if (text === 'hop') out.hop = (await ask(ctx, b, 'pass it on')).output;
    if (text === 'sub') out.sub = (await ctx.runTool('task', { role: 'helper', prompt: 'ask c' }) as any).output;
    if (text === 'ask c') { out.subAsk = (await ask(ctx, c, 'x')).output; out.subList = (await ctx.runTool('list_sessions', {}) as any).output; }
    if (text === 'what now') yield { t: 'text', v: 'local answer' };
  });
  a = await f.open(); b = await f.open(); c = await f.open(); local = await f.open('acceptEdits', 'Local general');
  await f.say(b, 'b title');
  await f.say(a, 'self'); assert.equal(out.self, "A window can't ask itself.");
  await f.harness.send(b, 'hold'); await until(() => f.harness.get(b).state !== 'idle');
  await f.say(a, 'busy'); assert.equal(out.busy, 'b title is busy. Try again when it finishes.');
  hold.open(); await f.idle(b);
  assert.equal(events(f, c).filter(e => e.t === 'user').length, 0);
  const p = await f.open(); await f.say(p, 'private');
  assert.equal(out.cloud, 'This window has local-only context. Ask a window on a local model.');
  assert.equal(out.local, 'local answer');
  assert.equal(f.harness.get(local).sensitivity, 'summary', 'the receiving window rises to the sender’s level');
  assert.equal(events(f, c).filter(e => e.t === 'user').length, 0);
  await f.say(a, 'hop'); await f.idle(b);
  assert.match(out.hopAsk, /answering another window/); assert.match(out.hopTask, /answering another window/);
  assert.equal(events(f, c).filter(e => e.t === 'user').length, 0);
  await f.say(a, 'sub');
  assert.equal(out.subAsk, 'ask_session is not available to this subagent'); assert.equal(out.subList, 'list_sessions is not available to this subagent');
});

test('the answer raises the sender’s level before its model sees it', async t => {
  let b = '', seen = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'go') { const r = await ask(ctx, b, 'read the private note'); seen = `${ctx.getSensitivity()}:${r.output}`; }
    if (text === 'read the private note') { yield { t: 'text', v: 'reading. ' }; await ctx.updateSensitivity('local'); yield { t: 'text', v: 'it says 42' }; }
  });
  const a = await f.open(); b = await f.open('acceptEdits', 'Local general');
  await f.say(a, 'go');
  assert.equal(seen, 'local:reading. it says 42'); assert.equal(f.harness.get(a).sensitivity, 'local');
});

test('two windows asking each other at the same moment: both refused as busy, neither deadlocks', async t => {
  let a = '', b = ''; const out: Record<string, string> = {}; let started = 0, asked = 0;
  const f = await fixture(t, async function* (text, ctx) {
    if (text !== 'go') return;
    started++; await until(() => started === 2);
    const other = ctx.session.id === a ? b : a;
    out[ctx.session.id] = (await ask(ctx, other, 'and you?')).output;
    asked++; await until(() => asked === 2);   // both still busy while the other asks
  });
  a = await f.open(); b = await f.open();
  await f.say(a, 'A'); await f.say(b, 'B');
  await Promise.all([f.harness.send(a, 'go'), f.harness.send(b, 'go')]);
  await f.idle(a); await f.idle(b);
  assert.equal(out[a], 'B is busy. Try again when it finishes.'); assert.equal(out[b], 'A is busy. Try again when it finishes.');
});

test('stopping the sender interrupts the target and clears its prompt; stopping the target ends the sender’s call', async t => {
  let b = '', result = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'go') result = (await ask(ctx, b, 'run it')).output;
    if (text === 'run it') await ctx.runTool('bash', { command: 'ls' });
    if (text === 'wait') await gate(ctx.signal).p;
    if (text === 'go wait') result = (await ask(ctx, b, 'wait')).output;
  });
  const a = await f.open(); b = await f.open('default');
  await f.say(b, 'B');
  await f.harness.send(a, 'go');
  await until(() => f.harness.get(b).state === 'waiting', 'target prompt');
  await f.harness.interrupt(a); await f.idle(b);
  const target = events(f, b);
  assert.ok(target.some(e => e.t === 'permission_resolved' && e.decision === 'deny'));
  assert.equal(target.findLast(e => e.t === 'done').outcome, 'interrupted');
  assert.equal(f.harness.get(b).pendingPermissionId, undefined);
  await f.harness.send(a, 'go wait'); await until(() => events(f, b).some(e => e.t === 'user' && e.v === 'wait'));
  await f.harness.interrupt(b); await f.idle(a);
  assert.equal(result, 'B was stopped.');
});

test('the wait limit returns without an answer and the target keeps working', async t => {
  let b = '', result = ''; const hold = gate();
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'go') result = (await ask(ctx, b, 'slow')).output;
    if (text === 'slow') { await hold.p; yield { t: 'text', v: 'finally' }; }
  }, { waitMs: 40 });
  const a = await f.open(); b = await f.open();
  await f.say(b, 'B'); await f.say(a, 'go');
  assert.equal(result, "B hasn't answered yet."); assert.notEqual(f.harness.get(b).state, 'idle');
  hold.open(); await f.idle(b);
  assert.ok(events(f, b).some(e => e.t === 'text' && e.v === 'finally'));
});

test('talking to an idle subagent continues its conversation under its narrowed tools; the parent gets a short note', async t => {
  let a = ''; const out: Record<string, string> = {};
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) {
      if (text === 'start') { const r = await ctx.runTool('task', { role: 'tester', prompt: 'write tests', tools: ['read_file'], mode: 'plan' }) as any; yield { t: 'text', v: `done: ${r.output}` }; }
      return;
    }
    if (text === 'write tests') { yield { t: 'text', v: 'tests planned' }; return; }
    out.bash = (await ctx.runTool('bash', { command: 'ls' }) as any).output;
    yield { t: 'text', v: 'edge cases covered' };
  });
  a = await f.open(); await f.say(a, 'start');
  assert.deepEqual(f.harness.get(a).subs, ['tester']);
  assert.deepEqual(await f.harness.tellSub(a, 'tester', 'also check edge cases'), { queued: false });
  await f.idle(a);
  const follow = f.turns.find(x => x.text === 'also check edge cases')!;
  assert.deepEqual(follow.history.map(h => [h.role, h.text]), [['user', 'write tests'], ['assistant', 'tests planned']]);
  assert.equal(follow.config.mode, 'plan'); assert.equal(follow.depth, 1);
  assert.equal(out.bash, 'bash is not available to this subagent');
  const ev = events(f, a);
  assert.ok(ev.some(e => e.t === 'user' && e.sub === 'tester' && e.v === 'also check edge cases' && !e.queued));
  assert.ok(ev.some(e => e.t === 'text' && e.sub === 'tester' && e.v === 'edge cases covered'));
  await f.say(a, 'next');
  const history = f.turns.findLast(x => x.text === 'next')!.history;
  assert.ok(history.some(h => h.text === 'Daniel talked to tester directly: edge cases covered'));
  assert.ok(!history.some(h => h.text === 'edge cases covered' || h.text === 'also check edge cases'), 'sub-tagged text stays out of the parent’s context');
});

test('a message to a working subagent is delivered after its current answer, before its result returns', async t => {
  const hold = gate(); let a = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') { const r = await ctx.runTool('task', { role: 'writer', prompt: 'draft' }) as any; yield { t: 'text', v: `result: ${r.output}` }; } return; }
    if (text === 'draft') { await hold.p; yield { t: 'text', v: 'first draft' }; return; }
    yield { t: 'text', v: `revised for: ${text}` };
  });
  a = await f.open(); await f.harness.send(a, 'start');
  await until(() => f.turns.some(x => x.text === 'draft'));
  assert.deepEqual(await f.harness.tellSub(a, 'writer', 'shorter please'), { queued: true });
  hold.open(); await f.idle(a);
  const ev = events(f, a);
  const queued = ev.findIndex(e => e.t === 'user' && e.sub === 'writer' && e.queued);
  const delivered = ev.findIndex(e => e.t === 'user' && e.sub === 'writer' && !e.queued && e.v === 'shorter please');
  const result = ev.findIndex(e => e.t === 'tool_result' && !e.sub);
  assert.ok(queued >= 0 && queued < delivered && delivered < result);
  assert.match(ev.find(e => e.t === 'text' && !e.sub).v, /first draft[\s\S]*revised for: shorter please/);
  assert.deepEqual(f.turns.find(x => x.text === 'shorter please')!.history.map(h => h.text), ['draft', 'first draft']);
  assert.equal(ev.filter(e => e.t === 'user' && !e.sub).length, 1, 'the parent got no extra turn');
});

test('a message as the subagent finishes is delivered exactly once', async t => {
  let ask!: () => Promise<unknown>; let delay = 0; const paths = new Set<string>();
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'r', prompt: 'work' }); return; }
    // The message leaves `delay` loop turns after the answer's last word: early ones land queued, late ones after it ends.
    if (text === 'work') { yield { t: 'text', v: 'worked' }; void (async () => { for (let i = 0; i < delay; i++) await new Promise(r => setImmediate(r)); await ask(); })(); return; }
    yield { t: 'text', v: 'heard you' };
  });
  for (delay = 0; delay < 40; delay += 2) {
    const a = await f.open(); const before = f.turns.filter(x => x.text === 'steer').length;
    ask = () => f.harness.tellSub(a, 'r', 'steer');
    await f.harness.send(a, 'start');
    await until(() => f.turns.filter(x => x.text === 'steer').length > before, `delivered (delay ${delay})`);
    await f.idle(a); await tick(); await f.idle(a);
    assert.equal(f.turns.filter(x => x.text === 'steer').length, before + 1, `exactly once (delay ${delay})`);
    assert.equal(events(f, a).filter(e => e.t === 'user' && e.sub === 'r' && !e.queued).length, 1);
    paths.add(events(f, a).some(e => e.queued) ? 'queued' : 'follow-up');
  }
  assert.deepEqual([...paths].sort(), ['follow-up', 'queued'], 'both sides of the boundary were tried');
});

test('the subs route: 202 with queued, 404 for an unknown role, and the summary lists roles', async t => {
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'test writer', prompt: 'x' }); return; }
    yield { t: 'text', v: 'ok' };
  });
  const a = await f.open(); await f.say(a, 'start');
  const server = createServer((req, res) => void harnessHttp(f.harness, new URL(req.url!, 'http://x').pathname, req, res)).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/harness/sessions/${a}`;
  const post = (role: string, body: object) => fetch(`${url}/subs/${encodeURIComponent(role)}/messages`, { method: 'POST', body: JSON.stringify(body) });
  assert.deepEqual((await (await fetch(url)).json()).subs, ['test writer']);
  const ok = await post('test writer', { text: 'more' }); assert.equal(ok.status, 202); assert.deepEqual(await ok.json(), { queued: false });
  const gone = await post('nobody', { text: 'hi' }); assert.equal(gone.status, 404); assert.deepEqual(await gone.json(), { error: "That subagent isn't running any more." });
  assert.equal((await post('test writer', { text: 'x', extra: 1 })).status, 400);
  await f.idle(a);
});

test('sub-tagged events survive a restart and stay out of the parent’s context; a harness without the subagent answers gone', async t => {
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'r', prompt: 'p' }); return; }
    yield { t: 'text', v: `sub says ${text}` };
  });
  const a = await f.open(); await f.say(a, 'start');
  await f.harness.tellSub(a, 'r', 'again'); await f.idle(a);
  const before = events(f, a);
  assert.ok(before.some(e => e.t === 'text' && e.sub === 'r'));
  await f.harness.close();
  f.harness = await createHarness({ ...f.deps, index: new Index(':memory:'), subs: undefined });
  assert.deepEqual(events(f, a), before);
  assert.deepEqual(f.harness.get(a).subs, []);
  await assert.rejects(() => f.harness.tellSub(a, 'r', 'hello?'), /isn't running any more/);
  await f.say(a, 'after');
  const history = f.turns.findLast(x => x.text === 'after')!.history;
  assert.deepEqual(history.filter(h => h.role !== 'tool' && !h.toolCall).map(h => h.text), ['start', 'Daniel talked to r directly: sub says again']);
});

// Queued messages are never lost silently (Nov 18): a subagent turn that errors or is stopped reports each one, once.
const undelivered = (f: any, id: string) => events(f, id).filter(e => e.t === 'user' && e.undelivered).map(e => [e.v, e.sub, e.undelivered]);
test('queued messages to a subagent that errors or is stopped are each reported once, and it still takes messages', async t => {
  let hold = gate();
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start' || text === 'begin') await ctx.runTool('task', { role: 'r', prompt: text === 'start' ? 'fail' : 'hang' }); return; }
    if (text === 'fail') { await hold.p; yield { t: 'error', message: 'boom' }; return; }
    if (text === 'hang') { await gate(ctx.signal).p; yield { t: 'text', v: 'stopped mid-way' }; return; }
    yield { t: 'text', v: `heard ${text}` };
  });
  const a = await f.open();
  await f.harness.send(a, 'start'); await until(() => f.turns.some(x => x.text === 'fail'));
  assert.deepEqual(await f.harness.tellSub(a, 'r', 'one'), { queued: true });
  assert.deepEqual(await f.harness.tellSub(a, 'r', 'two'), { queued: true });
  hold.open(); await f.idle(a); await until(() => undelivered(f, a).length === 2, 'error reports');
  assert.deepEqual(undelivered(f, a), [['one', 'r', 'error'], ['two', 'r', 'error']]);
  assert.ok(!f.turns.some(x => x.text === 'one' || x.text === 'two'), 'nothing was delivered');
  // Still there: an idle message is a follow-up.
  assert.deepEqual(await f.harness.tellSub(a, 'r', 'three'), { queued: false }); await f.idle(a);
  assert.ok(f.turns.some(x => x.text === 'three'));
  // Stopped: reported as stopped, and no new subagent turn starts on its own.
  await f.harness.send(a, 'begin'); await until(() => f.turns.some(x => x.text === 'hang'));
  await f.harness.tellSub(a, 'r', 'x'); await f.harness.tellSub(a, 'r', 'y');
  await f.harness.interrupt(a); await f.idle(a); await until(() => undelivered(f, a).length === 4, 'stop reports');
  for (let i = 0; i < 10; i++) await tick();
  assert.deepEqual(undelivered(f, a).slice(2), [['x', 'r', 'stopped'], ['y', 'r', 'stopped']]);
  assert.ok(!f.turns.some(x => x.text === 'x' || x.text === 'y'), 'no turn after Stop');
  assert.equal(f.harness.get(a).state, 'idle');
  assert.deepEqual(f.harness.get(a).subs, ['r']);
  assert.deepEqual(await f.harness.tellSub(a, 'r', 'after stop'), { queued: false }); await f.idle(a);
  assert.ok(f.turns.some(x => x.text === 'after stop'));
  // A restart keeps the reports as they were.
  const before = events(f, a); await f.harness.close();
  f.harness = await createHarness({ ...f.deps, index: new Index(':memory:') });
  assert.deepEqual(events(f, a), before);
});

test('a message as a failing subagent ends is delivered or reported, never both, never neither', async t => {
  let ask!: () => Promise<unknown>; let delay = 0; const paths = new Set<string>();
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'r', prompt: 'work' }); return; }
    if (text === 'work') { void (async () => { for (let i = 0; i < delay; i++) await new Promise(r => setImmediate(r)); await ask(); })(); yield { t: 'error', message: 'boom' }; return; }
    yield { t: 'text', v: 'heard you' };
  });
  for (delay = 0; delay < 40; delay += 2) {
    const a = await f.open();
    ask = () => f.harness.tellSub(a, 'r', 'steer');
    const delivered = () => events(f, a).filter(e => e.t === 'user' && e.sub === 'r' && !e.queued && !e.undelivered).length;
    await f.harness.send(a, 'start');
    await until(() => delivered() + undelivered(f, a).length > 0, `settled (delay ${delay})`);
    await f.idle(a); for (let i = 0; i < 5; i++) await tick(); await f.idle(a);
    assert.equal(delivered() + undelivered(f, a).length, 1, `exactly one outcome (delay ${delay})`);
    assert.equal(f.turns.filter(x => x.text === 'steer' && x.config.id === a).length, delivered());
    paths.add(delivered() ? 'delivered' : 'reported');
  }
  assert.deepEqual([...paths].sort(), ['delivered', 'reported'], 'both sides of the boundary were tried');
});

// Subagent conversations survive a restart (Nov 18): saved with the session's records, restored under the same narrowed rules.
const restart = async (f: any) => {
  await f.harness.close();
  const tools = [fake('read_file', 'read'), fake('bash', 'exec'), fake('write_file', 'write')];
  const task = createTaskTool({ backendFactory: () => f.deps.backendFactory, runTool: f.deps.runTool, tools: () => tools });
  f.harness = await createHarness({ ...f.deps, index: new Index(':memory:'), subs: task.subs });
};
const subsLine = async (f: any, id: string) => {
  const file = await f.vault.resolve(`System/Harness/${id}.jsonl`);
  const lines = (await readFile(file, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
  return { file, lines, subs: lines.filter(l => l.kind === 'subs').at(-1)?.subs };
};

test('after a restart a subagent keeps its conversation, model, mode and tools', async t => {
  const out: Record<string, string> = {};
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'tester', prompt: 'write tests', tools: ['read_file'], mode: 'plan', model: 'Local coder' }); return; }
    if (text === 'write tests') { yield { t: 'text', v: 'tests planned' }; return; }
    out.bash = (await ctx.runTool('bash', { command: 'ls' }) as any).output;
    yield { t: 'text', v: 'more edge cases' };
  });
  const a = await f.open('acceptEdits'); await f.say(a, 'start');
  const saved = await subsLine(f, a);
  assert.deepEqual(saved.subs, [{ role: 'tester', backend: 'Local coder', mode: 'plan', allowed: ['read_file'], depth: 1, level: 'cloud', history: [{ role: 'user', text: 'write tests' }, { role: 'assistant', text: 'tests planned' }] }]);
  await restart(f);
  assert.deepEqual(f.harness.get(a).subs, ['tester']);
  assert.deepEqual(await f.harness.tellSub(a, 'tester', 'and edge cases'), { queued: false }); await f.idle(a);
  const follow = f.turns.find(x => x.text === 'and edge cases')!;
  assert.deepEqual(follow.history.map(h => [h.role, h.text]), [['user', 'write tests'], ['assistant', 'tests planned']]);
  assert.equal(follow.config.mode, 'plan'); assert.equal(follow.config.backend, 'Local coder'); assert.equal(follow.depth, 1);
  assert.equal(out.bash, 'bash is not available to this subagent');
  assert.ok(events(f, a).some(e => e.t === 'text' && e.sub === 'tester' && e.v === 'more edge cases'));
  // The follow-up's turn is saved too, for the next restart.
  assert.equal((await subsLine(f, a)).subs[0].history.length, 4);
});

test('a saved subagent that fails validation is dropped and the session still loads; restored tools never widen', async t => {
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) { if (text === 'start') await ctx.runTool('task', { role: 'tester', prompt: 'p', tools: ['read_file'] }); return; }
    yield { t: 'text', v: `sub: ${text}` };
  });
  const a = await f.open(); await f.say(a, 'start');
  const { file, lines, subs: [good] } = await subsLine(f, a);
  await f.harness.close();
  const bad = [{ ...good, role: 'loose', mode: 'bypassPermissions' }, { ...good, role: 'deep', depth: 0 }, { ...good, role: 'nohist', history: 'x' },
    { ...good, role: 'extra', sudo: true }, { ...good, role: 'model', backend: 'GPT' }, { ...good, role: 'lvl', level: 'public' }, null, 'x',
    { ...good, role: 'windows', allowed: ['read_file', 'ask_session', 'open_session'] }];
  await writeFile(file, [...lines.filter(l => l.kind !== 'subs'), { kind: 'subs', subs: [...bad, good] }].map(l => JSON.stringify(l)).join('\n') + '\n');
  await restart(f);
  assert.deepEqual(f.harness.get(a).subs.sort(), ['tester', 'windows']);
  assert.deepEqual((await subsLine(f, a)).subs.find((s: any) => s.role === 'windows').allowed, ['read_file'], 'window tools never come back to a subagent');
  await f.harness.tellSub(a, 'tester', 'still you?'); await f.idle(a);
  assert.ok(events(f, a).some(e => e.t === 'text' && e.sub === 'tester' && e.v === 'sub: still you?'));
  // A broken subs line: no subagents, the session still loads.
  await f.harness.close();
  const now = await subsLine(f, a);
  await writeFile(file, [...now.lines.filter(l => l.kind !== 'subs').map(l => JSON.stringify(l)), '{"kind":"subs","subs":{"tester":1}}', '{"kind":"subs",'].join('\n') + '\n');
  await restart(f);
  assert.deepEqual(f.harness.get(a).subs, []); assert.ok(events(f, a).length > 0);
  await f.say(a, 'next');
});

test('sensitivity never goes down through a restore', async t => {
  const f = await fixture(t, async function* (text, ctx) {
    if (!ctx.depth) {
      if (text === 'start') { await ctx.runTool('task', { role: 'helper', prompt: 'hi', model: 'Claude' }); await ctx.runTool('task', { role: 'peeker', prompt: 'peek', model: 'Local general' }); }
      return;
    }
    if (text === 'peek') await ctx.updateSensitivity('local');
    yield { t: 'text', v: `${ctx.getSensitivity()}: ${text}` };
  });
  const a = await f.open('acceptEdits', 'Local general'); await f.say(a, 'start');
  assert.equal(f.harness.get(a).sensitivity, 'local');
  const { file, lines, subs } = await subsLine(f, a);
  assert.equal(subs.find((s: any) => s.role === 'peeker').level, 'local');
  await f.harness.close();
  // Even a saved level written lower: the session's own level still applies.
  await writeFile(file, [...lines.filter(l => l.kind !== 'subs'), { kind: 'subs', subs: subs.map((s: any) => ({ ...s, level: 'cloud' })) }].map(l => JSON.stringify(l)).join('\n') + '\n');
  await restart(f);
  assert.equal(f.harness.get(a).sensitivity, 'local');
  const claudeTurns = f.turns.filter(x => x.config.backend === 'Claude').length;
  await f.harness.tellSub(a, 'helper', 'secret?'); await f.idle(a);
  assert.equal(f.turns.filter(x => x.config.backend === 'Claude').length, claudeTurns, 'a cloud subagent stays shut in a local session');
  assert.match(events(f, a).findLast(e => e.t === 'error').message, /local models/);
  await f.harness.tellSub(a, 'peeker', 'again'); await f.idle(a);
  const follow = f.turns.find(x => x.text === 'again')!;
  assert.equal(follow.config.sensitivity, 'local');
  assert.ok(events(f, a).some(e => e.t === 'text' && e.sub === 'peeker' && e.v === 'local: again'));
});
