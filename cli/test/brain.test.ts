import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, chmod, rm, writeFile, lstat, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrain, checkSocket } from '../src/brain.ts';
import { sessions } from '../src/session.ts';
import { Vault } from '../../brain/src/vault.ts';
import { EventLog } from '../../brain/src/log.ts';
import { Index } from '../../brain/src/index-db.ts';
import { Caps } from '../../brain/src/caps.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';

const shim = fileURLToPath(new URL('../bin/helios', import.meta.url));
const run = (socket: string, args: string[], executable = shim) => new Promise<{ code: number | null; out: string; err: string }>((resolve, reject) => {
  const child = spawn(executable, args, { cwd: tmpdir(), env: { ...process.env, HELIOS_SOCKET: socket } });
  let out = '', err = ''; child.stdout.on('data', c => out += c); child.stderr.on('data', c => err += c);
  child.on('error', reject); child.on('close', code => resolve({ code, out, err }));
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'helios-cli-')); await chmod(dir, 0o700);
  const socket = join(dir, 'brain.sock'), appDir = join(dir, 'app'); await mkdir(appDir);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')), caps = new Caps(dir);
  caps.hit('claude', '2099-01-01T00:00:00Z');
  const running = {version:'1.0.0',number:1,latest:1,source:'a'.repeat(64),components:{brain:'old'},revision:null,dirty:null,builtAt:'2026-12-01T00:00:00Z'};
  const available = {...running,version:'1.1.0',number:null,source:'b'.repeat(64),components:{brain:'current'}};
  await vault.write('Briefings/Daily/2026-12-01.md',{id:'briefing-test',type:'briefing',title:'Morning briefing',sensitivity:'local',source:{kind:'service',ref:'herald'}},
    '# Today\n\nPrivate morning summary.\n\u001b]52;c;ZmFrZQ==\u0007');
  let input: unknown;
  const srv = await startServer({
    config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket },
    releases:async()=>({running,ui:running,available,pending:['brain'],helpers:[{name:'folder-index',state:'current'}],releases:[]}),
    vault, log, index, caps, appDir, policy: createPolicy(log), probe: async () => true,
    models: { status: () => [{ id: 'local-general', name: 'Fixture general', role: 'general', loaded: true, port: 4111, memGB: 1, sizeGB: 1 }], load: async () => {}, unload: async () => {}, close: async () => {} } as any,
    chat: { async *stream(req) { input = req; yield { event: 'text', data: { t: 'Hello ' } }; yield { event: 'text', data: { t: 'Daniel' } }; yield { event: 'done', data: {} }; }, close: async () => {} } as any,
  });
  return { dir, socket, srv, input: () => input, close: async () => { await srv.close(); await rm(dir, { recursive: true, force: true }); } };
}

test('status and ask use the real brain socket from any cwd; caps remain TCP protected', async () => {
  const f = await fixture();
  try {
    const status = await run(f.socket, ['status']); assert.equal(status.code, 0, status.err);
    assert.match(status.out, /Memory: .*GiB/); assert.match(status.out, /Fixture general.*loaded/); assert.match(status.out, /claude: capped.*2099/);
    assert.equal((await fetch(f.srv.url + '/api/caps', { headers: { host: new URL(f.srv.url).host } })).status, 401);
    const ask = await run(f.socket, ['ask', 'Hi']); assert.equal(ask.code, 0, ask.err); assert.equal(ask.out, 'Hello Daniel\n');
    const link = join(f.dir, 'installed-helios'); await symlink(shim, link);
    assert.equal((await run(f.socket, ['status'], link)).code, 0);
    assert.equal((await createBrain({ socket: f.socket }).post('/api/models/local-general/load', {}))[0].loaded, true);
    assert.deepEqual(f.input(), { text: 'Hi', choice: 'Auto', effort: 'Medium', context: [] });
    assert.deepEqual(await createBrain({ socket: f.socket }).get('/api/caps'), { claude: { capped: true, resetsAt: '2099-01-01T00:00:00.000Z' }, codex: { capped: false, resetsAt: null } });
  } finally { await f.close(); }
});

test('missions, updates and briefing read the owner’s Brain and fail closed for writes and unauthenticated TCP', async () => {
  const f = await fixture();
  try {
    const cli = createBrain({socket:f.socket});
    const {mission} = await cli.post('/api/missions',{action:'create',title:'Prepare the launch',plan:true});
    const list = await run(f.socket,['missions']);
    assert.equal(list.code,0,list.err);
    assert.match(list.out,/Prepare the launch/);
    assert.ok(list.out.includes(mission.id));
    const detail = await run(f.socket,['missions',mission.id]);
    assert.equal(detail.code,0,detail.err);
    assert.match(detail.out,/Work plan/);
    for (const [action, status] of [['pause','paused'],['resume','active'],['cancel','cancelled']]) {
      const changed = await run(f.socket,['missions',action,mission.id]);
      assert.equal(changed.code,0,changed.err);
      assert.equal((await cli.get('/api/missions')).missions[0].status,status);
    }
    const updates = await run(f.socket,['updates']);
    assert.equal(updates.code,0,updates.err);
    assert.match(updates.out,/Brain: Helios 1\.0\.0/);
    assert.match(updates.out,/Available: Helios 1\.1\.0/);
    assert.match(updates.out,/Build: a{12}/);
    assert.match(updates.out,/Build: b{12}/);
    assert.match(updates.out,/Pending: brain/);
    const brief = await run(f.socket,['briefing']);
    assert.equal(brief.code,0,brief.err);
    assert.match(brief.out,/Private morning summary/);
    assert.doesNotMatch(brief.out,/\x1b|ZmFrZQ|\x07/);
    for (const args of [['updates','install'],['missions','--create'],['briefing','--send']]) {
      const rejected = await run(f.socket,args);
      assert.equal(rejected.code,1);
      assert.match(rejected.err,/Usage:/);
    }
    assert.equal((await cli.get('/api/missions')).missions.length,1);
    for (const path of ['/api/missions','/api/releases','/api/notes?folder=Briefings/Daily','/api/briefing/commitments']) {
      assert.equal((await fetch(f.srv.url+path)).status,401);
    }
  } finally { await f.close(); }
});

test('missing socket exits 2; unsafe directory, uid and non-sockets are refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-cli-'));
  try {
    const socket = join(dir, 'missing.sock'); const r = await run(socket, ['status']); assert.equal(r.code, 2); assert.match(r.err, /The brain isn't running/);
    await writeFile(socket, 'not a socket'); await assert.rejects(checkSocket(socket), /Untrusted/);
    const f = await fixture();
    try {
      await chmod(f.dir, 0o755); await assert.rejects(createBrain({ socket: f.socket }).get('/api/health'), /Untrusted/);
      await chmod(f.dir, 0o700);
      await assert.rejects(checkSocket(f.socket, { lstat: async p => p === f.socket ? { ...await lstat(p), uid: process.getuid!() + 1, isSocket: () => true } : lstat(p) }), /Untrusted/);
      await assert.rejects(checkSocket(f.socket, { lstat: async p => p === f.dir ? { ...await lstat(p), uid: process.getuid!() + 1, isDirectory: () => true } : lstat(p) }), /Untrusted/);
      const linkDir = join(dir, 'link-dir'); await symlink(f.dir, linkDir);
      await assert.rejects(checkSocket(join(linkDir, 'brain.sock')), /Untrusted/);
    } finally { await f.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('open rejects invalid project folders before trying to launch the Mac app', {skip:process.platform!=='darwin'}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-cli-open-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const socket = join(dir,'missing.sock'), file = join(dir,'not a folder');
  await writeFile(file,'fixture');
  for (const path of [file,join(dir,'missing')]) {
    const result = await run(socket,['open',path]);
    assert.equal(result.code,1);
    assert.match(result.err,/Choose an existing project folder/);
  }
  assert.match((await run(socket,['open','-folder'])).err,/Usage: helios open/);
});

test('brain API rejects path traversal segments including percent-encoded dot-dot', async () => {
  const b = createBrain({ socket: join(tmpdir(), 'unused.sock') });
  for (const bad of ['/api/harness/sessions/../health', '/api/harness/sessions/..', '/api/harness/sessions/%2e%2e/health', '/api/harness/sessions/%2E./health', '/api/harness/sessions/..%2fhealth', '/api/harness/%ZZ']) {
    await assert.rejects(b.get(bad), /Invalid brain API path/);
  }
});

async function sseFixture(body: (res: import('node:http').ServerResponse) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-sse-')); await chmod(dir, 0o700); const socket = join(dir, 'brain.sock');
  const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); body(res); });
  await new Promise<void>(ok => server.listen(socket, ok));
  return { socket, close: async () => { server.closeAllConnections(); await new Promise<void>(ok => server.close(() => ok())); await rm(dir, { recursive: true, force: true }); } };
}
test('fragmented UTF-8 SSE, CRLF, multiline data and comments parse correctly', async () => {
  const f = await sseFixture(res => {
    const bytes = Buffer.from(': heartbeat\r\nevent: text\r\ndata: {"t":\r\ndata: "안녕"}\r\n\r\nevent: done\r\ndata: {}\r\n\r\n');
    let i = 0; const timer = setInterval(() => { if (i < bytes.length) res.write(bytes.subarray(i, ++i)); else { clearInterval(timer); res.end(); } }, 1);
    res.on('close', () => clearInterval(timer));
  });
  try { const events = []; for await (const event of createBrain({ socket: f.socket }).stream('/api/chat', { body: {} })) events.push(event); assert.deepEqual(events, [{ event: 'text', data: { t: '안녕' } }, { event: 'done', data: {} }]); }
  finally { await f.close(); }
});
test('SSE streams clear request timeout once headers arrive', async () => {
  const f = await sseFixture(res => {
    res.flushHeaders();
    const timer = setTimeout(() => { res.end('event: done\ndata: {}\n\n'); }, 100);
    res.on('close', () => clearTimeout(timer));
  });
  try {
    const events = [];
    for await (const event of createBrain({ socket: f.socket, timeoutMs: 40 }).stream('/api/chat', { body: {} })) events.push(event);
    assert.deepEqual(events, [{ event: 'done', data: {} }]);
  } finally { await f.close(); }
});

test('abort closes a pending stream', async () => {
  const f = await sseFixture(res => res.write(': waiting\n\n')); const ac = new AbortController();
  try { const pending = (async () => { for await (const _ of createBrain({ socket: f.socket }).stream('/api/chat', { signal: ac.signal })) {} })(); setTimeout(() => ac.abort(), 30); await assert.rejects(pending, /abort/i); }
  finally { await f.close(); }
});
test('ask fails on SSE errors, malformed frames, or missing terminal done', async () => {
  for (const body of ['event: error\ndata: {"message":"Model failed"}\n\n', 'event: text\ndata: {"t":"partial"}\n\n', 'event: text\ndata: not-json\n\n']) {
    const f = await sseFixture(res => res.end(body));
    try { const r = await run(f.socket, ['ask', 'hello']); assert.equal(r.code, 1); assert.ok(r.err.length > 0); } finally { await f.close(); }
  }
});

test('HTTP failures fail ask; done ends a stream without waiting for server EOF', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-http-')); await chmod(dir, 0o700); const socket = join(dir, 'brain.sock');
  const server = createServer((_req, res) => res.writeHead(503).end('unavailable'));
  await new Promise<void>(ok => server.listen(socket, ok));
  try {
    const r = await run(socket, ['ask', 'hello']); assert.equal(r.code, 1); assert.match(r.err, /HTTP 503/);
  } finally { server.closeAllConnections(); await new Promise<void>(ok => server.close(() => ok())); await rm(dir, { recursive: true, force: true }); }
  const f = await sseFixture(res => res.write('event: text\ndata: {"t":"finished"}\n\nevent: done\ndata: {}\n\n'));
  try { const r = await run(f.socket, ['ask', 'hello']); assert.equal(r.code, 0); assert.equal(r.out, 'finished\n'); }
  finally { await f.close(); }
});
test('a compaction outlasts the request timeout other calls keep', async () => {
  const f = await sseFixture(res => { const timer = setTimeout(() => res.end('{"before":2,"after":1}'), 150); res.on('close', () => clearTimeout(timer)); });
  try {
    const api = sessions(createBrain({ socket: f.socket, timeoutMs: 40 }));
    assert.deepEqual(await api.compact('chat-1'), { before: 2, after: 1 });
    await assert.rejects(api.interrupt('chat-1'), /timed out/);
  } finally { await f.close(); }
});
