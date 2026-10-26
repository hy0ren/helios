import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { loadConfig } from '../src/config.ts';

test('defaults', () => {
  const c = loadConfig({});
  const vault = `${homedir()}/Helios/Vault`;
  assert.deepEqual(c, {
    vault,
    root: `${vault}/Helios`,
    port: 4100,
    dataDir: `${homedir()}/Library/Application Support/Helios`,
    socket: `${homedir()}/Library/Application Support/Helios/brain.sock`,
    owner: '',
    hosts: ['127.0.0.1:4100', 'localhost:4100'],
  });
});

test('env overrides', () => {
  const c = loadConfig({ HELIOS_VAULT: '/v', HELIOS_PORT: '5000', HELIOS_OWNER: 'me@x', HELIOS_TS_HOST: 'studio.tailnet.ts.net' });
  assert.equal(c.vault, '/v');
  assert.equal(c.root, '/v/Helios');
  assert.equal(c.port, 5000);
  assert.equal(c.owner, 'me@x');
  assert.deepEqual(c.hosts, ['127.0.0.1:5000', 'localhost:5000', 'studio.tailnet.ts.net']);
});

test('invalid port throws', () => {
  assert.throws(() => loadConfig({ HELIOS_PORT: 'abc' }), /Invalid HELIOS_PORT/);
});
