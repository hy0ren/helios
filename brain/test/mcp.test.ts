import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { createWindowTokens } from '../src/agent-api.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { createMemory } from '../src/memory.ts';
import { createNoteSearch } from '../src/note-search.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const ENTRY = fileURLToPath(new URL('../bin/helios-mcp.ts', import.meta.url));

async function setup(t: any, more: string[] = []) {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('Pillars/Financial/Accounts/x.md', { id: 'acct-x', type: 'account', sensitivity: 'local', source: { kind: 'vault', ref: 'x' } } as never, 'Checking: $1,204.\n');
  await vault.write('Projects/VYCE.md', { id: 'p-vyce', type: 'project', sensitivity: 'cloud', source: { kind: 'vault', ref: 'p' } } as never, 'Brand notes.\n');
  for (const path of more) await vault.write(path, { id: path, type: 'note', sensitivity: path.includes('private') ? 'local' : 'cloud', source: { kind: 'vault', ref: path } } as never, 'Zebra plans.\n');
  const log = new EventLog(vault), agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  const events: HeliosEvent[] = []; log.on(e => events.push(e));
  const approvals = createApprovals({ log, agents, jobs: { isRunning: () => true, mark: async () => {}, fail: async () => {} } });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const tokens = new Map<string, { jobId: string; agent: any; target: string }>();
  const job = (agent: string, target: string) => {
    const token = 'tok-' + agent + '-' + target;
    tokens.set(token, { jobId: `job-${'1'.repeat(8)}-1111-1111-1111-${'1'.repeat(12)}`, agent: agents.get(agent), target });
    return token;
  };
  const runner = { byToken: (tk: string) => tokens.get(tk) };
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const windows = createWindowTokens();
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, notes: createNoteSearch({ index, vault }), policy, agents, approvals, runner: runner as never, windows, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, agent = new Client(srv.url, host);
  const call = (tool: string, args: object, token?: string) => agent.req('POST', `/api/agent/${tool}`, args, token ? { authorization: `Job ${token}` } : {});
  return { srv, dir, host, windows, vault, index, events, approvals, policy, agents, call, job, tokens };
}

test('outside its realm a read waits for Daniel, then reads; inside it reads and logs', async t => {
  const f = await setup(t);
  // Ledger is a local agent, so the realm decides (cloud agents are refused local notes outright).
  await f.vault.write('Knowledge/Lab.md', { id: 'k-lab', type: 'note', sensitivity: 'cloud', source: { kind: 'vault', ref: 'k' } } as never, 'Brand notes from the lab.\n');
  const waiting = f.call('vault_read', { path: 'Knowledge/Lab.md' }, f.job('ledger', 'local-coder'));
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
  const [p] = f.approvals.pending();
  assert.equal(p.agent, 'ledger'); assert.equal(p.action, 'read'); assert.equal(p.detail, 'Knowledge/Lab.md');
  assert.match(p.why, /local-only vault folders/i);
  await f.approvals.decide(p.id, { decision: 'approve' });
  const out = await waiting;
  assert.equal(out.body.status, 'ok');
  assert.match(out.body.body, /Brand notes/);
  const ok = await f.call('vault_read', { path: 'Pillars/Financial/Accounts/x.md' }, f.job('ledger', 'local-coder'));
  assert.equal(ok.body.status, 'ok');
  assert.match(ok.body.body, /Checking/);
  assert.ok(f.events.some(e => e.type === 'action' && e.agent === 'ledger' && e.action === 'read' && e.outcome === 'done'));
});

test('a note made private while its read waits for Daniel is still refused to a cloud agent', async t => {
  const f = await setup(t);
  const lab = (sensitivity: string) => f.vault.write('Knowledge/Lab.md', { id: 'k-lab', type: 'note', sensitivity, source: { kind: 'vault', ref: 'k' } } as never, 'Lab notes.\n');
  await lab('cloud');
  const token = f.job('scout', 'claude'), job = f.tokens.get(token)!;
  job.agent = { ...job.agent, realm: { ...job.agent.realm, folders: ['Projects'] } };
  const waiting = f.call('vault_read', { path: 'Knowledge/Lab.md' }, token);
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
  await lab('local');
  await f.approvals.decide(f.approvals.pending()[0].id, { decision: 'approve' });
  const { body } = await waiting;
  assert.equal(body.status, 'denied'); assert.match(body.reason, /Local-only/); assert.equal(body.body, undefined);
  const reads = f.events.filter(e => e.type === 'action' && e.agent === 'scout' && e.action === 'read');
  assert.ok(reads.some(e => /local-only/.test(e.title ?? ''))); assert.ok(!reads.some(e => e.outcome === 'done'), 'never logged as read');
});

test('one approval is enough even when the agent\'s own limits also ask (no approval loop)', async t => {
  const f = await setup(t);
  await f.agents.patch('ledger', { limits: { read: 'ask' } });
  const waiting = f.call('vault_read', { path: 'Projects/VYCE.md' }, f.job('ledger', 'local-coder'));
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
  await f.approvals.decide(f.approvals.pending()[0].id, { decision: 'approve' });
  assert.equal((await waiting).body.status, 'ok');
  assert.equal(f.approvals.pending().length, 0);
});

test('a cloud agent gets no local notes, even while it runs on its local fallback', async t => {
  const f = await setup(t);
  const r = await f.call('vault_read', { path: 'Pillars/Financial/Accounts/x.md' }, f.job('scout', 'local-coder'));
  assert.equal(r.body.status, 'denied');
  assert.equal(f.approvals.pending().length, 0);
});

test('local-only notes never reach a Claude or Codex run, even inside the realm', async t => {
  const f = await setup(t);
  const r = await f.call('vault_read', { path: 'Pillars/Financial/Accounts/x.md' }, f.job('ledger', 'claude'));
  assert.equal(r.body.status, 'denied');
  assert.equal(f.approvals.pending().length, 0);
});

test('a watch job can look and nothing else, and never asks Daniel', async t => {
  const f = await setup(t, ['Pillars/Financial/zebra-private.md']);
  const watch = (agent: string, target: string) => { const token = f.job(agent, target); (f.tokens.get(token) as any).watch = true; return token; };
  const email = { to: 'a@b.c', subject: 's', body: 'b' }, input: Record<string, object> = { vault_read: { path: 'Projects/VYCE.md' }, vault_search: { q: 'zebra' }, vault_write: { path: 'Projects/x.md', body: 'x' }, draft_email: email, send_email: { draftId: 'draft-x' },
    propose_event: { why: 'x', ev: {} }, notify: { title: 'x' }, ask_daniel: { question: 'x' }, delegate: {}, comms_post: {}, comms_read: {}, comms_crew: {}, comms_spawn: {} };
  const scout = watch('scout', 'claude'), ledger = watch('ledger', 'local-coder'), events = f.events.length;
  for (const [tool, args] of Object.entries(input)) assert.equal((await f.call(tool, args, scout)).body.status, 'denied', tool);
  const approve = async (tool_name: string, token = scout) => (await f.call('approve', { tool_name, input: { command: 'ls', url: 'https://a.example/' } }, token)).body.behavior;
  for (const tool of ['WebSearch', 'WebFetch']) { assert.equal(await approve(tool), 'allow', tool); assert.equal(await approve(tool, ledger), 'deny'); }
  for (const tool of ['Bash', 'Edit', 'Write', 'Read', 'Other']) assert.equal(await approve(tool), 'deny', tool);
  assert.equal(f.events.length, events, 'nothing logged'); assert.equal(f.approvals.pending().length, 0);
  // A local agent has the notes in its folders, and only those.
  assert.match((await f.call('vault_read', { path: 'Pillars/Financial/Accounts/x.md' }, ledger)).body.body, /Checking/);
  assert.equal((await f.call('vault_search', { q: 'zebra' }, ledger)).body.notes.length, 1);
  for (const [tool, args] of Object.entries({ ...input, vault_read: { path: 'Knowledge/Lab.md' } })) if (tool !== 'vault_search') assert.equal((await f.call(tool, args, ledger)).body.status, 'denied', tool);
  assert.equal((await f.call('vault_read', { path: 'Pillars/Financial/../../Projects/VYCE.md' }, ledger)).body.status, 'denied'); assert.equal(f.approvals.pending().length, 0);
});

test('a memory ticked for Claude and Codex is still refused to a Claude agent that reads the file', async t => {
  const f = await setup(t), chat = { id: 'chat-11111111-1111-4111-8111-111111111111', path: 'Chats/one.md' }, memory = createMemory(f.vault);
  await f.vault.write(chat.path, { id: chat.id, type: 'chat', sensitivity: 'cloud', source: { kind: 'user', ref: chat.id } } as never, 'Hi\n');
  await memory.suggest(chat, [{ topic: 'Tees', text: 'I use Atlas Knit.' }]);
  const [s] = await memory.suggestions(), [m] = await memory.update({ action: 'accept', id: s.id, revision: s.revision, topic: s.topic, text: s.text, cloud: true });
  assert.equal(m.sensitivity, 'cloud');
  const { body } = await f.call('vault_read', { path: `System/Memory/${m.id}.md` }, f.job('scout', 'claude'));
  assert.equal(body.status, 'denied'); assert.equal(f.approvals.pending().length, 0); assert.doesNotMatch(JSON.stringify(body), /Atlas/);
});

test('agent endpoints need a live job token; a session cookie or an expired token gets 401', async t => {
  const f = await setup(t);
  assert.equal((await f.call('vault_read', { path: 'Projects/VYCE.md' })).status, 401);
  assert.equal((await f.call('vault_read', { path: 'Projects/VYCE.md' }, 'tok-gone')).status, 401);
  const mac = new Client(f.srv.url, f.host); await mac.register(new Authenticator());
  assert.equal((await mac.post('/api/agent/vault_read', { path: 'Projects/VYCE.md' })).status, 401);
  const token = f.job('scout', 'claude');
  assert.equal((await f.call('vault_read', { path: 'Projects/VYCE.md' }, token)).body.status, 'ok');
  f.tokens.delete(token);
  assert.equal((await f.call('vault_read', { path: 'Projects/VYCE.md' }, token)).status, 401);
});

test('Claude permission prompt: workspace edits pass, a write to /etc/hosts waits for Daniel', async t => {
  const f = await setup(t);
  const token = f.job('scout', 'claude');
  const inside = await f.call('approve', { tool_name: 'Write', input: { file_path: '/Users/Shared/Helios/Workspaces/scout/a.md', content: 'x' } }, token);
  assert.equal(inside.body.behavior, 'allow');
  // Claude's own config inside the workspace could grant itself unsandboxed shell next run: it asks.
  for (const file_path of ['/Users/Shared/Helios/Workspaces/scout/.claude/settings.json', '/Users/Shared/Helios/Workspaces/scout/.mcp.json', '/Users/Shared/Helios/Workspaces/scout/CLAUDE.md', '/Users/Shared/Helios/Workspaces/scout/.git/hooks/pre-commit']) {
    const asking = f.call('approve', { tool_name: 'Write', input: { file_path, content: 'x' } }, token);
    for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
    const [q] = f.approvals.pending();
    assert.ok(q && q.detail.includes(file_path), file_path);
    await f.approvals.decide(q.id, { decision: 'deny' });
    assert.equal((await asking).body.behavior, 'deny');
  }
  const waiting = f.call('approve', { tool_name: 'Write', input: { file_path: '/etc/hosts', content: 'x' } }, token);
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
  const [p] = f.approvals.pending();
  assert.match(p.detail, /\/etc\/hosts/);
  await f.approvals.decide(p.id, { decision: 'deny' });
  const r = await waiting;
  assert.equal(r.body.behavior, 'deny');
});

test('Recruiter can never send, and no approval is created', async t => {
  const f = await setup(t);
  const r = await f.call('send_email', { draftId: 'draft-1' }, f.job('recruiter', 'codex'));
  assert.equal(r.body.status, 'denied');
  assert.match(r.body.reason, /never sends/);
  assert.equal(f.approvals.pending().length, 0);
});

test('the stdio MCP server lists the Helios tools and forwards calls with the job token', async t => {
  const f = await setup(t);
  const token = f.job('scout', 'claude');
  const client = new McpClient({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [ENTRY], env: { HELIOS_JOB_TOKEN: token, HELIOS_URL: `http://${f.host}`, PATH: process.env.PATH! } }));
  t.after(() => client.close());
  const names = (await client.listTools()).tools.map(x => x.name).sort();
  assert.deepEqual(names, ['approve', 'ask_daniel', 'comms_crew', 'comms_post', 'comms_read', 'comms_spawn', 'delegate', 'draft_email', 'notify', 'propose_event', 'send_email', 'vault_read', 'vault_search', 'vault_write']);
  const r: any = await client.callTool({ name: 'vault_read', arguments: { path: 'Projects/VYCE.md' } });
  assert.match(r.content[0].text, /Brand notes/);
});

const NOTES = ['Projects/zebra.md', 'Projects/private-zebra.md', 'Pillars/Financial/private-zebra.md', 'People/zebra.md'];
const paths = (r: any) => r.body.notes.map((n: any) => n.path).sort();

test('vault_search finds only what vault_read would hand this agent, and never says what it withheld', async t => {
  const f = await setup(t, NOTES);
  const scout = await f.call('vault_search', { q: 'zebra' }, f.job('scout', 'claude'));
  assert.deepEqual(scout.body, { status: 'ok', notes: [{ path: 'Projects/zebra.md', title: scout.body.notes[0]?.title, snippet: 'Zebra plans.\n' }] });
  // On its local fallback a Claude agent is still a cloud agent.
  assert.deepEqual(paths(await f.call('vault_search', { q: 'zebra' }, f.job('scout', 'local-coder'))), ['Projects/zebra.md']);
  assert.ok(paths(await f.call('vault_search', { q: 'zebra' }, f.job('ledger', 'local-coder'))).includes('Pillars/Financial/private-zebra.md'));
  assert.equal(f.approvals.pending().length, 0);
  const logged = f.events.filter(e => e.type === 'action' && e.action === 'read');
  assert.ok(logged.length && logged.every(e => e.type === 'action' && e.detail === 'search in its folders'));
  assert.ok(!JSON.stringify(f.events).includes('zebra'));
});

test('vault_search drops an indexed note that vault_read can no longer read, and gives at most 8', async t => {
  const f = await setup(t, Array.from({ length: 10 }, (_, i) => `Projects/n${i}.md`));
  const token = f.job('scout', 'claude');
  assert.equal((await f.call('vault_search', { q: 'zebra' }, token)).body.notes.length, 8);
  await rm(join(f.dir, 'Helios', 'Projects/n0.md'));
  const left = paths(await f.call('vault_search', { q: 'zebra' }, f.job('scout', 'local-coder')));
  assert.equal(left.length, 8); assert.ok(!left.includes('Projects/n0.md'));
});

test('vault_search needs vault_read, a job token and a short query', async t => {
  const f = await setup(t);
  const token = f.job('scout', 'claude');
  assert.equal((await f.call('vault_search', { q: 'x'.repeat(2001) }, token)).body.status, 'error');
  assert.equal((await f.call('vault_search', {}, token)).body.status, 'error');
  const job = f.tokens.get(token)!;
  job.agent = { ...job.agent, realm: { ...job.agent.realm, tools: ['notify'] } };
  assert.equal((await f.call('vault_search', { q: 'brand' }, token)).body.status, 'denied');
  const win = f.windows.issue({ signal: new AbortController().signal, runTool: async () => ({ ok: true, output: '' }) } as never);
  assert.equal((await f.call('vault_search', { q: 'brand' }, win.token)).status, 403);
});

test('vault_search answers from the file, not the index: a deleted local note leaks nothing and a rewrite shows only new text', async t => {
  const f = await setup(t, ['Projects/private-zebra.md', 'Projects/zebra.md']);
  await rm(join(f.dir, 'Helios', 'Projects/private-zebra.md'));
  await f.vault.write('Projects/zebra.md', { id: 'z', type: 'note', sensitivity: 'cloud', source: { kind: 'vault', ref: 'z' } } as never, 'Zebra rewritten.\n');
  const r = await f.call('vault_search', { q: 'zebra' }, f.job('scout', 'claude'));
  assert.deepEqual(r.body.notes.map((n: any) => [n.path, n.snippet]), [['Projects/zebra.md', 'Zebra rewritten.\n']]);
  assert.ok(!/private|plans/.test(JSON.stringify(r.body)));
});

test('vault_search waits for Daniel when the agent\'s limits ask before a read', async t => {
  const f = await setup(t, ['Projects/zebra.md']);
  await f.agents.patch('scout', { limits: { read: 'ask' } });
  let done = false;
  const waiting = f.call('vault_search', { q: 'zebra' }, f.job('scout', 'claude')).finally(() => { done = true; });
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 5));
  const [p] = f.approvals.pending();
  assert.equal(p.action, 'read'); assert.equal(p.detail, 'search in its folders'); assert.equal(done, false);
  await f.approvals.decide(p.id, { decision: 'deny' });
  const r = await waiting;
  assert.equal(r.body.status, 'denied'); assert.equal(r.body.notes, undefined);
});

test('a walled agent running as a job never gets a non-cloud note', async t => {
  const f = await setup(t, NOTES);
  for (const tool of ['hermes', 'cursor', 'opencode']) for (const target of [tool, 'local-coder']) {
    const token = f.job('ledger', target), job = f.tokens.get(token)!;
    job.agent = { ...job.agent, tool };
    const found = paths(await f.call('vault_search', { q: 'zebra' }, token));
    assert.ok(found.includes('Projects/zebra.md') && !found.some((p: string) => p.includes('private')), `${tool} on ${target}: ${found}`);
  }
});

test('vault_search never gives a cloud agent a note with no level, or one under Pillars/Social', async t => {
  const f = await setup(t, ['Projects/zebra.md', 'Pillars/Social/zebra.md', 'Social/zebra.md']);
  await writeFile(join(f.dir, 'Helios', 'Projects/unmarked.md'), '---\nid: unmarked\ntype: note\n---\nZebra UNMARKED\n');
  f.index.upsertNote(await f.vault.read('Projects/unmarked.md'));
  const token = f.job('scout', 'claude'), job = f.tokens.get(token)!;
  job.agent = { ...job.agent, realm: { ...job.agent.realm, folders: ['Projects', 'Pillars', 'Social'] } };
  assert.deepEqual(paths(await f.call('vault_search', { q: 'zebra' }, token)), ['Projects/zebra.md']);
});

test('vault_read refuses a cloud agent a note under Pillars/Social, as it does Pillars/Financial', async t => {
  const f = await setup(t, ['Pillars/Social/zebra.md', 'Pillars/Financial/zebra.md']);
  await writeFile(join(f.dir, 'Helios', 'Pillars/Social/unmarked.md'), '---\nid: unmarked\ntype: note\n---\nZebra\n');
  const token = f.job('scout', 'claude'), job = f.tokens.get(token)!;
  job.agent = { ...job.agent, realm: { ...job.agent.realm, folders: ['Pillars'] } };
  const read = async (path: string) => (await f.call('vault_read', { path }, token)).body;
  const financial = await read('Pillars/Financial/zebra.md');
  assert.equal(financial.status, 'denied');
  for (const path of ['Pillars/Social/zebra.md', 'Pillars/Social/unmarked.md']) assert.deepEqual(await read(path), financial, path);
  assert.equal(f.approvals.pending().length, 0);
});

test('an agent on the crew, with the lead\'s realm, searches and reads under the same levels', async t => {
  const f = await setup(t, NOTES);
  await f.vault.write('Pillars/Social/zebra.md', { id: 's', type: 'note', sensitivity: 'cloud', source: { kind: 'vault', ref: 's' } } as never, 'Zebra party.\n');
  await writeFile(join(f.dir, 'Helios', 'Projects/unmarked.md'), '---\nid: unmarked\ntype: note\n---\nZebra UNMARKED\n');
  for (const p of ['Pillars/Social/zebra.md', 'Projects/unmarked.md']) f.index.upsertNote(await f.vault.read(p));
  for (const [tool, target] of [['claude', 'claude'], ['codex', 'codex'], ['claude', 'local-coder']]) {
    const token = f.job('lead', target), job = f.tokens.get(token)!, lead = job.agent;
    // As comms.ts builds it: the lead's definition with its own id and tool.
    job.agent = { ...lead, tool, id: 'lead-crew-scout-1a2b3c', path: '', realm: { ...lead.realm, folders: ['Projects', 'Pillars', 'People'], tools: lead.realm.tools.filter((x: string) => !x.startsWith('comms_')) } };
    f.policy.setAgentLookup(id => id === job.agent.id ? job.agent : f.agents.get(id));
    assert.deepEqual(paths(await f.call('vault_search', { q: 'zebra' }, token)), ['Projects/zebra.md'], `${tool} on ${target}`);
    for (const path of ['Projects/private-zebra.md', 'Pillars/Financial/private-zebra.md', 'Pillars/Social/zebra.md', 'People/zebra.md'])
      assert.equal((await f.call('vault_read', { path }, token)).body.status, 'denied', path);
    assert.equal((await f.call('vault_read', { path: 'Projects/zebra.md' }, token)).body.status, 'ok');
    assert.equal((await f.call('vault_read', { path: 'Projects/unmarked.md' }, token)).body.status, 'denied', 'no level of its own');
  }
  assert.equal(f.approvals.pending().length, 0);
});
