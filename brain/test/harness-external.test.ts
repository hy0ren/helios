import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness, type HarnessConfig, type HarnessContext } from '../src/harness/session.ts';
import { createGrants } from '../src/harness/grants.ts';
import { createExternalBackend, externalSpec, turnDir, type External } from '../src/harness/backends/external.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';

const uid = process.getuid!();
async function folders(t: any) {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), 'external-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const proj = join(dir, 'a', 'proj'), proj2 = join(dir, 'a', 'proj2'), outside = join(dir, 'outside'), file = join(dir, 'grants');
  for (const d of [proj, proj2, outside]) await mkdir(d, { recursive: true });
  await symlink(outside, join(proj, 'escape'));
  await writeFile(file, `${proj}\n`, { mode: 0o644 });
  return { dir, proj, proj2, outside, file, grants: createGrants({ file, uid }) };
}
const refuse = (tool: string, folder: string) => `Helios can't use ${tool} here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant ${folder}`;

test('grants cover the folder and what is under it, nothing that only shares a prefix, nothing through a symlink out', async t => {
  const f = await folders(t);
  assert.equal(await f.grants.covers(f.proj), true);
  await mkdir(join(f.proj, 'src'));
  assert.equal(await f.grants.covers(join(f.proj, 'src')), true);
  assert.equal(await f.grants.covers(f.proj2), false);
  assert.equal(await f.grants.covers(join(f.proj, 'escape')), false);
  assert.equal(await f.grants.covers(join(f.dir, 'missing')), false);
  // Only a file owned by its writer (root in production) and writable by nobody else counts.
  assert.equal(await createGrants({ file: f.file }).covers(f.proj), uid === 0);
  await writeFile(join(f.dir, 'loose'), `${f.proj}\n`, { mode: 0o666 }); await (await import('node:fs/promises')).chmod(join(f.dir, 'loose'), 0o666);
  assert.equal(await createGrants({ file: join(f.dir, 'loose'), uid }).covers(f.proj), false);
  assert.equal(await createGrants({ file: join(f.dir, 'none'), uid }).covers(f.proj), false);
});

async function harness(t: any, f: Awaited<ReturnType<typeof folders>>) {
  const vault = new Vault(join(f.dir, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault), logged: any[] = []; log.on(e => logged.push(e));
  let built = 0;
  const h = await createHarness({ vault, index: new Index(':memory:'), log, dataDir: f.dir, grants: f.grants,
    backendFactory: () => { built++; return { async *turn() { yield { t: 'text' as const, v: 'did it' }; }, close() {} }; } });
  t.after(() => h.close());
  const idle = async (id: string) => { for (let i = 0; i < 200 && h.get(id).state !== 'idle'; i++) await new Promise(r => setTimeout(r, 5)); };
  return { h, built: () => built, idle, logged };
}

test('the session gate: create, /config and every turn need a granted folder and no added folders', async t => {
  const f = await folders(t), s = await harness(t, f);
  await assert.rejects(() => s.h.create({ cwd: f.proj2, backend: 'Cursor', mode: 'default' }), { message: refuse('Cursor', f.proj2) });
  await assert.rejects(() => s.h.create({ cwd: join(f.proj, 'escape'), backend: 'Hermes', mode: 'default' }), { message: refuse('Hermes', f.outside) });
  await assert.rejects(() => s.h.create({ cwd: f.proj, backend: 'OpenCode', mode: 'default', dirs: [f.outside] }), /one folder only/);
  // Switched through /config: an ungranted folder, or added folders.
  const other = await s.h.create({ cwd: f.proj2, backend: 'Claude', mode: 'default' });
  await assert.rejects(() => s.h.update(other.id, { backend: 'Antigravity' }), { message: refuse('Antigravity', f.proj2) });
  const withDirs = await s.h.create({ cwd: f.proj, backend: 'Claude', mode: 'default', dirs: [f.outside] });
  await assert.rejects(() => s.h.update(withDirs.id, { backend: 'Cursor' }), /one folder only/);
  const { id } = await s.h.create({ cwd: f.proj, backend: 'Cursor', mode: 'default' });
  await assert.rejects(() => s.h.update(id, { dirs: [f.outside] }), /one folder only/);
  await s.h.send(id, 'go'); await s.idle(id);
  assert.ok(s.h.events(id).some(e => e.t === 'text' && e.v === 'did it'));
  assert.ok(s.logged.some(e => e.title === 'Cursor turn' && e.tool === 'Cursor' && e.detail === f.proj && e.outcome === 'done'));
  // Revoked between turns: refused before any backend is built.
  await writeFile(f.file, '');
  const before = s.built();
  await s.h.send(id, 'again'); await s.idle(id);
  assert.equal(s.built(), before);
  assert.ok(s.h.events(id).some(e => e.t === 'error' && e.message === refuse('Cursor', f.proj)));
  // Without a grants object nothing is granted.
  const vault = new Vault(join(f.dir, 'vault2')); await vault.ensureLayout();
  const bare = await createHarness({ vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: f.dir }); t.after(() => bare.close());
  await assert.rejects(() => bare.create({ cwd: f.proj, backend: 'Cursor', mode: 'default' }), /Grant the folder first/);
});

test('each tool runs as helios-agent with Daniel\'s text only: no token, URL or keys, OpenCode providers disabled', () => {
  const o = { cwd: '/p', text: 'SECRET-TEXT', dir: '/jobs/x' };
  const spec = (tool: External, extra = {}) => externalSpec(tool, { ...o, ...extra });
  for (const tool of ['Cursor', 'OpenCode', 'Hermes', 'Antigravity'] as const) {
    const s = spec(tool);
    assert.equal(s.cmd, 'sudo'); assert.deepEqual(s.args.slice(0, 4), ['-n', '-u', 'helios-agent', '-H']); assert.equal(s.cwd, '/p');
    assert.ok(!s.args.join(' ').includes('SECRET-TEXT'), `${tool} prompt kept out of argv`);
    assert.deepEqual(Object.keys(s.env).sort(), tool === 'OpenCode' ? ['LANG', 'OPENCODE_CONFIG_CONTENT', 'OPENCODE_DISABLE_PROJECT_CONFIG', 'PATH'] : ['LANG', 'PATH']);
    assert.ok(!s.args.some(a => /HELIOS_JOB_TOKEN|HELIOS_URL|API_KEY/.test(a)));
  }
  assert.deepEqual(spec('Cursor').args.slice(4, 12), ['cursor-agent', '-p', '--output-format', 'stream-json', '--workspace', '/p', '--sandbox', 'enabled']);
  assert.ok(spec('Cursor', { resume: 'c-1' }).args.join(' ').includes('--resume c-1'));
  assert.match(spec('Cursor').files['task.md'], /SECRET-TEXT/);
  const oc = spec('OpenCode', { resume: 'ses_1' });
  // The config rides inline in the environment (above project config and .opencode dirs), project config is off, argv names only.
  assert.deepEqual(oc.args.slice(4), ['--preserve-env=OPENCODE_CONFIG_CONTENT,OPENCODE_DISABLE_PROJECT_CONFIG', 'opencode', 'run', '--format', 'json', '--session', 'ses_1']);
  assert.equal(oc.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1'); assert.match(oc.input, /SECRET-TEXT/);
  assert.deepEqual(oc.files, {}); assert.ok(!oc.args.some(a => a.includes('disabled_providers')));
  const config = JSON.parse(oc.env.OPENCODE_CONFIG_CONTENT!);
  assert.deepEqual(config.disabled_providers, ['anthropic', 'openai']);
  assert.deepEqual(config.permission, { edit: 'allow', bash: 'allow', webfetch: 'allow', external_directory: 'deny' });
  assert.deepEqual(spec('Hermes').args.slice(4, 7), ['hermes', 'chat', '-q']);
  assert.deepEqual(spec('Antigravity').args.slice(4, 9), ['agy', '-p', '--output-format', 'stream-json', '--dangerously-skip-permissions']);
  assert.deepEqual(spec('Antigravity', { model: 'gemini-4-neon-high', effort: 'high', resume: 'ag-9' }).args.slice(4, 15),
    ['agy', '-p', '--output-format', 'stream-json', '--dangerously-skip-permissions', '--model', 'gemini-4-neon-high', '--effort', 'high', '--resume', 'ag-9']);
  assert.match(spec('Hermes', { transcript: 'Daniel: earlier' }).files['task.md'], /Daniel: earlier[\s\S]*SECRET-TEXT/);
});

const SCRIPTS: Record<string, string> = {
  cursor: `process.stdout.write(JSON.stringify({type:'system',session_id:'cur-42'})+'\\n'+JSON.stringify({type:'tool_call',subtype:'started',tool_call:{editToolCall:{args:{path:'a.ts'}}}})+'\\n'+JSON.stringify({type:'tool_call',subtype:'started',tool_call:{shellToolCall:{args:{command:'npm test'}}}})+'\\n'+JSON.stringify({type:'result',subtype:'success',result:'All done',session_id:'cur-42'})+'\\n')`,
  antigravity: `process.stdout.write(JSON.stringify({event:'tool_use',name:'Edit',input:{file_path:'b.ts'}})+'\\n'+JSON.stringify({event:'text',text:'Streamed answer'})+'\\n'+JSON.stringify({event:'result',status:'SUCCESS',session_id:'ag-77',response:'Streamed answer'})+'\\n')`,
  plain: `process.stdout.write('Hermes reply\\n')`,
  silent: `setTimeout(()=>{},60000)`,
  slow: `process.stdout.write('{}\\n');setTimeout(()=>{},60000)`,
  missing: `process.stderr.write('sudo: cursor-agent: command not found\\n');process.exit(1)`,
};
async function backend(t: any, scenario: string, o: { startTimeoutMs?: number } = {}) {
  const f = await folders(t), calls: { args: string[]; env: any; cwd: any; files: string[]; taskText?: string }[] = [], children: any[] = [];
  const make = createExternalBackend({ grants: f.grants, dir: turnDir(join(f.dir, 'jobs')), startTimeoutMs: o.startTimeoutMs,
    spawn: ((cmd: string, args: string[], opts: any) => {
      const m = args.at(-1)?.match(/in (\S+)\/task\.md/);
      let taskText: string | undefined;
      if (m) { try { taskText = readFileSync(join(m[1], 'task.md'), 'utf8'); } catch {} }
      calls.push({ args, env: opts.env, cwd: opts.cwd, files: [], taskText });
      if (scenario === 'nospawn') return spawn('/nonexistent-helios-tool', [], opts);
      const script = scenario === 'cursor' && args.includes('--resume')
        ? `process.stdout.write(JSON.stringify({type:'result',subtype:'success',result:'Resumed reply'})+'\\n')`
        : SCRIPTS[scenario];
      const child = spawn(process.execPath, ['-e', script], { ...opts, env: { PATH: process.env.PATH } }); children.push(child); return child;
    }) as never });
  const run = async (backend: string, text: string, ctx: Partial<HarnessContext> = {}) => {
    const config: HarnessConfig = { id: 'chat-1', cwd: f.proj, dirs: [], backend: backend as never, mode: 'default', sensitivity: 'cloud' };
    const controller = new AbortController();
    const c = { signal: controller.signal, history: [], getSensitivity: () => 'cloud', ...ctx } as unknown as HarnessContext;
    const events: any[] = []; let error: Error | undefined;
    const b = make(config);
    try { for await (const e of b.turn([], text, c)) events.push(e); } catch (e) { error = e as Error; }
    return { events, error, controller };
  };
  return { f, calls, children, run, make };
}

test('a non-cloud session refuses the turn and never spawns', async t => {
  const b = await backend(t, 'cursor');
  const r = await b.run('Cursor', 'go', { getSensitivity: () => 'local' });
  assert.equal(r.error?.message, 'This project has local-only context. Use a local model.');
  assert.equal(b.calls.length, 0);
  const s = await b.run('Cursor', 'go', { getSensitivity: () => 'summary' });
  assert.match(s.error!.message, /local-only/); assert.equal(b.calls.length, 0);
});

test('Cursor steps become tool rows, the reply is text, and its session id is passed back next turn', async t => {
  const b = await backend(t, 'cursor');
  const r = await b.run('Cursor', 'fix the bug', { turnId: 'first-cursor-turn' });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.events[0], { t: 'backend', target: 'Cursor', reason: 'Cursor selected' });
  const calls = r.events.filter(e => e.t === 'tool_call'), results = r.events.filter(e => e.t === 'tool_result');
  assert.deepEqual(calls.map(c => [c.risk, c.name]), [['write', 'edit a.ts'], ['exec', 'shell npm test']]);
  assert.deepEqual(results.map(x => x.id), calls.map(c => c.id));
  assert.deepEqual(r.events.at(-1), { t: 'text', v: 'All done' });
  assert.ok(!r.events.some(e => e.t === 'permission'));
  assert.equal(b.calls[0].cwd, b.f.proj); assert.ok(!b.calls[0].args.includes('--resume'));
  const task = b.calls[0].args.at(-1)!.match(/in (\S+)\/task\.md/)![1];
  assert.equal(b.calls[0].taskText, 'fix the bug\n');
  await assert.rejects(readFile(join(task, 'task.md'), 'utf8'), { code: 'ENOENT' }, 'turn dir is cleaned up after exit');
  await b.run('Cursor', 'and the next', { turnId: 'second-cursor-turn', previousTurnId: 'first-cursor-turn' });
  assert.deepEqual(b.calls[1].args.slice(b.calls[1].args.indexOf('--resume'), b.calls[1].args.indexOf('--resume') + 2), ['--resume', 'cur-42']);
  await b.run('Cursor', 'third turn', { turnId: 'third-cursor-turn', previousTurnId: 'second-cursor-turn' });
  assert.ok(b.calls[2].args.includes('--resume'), 'a successful resume keeps its cursor without repeating the session ID');
  await b.run('Cursor', 'Replace the last prompt', {
    historyRevision: 7,
    history: [{role:'user',text:'Retained prompt'}],
  });
  assert.ok(!b.calls[3].args.includes('--resume'));
  assert.match(b.calls[3].taskText!, /Retained prompt/);
  assert.doesNotMatch(b.calls[3].taskText!, /and the next/);
});

test('returning after another provider uses a bounded portable handoff rather than a stale native resume', async t => {
  const b = await backend(t, 'cursor');
  await b.run('Cursor', 'First goal', { turnId: 'cursor-turn' });
  const current = 'Continue with this full prompt — ' + 'x'.repeat(40_000);
  await b.run('Cursor', current, {
    turnId: 'new-cursor-turn', previousTurnId: 'turn-on-a-different-provider',
    history: [
      { role: 'user', text: 'First goal: preserve the API' },
      { role: 'assistant', text: 'Older answer ' + '🚀'.repeat(15_000) },
      { role: 'user', text: 'Latest request: verify compatibility' },
      { role: 'tool', text: 'private Helios tool output', name: 'read_file' },
      { role: 'assistant', text: 'Work from the intervening provider' },
    ],
  });
  assert.ok(!b.calls[1].args.includes('--resume'));
  const task = b.calls[1].taskText!;
  assert.ok(task.endsWith(current + '\n'));
  assert.ok(Buffer.byteLength(task.slice(0,-current.length)) < 21_000);
  assert.match(task, /First goal:[\s\S]*Latest request:[\s\S]*intervening provider/);
  assert.doesNotMatch(task, /private Helios tool output|\uFFFD/);
});

test('a fresh project context starts a new native provider session and can resume it on the next turn', async t => {
  const b = await backend(t,'cursor');
  await b.run('Cursor','Old context',{turnId:'old-cursor-turn'});
  await b.run('Cursor','New context',{turnId:'fresh-cursor-turn',historyRevision:9});
  assert.ok(!b.calls[1].args.includes('--resume'));
  assert.equal(b.calls[1].taskText,'New context\n');
  await b.run('Cursor','Continue',{turnId:'next-cursor-turn',previousTurnId:'fresh-cursor-turn',historyRevision:9});
  assert.ok(b.calls[2].args.includes('--resume'));
});

test('Antigravity streams tool calls and text, avoids duplicating result text, and resumes next turn', async t => {
  const b = await backend(t, 'antigravity');
  const r = await b.run('Antigravity', 'check b.ts');
  assert.equal(r.error, undefined);
  assert.deepEqual(r.events[0], { t: 'backend', target: 'Antigravity', reason: 'Antigravity selected' });
  const calls = r.events.filter(e => e.t === 'tool_call');
  assert.deepEqual(calls.map(c => [c.risk, c.name]), [['write', 'Edit b.ts']]);
  assert.deepEqual(r.events.filter(e => e.t === 'text'), [{ t: 'text', v: 'Streamed answer' }]);
  assert.ok(!b.calls[0].args.includes('--resume'));
  await b.run('Antigravity', 'follow up');
  assert.deepEqual(b.calls[1].args.slice(b.calls[1].args.indexOf('--resume'), b.calls[1].args.indexOf('--resume') + 2), ['--resume', 'ag-77']);
});

test('Hermes answers in plain text and gets the recent transcript', async t => {
  const b = await backend(t, 'plain');
  const r = await b.run('Hermes', 'and now?', { history: [{ role: 'user', text: 'first ask' }, { role: 'assistant', text: 'first answer' }] as never });
  assert.equal(r.error, undefined); assert.deepEqual(r.events.at(-1), { t: 'text', v: 'Hermes reply' });
  const task = b.calls[0].args.at(-1)!.match(/in (\S+)\/task\.md/)![1];
  assert.match(b.calls[0].taskText!, /Daniel: first ask\n\nHelios: first answer[\s\S]*and now\?/);
  await assert.rejects(readFile(join(task, 'task.md'), 'utf8'), { code: 'ENOENT' });
});

test('a tool that never starts, is missing or cannot spawn reports a clear error', async t => {
  const text = (tool: string) => `${tool} didn't start. Check it is installed and signed in for helios-agent.`;
  const silent = await backend(t, 'silent', { startTimeoutMs: 100 });
  const started = Date.now(), r = await silent.run('Antigravity', 'go');
  assert.equal(r.error?.message, text('Antigravity')); assert.ok(Date.now() - started < 3000);
  assert.equal((await (await backend(t, 'missing')).run('Cursor', 'go')).error?.message, 'Cursor stopped unexpectedly');
  assert.equal((await (await backend(t, 'nospawn')).run('OpenCode', 'go')).error?.message, text('OpenCode'));
});

test('Stop ends the process', async t => {
  const b = await backend(t, 'slow');
  const config: HarnessConfig = { id: 'chat-2', cwd: b.f.proj, dirs: [], backend: 'Cursor', mode: 'default', sensitivity: 'cloud' };
  const controller = new AbortController();
  const it = b.make(config).turn([], 'go', { signal: controller.signal, history: [], getSensitivity: () => 'cloud' } as unknown as HarnessContext);
  const done = (async () => { try { for await (const _ of it); } catch (e) { return (e as Error).message; } })();
  for (let i = 0; i < 200 && !b.children.length; i++) await new Promise(r => setTimeout(r, 5));
  const child = b.children[0], closed = new Promise(r => child.once('close', r));
  await new Promise(r => setTimeout(r, 200));
  controller.abort();
  assert.equal(await done, 'Turn interrupted');
  await closed; assert.ok(child.signalCode === 'SIGTERM' || child.exitCode !== null);
});

test('the backend factory hands external choices to the external backend', () => {
  const seen: string[] = [];
  const factory = createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true,
    external: c => { seen.push(c.backend); return { async *turn() {}, close() {} }; } });
  factory({ id: 'chat-3', cwd: '/p', dirs: [], backend: 'OpenCode', mode: 'default', sensitivity: 'cloud' });
  assert.deepEqual(seen, ['OpenCode']);
  assert.throws(() => createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true })({ id: 'chat-3', cwd: '/p', dirs: [], backend: 'Hermes', mode: 'default', sensitivity: 'cloud' }), /unavailable/);
});
