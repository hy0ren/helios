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

test('sentiment and heat map routes require a session on TCP, allow GET only and respect disabled connectors', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-mood-')), vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout(); const log = new EventLog(vault), index = new Index(join(dir, 'index.db')), appDir = join(dir, 'dist');
  await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'brain.sock'), result = { source: 'test', status: 'ok', data: { score: 50 } };
  const deps = { config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket }, vault, log, index, policy: createPolicy(log), appDir, marketMood: { sentiment: async () => result, heatmap: async () => result } };
  const srv = await startServer(deps);
  const local = (path: string, method = 'GET') => new Promise<{ status: number; body: string }>((ok, bad) => {
    request({ socketPath: socket, path, method, headers: { host: 'localhost' } }, r => { let body = ''; r.on('data', c => body += c); r.on('end', () => ok({ status: r.statusCode!, body })); }).on('error', bad).end();
  });
  try {
    for (const route of ['sentiment', 'heatmap']) {
      const path = '/api/markets/' + route;
      assert.equal((await fetch(srv.url + path)).status, 401);
      const v = await local(path); assert.equal(v.status, 200); assert.deepEqual(JSON.parse(v.body), result);
      assert.equal((await local(path, 'POST')).status, 405);
      const saved = deps.marketMood; deps.marketMood = undefined as any;
      assert.equal((await local(path)).status, 503); deps.marketMood = saved;
    }
  } finally { await srv.close(); await rm(dir, { recursive: true, force: true }); }
});
