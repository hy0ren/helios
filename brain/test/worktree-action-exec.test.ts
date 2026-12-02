import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { runWorktreeAction } from '../src/harness/worktree-action-exec.ts';

test('worktree actions isolate files, network, environment, and support abort', { skip: process.platform !== 'darwin' }, async () => {
 const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-action-test-')));
 const cwd = join(root, 'worktree'), secret = join(root, 'secret');
 await mkdir(cwd); await writeFile(secret, 'PRIVATE');
 const signal = new AbortController();
 const server = createServer((_req, res) => res.end('NETWORK_ACCESS'));
 await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
 const port = (server.address() as { port: number }).port;
 try {
  const run = (command: string, s = signal.signal) => runWorktreeAction({ cwd, project: cwd, command, protectedPaths: [], signal: s });
  const result = await run(`printf '%s' "$T3CODE_PROJECT_ROOT" > result\ncat ${JSON.stringify(secret)} 2>/dev/null || echo denied\n/usr/bin/curl -s --connect-timeout 1 http://127.0.0.1:${port} || echo network-denied\nprintf '%s' "\${CLAUDE_CODE_OAUTH_TOKEN-unset}"`);
  assert.equal(result.ok, true); assert.match(result.output, /denied/); assert.match(result.output, /network-denied/); assert.match(result.output, /unset/); assert.doesNotMatch(result.output, /PRIVATE|NETWORK_ACCESS/);
  assert.equal(await readFile(join(cwd, 'result'), 'utf8'), cwd);
  const controller = new AbortController();
  const pending = run('sleep 30', controller.signal); setTimeout(() => controller.abort(), 200);
  const aborted = await pending; assert.equal(aborted.ok, false); assert.match(aborted.output, /Aborted/);
 } finally { server.close(); await rm(root, { recursive: true, force: true }); }
});
