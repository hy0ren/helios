import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { createWindowTokens } from '../src/agent-api.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup(t: TestContext) {
  const work = await mkdtemp(join(tmpdir(), 'map-api-'));
  const vault = new Vault(join(work, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(':memory:'), windows = createWindowTokens(), appDir = join(work, 'dist');
  await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const save = async (path: string, body: string) => index.upsertNote(await vault.write(path, { id: path, title: path, type: 'note', sensitivity: 'local', source: { kind: 'user', ref: 'test' } }, body));
  await save('Pillars/Financial/a.md', 'SECRET_BODY [[b]]'); await save('Pillars/Financial/b.md', 'SECRET_BODY');
  const agents = createAgents({ vault, log }); await agents.seed(); await agents.load();
  const approvals = createApprovals({ log, agents, jobs: { isRunning: () => true, mark: async () => {}, fail: async () => {} } });
  const runner = { byToken: (token: string) => token === 'job' ? { jobId: 'job-1', agent: agents.get('ledger'), target: 'local-coder' } : undefined };
  const server = await startServer({ config: { vault: work, root: vault.root, port: 0, dataDir: work, owner: '', hosts: [] }, vault, log, index, policy: createPolicy(log), appDir, agents, approvals, windows, runner: runner as never });
  t.after(async () => { await server.close(); await rm(work, { recursive: true, force: true }); });
  const host = `localhost:${new URL(server.url).port}`;
  return { server, host, index, save, windows, client: new Client(server.url, host) };
}

test('the map needs a session and gives titles only', async t => {
  const { client } = await setup(t);
  assert.equal((await client.get('/api/map')).status, 401);
  await client.register(new Authenticator());
  assert.equal((await client.get('/api/map', { 'x-helios-session': '' })).status, 401);
  const r = await client.get('/api/map');
  assert.equal(r.status, 200); assert.doesNotMatch(JSON.stringify(r.body), /SECRET_BODY/);
  assert.deepEqual(r.body.links, [[0, 1, 'linked']]);
  assert.equal((await client.req('POST', '/api/map', {})).status, 405);
});

test('no agent can open the map', async t => {
  const { server, host, windows } = await setup(t), agent = new Client(server.url, host);
  const { token } = windows.issue({ signal: new AbortController().signal, runTool: async () => ({ ok: true, output: '' }) } as never);
  for (const key of ['job', token]) assert.equal((await agent.get('/api/map', { authorization: `Job ${key}` })).status, 401);
  assert.equal((await agent.req('POST', '/api/agent/map', {}, { authorization: 'Job job' })).status, 404);
  assert.equal((await agent.req('POST', '/api/agent/map', {}, { authorization: `Job ${token}` })).status, 403);
});

test('a large map is compressed, never cached, and a failure names no note', async t => {
  const { server, host, client, index, save } = await setup(t);
  await client.register(new Authenticator());
  for (let i = 0; i < 200; i++) await save(`Pillars/Wellness/Private title ${i}.md`, '');
  const raw = await new Promise<{ headers: Record<string, unknown>; body: Buffer }>((ok, bad) => request(`${server.url}/api/map`, { headers: { host, cookie: client.cookie, 'x-helios-session': client.session, 'accept-encoding': 'gzip' } }, res => {
    const parts: Buffer[] = []; res.on('data', d => parts.push(d)); res.on('end', () => ok({ headers: res.headers, body: Buffer.concat(parts) }));
  }).on('error', bad).end());
  assert.equal(raw.headers['content-encoding'], 'gzip'); assert.equal(raw.headers['cache-control'], 'private, no-store');
  assert.equal(JSON.parse(gunzipSync(raw.body).toString()).nodes.length, 202);
  t.mock.method(index, 'mapRows', () => { throw new Error('Private title 7'); });
  const errors = t.mock.method(console, 'error', () => {});
  const failed = await client.get('/api/map');
  assert.equal(failed.status, 500); assert.deepEqual(failed.body, { error: 'Internal error' });
  assert.doesNotMatch(JSON.stringify(errors.mock.calls.map(c => c.arguments)), /Private title/);
});
