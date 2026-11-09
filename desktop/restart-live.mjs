// Real restart on a disposable vault, including the detached replacement process.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { restartBrain } from './restart.mjs';
const repo = resolve(import.meta.dirname, '..');
const work = await mkdtemp(join(tmpdir(), 'hr-'));
const home = join(work, 'home'), socket = join(work, 'b.sock');
await mkdir(home);
const port = await new Promise(ok => { const server = createServer().listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => ok(port)); }); });
const env = { ...process.env, HOME: home, HELIOS_VAULT: join(work, 'vault'), HELIOS_SOCKET: socket, HELIOS_PORT: String(port), HELIOS_CONNECTORS_DISABLED: '1', HELIOS_KNOWLEDGE_DIR: join(work, 'knowledge'), HELIOS_JOBS_DIR: join(work, 'jobs') };
delete env.XPC_SERVICE_NAME;
const brain = spawn(process.execPath, [join(repo, 'brain/src/main.ts')], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
let replacement;
const health = () => new Promise((ok, bad) => {
  const req = request({ socketPath: socket, path: '/api/health', headers: { host: 'localhost' } }, res => { let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => { try { ok(JSON.parse(body)); } catch (e) { bad(e); } }); });
  req.setTimeout(5000, () => req.destroy(Error('health timeout'))); req.on('error', bad); req.end();
});
try {
  await new Promise((ok, bad) => {
    const timer = setTimeout(() => bad(Error('fixture startup timed out')), 30000);
    brain.stdout.on('data', data => { if (String(data).includes('listening')) { clearTimeout(timer); ok(); } });
    brain.once('exit', code => { clearTimeout(timer); bad(Error('fixture exited ' + code)); });
    brain.stderr.resume();
  });
  const before = await health();
  await restartBrain({ socket, ownSocket: () => true, timeout: 30000 });
  const after = await health();
  assert.notEqual(after.brainStartedAt, before.brainStartedAt);
  replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim());
  assert(Number.isInteger(replacement) && replacement > 1 && replacement !== brain.pid);
  assert.equal(brain.exitCode, 0);
  console.log('Brain restart OK: new process, same temporary socket/port/vault, previous process exited cleanly');
} finally {
  if (!replacement) {
    try { replacement = Number(execFileSync('/usr/sbin/lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim()); } catch {}
  }
  for (const pid of new Set([replacement, brain.pid])) if (Number.isInteger(pid) && pid > 1) { try { process.kill(pid, 'SIGTERM'); } catch {} }
  for (let i = 0; i < 100; i++) {
    try { process.kill(replacement, 0); } catch { break; }
    await new Promise(ok => setTimeout(ok, 50));
  }
  await rm(work, { recursive: true, force: true });
}
