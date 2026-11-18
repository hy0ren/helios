import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';

test('weather routes: GET reads with optional coordinates, POST saves the home city, POST to list saves the board', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-weather-routes-')), vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout(); const log = new EventLog(vault), index = new Index(join(dir, 'index.db')), appDir = join(dir, 'dist');
  await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'brain.sock'), seen: unknown[] = [];
  const weather = {
    view: async (at?: unknown) => { seen.push(at); if (at && (at as { lat: unknown }).lat === 'x') throw new Error('Bad location'); return { city: 'Chicago' }; },
    cities: async () => ({ cities: [] }),
    setup: async (input: { city?: unknown }) => { seen.push(input); return { city: input.city }; },
    setCities: async (input: { cities?: unknown }) => ({ list: input.cities }),
  };
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket }, vault, log, index, policy: createPolicy(log), appDir, weather } as never);
  const local = (path: string, method = 'GET', body?: string) => new Promise<{ status: number; body: string }>((ok, bad) => {
    const r = request({ socketPath: socket, path, method, headers: { host: 'localhost', 'content-type': 'application/json' } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => ok({ status: res.statusCode!, body: b })); }).on('error', bad);
    if (body) r.write(body); r.end();
  });
  try {
    assert.equal((await fetch(srv.url + '/api/weather')).status, 401);
    assert.equal((await local('/api/weather')).status, 200);
    assert.equal((await local('/api/weather?lat=41.88&lon=-87.63')).status, 200);
    assert.deepEqual(seen.at(-1), { lat: '41.88', lon: '-87.63' });
    assert.equal((await local('/api/weather?lat=x&lon=1')).status, 400);
    const saved = await local('/api/weather/setup', 'POST', '{"city":"Boston"}');
    assert.equal(saved.status, 200, saved.body);
    assert.deepEqual(JSON.parse(saved.body), { city: 'Boston' });
    assert.equal((await local('/api/weather/setup')).status, 405);
    assert.equal((await local('/api/weather', 'POST', '{}')).status, 405);
    const list = await local('/api/weather/list', 'POST', '{"cities":["Berlin,DE"]}');
    assert.equal(list.status, 200, list.body); assert.deepEqual(JSON.parse(list.body), { list: ['Berlin,DE'] });
    assert.equal((await local('/api/weather/list')).status, 405);
  } finally { await srv.close(); await rm(dir, { recursive: true, force: true }); }
});
