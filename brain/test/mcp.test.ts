import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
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
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const ENTRY = fileURLToPath(new URL('../bin/helios-mcp.ts', import.meta.url));

async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('Pillars/Financial/Accounts/x.md', { id: 'acct-x', type: 'account', sensitivity: 'local', source: { kind: 'vault', ref: 'x' } } as never, 'Checking: $1,204.\n');
  await vault.write('Projects/VYCE.md', { id: 'p-vyce', type: 'project', sensitivity: 'cloud', source: { kind: 'vault', ref: 'p' } } as never, 'Brand notes.\n');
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
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy, agents, approvals, runner: runner as never, appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, agent = new Client(srv.url, host);
  const call = (tool: string, args: object, token?: string) => agent.req('POST', `/api/agent/${tool}`, args, token ? { authorization: `Job ${token}` } : {});
  return { srv, host, vault, events, approvals, agents, call, job, tokens };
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
  assert.deepEqual(names, ['approve', 'ask_daniel', 'comms_crew', 'comms_post', 'comms_read', 'comms_spawn', 'delegate', 'draft_email', 'notify', 'propose_event', 'send_email', 'vault_read', 'vault_write']);
  const r: any = await client.callTool({ name: 'vault_read', arguments: { path: 'Projects/VYCE.md' } });
  assert.match(r.content[0].text, /Brand notes/);
});
