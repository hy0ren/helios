// Task 13: the tool hub's MCP servers and skills in the harness; outward actions wait for an approval in Helios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMcpTools } from '../src/harness/mcp-client.ts';
import { createSkills, skillTool } from '../src/harness/skills.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';
import { createApprovals } from '../src/approvals.ts';
import { createPolicy } from '../src/policy.ts';
import { EventLog } from '../src/log.ts';
import { Vault } from '../src/vault.ts';
import type { Tool } from '../src/harness/tools/index.ts';

const sdk = (p: string) => import.meta.resolve(`@modelcontextprotocol/sdk/${p}`), zod = import.meta.resolve('zod');
async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'harness-mcp-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const ran = join(dir, 'ran.log'), server = join(dir, 'server.mjs');
  // A small stdio MCP server: echo (marked read-only by the hub), run_query (exec) and send_message (outward: send).
  await writeFile(server, `import { McpServer } from ${JSON.stringify(sdk('server/mcp.js'))};
import { StdioServerTransport } from ${JSON.stringify(sdk('server/stdio.js'))};
import { z } from ${JSON.stringify(zod)};
import { appendFileSync } from 'node:fs';
const s = new McpServer({ name: 'fake', version: '1.0.0' });
const text = t => ({ content: [{ type: 'text', text: t }] });
s.registerTool('echo', { description: 'Echo text', inputSchema: { q: z.string() } }, async (a) => text('echo: ' + JSON.stringify(a)));
s.registerTool('run_query', { description: 'Run a query', inputSchema: {} }, async () => { appendFileSync(${JSON.stringify(ran)}, 'query\\n'); return text('rows'); });
s.registerTool('send_message', { description: 'Send a message', inputSchema: {} }, async () => { appendFileSync(${JSON.stringify(ran)}, 'sent\\n'); return text('sent'); });
await s.connect(new StdioServerTransport());
`);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), policy = createPolicy(log);
  policy.setAgentLookup(id => (id === 'helios' ? { id: 'helios', builtin: false, limits: {} } : undefined));
  const approvals = createApprovals({ log, agents: { get: () => undefined, patch: async () => 'unknown' } as never });
  const servers = { fake: { command: process.execPath, args: [server], readOnly: ['echo'], actions: { send_message: 'send' } } };
  const mcp = createMcpTools({ servers: async () => servers as never, secretExec: '/nonexistent/secret-exec', approvals, policy });
  t.after(() => mcp.close());
  const tools: Tool[] = [];
  await mcp.refresh(tools);
  const read = async () => (await import('node:fs/promises')).readFile(ran, 'utf8').catch(() => '');
  return { dir, vault, log, tools, approvals, read };
}
const projectSessionId = 'chat-12345678-1234-1234-1234-123456789abc';
const harnessCtx = (o: { mode?: string; answer?: 'allow' | 'deny'; asked?: any[]; emitted?: any[] } = {}) => ({
  signal: new AbortController().signal, session: { id: projectSessionId, cwd: '/w', dirs: [], backend: 'Auto', mode: o.mode ?? 'default', sensitivity: 'cloud' },
  history: [], emit: async (e: any) => { o.emitted?.push(e); }, getSensitivity: () => 'cloud', updateSensitivity: async () => {},
  waitPermission: async (c: any) => { o.asked?.push(c); return o.answer ?? 'allow'; }, readNote: async () => { throw new Error('x'); }, denied: () => {}, runTool: async () => ({}) }) as any;
const permissions = { check: async (tool: Tool, _i: unknown, c: any) => (c.mode === 'plan' && tool.risk !== 'read' ? 'deny' as const : tool.risk === 'read' ? 'allow' as const : 'ask' as const) };

test("a hub server's tools appear as mcp__<server>__<tool>, read-only only where the hub says, and run under permissions", async t => {
  const f = await setup(t);
  assert.deepEqual(f.tools.map(x => [x.name, x.risk]).sort(), [['mcp__fake__echo', 'read'], ['mcp__fake__run_query', 'exec'], ['mcp__fake__send_message', 'exec']]);
  const run = createDispatcher({ tools: f.tools, permissions });
  const echo = await run('mcp__fake__echo', { q: 'hi' }, harnessCtx()) as any;
  assert.deepEqual([echo.ok, echo.output], [true, 'echo: {"q":"hi"}']);
  const asked: any[] = [];
  assert.equal((await run('mcp__fake__run_query', {}, harnessCtx({ asked, answer: 'deny' })) as any).ok, false);
  assert.equal(asked.length, 1, 'an exec tool asks first'); assert.equal(await f.read(), '', 'denied: never ran');
  assert.equal((await run('mcp__fake__run_query', {}, harnessCtx({ answer: 'allow' })) as any).output, 'rows');
});

test('an outward action never runs until Daniel decides in Helios; the CLI prompt is not used, and plan mode refuses it', async t => {
  const f = await setup(t);
  const run = createDispatcher({ tools: f.tools, permissions });
  const asked: any[] = [], emitted: any[] = [];
  const pending = run('mcp__fake__send_message', { to: 'alex', text: 'hi' }, harnessCtx({ asked, emitted })) as Promise<any>;
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 10));
  const [p] = f.approvals.pending();
  assert.deepEqual([p.agent, p.action], ['helios', 'send']); assert.match(p.detail, /send_message/);
  assert.equal(asked.length, 0, 'no y/n in the terminal: only the app or phone can approve');
  assert.ok(emitted.some(e => e.t === 'approval' && e.action === 'send'), 'the CLI shows it is waiting for Helios');
  const alerts = (await f.log.all()).filter(e => e.type === 'notify');
  assert.deepEqual(alerts.map(({ title, detail, link }) => ({ title, detail, link })), [
    { title: 'Project turn needs approval', detail: 'Open Helios to review the request.', link: ['chats', projectSessionId] },
  ]);
  assert.doesNotMatch(JSON.stringify(alerts), /send_message|alex|\/w/);

  await new Promise(r => setTimeout(r, 50)); assert.equal(await f.read(), '', 'not run while waiting');
  await f.approvals.decide(p.id, { decision: 'approve' });
  assert.equal((await pending).output, 'sent'); assert.equal(await f.read(), 'sent\n');
  const denied = run('mcp__fake__send_message', {}, harnessCtx()) as Promise<any>;
  for (let i = 0; i < 200 && !f.approvals.pending().length; i++) await new Promise(r => setTimeout(r, 10));
  await f.approvals.decide(f.approvals.pending()[0].id, { decision: 'deny' });
  assert.deepEqual([(await denied).ok, (await denied).output], [false, 'Not approved in Helios: send']);
  assert.equal((await run('mcp__fake__send_message', {}, harnessCtx({ mode: 'plan' })) as any).ok, false);
  assert.equal(await f.read(), 'sent\n', 'ran exactly once');
});

test("a skill is listed by name and description, and its body reaches the model only when loaded", async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skills-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await mkdir(join(vault.root, 'Tools/skills/release-notes'), { recursive: true });
  await writeFile(join(vault.root, 'Tools/skills/release-notes/SKILL.md'), '---\nname: release-notes\ndescription: Write release notes from the git log\n---\nSECRET STEPS: group by feature.\n');
  const skills = createSkills({ vault });
  assert.deepEqual(await skills.list(), [{ name: 'release-notes', description: 'Write release notes from the git log' }]);
  const prompts: string[] = [];
  const factory = createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true, skills,
    claude: async function* (o) { prompts.push(o.prompt); yield { kind: 'text' as const, text: '{"final":"ok"}' }; yield { kind: 'done' as const }; } });
  const config = { id: 'c', cwd: dir, dirs: [], backend: 'Claude', mode: 'default', sensitivity: 'cloud' } as any;
  for await (const _ of (await factory(config)).turn([], 'notes please', harnessCtx())) {}
  assert.match(prompts[0], /release-notes: Write release notes from the git log/); assert.ok(!prompts[0].includes('SECRET STEPS'));
  const loaded = await skillTool(skills).run({ name: 'release-notes' }, { cwd: dir, dirs: [], signal: new AbortController().signal });
  assert.match(loaded.output, /SECRET STEPS/);
  assert.equal((await skillTool(skills).run({ name: '../x' }, { cwd: dir, dirs: [], signal: new AbortController().signal })).ok, false);
});

test('load_skill lists a folder skill\'s files and reads one text file inside it, nothing outside', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'skills-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const kit = join(vault.root, 'Tools/skills/kit');
  await mkdir(join(kit, 'reference'), { recursive: true }); await mkdir(join(kit, 'assets')); await mkdir(join(vault.root, 'Tools/skills/other'));
  await writeFile(join(kit, 'SKILL.md'), '---\ndescription: Kit\n---\nRead reference/guide.md first.\n');
  await writeFile(join(kit, 'reference/guide.md'), 'GUIDE TEXT\n'); await writeFile(join(kit, 'assets/pic.bin'), Buffer.from([0, 1, 2]));
  await writeFile(join(vault.root, 'Tools/skills/other/SKILL.md'), 'OTHER\n'); await writeFile(join(dir, 'outside.md'), 'OUTSIDE\n');
  await mkdir(join(vault.root, 'Pillars/Financial'), { recursive: true }); await writeFile(join(vault.root, 'Pillars/Financial/x.md'), 'MONEY\n');
  await symlink(join(vault.root, 'Pillars/Financial/x.md'), join(kit, 'reference/money.md'));
  const tool = skillTool(createSkills({ vault })), ctx = { cwd: dir, dirs: [], signal: new AbortController().signal };
  const run = (input: object) => tool.run(input, ctx) as Promise<{ ok: boolean; output: string }>;
  const body = await run({ name: 'kit' });
  assert.match(body.output, /Read reference\/guide\.md first/); assert.match(body.output, /^- reference\/guide\.md$/m); assert.match(body.output, /^- assets\/pic\.bin$/m);
  assert.doesNotMatch(body.output, /money/, 'a link inside the folder isn\'t listed');
  assert.deepEqual(await run({ name: 'kit', file: 'reference/guide.md' }), { ok: true, output: 'GUIDE TEXT\n' });
  for (const file of ['../other/SKILL.md', '/etc/hosts', '../../../outside.md', 'reference/money.md', 'assets/pic.bin', 'reference', 'missing.md'])
    assert.equal((await run({ name: 'kit', file })).ok, false, file);
  assert.equal((await run({ name: 'kit', file: 'reference/guide.md', extra: 1 })).ok, false);
});
