import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brain, createRestartActions, restartBrain } from './restart.mjs';

test('native brain restart is single flight, refreshes the window and restores the menu', async () => {
  const calls = [];
  let release;
  const actions = createRestartActions({ app: { relaunch() { calls.push('relaunch'); }, quit() { calls.push('quit'); } }, dialog: { showErrorBox() { throw Error('unexpected failure'); } }, restartBrain: () => new Promise(ok => { calls.push('restart'); release = ok; }), reload: async () => { calls.push('reload'); } });
  const brain = { ...actions[0], enabled: true };
  const pending = brain.click(brain);
  assert.equal(brain.enabled, false);
  assert.equal(brain.label, 'Restarting brain…');
  await brain.click(brain);
  actions[1].click();
  release(); await pending;
  assert.deepEqual(calls, ['restart', 'reload']);
  assert.equal(brain.label, 'Restart brain'); assert.equal(brain.enabled, true);
  actions[1].click(); actions[1].click();
  assert.deepEqual(calls.slice(-2), ['relaunch', 'quit']);
});

test('restart failures are shown natively and leave retry available', async () => {
  const errors = [];
  const actions = createRestartActions({ app: {}, dialog: { showErrorBox: (...args) => errors.push(args) }, restartBrain: async () => { throw Error('Brain is offline. Start it with npm start.'); }, reload: async () => { throw Error('must not reload'); } });
  const item = { ...actions[0] };
  await item.click(item);
  assert.equal(item.enabled, true);
  assert.deepEqual(errors, [['Could not restart the brain', 'Brain is offline. Start it with npm start.']]);
});

test('offline or untrusted socket never receives a restart request', async () => {
  await assert.rejects(restartBrain({ socket: '/nonexistent-fixture.sock', ownSocket: () => false }), /brain is offline/);
});

test('socket requests keep their headers, timeout, reply cap and restart errors', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hr-')), socket = join(dir, 'b.sock');
  const seen = [];
  let answer;
  const server = createServer((req, res) => { seen.push(req); answer(req, res); });
  await new Promise(ok => server.listen(socket, ok));
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); });
  const restart = () => restartBrain({ socket, ownSocket: () => true });

  answer = (req, res) => res.end(JSON.stringify({ ok: true }));
  assert.deepEqual(await brain(socket, 'POST', '/x', { a: 1 }, { 'x-helios-approver': 'desktop' }), { status: 200, json: { ok: true }, valid: true });
  assert.equal(seen[0].headers['x-helios-approver'], 'desktop'); assert.equal(seen[0].headers['content-type'], 'application/json');
  answer = () => {};
  await assert.rejects(brain(socket, 'GET', '/x', undefined, {}, 50), /^Error: timeout$/);
  await assert.rejects(restart(), /The brain is not responding/);
  answer = (req, res) => { res.write('"' + 'x'.repeat(70_000)); };
  await assert.rejects(restart(), /Unexpected brain response/);
  answer = (req, res) => res.end('not json');
  await assert.rejects(restart(), /Unexpected brain response/);
  answer = (req, res) => { res.statusCode = 404; res.end('{}'); };
  await assert.rejects(restart(), /one-time manual restart/);
  answer = (req, res) => { if (req.method === 'POST') res.statusCode = 403; res.end('{"brainStartedAt":"1"}'); };
  await assert.rejects(restart(), /could not accept the restart/);
  assert.equal(seen.at(-1).url, '/api/restart'); assert.equal(seen.at(-1).headers['x-helios-control'], 'restart');
});
