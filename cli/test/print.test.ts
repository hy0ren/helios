import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, chmod, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { EventLog } from '../../brain/src/log.ts';
import { Index } from '../../brain/src/index-db.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness, type HarnessContext } from '../../brain/src/harness/session.ts';
import { createDispatcher } from '../../brain/src/harness/dispatch.ts';
import { runPrint } from '../src/print.ts';
import type { Sessions } from '../src/session.ts';

const shim = fileURLToPath(new URL('../bin/helios', import.meta.url));
const run = (socket: string, args: string[], stdin?: string) => new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
  const child = spawn(shim, args, { cwd: tmpdir(), env: { ...process.env, HELIOS_SOCKET: socket }, stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let out = '', err = ''; child.stdout.on('data', c => out += c); child.stderr.on('data', c => err += c);
  if (stdin !== undefined) child.stdin!.end(stdin);
  child.on('error', reject); child.on('close', code => resolve({ code, out, err }));
});
// A real brain and harness on a temp socket; only the model is scripted.
async function fixture(t: any, extra: object = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-print-')); await chmod(dir, 0o700);
  const socket = join(dir, 'brain.sock'), appDir = join(dir, 'app'); await mkdir(appDir);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')); const texts: string[] = [];
  const edit = { name: 'edit_file', description: 'edit', risk: 'write' as const, schema: {}, preflight: async () => {}, run: async () => ({ ok: true, output: 'edited' }) };
  const harness = await createHarness({ vault, index, log, dataDir: dir,
    runTool: createDispatcher({ tools: [edit], permissions: { check: async (_t: any, _i: any, c: any) => c.mode === 'plan' ? 'deny' : 'ask' } }),
    backendFactory: () => ({ async *turn(_h: any, text: string, ctx: HarnessContext) {
      texts.push(text); yield { t: 'backend', target: 'local-coder', reason: 'Local model selected' };
      if (text.includes('edit')) await ctx.runTool('edit_file', { path: 'a.txt' });
      if (text.includes('fail')) throw new Error('Model request failed');
      yield { t: 'text', v: 'Finished.' };
    }, close() {} }), ...extra });
  const srv = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket }, vault, log, index, appDir, policy: createPolicy(log), probe: async () => true, harness });
  t.after(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });
  return { socket, texts, harness };
}

test('plan mode that tries to edit exits 3 and names the tool; json output parses', async t => {
  const f = await fixture(t);
  const r = await run(f.socket, ['-p', 'edit a.txt', '--mode', 'plan', '--output', 'json']);
  assert.equal(r.code, 3, r.err); assert.match(r.err, /edit_file/);
  const json = JSON.parse(r.out); assert.equal(json.result, 'Finished.'); assert.equal(json.backend, 'local-coder');
  assert.deepEqual(json.deniedTools, ['edit_file']); assert.match(json.sessionId, /^chat-/);
  assert.deepEqual(json.tools, [{ name: 'edit_file', input: { path: 'a.txt' }, ok: false }], 'the refused call is in the outcome');
});

test('an asked permission is refused without a prompt; success exits 0; failure exits 1', async t => {
  const f = await fixture(t);
  assert.equal((await run(f.socket, ['-p', 'edit a.txt'])).code, 3);
  const ok = await run(f.socket, ['-p', 'say hello']); assert.equal(ok.code, 0, ok.err); assert.equal(ok.out, 'Finished.\n');
  const bad = await run(f.socket, ['-p', 'fail please']); assert.equal(bad.code, 1); assert.match(bad.err, /Model request failed/);
});

test('stdin piped in is appended to the task; stream-json is one event per line', async t => {
  const f = await fixture(t);
  const r = await run(f.socket, ['-p', 'review this', '--output', 'stream-json'], 'diff --git a b\n+line');
  assert.equal(r.code, 0, r.err); assert.equal(f.texts.at(-1), 'review this\n\ndiff --git a b\n+line');
  const events = r.out.trim().split('\n').map(l => JSON.parse(l)); assert.equal(events.at(-1).t, 'done'); assert.ok(events.every(e => typeof e.seq === 'number'));
});

test('stream-json leaves out live readings, which are never saved', async () => {
  const api = {
    create: async () => ({ id: 'chat' }), send: async () => ({ turnId: 'turn' }),
    async *events() { yield { seq: 1, turnId: 'turn', t: 'context', percent: 5, live: true }; yield { seq: 2, turnId: 'turn', t: 'done', outcome: 'success' }; },
  } as any;
  let output = '';
  await runPrint(api, { task: 'Inspect fixtures', cwd: '/tmp', mode: 'plan', backend: 'Auto', output: 'stream-json' }, { out: s => { output += s; }, err: () => {} });
  assert.deepEqual(output.trim().split('\n').map(l => JSON.parse(l).t), ['done']);
});

test('JSON tool results follow call IDs when several calls are outstanding', async () => {
  const api = {
    create: async () => ({ id: 'chat' }), send: async () => ({ turnId: 'turn' }),
    async *events() {
      yield { seq: 1, turnId: 'turn', t: 'tool_call', id: 'a', name: 'first', input: {} };
      yield { seq: 2, turnId: 'turn', t: 'tool_call', id: 'b', name: 'second', input: {} };
      yield { seq: 3, turnId: 'turn', t: 'tool_result', id: 'a', ok: true };
      yield { seq: 4, turnId: 'turn', t: 'tool_result', id: 'b', ok: false };
      yield { seq: 5, turnId: 'turn', t: 'done', outcome: 'success' };
    },
  } as Sessions;
  let output = '';
  await runPrint(api, { task: 'Inspect fixtures', cwd: '/tmp', mode: 'plan', backend: 'Auto', output: 'json' }, { out: s => { output += s; }, err: () => {} });
  assert.deepEqual(JSON.parse(output).tools, [{ name: 'first', input: {}, ok: true }, { name: 'second', input: {}, ok: false }]);
});

test('runPrint catches AbortError, interrupts active turn, and emits JSON output', async () => {
  const ac = new AbortController();
  let interrupted = '';
  const api = {
    create: async () => ({ id: 'chat-abort' }),
    send: async () => ({ turnId: 'turn' }),
    interrupt: async (id: string) => { interrupted = id; },
    async *events(_id: string, _after: number, signal?: AbortSignal) {
      yield { seq: 1, turnId: 'turn', t: 'text', v: 'Partial' };
      ac.abort();
      if (signal?.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
    },
  } as unknown as Sessions;
  let output = '';
  const code = await runPrint(api, { task: 'Work', cwd: '/tmp', mode: 'plan', backend: 'Auto', output: 'json' }, { out: s => { output += s; }, err: () => {} }, ac.signal);
  assert.equal(code, 1);
  assert.equal(interrupted, 'chat-abort');
  const parsed = JSON.parse(output);
  assert.equal(parsed.result, 'Partial');
  assert.equal(parsed.outcome, 'interrupted');
  assert.equal(parsed.sessionId, 'chat-abort');
});

test('helios run --team <name> "<task>" runs the task with that team on its orchestrator model', async t => {
  const { createTeams } = await import('../../brain/src/harness/teams.ts');
  const dir = await mkdtemp(join(tmpdir(), 'helios-teams-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const tv = new Vault(join(dir, 'Helios')); await tv.ensureLayout();
  const teams = createTeams({ vault: tv, tools: () => ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search'] }); await teams.seed();
  const f = await fixture(t, { teams });
  const r = await run(f.socket, ['run', '--team', 'web-build', 'say hello']);
  assert.equal(r.code, 0, r.err); assert.equal(r.out, 'Finished.\n');
  const s = f.harness.list().at(-1)!; assert.deepEqual([s.team, s.backend], ['web-build', 'Claude']);
  const bad = await run(f.socket, ['run', '--team', 'nope', 'x']); assert.equal(bad.code, 1); assert.match(bad.err, /No team called nope/);
});

test('over the socket, a proposal is saved as the proposal team and a member model can be changed', async t => {
  const { createTeams } = await import('../../brain/src/harness/teams.ts');
  const { proposeTeam } = await import('../../brain/src/harness/propose.ts');
  const { createBrain } = await import('../src/brain.ts');
  const dir = await mkdtemp(join(tmpdir(), 'helios-propose-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const tv = new Vault(join(dir, 'Helios')); await tv.ensureLayout();
  const teams = createTeams({ vault: tv, tools: () => ['read_file', 'write_file', 'edit_file', 'glob', 'grep', 'bash', 'knowledge_search', 'vault_search'] }); await teams.seed();
  const f = await fixture(t, { teams, propose: async (task: string, cwd: string) => proposeTeam(task, { cwd, sensitivity: 'cloud', internet: false, caps: { capped: () => false } }, (await teams.list()) as any, []) });
  const b = createBrain({ socket: f.socket });
  const p = await b.post('/api/harness/teams/propose', { task: 'add a booking form component', cwd: dir });
  assert.equal(p.team.name, 'proposal'); assert.ok(p.why.some((w: string) => /Offline/.test(w)));
  assert.equal((await b.post('/api/harness/teams/proposal/model', { who: 'builder', model: 'Local general' })).members[0].model, 'Local general');
  await assert.rejects(b.post('/api/harness/teams/proposal/model', { who: 'builder', model: 'GPT-9' }), /model is one of/);
});

test('helios run --bg starts a background team run; helios jobs lists jobs; attach follows a job id', async t => {
  const started: any[] = [];
  const f = await fixture(t, {});
  // The fixture's harness only; a fake team-run service sits behind the same socket server through a second brain.
  const { startServer } = await import('../../brain/src/server.ts');
  const dir = await mkdtemp(join(tmpdir(), 'helios-bg-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout(); const log = new EventLog(vault);
  const appDir = join(dir, 'app'); await mkdir(appDir); await chmod(dir, 0o700);
  const srv = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') }, vault, log, index: new Index(join(dir, 'i.db')), appDir, policy: createPolicy(log), probe: async () => true,
    teamRuns: { start: async (o: any) => { started.push(o); return { jobId: 'job-11111111-1111-1111-1111-111111111111' }; }, delegate: async () => ({}) } } as never);
  t.after(() => srv.close());
  const r = await run(join(dir, 'b.sock'), ['run', '--bg', '--team', 'web-build', 'add a form']);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /helios attach job-11111111/); assert.equal(started[0].task, 'add a form');
  assert.equal((await run(join(dir, 'b.sock'), ['jobs'])).out, 'No jobs yet.\n');
  const gone = await run(join(dir, 'b.sock'), ['attach', 'job-22222222-2222-2222-2222-222222222222']);
  assert.equal(gone.code, 1); assert.match(gone.out, /No job job-2222/);
  assert.ok(f.socket);
});
