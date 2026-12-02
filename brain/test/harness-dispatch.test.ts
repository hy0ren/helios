// Dispatcher (2026-11-17 spec): a window opens, waits for, reads and stops other windows; Hermes does it with a window token.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { startServer } from '../src/server.ts';
import { createWindowTokens } from '../src/agent-api.ts';
import { createHarness, type Backend, type HarnessConfig, type HarnessContext, type HarnessEvent } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createTaskTool } from '../src/harness/tools/task.ts';
import { createSessionTools } from '../src/harness/tools/sessions.ts';
import { createGrants } from '../src/harness/grants.ts';
import { createExternalBackend, turnDir } from '../src/harness/backends/external.ts';
import { check } from '../src/harness/permissions.ts';
import type { Tool } from '../src/harness/tools/index.ts';
import { Client } from './helpers/authenticator.ts';

type Script = (text: string, ctx: HarnessContext & { depth?: number }, config: Readonly<HarnessConfig>) => AsyncIterable<HarnessEvent>;
const fake = (name: string, risk: Tool['risk']): Tool => ({ name, description: name, risk, schema: { type: 'object' }, preflight: async () => {}, run: async () => ({ ok: true, output: `${name} ok` }) });
const tick = () => new Promise(r => setTimeout(r, 5));
async function until(fn: () => unknown, what = 'condition') { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await fn()) return; await tick(); } throw Error(`timeout: ${what}`); }
function gate(signal?: AbortSignal) { let open!: () => void; const p = new Promise<void>(r => { open = r; signal?.addEventListener('abort', () => r(), { once: true }); }); return { p, open }; }
const NEW = (f: string) => `Helios hasn't worked in ${f} before. Daniel can start a project there first.`;
const ONE_LEVEL = "This window was opened by another window, so it can't open or ask windows.";
const NOT_MINE = "This window didn't open that one, so it can't wait for, read or stop it.";
const BUSY = 'Four windows are already working. Wait for one to finish.';
const SPENT = 'This window has opened 12 windows. Daniel can start a new dispatcher.';
const HELD = (title: string) => `${title} answered, but its answer is local-only. Daniel can read it in that window.`;

async function fixture(t: any, script: Script, o: { waitMs?: number; external?: (f: { root: string; grants: ReturnType<typeof createGrants> }) => (c: Readonly<HarnessConfig>) => Backend } = {}) {
  const root = realpathSync(await mkdtemp(join(tmpdir(), 'harness-dispatch-')));
  let harness!: Awaited<ReturnType<typeof createHarness>>;
  t.after(async () => {
    await harness?.close();
    await rm(root, { recursive: true, force: true });
  });
  const work = join(root, 'work'), at = (...p: string[]) => join(work, ...p);
  for (const d of ['proj/src', 'proj2', 'granted/sub', 'granted2', 'new']) await mkdir(at(d), { recursive: true });
  await mkdir(join(root, 'data'));
  await symlink(at('new'), at('proj', 'out'));
  await writeFile(join(root, 'grants'), `${at('granted')}\n`, { mode: 0o644 });
  const grants = createGrants({ file: join(root, 'grants'), uid: process.getuid!() });
  const vault = new Vault(join(root, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault);
  const turns: { text: string; config: HarnessConfig }[] = [];
  const own = (config: Readonly<HarnessConfig>): Backend => ({ async *turn(_h, text, ctx) { turns.push({ text, config: config as HarnessConfig }); yield* script(text, ctx, config); }, close() {} });
  const external = o.external?.({ root, grants });
  const backendFactory = (config: Readonly<HarnessConfig>) => config.backend === 'Hermes' && external ? external(config) : own(config);
  let runTool!: ReturnType<typeof createDispatcher>;
  const tools: Tool[] = [];
  const task = createTaskTool({ backendFactory: () => own, runTool: (n, i, c) => runTool(n, i, c), tools: () => tools });
  tools.push(fake('read_file', 'read'), fake('bash', 'exec'), fake('write_file', 'write'), task, ...createSessionTools({ harness: () => harness, waitMs: o.waitMs }));
  runTool = createDispatcher({ tools, permissions: { check: async (tool, input, c) => check(tool, input, { mode: c.mode, rules: { allow: [], deny: [] } }) } });
  const deps = { vault, index: new Index(':memory:'), log, dataDir: join(root, 'data'), backendFactory, runTool, subs: task.subs, grants };
  harness = await createHarness(deps);
  const open = async (cwd = at('proj'), mode: HarnessConfig['mode'] = 'acceptEdits', backend: HarnessConfig['backend'] = 'Claude') => (await harness.create({ cwd, backend, mode })).id;
  const idle = (id: string) => until(() => harness.get(id).state === 'idle', `${id} idle`);
  const say = async (id: string, text: string) => { await harness.send(id, text); await idle(id); };
  const opened = (id: string) => harness.list().filter(s => (s as any).openedBy === id);
  return { root, at, grants, vault, log, deps, turns, get harness() { return harness; }, set harness(h) { harness = h; }, open, idle, say, opened };
}
const events = (f: any, id: string) => f.harness.events(id, 0) as any[];
const run = async (ctx: HarnessContext, name: string, input: unknown) => await ctx.runTool(name, input) as { ok: boolean; output: string };
const openIn = (ctx: HarnessContext, harness: string, folder: string, task: string) => run(ctx, 'open_session', { harness, folder, task });

test('open_session in a granted folder and in a project’s folder: a normal window with its "From" turn, rows and log line', async t => {
  const out: Record<string, any> = {};
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'dispatch') {
      out.granted = await openIn(ctx, 'Claude', f.at('granted', 'sub'), 'fix the tests');
      out.project = await openIn(ctx, 'Local coder', f.at('proj', 'src'), 'tidy src');
      out.cursor = await openIn(ctx, 'Cursor', f.at('proj'), 'cursor here');   // the phase 2 gate still decides
    }
    if (text === 'fix the tests') yield { t: 'text', v: 'fixed' };
  });
  const a = await f.open();
  await f.say(a, 'dispatch');
  const w = JSON.parse(out.granted.output);
  assert.equal(out.granted.ok, true); assert.equal(w.title, 'fix the tests');
  await f.idle(w.session);
  const s = f.harness.get(w.session) as any;
  assert.equal(s.openedBy, a); assert.equal(s.cwd, f.at('granted', 'sub')); assert.equal(s.backend, 'Claude'); assert.equal(s.mode, 'acceptEdits');
  assert.equal(s.title, 'fix the tests');
  const first = events(f, w.session).find(e => e.t === 'user');
  assert.equal(first.v, 'fix the tests'); assert.deepEqual(first.from, { id: a, title: 'dispatch' });
  assert.ok(events(f, w.session).some(e => e.t === 'text' && e.v === 'fixed'));
  assert.equal(out.project.ok, true); assert.equal(f.harness.get(JSON.parse(out.project.output).session).cwd, f.at('proj', 'src'));
  assert.equal(out.cursor.output, `Helios can't use Cursor here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant ${f.at('proj')}`);
  assert.equal(f.opened(a).length, 2);
  const mine = events(f, a);
  const call = mine.find(e => e.t === 'tool_call' && e.name === 'open_session');
  assert.equal(call.title, 'fix the tests'); assert.equal(call.risk, 'read');
  assert.deepEqual(call.input, { harness: 'Claude', folder: f.at('granted', 'sub'), task: 'fix the tests' });
  const result = mine.find(e => e.t === 'tool_result' && e.id === call.id);
  assert.equal(result.session, w.session); assert.equal(result.ok, true);
  assert.ok(!mine.some(e => e.t === 'permission'), 'opening needs no prompt');
  await until(async () => (await f.log.all()).filter(e => e.title === 'Window opened window').length === 2);
  const line = (await f.log.all()).find(e => e.title === 'Window opened window')!;
  assert.match(line.detail!, new RegExp(`${a} opened ${w.session}: Claude in `)); assert.deepEqual(line.link, ['Chat', a]);
});

test('known folders only: new, vault, brain data, a parent, a symlink out, a shared prefix, .., missing and relative are refused', async t => {
  let tries: Record<string, unknown>[] = []; const out: string[] = [];
  const f = await fixture(t, async function* (text, ctx) { if (text === 'try') for (const input of tries) out.push((await run(ctx, 'open_session', input)).output); });
  const a = await f.open();
  const v = realpathSync(f.vault.root), data = join(f.root, 'data');
  const cases: [string, string][] = [[f.at('new'), NEW(f.at('new'))], [v, NEW(v)], [join(v, 'Projects'), NEW(join(v, 'Projects'))], [data, NEW(data)],
    [f.at(), NEW(f.at())], [f.at('proj', 'out'), NEW(f.at('proj', 'out'))], [f.at('proj2'), NEW(f.at('proj2'))], [f.at('granted2'), NEW(f.at('granted2'))],
    [`${f.at('proj')}/../new`, NEW(`${f.at('proj')}/../new`)], [f.at('missing'), NEW(f.at('missing'))], ['work/proj', 'Give the folder as an absolute path']];
  tries = cases.map(([folder]) => ({ harness: 'Local general', folder, task: 'x' }));
  await f.say(a, 'try');
  assert.deepEqual(out, cases.map(c => c[1]));
  assert.equal(f.opened(a).length, 0);
  // A trashed project's folder is no longer known.
  const p2 = await f.open(f.at('proj2')); out.length = 0;
  tries = [{ harness: 'Local general', folder: f.at('proj2'), task: 'x' }];
  await f.say(a, 'try'); const x = JSON.parse(out[0]).session;   // itself a project in proj2 now
  await f.idle(x);
  for (const note of (await f.vault.list('Chats')).filter(n => n.fm.id === p2 || n.fm.id === x)) await unlink(await f.vault.resolve(note.path));
  out.length = 0;
  await f.say(a, 'try'); assert.deepEqual(out, [NEW(f.at('proj2'))]);
  // Inside a known folder the vault and brain data are still never known, nor is a folder holding them.
  const top = await f.open(f.root); out.length = 0;
  tries = [v, data, f.root, f.at('new')].map(folder => ({ harness: 'Local general', folder, task: 'x' }));
  await f.say(top, 'try');
  assert.deepEqual(out.slice(0, 3), [NEW(v), NEW(data), NEW(f.root)]);
  assert.equal(JSON.parse(out[3]).title, 'x');
});

test('Plan refuses; the opened window starts in Ask first or Accept edits, never looser than its dispatcher', async t => {
  const out: Record<string, any> = {};
  const f = await fixture(t, async function* (text, ctx) { if (text === 'go') out[ctx.session.mode] = await openIn(ctx, 'Local general', f.at('proj'), `from ${ctx.session.mode}`); });
  for (const mode of ['plan', 'default', 'acceptEdits'] as const) { const d = await f.open(f.at('proj'), mode); await f.say(d, 'go'); }
  assert.equal(out.plan.output, 'Permission denied: open_session');
  assert.equal(f.harness.get(JSON.parse(out.default.output).session).mode, 'default');
  assert.equal(f.harness.get(JSON.parse(out.acceptEdits.output).session).mode, 'acceptEdits');
  assert.equal(f.harness.list().filter(s => (s as any).openedBy).length, 2);
});

test('five opened in one burst: exactly four start; the thirteenth is refused', async t => {
  const hold = gate(); const out: string[] = []; let a = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'burst') out.push(...(await Promise.all([1, 2, 3, 4, 5].map(i => openIn(ctx, 'Local general', f.at('proj'), `job ${i}`)))).map(r => r.output));
    if (text === 'more') for (let i = 0; i < 20; i++) {
      const r = await openIn(ctx, 'Local general', f.at('granted'), `quick ${i}`); out.push(r.output);
      if (!r.ok) break;
      await run(ctx, 'wait_session', { session: JSON.parse(r.output).session });
    }
    if (text.startsWith('job')) await hold.p;
    if (text.startsWith('quick')) yield { t: 'text', v: 'done' };
  });
  a = await f.open();
  await f.say(a, 'burst');
  assert.deepEqual(out.filter(o => o === BUSY), [BUSY]);
  assert.equal(out.filter(o => o.startsWith('{')).length, 4);
  assert.equal(f.opened(a).length, 4); assert.ok(f.opened(a).every(s => s.state !== 'idle'));
  hold.open(); for (const s of f.opened(a)) await f.idle(s.id);
  out.length = 0; await f.say(a, 'more');
  assert.equal(out.length, 9); assert.equal(out.at(-1), SPENT);
  assert.equal(f.opened(a).length, 12);
});

test('one level: an opened window can’t open or ask windows, on any turn, but can start subagents', async t => {
  const out: Record<string, string> = {}; let w = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (ctx.depth) { yield { t: 'text', v: 'sub done' }; return; }
    if (text === 'dispatch') w = JSON.parse((await openIn(ctx, 'Claude', f.at('proj'), 'try nesting')).output).session;
    if (text === 'try nesting' || text === 'again') {
      out[`open ${text}`] = (await openIn(ctx, 'Claude', f.at('proj'), 'deeper')).output;
      out[`ask ${text}`] = (await run(ctx, 'ask_session', { session: ctx.session.openedBy!, message: 'hi' })).output;
      out[`task ${text}`] = (await run(ctx, 'task', { role: 'helper', prompt: 'sub work' })).output;
    }
  });
  const a = await f.open(); await f.say(a, 'dispatch'); await f.idle(w);
  await f.say(w, 'again');
  for (const turn of ['try nesting', 'again']) {
    assert.equal(out[`open ${turn}`], ONE_LEVEL); assert.equal(out[`ask ${turn}`], ONE_LEVEL); assert.match(out[`task ${turn}`], /sub done/);
  }
  assert.equal(f.harness.list().length, 2, 'nothing deeper was opened');
});

test('whose windows: wait, read and stop work only on windows this window opened', async t => {
  const out: Record<string, string> = {}; let w = '', c = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'dispatch') w = JSON.parse((await openIn(ctx, 'Claude', f.at('proj'), 'work')).output).session;
    if (text === 'meddle') for (const [who, id] of [['w', w], ['c', c]]) for (const name of ['wait_session', 'read_session', 'stop_session']) out[`${who} ${name}`] = (await run(ctx, name, { session: id })).output;
    if (text === 'own') out.mine = (await run(ctx, 'read_session', { session: c })).output;
  });
  const a = await f.open(); await f.say(a, 'dispatch'); await f.idle(w);
  c = await f.open(); await f.say(c, 'plain');
  const b = await f.open(); await f.say(b, 'meddle');
  for (const v of Object.values(out)) assert.equal(v, NOT_MINE);
  await f.say(a, 'own'); assert.equal(out.mine, NOT_MINE, 'a window someone else made is not a dispatcher’s either');
  assert.equal(events(f, w).filter(e => e.t === 'user').length, 1);
});

test('wait and read: answer, files, state and last ten steps; a Helios dispatcher rises to the answer’s level', async t => {
  const out: Record<string, any> = {}; let w = ''; const hold = gate();
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'dispatch') {
      w = JSON.parse((await openIn(ctx, 'Local general', f.at('proj'), 'do the work')).output).session;
      out.during = JSON.parse((await run(ctx, 'read_session', { session: w })).output);
      out.wait = await run(ctx, 'wait_session', { session: w }); out.level = ctx.getSensitivity();
      out.read = JSON.parse((await run(ctx, 'read_session', { session: w })).output);
    }
    if (text === 'do the work') {
      await hold.p;
      for (let i = 0; i < 12; i++) await run(ctx, 'read_file', { path: `f${i}` });
      await run(ctx, 'write_file', { path: 'x.ts', content: '1' });
      await ctx.updateSensitivity('local');
      yield { t: 'text', v: 'secret is 42' };
    }
    if (text === 'ask first') await run(ctx, 'bash', { command: 'ls' });
    if (text === 'peek') out.peek = JSON.parse((await run(ctx, 'read_session', { session: w })).output);
  });
  const a = await f.open();
  await f.harness.send(a, 'dispatch');
  await until(() => out.during); hold.open(); await f.idle(a);
  assert.equal(out.during.state, 'working'); assert.equal(out.during.answer, '');
  assert.equal(out.wait.ok, true); assert.match(out.wait.output, /^secret is 42\n\nFiles touched: x\.ts$/);
  assert.equal(out.level, 'local'); assert.equal(f.harness.get(a).sensitivity, 'local');
  assert.equal(out.read.state, 'idle'); assert.equal(out.read.answer, 'secret is 42');
  assert.equal(out.read.steps.length, 10); assert.deepEqual(out.read.steps.at(-1), { step: 'write_file', ok: true, result: 'write_file ok' });
  assert.deepEqual(out.read.steps[0], { step: 'read_file', ok: true, result: 'read_file ok' });
  const rows = events(f, a).filter(e => e.t === 'tool_call');
  assert.deepEqual(rows.map(e => [e.name, e.title]), [['open_session', 'do the work'], ['read_session', 'do the work'], ['wait_session', 'do the work'], ['read_session', 'do the work']]);
  await until(async () => (await f.log.all()).some(e => e.title === 'Window waited for window'));
  // A window waiting on Daniel reads as such.
  await f.harness.update(w, { mode: 'default' }); await f.harness.send(w, 'ask first');
  await until(() => f.harness.get(w).state === 'waiting');
  await f.say(a, 'peek'); assert.equal(out.peek.state, 'waiting on Daniel');
  await f.harness.interrupt(w);
});

test('sensitivity out: a dispatcher above cloud opens only local-model windows, at its own level', async t => {
  const out: Record<string, any> = {};
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'private') { await ctx.updateSensitivity('summary'); out.cloud = await openIn(ctx, 'Claude', f.at('proj'), 'x'); out.hermes = await openIn(ctx, 'Hermes', f.at('granted'), 'x'); out.local = await openIn(ctx, 'Local coder', f.at('proj'), 'y'); }
  });
  const a = await f.open(); await f.say(a, 'private');
  assert.equal(out.cloud.output, 'This window has local-only context. Open a window on a local model.');
  assert.equal(out.hermes.output, out.cloud.output);
  const w = f.harness.get(JSON.parse(out.local.output).session);
  assert.equal(w.sensitivity, 'summary'); assert.equal(f.opened(a).length, 1);
});

test('stopping the dispatcher stops its wait and leaves the opened window running; stop_session stops it', async t => {
  const out: Record<string, string> = {}; let w = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'dispatch') { w = JSON.parse((await openIn(ctx, 'Claude', f.at('proj'), 'long job')).output).session; out.wait = (await run(ctx, 'wait_session', { session: w })).output; }
    if (text === 'long job') await gate(ctx.signal).p;
    if (text === 'stop it') { out.stop = (await run(ctx, 'stop_session', { session: w })).output; out.again = (await run(ctx, 'stop_session', { session: w })).output; }
  });
  const a = await f.open(); await f.harness.send(a, 'dispatch');
  await until(() => w && f.harness.get(w).state !== 'idle' && events(f, a).some(e => e.name === 'wait_session'));
  await f.harness.interrupt(a); await f.idle(a); await until(() => out.wait);
  assert.equal(out.wait, 'Stopped'); assert.notEqual(f.harness.get(w).state, 'idle');
  await f.say(a, 'stop it'); await f.idle(w);
  assert.equal(out.stop, 'Stopped long job.'); assert.equal(out.again, "long job isn't working.");
  assert.equal(events(f, w).findLast(e => e.t === 'done').outcome, 'interrupted');
  assert.equal(events(f, a).findLast(e => e.t === 'tool_call').title, 'long job');
  await until(async () => (await f.log.all()).some(e => e.title === 'Window stopped window' && e.detail === `${a} stopped ${w}`));
});

test('an opened window that rose above its dispatcher’s level is named only as a local-only window', async t => {
  const out: Record<string, string> = {}; let w = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'dispatch') { w = JSON.parse((await openIn(ctx, 'Local general', f.at('proj'), 'secret job')).output).session; out.wait = (await run(ctx, 'wait_session', { session: w })).output; }
    if (text === 'secret job') { await ctx.updateSensitivity('local'); await gate(ctx.signal).p; }
    if (text === 'stop it') { out.stop = (await run(ctx, 'stop_session', { session: w })).output; out.again = (await run(ctx, 'stop_session', { session: w })).output; }
  }, { waitMs: 100 });
  const a = await f.open(); await f.say(a, 'dispatch'); await f.say(a, 'stop it');
  assert.deepEqual(out, { wait: "(local-only window) hasn't answered yet.", stop: 'Stopped (local-only window).', again: "(local-only window) isn't working." });
  assert.equal(f.harness.get(a).sensitivity, 'cloud');
  // open_session's own result names the task it was given, at its level then; every later line hides it.
  assert.ok(!events(f, a).filter(e => e.t === 'tool_result').slice(1).some(e => e.summary.includes('secret')));
  assert.equal(events(f, a).findLast(e => e.t === 'tool_call').title, 'secret job', 'Daniel’s row keeps the title');
});

test('after a restart who opened what still holds: the count, one level and whose windows', async t => {
  const out: Record<string, string> = {}; let w = '';
  const f = await fixture(t, async function* (text, ctx) {
    if (text === 'twelve') for (let i = 0; i < 12; i++) { const r = await openIn(ctx, 'Local general', f.at('proj'), `quick ${i}`); w = JSON.parse(r.output).session; await run(ctx, 'wait_session', { session: w }); }
    if (text === 'one more') out.more = (await openIn(ctx, 'Local general', f.at('proj'), 'more')).output;
    if (text === 'read') out[ctx.session.id] = (await run(ctx, 'read_session', { session: w })).output;
    if (text === 'nest') out.nest = (await openIn(ctx, 'Local general', f.at('proj'), 'deeper')).output;
    if (text.startsWith('quick')) yield { t: 'text', v: 'ok' };
  });
  const a = await f.open(), b = await f.open();
  await f.say(a, 'twelve'); await f.say(b, 'b');
  await f.harness.close();
  f.harness = await createHarness({ ...f.deps, index: new Index(':memory:') });
  assert.equal((f.harness.get(w) as any).openedBy, a); assert.equal(f.opened(a).length, 12);
  await f.say(a, 'one more'); assert.equal(out.more, SPENT);
  await f.say(a, 'read'); assert.equal(JSON.parse(out[a]).answer, 'ok');
  await f.say(b, 'read'); assert.equal(out[b], NOT_MINE);
  await f.say(w, 'nest'); assert.equal(out.nest, ONE_LEVEL);
});

// Hermes: a phase 2 external window whose turn carries a window token to the Helios MCP server.
const HOLD = (file: string) => `const fs=require('fs');const iv=setInterval(()=>{if(fs.existsSync(${JSON.stringify(file)})){clearInterval(iv);process.stdout.write('Hermes done\\n');}},10)`;
async function hermes(t: any, script: Script) {
  const windows = createWindowTokens(), spawned: { args: string[]; env: Record<string, string>; release: string }[] = [];
  const f = await fixture(t, script, { external: ({ root, grants }) => createExternalBackend({ grants, dir: turnDir(join(root, 'jobs')), windows, url: 'http://brain.test',
    spawn: ((_cmd: string, args: string[], opts: any) => {
      const release = join(root, `release-${spawned.length}`); spawned.push({ args, env: opts.env, release });
      return spawn(process.execPath, ['-e', HOLD(release)], { ...opts, env: { PATH: process.env.PATH } });
    }) as never }) });
  // The real agent route (server.ts), with a job runner beside it whose tokens must keep working.
  const log = f.log, agents = createAgents({ vault: f.vault, log }); await agents.seed(); await agents.load();
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const approvals = createApprovals({ log, agents, jobs: { isRunning: () => true, mark: async () => {}, fail: async () => {} } });
  await f.vault.write('Projects/VYCE.md', { id: 'p-vyce', type: 'project', sensitivity: 'cloud', source: { kind: 'vault', ref: 'p' } } as never, 'Brand notes.\n');
  const job = { jobId: `job-${'1'.repeat(8)}-1111-1111-1111-${'1'.repeat(12)}`, agent: agents.get('scout'), target: 'claude' };
  const runner = { byToken: (tk: string) => tk === 'job-token' ? job : undefined };
  const index = new Index(join(f.root, 'index.db')); await index.rebuild(f.vault, log);
  const appDir = join(f.root, 'dist'); await mkdir(appDir); await mkdir(join(f.root, 'srv')); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: f.root, root: f.vault.root, port: 0, dataDir: join(f.root, 'srv'), owner: '', hosts: [], socket: join(f.root, 'b.sock') } as never,
    vault: f.vault, log, index, policy, agents, approvals, runner: runner as never, windows, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, client = new Client(srv.url, host);
  const call = (tool: string, args: object, token: string) => client.req('POST', `/api/agent/${tool}`, args, { authorization: `Job ${token}` });
  return { f, spawned, call, host };
}

test('Hermes dispatches with a window token: Ask first, answers above cloud withheld, its own windows only', async t => {
  const hold = gate();
  const h = await hermes(t, async function* (text, ctx) {
    if (text === 'secret task') { await hold.p; await ctx.updateSensitivity('local'); yield { t: 'text', v: 'the secret is 42' }; }
    if (text === 'plain task') yield { t: 'text', v: 'plain answer' };
    if (text === 'tell me') yield { t: 'text', v: 'local 42' };
    if (text === 'private') await ctx.updateSensitivity('local');
    if (text === 'dispatch') await openIn(ctx, 'Claude', h.f.at('proj'), 'not yours');
  });
  const { f, call } = h;
  const hw = await f.open(f.at('granted'), 'acceptEdits', 'Hermes');
  await f.harness.send(hw, 'plan the work');
  await until(() => h.spawned.length === 1, 'Hermes spawned');
  const { env, args } = h.spawned[0], token = env.HELIOS_JOB_TOKEN;
  // The turn's env carries the token and the brain's URL, nothing else new; argv names them only.
  assert.deepEqual(Object.keys(env).sort(), ['HELIOS_JOB_TOKEN', 'HELIOS_URL', 'LANG', 'PATH']);
  assert.equal(env.HELIOS_URL, 'http://brain.test'); assert.match(token, /^win-[0-9a-f]{64}$/);
  assert.deepEqual(args.slice(0, 8), ['-n', '-u', 'helios-agent', '-H', '--preserve-env=HELIOS_JOB_TOKEN,HELIOS_URL', 'hermes', 'chat', '-q']);
  assert.ok(!args.join(' ').includes(token));
  const dir = args.at(-1)!.match(/in (\S+)\/task\.md/)![1];
  for (const name of await readdir(dir)) assert.ok(!(await readFile(join(dir, name), 'utf8')).includes(token));

  const opened = await call('open_session', { harness: 'Local general', folder: f.at('granted'), task: 'secret task' }, token);
  assert.equal(opened.status, 200); assert.equal(opened.body.status, 'ok');
  const w = JSON.parse(opened.body.output).session;
  assert.equal((f.harness.get(w) as any).openedBy, hw); assert.equal(f.harness.get(w).mode, 'default', 'Hermes opens in Ask first');
  // The window rises to local-only while Hermes waits: the answer is withheld and Hermes stays at cloud.
  const waiting = call('wait_session', { session: w }, token);
  await until(() => f.turns.some(x => x.text === 'secret task')); hold.open();
  const held = await waiting;
  assert.deepEqual(held.body, { status: 'ok', output: HELD('(local-only window)') });
  const read = await call('read_session', { session: w }, token);
  assert.ok(!JSON.stringify(read.body).includes('42')); assert.equal(JSON.parse(read.body.output).answer, HELD('(local-only window)')); assert.ok(!JSON.stringify(read.body).includes('secret'));
  // ask_session (phase 3) too: a local-only window's answer never reaches Hermes.
  const l = await f.open(f.at('proj'), 'acceptEdits', 'Local general'); await f.say(l, 'private');
  const asked = await call('ask_session', { session: l, message: 'tell me' }, token);
  assert.deepEqual(asked.body, { status: 'ok', output: HELD('(local-only window)') });
  assert.equal(f.harness.get(hw).sensitivity, 'cloud');
  const plain = JSON.parse((await call('open_session', { harness: 'Claude', folder: f.at('proj'), task: 'plain task' }, token)).body.output).session;
  assert.deepEqual((await call('wait_session', { session: plain }, token)).body, { status: 'ok', output: 'plain answer' });
  assert.equal((await call('list_sessions', {}, token)).body.status, 'ok');
  // Someone else's window: refused.
  const other = await f.open(); await f.say(other, 'dispatch');
  const theirs = f.opened(other)[0].id;
  assert.deepEqual((await call('stop_session', { session: theirs }, token)).body, { status: 'error', reason: NOT_MINE });
  // Every other agent route refuses the window token; a job token keeps working and gets no window tools.
  for (const tool of ['vault_read', 'vault_write', 'approve', 'send_email', 'delegate', 'draft_email', 'propose_event', 'notify', 'ask_daniel', 'nope'])
    assert.equal((await call(tool, { path: 'Projects/VYCE.md' }, token)).status, 403, tool);
  assert.equal((await call('vault_read', { path: 'Projects/VYCE.md' }, 'job-token')).body.status, 'ok');
  assert.equal((await call('open_session', { harness: 'Claude', folder: f.at('proj'), task: 'x' }, 'job-token')).status, 404);
  // The MCP server lists exactly the six window tools for a window token, and forwards them.
  const mcp = new McpClient({ name: 'test', version: '1.0.0' });
  await mcp.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../bin/helios-mcp.ts', import.meta.url))], env: { HELIOS_JOB_TOKEN: token, HELIOS_URL: `http://${h.host}`, PATH: process.env.PATH! } }));
  t.after(() => mcp.close());
  assert.deepEqual((await mcp.listTools()).tools.map(x => x.name).sort(), ['ask_session', 'list_sessions', 'open_session', 'read_session', 'stop_session', 'wait_session']);
  const listed: any = await mcp.callTool({ name: 'list_sessions', arguments: {} });
  assert.match(listed.content[0].text, /"status":"ok"/);
  // The rows show in Hermes's window; the token is in no event and no log line.
  const rows = events(f, hw).filter(e => e.t === 'tool_call');
  assert.deepEqual(rows.slice(0, 3).map(e => [e.name, e.title]), [['open_session', 'secret task'], ['wait_session', 'secret task'], ['read_session', 'secret task']]);
  // The turn ends: the token is dead.
  await writeFile(h.spawned[0].release, ''); await f.idle(hw);
  assert.equal((await call('list_sessions', {}, token)).status, 401);
  assert.ok(!JSON.stringify(events(f, hw)).includes(token)); assert.ok(!JSON.stringify(await f.log.all()).includes(token));
  // Each turn gets a new token.
  await f.harness.send(hw, 'next'); await until(() => h.spawned.length === 2);
  assert.notEqual(h.spawned[1].env.HELIOS_JOB_TOKEN, token);
  await writeFile(h.spawned[1].release, ''); await f.idle(hw);
});

test('a Hermes window opened by a dispatcher can’t dispatch; a stopped Hermes turn’s token dies at once', async t => {
  let w = '';
  const h = await hermes(t, async function* (text, ctx) { if (text === 'dispatch') w = JSON.parse((await openIn(ctx, 'Hermes', h.f.at('granted'), 'hermes, go')).output).session; });
  const { f, call } = h;
  const a = await f.open(); await f.say(a, 'dispatch');
  await until(() => h.spawned.length === 1);
  const token = h.spawned[0].env.HELIOS_JOB_TOKEN;
  assert.deepEqual((await call('open_session', { harness: 'Claude', folder: f.at('proj'), task: 'x' }, token)).body, { status: 'error', reason: ONE_LEVEL });
  assert.deepEqual((await call('ask_session', { session: a, message: 'x' }, token)).body, { status: 'error', reason: ONE_LEVEL });
  await f.harness.interrupt(w);
  assert.equal((await call('list_sessions', {}, token)).status, 401);
  await f.idle(w);
});
