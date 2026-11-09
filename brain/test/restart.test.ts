import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRestart } from '../src/restart.ts';

test('manual brain restart closes resources before spawning with the same runtime and configuration, once', async () => {
  const calls: unknown[] = [];
  const runtime = { execPath: '/node24', execArgv: ['--experimental-strip-types'], argv: ['/node24', '/repo/brain/src/main.ts'], env: { HELIOS_PORT: '4321' }, cwd: () => '/repo', exit: (code: number) => { calls.push(['exit', code]); } };
  const restart = createRestart(async () => { calls.push('stop'); }, runtime, (file, args, options) => {
    calls.push([file, args, options]);
    const child = Object.assign(new EventEmitter(), { unref() { calls.push('unref'); } });
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  await Promise.all([restart(), restart()]);
  assert.deepEqual(calls, ['stop', ['/node24', ['--experimental-strip-types', '/repo/brain/src/main.ts'], { cwd: '/repo', env: runtime.env, detached: true, stdio: 'ignore' }], 'unref', ['exit', 0]]);
});

test('launchd-managed brain exits after cleanup and lets KeepAlive relaunch it', async () => {
  const calls: unknown[] = [];
  const runtime = { ...process, env: { XPC_SERVICE_NAME: 'com.helios.brain' }, exit: (code: number) => { calls.push(code); } };
  await createRestart(async () => { calls.push('stop'); }, runtime, () => { throw Error('must not spawn a duplicate service'); })();
  assert.deepEqual(calls, ['stop', 0]);
});

test('cleanup failure never spawns a second brain', async () => {
  let spawned = false;
  const restart = createRestart(async () => { throw Error('cleanup failed'); }, process, () => { spawned = true; throw Error(); });
  await assert.rejects(restart(), /cleanup failed/);
  assert.equal(spawned, false);
});
