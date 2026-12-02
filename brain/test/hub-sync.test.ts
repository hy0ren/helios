import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { createApprovals } from '../src/approvals.ts';
import { createAdapters } from '../src/hub/adapters/index.ts';
import { createMaster, importAll } from '../src/hub/master.ts';
import { createHub } from '../src/hub/sync.ts';

const FIX = fileURLToPath(new URL('./fixtures/hub/', import.meta.url));

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'hub-sync-')), home = join(dir, 'home');
  for (const t of ['claude', 'codex', 'cursor', 'antigravity', 'opencode']) await cp(join(FIX, t), home, { recursive: true });
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), events: HeliosEvent[] = []; log.on(e => events.push(e));
  const store = new Map<string, string>();
  const secrets = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } };
  const master = createMaster({ vault, secrets }), adapters = createAdapters({ home, master });
  const agents = { get: (id: string) => (id === 'sync' ? { n: 'Sync', limits: {} } : undefined), patch: async () => null } as never;
  const approvals = createApprovals({ log, agents });
  const hub = createHub({ adapters, master, log, approvals, policy: createPolicy(log), secretExec: '/opt/helios/helios-secret-exec' });
  await importAll(adapters, master);
  const cursorFile = join(home, '.cursor/mcp.json');
  return { home, master, hub, approvals, events, cursorFile, adapters };
}
const until = async (fn: () => Promise<boolean> | boolean) => { for (let i = 0; i < 200 && !(await fn()); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(await fn(), 'timed out'); };

test('an item missing in Cursor is an add; a tool\'s own item is "only in" that tool, never a removal', async () => {
  const f = await setup();
  const { changes, onlyIn } = await f.hub.plan();
  const linear = changes.find(c => c.key === 'cursor:linear')!;
  assert.equal(linear.change, 'add'); assert.equal(linear.createdByHub, false);
  assert.match(linear.diff, /\+.*mcp\.linear\.app/);
  assert.ok(onlyIn.codex.includes('github') && onlyIn.claude.includes('github'));
  assert.ok(!changes.some(c => c.item === 'github'), 'github stays where Daniel put it');
  assert.ok(!changes.some(c => c.tool === 'cursor' && c.item === 'instructions'), 'Cursor has no instruction file to sync');
  const records = await f.hub.records();
  const row = records.find(r => r.id === 'mcp:linear')!;
  assert.deepEqual(row.st, ['miss', 'miss', 'miss', 'miss', 'ok']);
  assert.equal(row.g, 'MCP servers');
});

test('records show what only a tool has, Claude plugin skills included, without syncing it', async () => {
  const f = await setup();
  const root = join(f.home, '.claude/plugins/cache/market/tiny/1.0');
  await mkdir(join(root, 'skills/lazy'), { recursive: true }); await writeFile(join(root, 'skills/lazy/SKILL.md'), '# Lazy\n');
  await writeFile(join(f.home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'tiny@market': [{ scope: 'user', installPath: root }] } }));
  const rows = await f.hub.records(), lazy = rows.find(r => r.id === 'skill:lazy') as any, gh = rows.find(r => r.id === 'mcp:github') as any;
  assert.equal(lazy.outside, true); assert.equal(lazy.from, 'tiny plugin'); assert.equal(lazy.g, 'Skills');
  assert.deepEqual(lazy.st, ['ok', 'off', 'off', 'off', 'off']);
  assert.equal(gh.outside, true); assert.equal(gh.st[0], 'ok'); assert.equal(gh.st[1], 'ok'); assert.equal(gh.st[2], 'off');
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length, 'one row per item');
  assert.ok(!(await f.hub.plan()).changes.some(c => c.item === 'skill:lazy' || c.item === 'github'), 'listed, never synced');
});

test('records carry the family a skill or server came with: its plugin or installer pack', async () => {
  const f = await setup();
  await mkdir(join(f.home, '.agents'), { recursive: true });
  await writeFile(join(f.home, '.agents/.skill-lock.json'), JSON.stringify({ version: 3, skills: { pdf: { source: 'Paramchoudhary/ResumeSkills' } } }));
  const rows = await f.hub.records();
  assert.equal(rows.find(r => r.id === 'skill:pdf')!.family, 'ResumeSkills');
  assert.equal(rows.find(r => r.id === 'mcp:linear')!.family, '', 'no family when none came with it');
});

test('apply asks first: nothing is written without approval, and only the listed items after it', async () => {
  const f = await setup();
  const before = await readFile(f.cursorFile, 'utf8'), claudeBefore = await readFile(join(f.home, '.claude.json'), 'utf8');
  const { approvalId } = await f.hub.apply(['cursor:linear']);
  const [p] = f.approvals.pending();
  assert.equal(p.id, approvalId); assert.equal(p.agent, 'sync'); assert.equal(p.action, 'install');
  assert.match(p.detail, /cursor: add linear/);
  assert.equal(await readFile(f.cursorFile, 'utf8'), before, 'nothing written while waiting');
  assert.equal((await f.hub.records()).find(r => r.id === 'mcp:linear')!.st[2], 'wait');
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await until(async () => JSON.parse(await readFile(f.cursorFile, 'utf8')).mcpServers.linear !== undefined);
  assert.deepEqual(JSON.parse(await readFile(f.cursorFile, 'utf8')).mcpServers.linear, { url: 'https://mcp.linear.app/sse' });
  assert.equal(await readFile(join(f.home, '.claude.json'), 'utf8'), claudeBefore, 'Claude wasn\'t in the approved list');
  await until(() => f.events.some(e => e.type === 'run' && e.agent === 'sync' && e.tool === 'cursor' && e.outcome === 'done'));
  assert.ok(!(await f.hub.plan()).changes.some(c => c.key === 'cursor:linear'));
});

test('a denied apply writes nothing; out-of-date keys are refused', async () => {
  const f = await setup();
  const before = await readFile(f.cursorFile, 'utf8');
  const { approvalId } = await f.hub.apply(['cursor:linear']);
  await f.approvals.decide(approvalId, { decision: 'deny' });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(await readFile(f.cursorFile, 'utf8'), before);
  await assert.rejects(f.hub.apply(['cursor:not-a-thing']), /out of date/);
});

test('an overlapping decision leaves a second tool sync visible as pending', async () => {
  const f = await setup();
  const first = await f.hub.apply(['cursor:linear']);
  const second = await f.hub.apply(['cursor:linear']);
  await f.approvals.decide(first.approvalId, { decision: 'deny' });
  assert.equal((await f.hub.records()).find(r => r.id === 'mcp:linear')!.st[2], 'wait');
  await f.approvals.decide(second.approvalId, { decision: 'deny' });
  assert.equal((await f.hub.records()).find(r => r.id === 'mcp:linear')!.st[2], 'miss');
});

test('concurrent tool sync decisions keep both ownership records', async () => {
  const f = await setup();
  const cursor = f.adapters.find(a => a.id === 'cursor')!, write = cursor.write;
  const { promise: entered, resolve: enteredWrite } = Promise.withResolvers<void>();
  const { promise: blocked, resolve: release } = Promise.withResolvers<void>();
  cursor.write = async (state, only) => { enteredWrite(); await blocked; await write(state, only); };
  const first = await f.hub.apply(['cursor:linear']);
  const second = await f.hub.apply(['claude:linear']);
  try {
    await f.approvals.decide(first.approvalId, { decision: 'approve' });
    await entered;
    await f.approvals.decide(second.approvalId, { decision: 'approve' });
    // Give an unqueued second apply time to read and publish the old ownership snapshot.
    await Promise.race([
      new Promise<void>(r => setTimeout(r, 100)),
      until(async () => (await f.master.created()).claude?.includes('linear')).catch(() => {}),
    ]);
  } finally { release(); }
  await until(() => f.events.filter(e => e.type === 'action' && e.agent === 'sync' && e.outcome === 'done').length === 2);
  const created = await f.master.created();
  assert.deepEqual({ cursor: created.cursor, claude: created.claude }, { cursor: ['linear'], claude: ['linear'] });
});

test('servers that use secrets sync through helios-secret-exec, never with the value', async () => {
  const f = await setup();
  const m = await f.master.read();
  m.mcp.notion = { command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: 'keychain:mcp-notion-NOTION_TOKEN', LOG_LEVEL: 'info' } };
  await f.master.writeMcp(m.mcp);
  const { approvalId } = await f.hub.apply(['cursor:notion']);
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await until(async () => JSON.parse(await readFile(f.cursorFile, 'utf8')).mcpServers.notion !== undefined);
  assert.deepEqual(JSON.parse(await readFile(f.cursorFile, 'utf8')).mcpServers.notion, {
    command: '/opt/helios/helios-secret-exec', args: ['NOTION_TOKEN=mcp-notion-NOTION_TOKEN', '--', 'npx', '-y', '@notionhq/notion-mcp-server'], env: { LOG_LEVEL: 'info' } });
});

test('removing an item from the hub removes only the copies the hub made', async () => {
  const f = await setup();
  const { approvalId } = await f.hub.apply(['cursor:linear']);
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await until(async () => JSON.parse(await readFile(f.cursorFile, 'utf8')).mcpServers.linear !== undefined);
  const m = await f.master.read(); delete m.mcp.linear; await f.master.writeMcp(m.mcp);
  const { changes, onlyIn } = await f.hub.plan();
  assert.deepEqual(changes.filter(c => c.item === 'linear').map(c => [c.key, c.change, c.createdByHub]), [['cursor:linear', 'remove', true]]);
  assert.ok(onlyIn.opencode.includes('linear'), 'OpenCode\'s own linear stays and is listed');
});

test('diffs never show a literal secret, in the plan, the approval or its notification', async () => {
  const f = await setup();
  const m = await f.master.read();
  m.mcp.github = { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: 'keychain:mcp-github-GITHUB_TOKEN' } };
  await f.master.writeMcp(m.mcp);
  const { changes } = await f.hub.plan();
  const update = changes.find(c => c.key === 'claude:github')!;
  assert.equal(update.change, 'update');
  assert.doesNotMatch(update.diff, /ghp_fixtureSecret123/);
  assert.match(update.diff, /GITHUB_TOKEN/);
  await f.hub.apply(['claude:github']);
  assert.doesNotMatch(JSON.stringify(f.approvals.pending()), /ghp_/);
  assert.doesNotMatch(JSON.stringify(f.events), /ghp_/);
});

test('records extract SKILL.md descriptions and non-secret MCP metadata', async () => {
  const f = await setup();
  await f.master.writeSkill('frontmatter-skill', '---\nname: frontmatter-skill\ndescription: Tailors resumes without inventing experience.\n---\n# Ignored\n');
  await f.master.writeSkill('prose-skill', '# Heading\n\nExports notes cleanly to Markdown.\n');
  const m = await f.master.read();
  m.mcp.notion = { command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: 'keychain:mcp-notion-NOTION_TOKEN', LOG_LEVEL: 'info' } };
  await f.master.writeMcp(m.mcp);
  const recs = await f.hub.records() as any[];
  assert.equal(recs.find(r => r.id === 'skill:frontmatter-skill')?.what, 'Tailors resumes without inventing experience.');
  assert.equal(recs.find(r => r.id === 'skill:prose-skill')?.what, 'Exports notes cleanly to Markdown.');
  assert.deepEqual(recs.find(r => r.id === 'mcp:linear')?.meta, { tr: 'Remote URL', run: 'https://mcp.linear.app/sse', sec: null });
  assert.deepEqual(recs.find(r => r.id === 'mcp:notion')?.meta, { tr: 'Local command', run: 'npx -y @notionhq/notion-mcp-server', sec: 'NOTION_TOKEN' });
  const gh = recs.find(r => r.id === 'mcp:github');
  assert.equal(gh?.outside, true);
  assert.equal(gh?.meta?.tr, 'Local command');
  assert.equal(gh?.meta?.sec, 'GITHUB_TOKEN');
  assert.doesNotMatch(JSON.stringify(recs), /ghp_fixtureSecret123/);
});
