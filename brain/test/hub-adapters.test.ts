import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { Vault } from '../src/vault.ts';
import { createAdapters } from '../src/hub/adapters/index.ts';
import { createMaster, importAll } from '../src/hub/master.ts';

const FIX = fileURLToPath(new URL('./fixtures/hub/', import.meta.url));
const FILES = ['.claude.json', '.claude/CLAUDE.md', '.claude/skills/pdf/SKILL.md', '.codex/config.toml', '.codex/AGENTS.md', '.cursor/mcp.json',
  '.gemini/antigravity/mcp_config.json', '.gemini/GEMINI.md', '.config/opencode/opencode.json', '.config/opencode/AGENTS.md', '.config/opencode/skills/pdf/SKILL.md'];

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'hub-')), home = join(dir, 'home');
  for (const t of ['claude', 'codex', 'cursor', 'antigravity', 'opencode']) await cp(join(FIX, t), home, { recursive: true });
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const store = new Map<string, string>();
  const secrets = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } };
  const master = createMaster({ vault, secrets });
  return { home, vault, store, master, adapters: createAdapters({ home, master }) };
}
// A multi-file skill: references, an executable script, a binary asset, Finder litter and two links that point outside it.
async function kit(dir: string, outside: string) {
  await mkdir(join(dir, 'reference'), { recursive: true }); await mkdir(join(dir, 'scripts')); await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'SKILL.md'), '# Kit\nRun scripts/run.sh.\n'); await writeFile(join(dir, 'reference/guide.md'), 'Guide\n');
  await writeFile(join(dir, 'scripts/run.sh'), '#!/bin/sh\necho hi\n'); await chmod(join(dir, 'scripts/run.sh'), 0o755);
  await writeFile(join(dir, 'assets/pic.bin'), Buffer.from([0, 1, 2, 255])); await writeFile(join(dir, '.DS_Store'), 'x');
  await symlink(join(outside, 'secret.txt'), join(dir, 'leak.txt')); await symlink(outside, join(dir, 'reference/outside'));
}
const tree = async (dir: string) => (await Promise.all((await readdir(dir, { recursive: true })).map(async r => ((await stat(join(dir, r))).isFile() ? r : null)))).filter(Boolean).sort();
const snapshot = async (home: string) => Object.fromEntries(await Promise.all(FILES.map(async f => [f, await readFile(join(home, f), 'utf8')])));

test('each adapter reads its tool and round-trips it unchanged when writing the same state', async () => {
  const f = await setup();
  const before = await snapshot(f.home);
  for (const a of f.adapters) {
    const s = await a.read();
    await a.write(s, [...Object.keys(s.mcp), ...s.skills.map(n => `skill:${n}`), 'instructions']);
  }
  assert.deepEqual(await snapshot(f.home), before);
  const byId = Object.fromEntries(await Promise.all(f.adapters.map(async a => [a.id, await a.read()])));
  assert.deepEqual(Object.keys(byId), ['claude', 'codex', 'cursor', 'antigravity', 'opencode']);
  assert.deepEqual(byId.claude.mcp.obsidian, { command: 'npx', args: ['-y', 'obsidian-mcp'] });
  assert.deepEqual(byId.opencode.mcp.obsidian, { command: 'npx', args: ['-y', 'obsidian-mcp'] }, 'OpenCode command arrays read as command + args');
  assert.deepEqual(byId.opencode.mcp.linear, { url: 'https://mcp.linear.app/sse' });
  assert.deepEqual(byId.claude.skills, ['pdf']);
  assert.equal(byId.codex.instructions, '# Global\nStage only.\n');
  assert.ok(byId.cursor.untranslatable.includes('Cursor rules (set in Cursor Settings)'));
});

test('a changed tool config keeps the permissions it had', async () => {
  const f = await setup(), mode = async (rel: string) => (await stat(join(f.home, rel))).mode & 0o777;
  for (const [id, rel] of [['claude', '.claude.json'], ['codex', '.codex/config.toml']] as const) {
    await chmod(join(f.home, rel), 0o600);
    const a = f.adapters.find(x => x.id === id)!, s = await a.read(), before = await readFile(join(f.home, rel), 'utf8');
    s.mcp['new-one'] = { command: 'true' };
    await a.write(s, ['new-one']);
    assert.notEqual(await readFile(join(f.home, rel), 'utf8'), before);
    assert.equal(await mode(rel), 0o600, rel);
  }
});

test('Codex keeps its comments and unrelated tables when one server changes', async () => {
  const f = await setup();
  const codex = f.adapters.find(a => a.id === 'codex')!;
  const s = await codex.read();
  s.mcp.obsidian = { command: 'npx', args: ['-y', 'obsidian-mcp', '--vault', 'Main'] };
  await codex.write(s, ['obsidian']);
  const text = await readFile(join(f.home, '.codex/config.toml'), 'utf8');
  assert.match(text, /^# Codex settings \(hand-written; keep this comment\)$/m);
  assert.match(text, /^\[profiles\.fast\]$/m);
  const toml = parse(text) as any;
  assert.deepEqual(toml.mcp_servers.obsidian.args, ['-y', 'obsidian-mcp', '--vault', 'Main']);
  assert.deepEqual(toml.mcp_servers.github.args, ['-y', '@modelcontextprotocol/server-github', '--read-only'], 'other servers untouched');
  assert.equal(toml.profiles.fast.model, 'gpt-5-mini');
});

test('import takes over what agrees, lists what differs, and overwrites nothing', async () => {
  const f = await setup();
  const before = await snapshot(f.home);
  const r = await importAll(f.adapters, f.master);
  assert.deepEqual(r.differ, ['github'], 'Claude and Codex run github with different args');
  assert.ok(r.added.includes('obsidian') && r.added.includes('skill:pdf') && r.added.includes('instructions') && r.added.includes('linear'));
  assert.ok(!r.added.includes('github'));
  assert.deepEqual(r.onlyIn.cursor, ['Cursor rules (set in Cursor Settings)']);
  const m = await f.master.read();
  assert.deepEqual(m.mcp.obsidian, { command: 'npx', args: ['-y', 'obsidian-mcp'] });
  assert.equal(m.instructions, '# Global\nStage only.\n');
  assert.match(await f.master.skill('pdf') ?? '', /Use pdftotext/);
  assert.deepEqual(await snapshot(f.home), before, 'import never writes the tools');
  assert.deepEqual(await importAll(f.adapters, f.master), { added: [], differ: ['github'], onlyIn: r.onlyIn }, 'a second import changes nothing');
});

test('a literal secret found in a tool config is moved to the Keychain; the master keeps a keychain: reference', async () => {
  const f = await setup();
  const claude = f.adapters.find(a => a.id === 'claude')!;
  const s = await claude.read();
  s.mcp.notion = { command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: 'ntn_fixtureSecret456', LOG_LEVEL: 'info' } };
  await claude.write(s, ['notion']);
  const r = await importAll(f.adapters, f.master);
  assert.ok(r.added.includes('notion'));
  const m = await f.master.read();
  assert.deepEqual(m.mcp.notion.env, { NOTION_TOKEN: 'keychain:mcp-notion-NOTION_TOKEN', LOG_LEVEL: 'info' });
  assert.equal(f.store.get('mcp-notion-NOTION_TOKEN'), 'ntn_fixtureSecret456');
  assert.doesNotMatch(JSON.stringify(m), /ntn_fixtureSecret456/);
});

test('helios-secret-exec reads .env items at launch and passes them only as env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'secret-exec-')), envFile = join(dir, '.env');
  await writeFile(envFile, `OTHER=x\nMCP_GITHUB_GITHUB_TOKEN=helios-secret:v1:${Buffer.from('ghp_秘密 1').toString('base64')}\nPASTED = plain-token \n`);
  const script = fileURLToPath(new URL('../../tools/secret-exec/helios-secret-exec.sh', import.meta.url)), env = { PATH: '/usr/bin:/bin', HELIOS_ENV_FILE: envFile };
  const out = execFileSync('/bin/bash', [script, 'GITHUB_TOKEN=mcp-github-GITHUB_TOKEN', 'P=pasted', '--', '/bin/sh', '-c', 'echo "$GITHUB_TOKEN|$P|$0"'], { env, encoding: 'utf8' });
  assert.equal(out.trim(), 'ghp_秘密 1|plain-token|/bin/sh');
  assert.equal(execFileSync('/bin/bash', [script, '--get', 'pasted'], { env, encoding: 'utf8' }), 'plain-token\n');
  assert.throws(() => execFileSync('/bin/bash', [script, 'BAD', '--', '/bin/true'], { env, stdio: 'pipe' }));
  assert.throws(() => execFileSync('/bin/bash', [script, 'X=missing', '--', '/bin/true'], { env, stdio: 'pipe' }));
});

test('Claude plugins: enabled plugins add their skills and MCP servers, marked by plugin; import takes them only when picked', async () => {
  const f = await setup();
  const root = join(f.home, '.claude/plugins/cache/market/tiny/1.0'), off = join(f.home, '.claude/plugins/cache/market/off/1.0');
  await mkdir(join(root, 'skills/lazy'), { recursive: true }); await mkdir(join(root, 'skills/pdf'), { recursive: true }); await mkdir(join(off, 'skills/nope'), { recursive: true });
  await writeFile(join(root, 'skills/lazy/SKILL.md'), '# Lazy\n');
  await writeFile(join(root, 'skills/pdf/SKILL.md'), '# Plugin pdf\n');
  await writeFile(join(off, 'skills/nope/SKILL.md'), '# Nope\n');
  await writeFile(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { tinymcp: { type: 'stdio', command: '${CLAUDE_PLUGIN_ROOT}/bin/run', args: ['--root', '${CLAUDE_PLUGIN_ROOT}'] }, tinyhttp: { type: 'http', url: 'https://tiny.example/mcp' } } }));
  const gh = join(f.home, '.claude/plugins/cache/market/gh/1.0'); await mkdir(gh, { recursive: true });
  await writeFile(join(gh, '.mcp.json'), JSON.stringify({ gh: { type: 'http', url: 'https://gh.example/mcp', headers: { Authorization: 'Bearer ${GH_TOKEN}' } }, ghopen: { type: 'http', url: 'https://gh.example/open' } }));
  await writeFile(join(f.home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: {
    'tiny@market': [{ scope: 'user', installPath: root }], 'off@market': [{ scope: 'user', installPath: off }], 'gh@market': [{ scope: 'user', installPath: gh }] } }));
  await writeFile(join(f.home, '.claude/settings.json'), JSON.stringify({ enabledPlugins: { 'tiny@market': true, 'off@market': false } }));

  const claude = f.adapters.find(a => a.id === 'claude')!, s = await claude.read();
  assert.deepEqual(s.skills, ['lazy', 'pdf'], 'disabled plugins are skipped');
  assert.equal(await claude.skill('pdf'), await readFile(join(f.home, '.claude/skills/pdf/SKILL.md'), 'utf8'), 'your own skill wins a name clash');
  assert.equal(await claude.skill('lazy'), '# Lazy\n');
  assert.deepEqual(s.mcp.tinymcp, { command: `${root}/bin/run`, args: ['--root', root] }, 'plugin paths are expanded');
  assert.deepEqual(s.mcp.tinyhttp, { url: 'https://tiny.example/mcp' });
  assert.deepEqual(s.plugins, { 'skill:lazy': 'tiny', tinymcp: 'tiny', tinyhttp: 'tiny', ghopen: 'gh' }, 'a bare server map works too');
  assert.equal(s.mcp.gh, undefined, 'a server that needs headers is never taken without them');
  assert.ok(s.untranslatable.includes('MCP server gh (gh plugin)'));

  await claude.write(s, ['skill:lazy', 'tinymcp']);
  assert.equal(JSON.parse(await readFile(join(f.home, '.claude.json'), 'utf8')).mcpServers.tinymcp, undefined, 'a plugin item is never copied into your own Claude files');
  await assert.rejects(readFile(join(f.home, '.claude/skills/lazy/SKILL.md')));

  const all = await importAll(f.adapters, f.master);
  assert.ok(!all.added.some(n => ['skill:lazy', 'tinymcp', 'tinyhttp'].includes(n)), 'Import from tools leaves plugin items alone');
  const picked = await importAll(f.adapters, f.master, ['skill:lazy', 'tinyhttp']);
  assert.deepEqual(picked.added, ['tinyhttp', 'skill:lazy']);
  assert.equal(await f.master.skill('lazy'), '# Lazy\n');
});

test('Claude skills installed by `npx skills` carry their source repo name as packs', async () => {
  const f = await setup();
  await mkdir(join(f.home, '.agents'), { recursive: true });
  await writeFile(join(f.home, '.agents/.skill-lock.json'), JSON.stringify({ version: 3, skills: { pdf: { source: 'Paramchoudhary/ResumeSkills' } } }));
  const s = await f.adapters.find(a => a.id === 'claude')!.read();
  assert.deepEqual(s.packs, { 'skill:pdf': 'ResumeSkills' });
});

test('a skill folder that is a symlink (how `npx skills` and the astryx CLI install) is listed and read', async () => {
  const f = await setup();
  await mkdir(join(f.home, '.agents/skills/linked'), { recursive: true });
  await writeFile(join(f.home, '.agents/skills/linked/SKILL.md'), '# Linked\n');
  await symlink('../../.agents/skills/linked', join(f.home, '.claude/skills/linked'));
  await symlink('../../nowhere', join(f.home, '.claude/skills/broken'));
  const claude = f.adapters.find(a => a.id === 'claude')!, s = await claude.read();
  assert.ok(s.skills.includes('linked'));
  assert.ok(!s.skills.includes('broken'), 'a dangling link is skipped');
  assert.equal(await claude.skill('linked'), '# Linked\n');
});

test('a folder skill imports whole: every file and its exec bit, never what a link inside it points to', async () => {
  const f = await setup(), outside = join(f.home, 'outside');
  await mkdir(outside); await writeFile(join(outside, 'secret.txt'), 'SECRET');
  await kit(join(f.home, '.claude/skills/kit'), outside);
  assert.ok((await importAll(f.adapters, f.master)).added.includes('skill:kit'));
  const dir = join(f.vault.root, 'Tools/skills/kit');
  assert.deepEqual(await tree(dir), ['SKILL.md', 'assets/pic.bin', 'reference/guide.md', 'scripts/run.sh']);
  assert.deepEqual(await readFile(join(dir, 'assets/pic.bin')), Buffer.from([0, 1, 2, 255]));
  assert.equal((await stat(join(dir, 'scripts/run.sh'))).mode & 0o777, 0o755);
  assert.equal((await stat(join(dir, 'reference/guide.md'))).mode & 0o777, 0o644);
  assert.deepEqual((await readdir(join(f.vault.root, 'Tools/skills'))).filter(n => n.startsWith('.')), [], 'no staging folder is left behind');
  assert.deepEqual((await f.master.read()).skills.includes('kit'), true);
});

test('a folder skill that differs between tools is listed, and one over the size limit is refused whole', async () => {
  const f = await setup(), outside = join(f.home, 'outside');
  await mkdir(outside); await writeFile(join(outside, 'secret.txt'), 'SECRET');
  await kit(join(f.home, '.claude/skills/kit'), outside); await kit(join(f.home, '.config/opencode/skills/kit'), outside);
  await writeFile(join(f.home, '.config/opencode/skills/kit/reference/guide.md'), 'Another guide\n');
  await mkdir(join(f.home, '.codex/skills/huge'), { recursive: true }); await writeFile(join(f.home, '.codex/skills/huge/SKILL.md'), '# Huge\n');
  await writeFile(join(f.home, '.codex/skills/huge/photo.webp'), ''); await truncate(join(f.home, '.codex/skills/huge/photo.webp'), 65 * 1024 * 1024);
  const r = await importAll(f.adapters, f.master);
  assert.ok(r.differ.includes('skill:kit'), 'same SKILL.md, different reference file');
  assert.ok(!r.added.includes('skill:huge'));
  assert.ok(r.onlyIn.codex.some(n => /huge.*64 MB/.test(n)), 'the hub says why it left it');
  assert.equal(await f.master.skill('huge'), null);
});
