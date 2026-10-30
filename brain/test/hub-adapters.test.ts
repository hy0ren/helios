import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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

test('helios-secret-exec reads Keychain items at launch and passes them only as env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'secret-exec-'));
  // A stand-in for macOS `security`: answers find-generic-password -s helios -a <item> -w.
  await writeFile(join(dir, 'security'), '#!/bin/sh\n[ "$1 $2 $3" = "find-generic-password -s helios" ] && [ "$4" = "-a" ] && [ "$6" = "-w" ] || exit 2\necho "value-of-$5"\n');
  await chmod(join(dir, 'security'), 0o755);
  const script = fileURLToPath(new URL('../../tools/secret-exec/helios-secret-exec.sh', import.meta.url));
  const out = execFileSync('/bin/bash', [script, 'GITHUB_TOKEN=mcp-github-GITHUB_TOKEN', '--', '/bin/sh', '-c', 'echo "$GITHUB_TOKEN|$0"'], { env: { PATH: `${dir}:/usr/bin:/bin` }, encoding: 'utf8' });
  assert.equal(out.trim(), 'value-of-mcp-github-GITHUB_TOKEN|/bin/sh');
  assert.throws(() => execFileSync('/bin/bash', [script, 'BAD', '--', '/bin/true'], { env: { PATH: `${dir}:/usr/bin:/bin` }, stdio: 'pipe' }));
});
