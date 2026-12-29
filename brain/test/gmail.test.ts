import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { ConnectorCache } from '../src/connector-cache.ts';
import { createGmail } from '../src/connectors/gmail.ts';
import { createConnectorRegistry, NeedsSignIn } from '../src/connectors/base.ts';
import { startServer } from '../src/server.ts';
import { createApprovals } from '../src/approvals.ts';
import { createAgentApi } from '../src/agent-api.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-gmail-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'index.db')), cache = new ConnectorCache(join(dir, 'index.db')), log = new EventLog(vault);
  const policy = createPolicy(log); let modelCalls = 0, sends = 0, account = 'owner@example.test', generation = 1, failSend = false, needsSignIn = false, badHeader = false, modelAvailable = true, replyTo = '', subject = 'Test subject', charset = '';
  let output = JSON.stringify({ sum: 'A task summary', due: null, urgent: true, needsReply: true, draft: 'Reply body' });
  const calls: string[] = [], sent: any[] = []; let unauthorized = 0, invalidations = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input)); calls.push(u.pathname + u.search);
    assert.equal(u.origin, 'https://gmail.googleapis.com'); assert.equal(init?.redirect, 'error');
    if (unauthorized > 0) { unauthorized--; return Response.json({}, { status: 401 }); }
    if (u.pathname.endsWith('/profile')) return Response.json({ emailAddress: account });
    if (u.pathname.endsWith('/messages/send')) { sends++; sent.push(JSON.parse(String(init?.body))); if (failSend) throw new Error('RAW BODY'); return Response.json({ id: 'sent-id' }); }
    if (u.pathname.endsWith('/threads')) return Response.json({ threads: [{ id: 'a' }, { id: 'b' }] });
    const id = u.pathname.split('/').at(-1)!;
    return Response.json({ id, historyId: String(generation), messages: [{ id: id + generation, internalDate: '1793145600000', payload: {
      mimeType: 'multipart/alternative', headers: [{ name: 'From', value: 'Sender <sender@example.test>' }, { name: 'Subject', value: badHeader ? 'Test\r\nBcc: victim@example.test' : subject }, ...(replyTo ? [{ name: 'Reply-To', value: replyTo }] : []), { name: 'Message-ID', value: `<${id}@example.test>` }], parts: [{ mimeType: 'text/plain', ...(charset ? { headers: [{ name: 'Content-Type', value: `text/plain; charset=${charset}` }] } : {}), body: { data: Buffer.from('PRIVATE RAW BODY').toString('base64url') } }],
    } }] });
  };
  const google = { googleToken: async () => { if (needsSignIn) throw new NeedsSignIn(); return 'fake-token'; }, invalidate: () => { invalidations++; } };
  const gmail = createGmail({ vault, index, cache, policy, google, fetch: fetcher, models: { url: () => modelAvailable ? 'http://127.0.0.1:9999' : null }, local: async function* (_url, messages) {
    modelCalls++; assert.ok(messages[1].content.includes('PRIVATE RAW BODY')); yield { kind: 'text', text: output }; yield { kind: 'done' };
  } });
  t.after(async () => { cache.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, vault, index, cache, log, policy, google, gmail, calls, sent, modelCalls: () => modelCalls, sends: () => sends, invalidations: () => invalidations,
    modelUnavailable: () => { modelAvailable = false; }, needSignIn: () => { needsSignIn = true; }, badHeader: () => { badHeader = true; }, setOutput: (v: string) => { output = v; }, setAccount: (v: string) => { account = v; }, change: () => { generation++; }, setReplyTo: (v: string) => { replyTo = v; }, setSubject: (v: string) => { subject = v; }, setCharset: (v: string) => { charset = v; }, fail: () => { failSend = true; }, unauthorized: (n: number) => { unauthorized = n; } };
}

async function agentMail(t: any, limits: Record<string, string> = {}, connected = true) {
  const f = await fixture(t); let patches = 0;
  const agent: any = { id: 'scout', n: 'Scout', tool: 'claude', builtin: true, limits, realm: { folders: [], workspace: '/tmp/scout', tools: ['draft_email', 'send_email'] } };
  f.policy.setAgentLookup(id => id === 'scout' ? agent : undefined);
  const approvals = createApprovals({ log: f.log, agents: { get: () => agent, patch: async () => { patches++; return 'ok'; } } as never });
  const api = createAgentApi({ vault: f.vault, log: f.log, policy: f.policy, approvals, ...(connected ? { sendDraft: f.gmail.sendDraft } : {}) });
  const c = { jobId: 'job-1', agent, target: 'claude' as const };
  const draft = async (to = 'friend@example.test', subject = 'Hello', body = 'Line one') => (await api.handle('draft_email', { to, subject, body }, c))!.draftId as string;
  const prompt = async () => { for (let i = 0; i < 1000; i++) { const p = approvals.pending()[0]; if (p) return p; await new Promise(r => setTimeout(r, 2)); } throw new Error('Daniel was never asked'); };
  const send = (draftId: string) => api.handle('send_email', { draftId }, c);
  return { ...f, approvals, draft, prompt, send, patches: () => patches };
}

test('an approved agent email goes out as a new message, once, and Daniel saw what it says', async t => {
  const f = await agentMail(t), id = await f.draft('Friend <Friend@example.test>', 'Héllo', 'Line one');
  const sending = f.send(id), p = await f.prompt();
  assert.match(p.why, /friend@example\.test/); assert.match(p.why, /Héllo/); assert.match(p.why, /Line one/);
  await f.approvals.decide(p.id, { decision: 'approve' });
  assert.equal((await sending)!.status, 'ok'); assert.equal(f.sends(), 1); assert.equal(f.sent[0].threadId, undefined);
  const raw = Buffer.from(f.sent[0].raw, 'base64url').toString();
  assert.match(raw, /^To: friend@example\.test\r\n/); assert.doesNotMatch(raw, /In-Reply-To|References/);
  assert.equal(Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString(), 'Line one');
  assert.equal((await f.vault.read(`Mail/Drafts/${id}.md`)).fm.status, 'sent');
  assert.equal((await f.send(id))!.status, 'error'); assert.equal(f.approvals.pending().length, 0); assert.equal(f.sends(), 1);
});

test('a denied agent email is not sent', async t => {
  const f = await agentMail(t), sending = f.send(await f.draft()), p = await f.prompt();
  await f.approvals.decide(p.id, { decision: 'deny' });
  assert.equal((await sending)!.status, 'denied'); assert.equal(f.sends(), 0);
});

test('an agent email with a header in its address or subject never reaches a prompt', async t => {
  const f = await agentMail(t);
  for (const [to, subject] of [['a@example.test\r\nBcc: victim@example.test', 'Hi'], ['a@example.test', 'Hi\r\nBcc: victim@example.test'], ['one@example.test, two@example.test', 'Hi']]) {
    assert.equal((await f.send(await f.draft(to, subject)))!.status, 'error', to + subject);
  }
  assert.equal(f.approvals.pending().length, 0); assert.equal(f.sends(), 0);
});

test('a draft edited while Daniel decides is not sent', async t => {
  const f = await agentMail(t), id = await f.draft(), path = `Mail/Drafts/${id}.md`, sending = f.send(id), p = await f.prompt();
  const n = await f.vault.read(path); await f.vault.write(path, n.fm, 'Something else');
  await f.approvals.decide(p.id, { decision: 'approve' });
  assert.equal((await sending)!.status, 'error'); assert.equal(f.sends(), 0);
});

test('a saved allow never lets an agent email skip the prompt, and allow from now on is not saved', async t => {
  const f = await agentMail(t, { send: 'allow' }), sending = f.send(await f.draft()), p = await f.prompt();
  assert.equal(f.sends(), 0);
  await f.approvals.decide(p.id, { decision: 'approve', remember: true });
  assert.equal((await sending)!.status, 'ok'); assert.equal(f.patches(), 0);
});

test('a send that fails midway is marked uncertain and never retried', async t => {
  const f = await agentMail(t), id = await f.draft(); f.fail();
  const sending = f.send(id); await f.approvals.decide((await f.prompt()).id, { decision: 'approve' });
  assert.equal((await sending)!.status, 'error');
  assert.equal((await f.vault.read(`Mail/Drafts/${id}.md`)).fm.status, 'uncertain');
  assert.equal((await f.send(id))!.status, 'error'); assert.equal(f.sends(), 1);
});

test('without Gmail connected an agent email stops before asking Daniel', async t => {
  const f = await agentMail(t, {}, false);
  assert.equal((await f.send(await f.draft()))!.status, 'error'); assert.equal(f.approvals.pending().length, 0);
});

test('two threads summarize locally, raw cache stays out of records, durable unchanged versions survive cache deletion', async t => {
  const f = await fixture(t); await f.gmail.sync();
  const records = f.index.list('mail') as any[]; assert.equal(records.length, 2); assert.equal(records[0].sum, 'A task summary'); assert.equal(records[0].draft, 'Reply body');
  assert.ok(!JSON.stringify(records).includes('PRIVATE RAW BODY')); assert.equal(f.cache.getMailRaw(records[0].id)?.messages[0].text, 'PRIVATE RAW BODY');
  f.cache.clearMailRaw(); await f.index.rebuild(f.vault, f.log); await f.gmail.sync(); assert.equal(f.modelCalls(), 2); assert.equal(f.index.list('mail').length, 2);
  await f.vault.write('Mail/other.md', { id: 'other', type: 'other', sensitivity: 'local', source: { kind: 'user', ref: 'other' } }, '');
  await f.index.rebuild(f.vault, f.log); assert.equal(f.index.list('mail').length, 2);
  f.change(); await f.gmail.sync(); assert.notEqual((f.index.list('mail') as any[]).find(x => x.id === records[0].id).version, records[0].version); assert.equal(f.modelCalls(), 4); assert.equal((f.index.list('mail') as any[])[0].draft, 'Reply body');
  f.setAccount('second@example.test'); await f.gmail.sync(); assert.equal(f.index.list('mail').length, 4);
  const rebuilt = new Index(join(f.dir, 'new-empty.db')); await rebuilt.rebuild(f.vault, f.log); assert.deepEqual(rebuilt.list('mail'), f.index.list('mail')); 
});

test('invalid local JSON and unavailable model never mark a thread summarized; 401 reads retry only once', async t => {
  const f = await fixture(t); f.setOutput('{"sum":"invented","urgent":"yes"}'); await assert.rejects(f.gmail.sync(), /Mail unavailable/); assert.equal(f.index.list('mail').length, 0);
  f.setOutput(JSON.stringify({ sum: 'Summary', due: null, urgent: false, needsReply: false })); f.unauthorized(1); await f.gmail.sync(); assert.equal(f.invalidations(), 1);
  f.unauthorized(2); await assert.rejects(f.gmail.sync()); assert.equal(f.invalidations(), 2);
});

test('fresh passkey required, stored version scoped, parallel send one provider call, replay/body/socket rejected', async t => {
  const f = await fixture(t); await f.gmail.sync(); const record = (f.index.list('mail') as any[])[0];
  const appDir = join(f.dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), 'Helios');
  const socket = join(f.dir, 'brain.sock');
  const srv = await startServer({ config: { vault: f.dir, root: f.vault.root, port: 0, dataDir: f.dir, owner: '', hosts: [], socket }, vault: f.vault, index: f.index, log: f.log, policy: f.policy, appDir, gmail: f.gmail }); t.after(() => srv.close());
  const client = new Client(srv.url, `localhost:${new URL(srv.url).port}`), a = new Authenticator(); await client.register(a);
  const path = `/api/mail/${record.id}/send`;
  assert.equal((await client.post(path, { version: record.version, approval: { by: 'passkey' } })).status, 403);
  const socketStatus = await new Promise<number>((resolve, reject) => { request({ socketPath: socket, path, method: 'POST' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); }).on('error', reject).end('{}'); }); assert.equal(socketStatus, 403);
  const stale = (await client.stepUp(a)).body.stepUpToken; assert.equal((await client.post(path, { version: 'wrong' }, { 'x-helios-stepup': stale })).status, 409); assert.equal(f.sends(), 0);
  const step = (await client.stepUp(a)).body.stepUpToken;
  const responses = await Promise.all([client.post(path, { version: record.version }, { 'x-helios-stepup': step }), client.post(path, { version: record.version }, { 'x-helios-stepup': step })]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 403]); assert.equal(f.sends(), 1);
  assert.equal((await client.post(path, { version: record.version }, { 'x-helios-stepup': step })).status, 403);
  const newStep = (await client.stepUp(a)).body.stepUpToken; assert.equal((await client.post(path, { version: record.version }, { 'x-helios-stepup': newStep })).status, 409);
  const raw = Buffer.from(f.sent[0].raw, 'base64url').toString(); assert.ok(raw.includes('In-Reply-To:')); assert.ok(raw.includes('To: sender@example.test')); assert.equal(f.sent[0].threadId, 'a');
  const events = await f.log.all(); assert.ok(events.some(e => e.type === 'action' && e.outcome === 'done')); assert.ok(!JSON.stringify(events).includes('Reply body')); assert.ok(!JSON.stringify(events).includes('sender@example.test')); assert.ok(!JSON.stringify(events).includes('PRIVATE RAW BODY'));
});

test('uncertain send and pre-provider durable attempt prevent automatic or explicit retry', async t => {
  const f = await fixture(t); await f.gmail.sync(); const r = (f.index.list('mail') as any[])[0]; f.fail();
  const approve = async (detail: string) => ({ id: crypto.randomUUID(), agent: 'triage', action: 'send' as const, detail, at: new Date().toISOString(), by: 'passkey' as const });
  await assert.rejects(f.gmail.send(r.id, r.version, approve), /Mail send uncertain/); assert.equal(f.sends(), 1);
  await assert.rejects(f.gmail.send(r.id, r.version, approve)); assert.equal(f.sends(), 1); await f.gmail.sync(); assert.equal((f.index.list('mail') as any[]).find(x => x.id === r.id).status, 'uncertain');
});

test('missing grant becomes one registry sign-in need across retries', async t => {
  const f = await fixture(t); const registry = await createConnectorRegistry({ vault: f.vault, index: f.index, log: f.log, secrets: { get: async () => null, set: async () => {}, del: async () => {} }, scheduler: { add() {}, remove() {}, nextRun: () => null } });
  f.needSignIn(); await registry.register(f.gmail.definition); await assert.rejects(registry.sync('gmail')); await assert.rejects(registry.sync('gmail')); assert.equal(registry.records()[0].need, 'Sign in again'); assert.equal((await f.log.all()).filter(e => e.type === 'notify').length, 1); await registry.close();
});


test('account switch rejects stored reply; malformed MIME headers and malformed persisted payload cannot send', async t => {
  const f = await fixture(t); await f.gmail.sync(); const r = (f.index.list('mail') as any[])[0];
  let approvals = 0; const approve = async () => { approvals++; throw new Error('must not approve'); };
  f.setAccount('other@example.test'); await assert.rejects(f.gmail.send(r.id, r.version, approve), /Google account changed/); assert.equal(approvals, 0); assert.equal(f.sends(), 0);
  f.setAccount('owner@example.test'); const n = await f.vault.read(`Mail/${r.id}.md`);
  await f.vault.write(n.path, { ...n.fm, payload: { ...(n.fm.payload as any), to: 'attacker@example.test\r\nBcc: victim@example.test' } }, n.body);
  await assert.rejects(f.gmail.send(r.id, r.version, approve)); assert.equal(approvals, 0); assert.equal(f.sends(), 0);
  f.badHeader(); await assert.rejects(f.gmail.sync());
});

test('failed approval append and failed durable attempt both stop before provider mutation', async t => {
  const f = await fixture(t); await f.gmail.sync(); const r = (f.index.list('mail') as any[])[0];
  const approve = async (detail: string) => ({ id: crypto.randomUUID(), agent: 'triage', action: 'send' as const, detail, at: new Date().toISOString(), by: 'passkey' as const });
  const original = f.log.append.bind(f.log); f.log.append = async () => { throw new Error('append failed'); };
  await assert.rejects(f.gmail.send(r.id, r.version, approve)); assert.equal(f.sends(), 0); f.log.append = original;
  f.vault.hooks.beforeRename = async () => { throw new Error('disk failed'); };
  await assert.rejects(f.gmail.send(r.id, r.version, approve)); assert.equal(f.sends(), 0);
});


test('local model unavailable leaves source eligible without fabricating a summary', async t => {
  const f = await fixture(t); f.modelUnavailable(); await assert.rejects(f.gmail.sync(), /Mail unavailable/); assert.equal(f.modelCalls(), 0); assert.equal(f.index.list('mail').length, 0);
});

test('independent approvals serialize one attempt and source edits during authorization fail before send', async t => {
  const f = await fixture(t); await f.gmail.sync(); const [a, b] = f.index.list('mail') as any[];
  const approve = async (detail: string) => ({ id: crypto.randomUUID(), agent: 'triage', action: 'send' as const, detail, at: new Date().toISOString(), by: 'passkey' as const });
  const results = await Promise.allSettled([f.gmail.send(a.id, a.version, approve), f.gmail.send(a.id, a.version, approve)]);
  assert.equal(results.filter(x => x.status === 'fulfilled').length, 1); assert.equal(f.sends(), 1);
  await assert.rejects(f.gmail.send(b.id, b.version, async detail => {
    const n = await f.vault.read(`Mail/${b.id}.md`); await f.vault.write(n.path, { ...n.fm, sourceVersion: 'changed-during-authorization' }, n.body); return approve(detail);
  }), /Draft changed/); assert.equal(f.sends(), 1);
});

test('send preview shows the exact stored recipient and subject; sent id survives a source refresh', async t => {
  const f = await fixture(t); f.setReplyTo('Desk <desk@example.test>'); await f.gmail.sync();
  const r = (f.index.list('mail') as any[]).find(x => x.id); assert.equal(r.from, 'Sender <sender@example.test>');
  assert.deepEqual(r.send, { account: 'owner@example.test', to: 'desk@example.test', subject: 'Test subject', body: 'Reply body' });
  f.setSubject('Changed subject'); f.change(); await f.gmail.sync();
  const kept = (f.index.list('mail') as any[]).find(x => x.id === r.id); assert.equal(kept.subj, 'Changed subject'); assert.equal(kept.send.subject, 'Test subject');
  const approve = async (detail: string) => ({ id: crypto.randomUUID(), agent: 'triage', action: 'send' as const, detail, at: new Date().toISOString(), by: 'passkey' as const });
  await f.gmail.send(kept.id, kept.version, approve);
  assert.ok(Buffer.from(f.sent[0].raw, 'base64url').toString().includes('To: desk@example.test'));
  f.change(); await f.gmail.sync(); const note = await f.vault.read(`Mail/${r.id}.md`); assert.equal(note.fm.sentId, 'sent-id'); assert.equal(note.fm.status, 'sent');
});

test('mail in a charset Helios doesn’t know fails visibly instead of being garbled', async t => {
  const f = await fixture(t); f.setCharset('x-made-up'); await assert.rejects(f.gmail.sync(), /Mail unavailable/); assert.equal(f.index.list('mail').length, 0);
});

test('one unreadable thread never keeps the others from being summarized', async t => {
  const f = await fixture(t), read = f.vault.read.bind(f.vault); let first = '';
  f.vault.read = async (p: string) => { if (p.startsWith('Mail/mail-')) { first ||= p; if (p === first) throw new Error('unreadable'); } return read(p); };
  await assert.rejects(f.gmail.sync(), /Mail unavailable/, 'the connector still shows the problem');
  assert.equal(f.index.list('mail').length, 1);
});

test('several reply-to addresses: the reply goes to the sender if listed, otherwise the first', async t => {
  for (const [replyTo, to] of [['"Team, Ops" <ops@example.test>, Sender <sender@example.test>', 'sender@example.test'], ['"Team, Ops" <ops@example.test>, list@example.test', 'ops@example.test']]) {
    const f = await fixture(t); f.setReplyTo(replyTo); await f.gmail.sync();
    assert.deepEqual((f.index.list('mail') as any[]).map(m => m.send.to), [to, to]);
  }
});
