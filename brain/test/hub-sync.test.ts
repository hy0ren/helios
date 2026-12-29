import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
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
  return { home, master, hub, approvals, events, cursorFile, adapters, vault };
}
async function kit(dir: string) {
  await mkdir(join(dir, 'reference'), { recursive: true }); await mkdir(join(dir, 'scripts')); await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'SKILL.md'), '# Kit\n'); await writeFile(join(dir, 'reference/guide.md'), 'Guide\n');
  await writeFile(join(dir, 'scripts/run.sh'), '#!/bin/sh\n'); await chmod(join(dir, 'scripts/run.sh'), 0o755);
  await writeFile(join(dir, 'assets/pic.bin'), Buffer.from([0, 255]));
}
const tree = async (dir: string) => (await Promise.all((await readdir(dir, { recursive: true })).map(async r => ((await stat(join(dir, r))).isFile() ? r : null)))).filter(Boolean).sort();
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
  const writeSkill = async (name: string, body: string) => { const dir = join(f.vault.root, 'Tools/skills', name); await mkdir(dir, { recursive: true }); await writeFile(join(dir, 'SKILL.md'), body); };
  await writeSkill('frontmatter-skill', '---\nname: frontmatter-skill\ndescription: Tailors resumes without inventing experience.\n---\n# Ignored\n');
  await writeSkill('prose-skill', '# Heading\n\nExports notes cleanly to Markdown.\n');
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

test('a folder skill syncs whole, prunes only folders the hub made, and round-trips', async () => {
  const f = await setup();
  const codex = join(f.home, '.codex/skills/kit'), oc = join(f.home, '.config/opencode/skills/kit'), m = join(f.vault.root, 'Tools/skills/kit');
  await kit(join(f.home, '.claude/skills/kit'));
  assert.ok((await importAll(f.adapters, f.master)).added.includes('skill:kit'));
  const add = (await f.hub.plan()).changes.find(c => c.key === 'codex:skill:kit')!;
  assert.equal(add.change, 'add');
  assert.match(add.diff, /^\+ # Kit$/m, 'SKILL.md shows as text');
  assert.match(add.diff, /^\+ reference\/guide\.md \(6 B, [0-9a-f]{8}\)$/m);
  assert.match(add.diff, /^\+ scripts\/run\.sh \(10 B, [0-9a-f]{8}, executable\)$/m);
  assert.match(add.diff, /^= 4 files, /m);

  // A file edited after the approval was asked for moves the diff: nothing is written blind.
  let { approvalId } = await f.hub.apply(['codex:skill:kit']);
  assert.match(f.approvals.pending()[0].detail, /\+ assets\/pic\.bin/);
  await writeFile(join(m, 'assets/pic.bin'), Buffer.from([1]));
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await new Promise(r => setTimeout(r, 50));
  await assert.rejects(stat(codex));

  ({ approvalId } = await f.hub.apply(['codex:skill:kit']));
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await until(async () => (await stat(join(codex, 'scripts/run.sh')).catch(() => null)) !== null);
  await until(() => f.events.some(e => e.type === 'run' && e.agent === 'sync' && e.tool === 'codex'));
  assert.deepEqual(await tree(codex), ['SKILL.md', 'assets/pic.bin', 'reference/guide.md', 'scripts/run.sh']);
  assert.equal((await stat(join(codex, 'scripts/run.sh'))).mode & 0o777, 0o755);
  assert.deepEqual(await readFile(join(codex, 'assets/pic.bin')), Buffer.from([1]));

  // OpenCode's own copy, with a file of its own; then the master drops one file and edits another.
  await kit(oc); await writeFile(join(oc, 'mine.md'), 'mine\n');
  await unlink(join(m, 'assets/pic.bin')); await writeFile(join(m, 'reference/guide.md'), 'Better guide\n');
  const { changes } = await f.hub.plan(), c = changes.find(x => x.key === 'codex:skill:kit')!, o = changes.find(x => x.key === 'opencode:skill:kit')!;
  assert.equal(c.change, 'update'); assert.equal(c.createdByHub, true);
  assert.match(c.diff, /^~ reference\/guide\.md /m); assert.match(c.diff, /^- assets\/pic\.bin$/m);
  assert.doesNotMatch(c.diff, /# Kit/, 'an unchanged SKILL.md isn\'t repeated');
  assert.equal(o.change, 'update'); assert.equal(o.createdByHub, false);
  assert.match(o.diff, /^~ reference\/guide\.md /m); assert.doesNotMatch(o.diff, /^- /m, 'a tool\'s own folder loses nothing');
  ({ approvalId } = await f.hub.apply([c.key, o.key]));
  await f.approvals.decide(approvalId, { decision: 'approve' });
  await until(async () => (await readFile(join(oc, 'reference/guide.md'), 'utf8')) === 'Better guide\n' && (await stat(join(codex, 'assets/pic.bin')).catch(() => null)) === null);
  assert.deepEqual(await tree(oc), ['SKILL.md', 'assets/pic.bin', 'mine.md', 'reference/guide.md', 'scripts/run.sh']);
  assert.deepEqual(await tree(codex), ['SKILL.md', 'reference/guide.md', 'scripts/run.sh']);
  await until(async () => !(await f.hub.plan()).changes.some(x => x.key === c.key || x.key === o.key));
  assert.ok((await f.hub.plan()).changes.some(x => x.key === 'claude:skill:kit'), 'Claude\'s original copy now differs and waits for its own approval');
  assert.ok(!(await f.master.created()).opencode?.includes('skill:kit'), 'updating OpenCode\'s copy doesn\'t make it the hub\'s');
  assert.ok(!(await importAll(f.adapters, f.master)).added.includes('skill:kit'), 'a second import changes nothing');
});
