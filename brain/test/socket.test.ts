import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, stat, readFile, chmod } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const call = (opts: { socketPath?: string; port?: string; path: string; method?: string; headers?: Record<string, string> }) =>
  new Promise<{ status: number; body: string }>((ok, bad) => {
    request({ ...opts, host: opts.port ? '127.0.0.1' : undefined, headers: { host: opts.port ? `127.0.0.1:${opts.port}` : 'localhost', ...opts.headers } }, (r) => {
      let body = ''; r.on('data', (c) => (body += c)); r.on('end', () => ok({ status: r.statusCode!, body }));
    }).on('error', bad).end();
  });

async function boot(restart?: () => void) {
  const dir = await mkdtemp(join(tmpdir(), 'hs-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  const log = new EventLog(vault);
  const index = new Index(join(dir, 'index.db'));
  const appDir = join(dir, 'dist');
  await mkdir(appDir);
  await writeFile(join(appDir, 'index.html'), '<html>hi</html>');
  const socket = join(dir, 'b.sock');
  const config = { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket };
  const deps = { config, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, restart };
  return { srv: await startServer(deps), socket, deps };
}

test('the owner-only socket serves data without a passkey session; TCP still requires one', async () => {
  const { srv, socket } = await boot();
  try {
    assert.equal((await stat(socket)).mode & 0o777, 0o600);
    assert.deepEqual(await call({ socketPath: socket, path: '/api/people' }), { status: 200, body: '[]' });
    assert.equal(JSON.parse((await call({ socketPath: socket, path: '/api/auth/session' })).body).local, true);
    assert.equal((await call({ socketPath: socket, path: '/' })).status, 200);
    // Passkey endpoints don't exist on the socket, and the socket never mints network sessions.
    assert.equal((await call({ socketPath: socket, path: '/api/auth/login/options', method: 'POST' })).status, 404);
    // The network listener is unchanged: no passkey session, no data.
    assert.equal((await call({ port: new URL(srv.url).port, path: '/api/people' })).status, 401);
  } finally { await srv.close(); }
});

test('brain restart requires the native main-process marker on the owner-only socket', async () => {
  let restarts = 0;
  const { srv, socket } = await boot(() => { restarts++; });
  const headers = { 'x-helios-control': 'restart' };
  try {
    assert.equal((await call({ socketPath: socket, path: '/api/restart', method: 'POST' })).status, 403);
    assert.equal((await call({ socketPath: socket, path: '/api/restart', headers })).status, 405);
    assert.equal((await call({ port: new URL(srv.url).port, path: '/api/restart', method: 'POST', headers })).status, 403);
    const browser = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
    await browser.register(new Authenticator());
    const network = await fetch(srv.url + '/api/restart', { method: 'POST', headers: { ...headers, cookie: browser.cookie, 'x-helios-session': browser.session, origin: srv.url } });
    assert.equal(network.status, 403, 'even a signed-in browser with a forged marker cannot restart');
    assert.equal(restarts, 0);
    assert.equal((await call({ socketPath: socket, path: '/api/restart', method: 'POST', headers })).status, 202);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(restarts, 1);
  } finally { await srv.close(); }
});

test('a socket left by a crashed brain is replaced', async () => {
  const { srv, socket, deps } = await boot();
  await srv.close();
  // A process that dies without closing leaves its socket file behind.
  const child = spawn(process.execPath, ['-e', `require('net').createServer().listen(${JSON.stringify(socket)}, () => console.log('up'))`]);
  await new Promise((ok) => child.stdout.once('data', ok));
  child.kill('SIGKILL');
  await new Promise((ok) => child.once('exit', ok));
  assert.ok((await stat(socket)).isSocket());
  const again = await startServer(deps);
  try { assert.equal((await call({ socketPath: socket, path: '/api/people' })).status, 200); }
  finally { await again.close(); }
});

test('a regular file at the socket path is never deleted', async () => {
  const { srv, socket, deps } = await boot();
  await srv.close();
  await writeFile(socket, 'important');
  await assert.rejects(startServer(deps), /refusing to replace non-socket/);
  assert.equal(await readFile(socket, 'utf8'), 'important');
});

test('a live brain on the socket is not replaced', async () => {
  const { srv, deps } = await boot();
  try { await assert.rejects(startServer({ ...deps, config: { ...deps.config, port: 0 } }), /already listening/); }
  finally { await srv.close(); }
});

test('a socket directory others can enter is refused', async () => {
  const { srv, socket, deps } = await boot();
  await srv.close();
  const dir = socket.slice(0, socket.lastIndexOf('/'));
  await chmod(dir, 0o755);
  try { await assert.rejects(startServer(deps), /must be owned by you with mode 0700/); }
  finally { await chmod(dir, 0o700); }
});
