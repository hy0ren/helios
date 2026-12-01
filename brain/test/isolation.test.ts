import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tests run the brain with connectors off. On a Mac with the agent users set up, that brain must still leave them alone:
// no sudo (it would stop real agents and write to /Users/Shared/Helios), and no real agent CLI for a job.
test('a brain with connectors off never touches the agent users', async t => {
  const work = await mkdtemp(join(tmpdir(), 'iso-')), home = join(work, 'home'), bin = join(work, 'bin'), calls = join(work, 'sudo.log');
  await mkdir(home); await mkdir(bin);
  // `id` says the users exist; `sudo` only records what it was asked, so a failing run never reaches the real one.
  for (const [name, body] of [['id', 'exit 0'], ['sudo', `echo "$@" >> "${calls}"; exit 1`]]) {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`); await chmod(join(bin, name), 0o755);
  }
  const port = await new Promise<number>(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  const socket = join(work, 's.sock');
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, HELIOS_VAULT: join(work, 'vault'), HELIOS_SOCKET: socket,
    HELIOS_CONNECTORS_DISABLED: '1', HELIOS_KNOWLEDGE_DIR: join(work, 'k'), HELIOS_PORT: String(port) };
  delete env.HELIOS_JOBS_DIR; delete env.HELIOS_TEST_AGENT_CLI;
  const brain = spawn(process.execPath, [fileURLToPath(new URL('../src/main.ts', import.meta.url))], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (brain.exitCode === null) await new Promise(ok => { brain.once('exit', ok); brain.kill('SIGTERM'); });
    await rm(work, { recursive: true, force: true });
  });
  let err = ''; brain.stderr.on('data', d => { err += d; });
  await new Promise<void>((ok, bad) => { brain.stdout.on('data', d => { if (/listening/.test(String(d))) ok(); }); brain.once('exit', c => bad(Error(`brain exited ${c}\n${err}`))); });
  const sudo = () => readFile(calls, 'utf8').catch(() => '');
  assert.equal(await sudo(), '', 'startup ran sudo');

  const job = await new Promise<any>((ok, bad) => {
    const req = request({ socketPath: socket, path: '/api/jobs', method: 'POST', headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' } }, res => {
      let text = ''; res.on('data', d => { text += d; }); res.on('end', () => res.statusCode === 201 ? ok(JSON.parse(text)) : bad(Error(`${res.statusCode} ${text}`)));
    });
    req.on('error', bad); req.end(JSON.stringify({ agent: 'scout', task: 'x' }));
  });
  assert.equal(job.st, 'fail');
  assert.equal(await sudo(), '', 'a job ran sudo');
  assert.deepEqual(await readdir(join(home, 'Library/Application Support/Helios/jobs')), [], 'job files stay in the brain\'s own data and are cleaned up on exit');
});
