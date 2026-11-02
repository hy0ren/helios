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

const shim = fileURLToPath(new URL('../bin/helios', import.meta.url));
const run = (socket: string, args: string[], stdin?: string) => new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
  const child = spawn(shim, args, { cwd: tmpdir(), env: { ...process.env, HELIOS_SOCKET: socket }, stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let out = '', err = ''; child.stdout.on('data', c => out += c); child.stderr.on('data', c => err += c);
  if (stdin !== undefined) child.stdin!.end(stdin);
  child.on('error', reject); child.on('close', code => resolve({ code, out, err }));
});
// A real brain and harness on a temp socket; only the model is scripted.
async function fixture(t: any) {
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
    }, close() {} }) });
  const srv = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [], socket }, vault, log, index, appDir, policy: createPolicy(log), probe: async () => true, harness });
  t.after(async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); });
  return { socket, texts };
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
