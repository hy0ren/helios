import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRestartActions } from './restart.mjs';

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
  const { restartBrain } = await import('./restart.mjs');
  await assert.rejects(restartBrain({ socket: '/nonexistent-fixture.sock', ownSocket: () => false }), /brain is offline/);
});
