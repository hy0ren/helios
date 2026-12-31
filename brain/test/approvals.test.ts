import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'approvals-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  const events: HeliosEvent[] = []; log.on(e => events.push(e));
  const running = new Set(['job-11111111-1111-1111-1111-111111111111']), marks: string[] = [], failed: [string, string][] = [];
  const jobs = { isRunning: (id: string) => running.has(id), mark: async (id: string, s: string) => { marks.push(`${id}:${s}`); }, fail: async (id: string, x: string) => { failed.push([id, x]); running.delete(id); } };
  const approvals = createApprovals({ log, agents, jobs });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'b.sock');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket } as never,
    vault, log, index, policy, agents, approvals, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host), key = new Authenticator();
  await mac.register(key);
  const decide = async (id: string, body: object, stepUp = true) => {
    const headers: Record<string, string> = {};
    if (stepUp) headers['x-helios-stepup'] = (await mac.stepUp(key)).body.stepUpToken;
    return mac.post(`/api/approvals/${id}`, body, headers);
  };
  const viaSocket = (path: string, body: object, headers: Record<string, string> = {}) => new Promise<number>((ok, bad) => {
    request({ socketPath: socket, path, method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, r => { r.resume(); ok(r.statusCode!); }).on('error', bad).end(JSON.stringify(body));
  });
  const ask = (o: Partial<Parameters<typeof approvals.request>[0]> = {}) => approvals.request({ agent: 'scout', action: 'send', detail: 'Email to Atlas Knit', why: 'Ask for a sample', jobId: 'job-11111111-1111-1111-1111-111111111111', ...o });
  const pendingId = async () => { for (let i = 0; i < 100 && !approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5)); return approvals.pending()[0].id; };
  return { srv, mac, decide, approvals, policy, agents, log, events, running, marks, failed, ask, pendingId, viaSocket, host };
}

test('only a passkey session with a fresh step-up can decide', async t => {
  const f = await setup(t);
  void f.ask();
  const id = await f.pendingId();
  const anon = new Client(f.srv.url, f.host);
  assert.equal((await anon.post(`/api/approvals/${id}`, { decision: 'approve' }, { authorization: 'Job abc' })).status, 401);
  assert.equal((await f.decide(id, { decision: 'approve' }, false)).status, 403);
  assert.equal(await f.viaSocket(`/api/approvals/${id}`, { decision: 'approve' }), 403, 'the desktop renderer cannot approve without the main-process marker');
  assert.equal(await f.viaSocket(`/api/approvals/${id}`, { decision: 'approve' }, { 'x-helios-approver': 'touchid' }), 403, 'the old Touch ID marker is gone');
  assert.equal(f.approvals.pending().length, 1);
  const list = await f.mac.get('/api/approvals?state=pending');
  assert.equal(list.status, 200); assert.equal(list.body[0].id, id); assert.equal(list.body[0].agent, 'scout');
  assert.equal(await f.viaSocket(`/api/approvals/${id}`, { decision: 'deny' }, { 'x-helios-approver': 'desktop' }), 200, 'main posts after its native dialog');
});

test('approve resolves the waiting call once, marks the job, and the action runs once', async t => {
  const f = await setup(t);
  const waiting = f.ask();
  const id = await f.pendingId();
  assert.ok(f.marks.includes('job-11111111-1111-1111-1111-111111111111:need'));
  assert.ok(f.events.some(e => e.type === 'notify' && e.tone === 'need' && e.by === 'Scout'));
  assert.equal((await f.decide(id, { decision: 'approve', note: 'Keep it short' })).status, 200);
  const result = await waiting;
  assert.ok(typeof result === 'object');
  assert.equal(result.note, 'Keep it short');
  let runs = 0;
  const run = () => f.policy.execute('scout', 'send', { approval: result.approval, detail: 'Email to Atlas Knit' }, async () => { runs++; });
  assert.equal((await run()).ok, true);
  assert.equal((await run()).ok, false);
  assert.equal(runs, 1);
  assert.ok(f.marks.includes('job-11111111-1111-1111-1111-111111111111:run'));
  assert.equal((await f.decide(id, { decision: 'approve' })).status, 404, 'decided approvals are gone');
});

test('deny resolves denied; remember saves allow, but never for install', async t => {
  const f = await setup(t);
  const denied = f.ask();
  assert.equal((await f.decide(await f.pendingId(), { decision: 'deny' })).status, 200);
  assert.equal(await denied, 'denied');
  const once = f.ask({ action: 'calendar.write', detail: 'Hold Wed 2 PM' });
  await f.decide(await f.pendingId(), { decision: 'approve', remember: true });
  await once;
  assert.equal(f.agents.get('scout')!.limits['calendar.write'], undefined, 'a prompt that offers no standing permission saves none, whatever the client sends');
  const draft = f.ask({ action: 'calendar.write', detail: 'Hold Thu 2 PM', rememberable: true });
  await f.decide(await f.pendingId(), { decision: 'approve', remember: true });
  await draft;
  assert.equal(f.agents.get('scout')!.limits['calendar.write'], 'allow');
  const install = f.ask({ action: 'install', detail: 'npm i sharp' });
  await f.decide(await f.pendingId(), { decision: 'approve', remember: true });
  await install;
  assert.equal(f.agents.get('scout')!.limits.install, undefined);
  assert.equal(f.policy.decision(f.agents.get('scout'), 'install'), 'ask');
});

test('a decision after the job ended returns 409 and runs nothing', async t => {
  const f = await setup(t);
  const waiting = f.ask();
  const id = await f.pendingId();
  f.running.clear();
  const r = await f.decide(id, { decision: 'approve' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'That job already ended');
  assert.equal(await waiting, 'denied');
});

test('answering one request keeps the job waiting on its other request', async t => {
  const f = await setup(t);
  const base = { agent: 'scout', action: 'read' as const, why: 'Question', jobId: [...f.running][0] };
  const first = await f.approvals.ask({ ...base, detail: 'A question' });
  const second = await f.approvals.ask({ ...base, detail: 'Another question' });
  assert.equal(await f.approvals.decide(first.id, { decision: 'deny' }), 'ok');
  assert.equal(await first.result, 'denied');
  assert.match(f.marks.at(-1) ?? '', /:need$/);
  assert.equal(await f.approvals.decide(second.id, { decision: 'deny' }), 'ok');
  assert.equal(await second.result, 'denied');
  assert.match(f.marks.at(-1) ?? '', /:run$/);
});

test('a job ending during an approval request leaves no pending question', async t => {
  const f = await setup(t);
  const [jobId] = f.running;
  let dropping: Promise<void> | undefined;
  f.log.on(event => {
    if (event.type !== 'approval' || event.outcome !== 'need') return;
    f.running.delete(jobId);
    dropping = f.approvals.dropJob(jobId);
  });
  const ask = await f.approvals.ask({ agent: 'scout', action: 'read', detail: 'A question', why: 'Question', jobId });
  await dropping;
  assert.equal(f.approvals.pending().length, 0);
  assert.equal(await ask.result, 'denied');
});

test('a failed decision append leaves the request pending for retry', async t => {
  const f = await setup(t);
  const waiting = f.ask();
  const id = await f.pendingId();
  const append = f.log.append.bind(f.log);
  f.log.append = event => event.type === 'approval' && event.outcome === 'fail'
    ? Promise.reject(new Error('test log failure')) : append(event);
  await assert.rejects(f.approvals.decide(id, { decision: 'deny' }), /test log failure/);
  assert.equal(f.approvals.pending()[0]?.id, id);
  f.log.append = append;
  assert.equal(await f.approvals.decide(id, { decision: 'deny' }), 'ok');
  assert.equal(await waiting, 'denied');
});

test('no answer in 12 hours fails the waiting job', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = await setup(t);
  const waiting = f.ask();
  // setTimeout is mocked here, so wait for the request's real file writes with setImmediate.
  for (const end = Date.now() + 10_000; Date.now() < end && !f.approvals.pending().length;) await new Promise(r => setImmediate(r));
  assert.equal(f.approvals.pending().length, 1);
  t.mock.timers.tick(12 * 3_600_000);
  assert.equal(await waiting, 'expired');
  assert.deepEqual(f.failed, [['job-11111111-1111-1111-1111-111111111111', 'No answer in 12 hours']]);
  assert.equal(f.approvals.pending().length, 0);
});
