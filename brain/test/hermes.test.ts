import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';
import { createPolicy } from '../src/policy.ts';
import { createAgents } from '../src/agents.ts';
import { createApprovals } from '../src/approvals.ts';
import { createAgentApi } from '../src/agent-api.ts';
import { launchSpec } from '../src/jobs/launch.ts';
import { linkHermesSkills } from '../src/hub/sync.ts';

const SCRIPT = fileURLToPath(new URL('../../ops/hermes.sh', import.meta.url));

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'hermes-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), agents = createAgents({ vault, log });
  await agents.seed(); await agents.load();
  const events: HeliosEvent[] = []; log.on(e => events.push(e));
  return { dir, vault, log, agents, events };
}

test('Hermes is seeded sandboxed: cloud folders only, not builtin, installs never', async () => {
  const { agents } = await setup();
  const h = agents.get('hermes')!;
  assert.equal(h.tool, 'hermes');
  assert.equal(h.b, 'b-hermes');
  assert.equal(h.builtin, false);
  assert.equal(h.limits.install, 'deny');
  assert.ok(h.realm.folders.length > 0);
});

test('Hermes realm folders cannot include a local folder', async () => {
  const { agents } = await setup();
  const realm = { ...agents.get('hermes')!.realm };
  assert.equal(await agents.patch('hermes', { realm: { ...realm, folders: ['Projects', 'People'] } }), 'local-folder');
  assert.equal(await agents.patch('hermes', { realm: { ...realm, folders: ['Projects', 'pillars/financial/Accounts'] } }), 'local-folder');
  assert.ok(!agents.get('hermes')!.realm.folders.includes('People'));
  assert.notEqual(await agents.patch('hermes', { realm: { ...realm, folders: ['Projects', 'Knowledge'] } }), 'local-folder');
});

test('a Hermes vault_read of a People note is denied without asking, and the refusal is logged', async () => {
  const { vault, log, agents, events } = await setup();
  await vault.write('People/Alex.md', { id: 'p-alex', type: 'person', sensitivity: 'local', source: { kind: 'vault', ref: 'x' } } as never, 'Private.\n');
  const approvals = createApprovals({ log, agents });
  const policy = createPolicy(log); policy.setAgentLookup(id => agents.get(id));
  const api = createAgentApi({ vault, log, policy, approvals });
  const r = await api.handle('vault_read', { path: 'People/Alex.md' }, { jobId: 'job-1', agent: agents.get('hermes')!, target: 'hermes' });
  assert.equal(r?.status, 'denied');
  assert.equal(approvals.pending().length, 0);
  const refusal = events.find(e => e.type === 'action' && e.agent === 'hermes' && e.outcome === 'fail');
  assert.ok(refusal, 'refusal logged');
  assert.ok(!JSON.stringify(refusal).includes('Alex'), 'the log names the folder, not the note');
});

test('the Hermes config has only the Helios MCP server and no terminal or skills hub', async () => {
  const { stdout } = await promisify(execFile)('bash', [SCRIPT, 'config']);
  const cfg = parse(stdout);
  assert.deepEqual(Object.keys(cfg.mcp_servers), ['helios']);
  assert.equal(cfg.model.provider, 'custom');
  assert.match(cfg.model.base_url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
  const toolsets = Object.values(cfg.platform_toolsets).flat() as string[];
  assert.ok(toolsets.length && !toolsets.includes('terminal') && !toolsets.includes('skills_hub'), 'terminal and skills hub toolsets are off');
  assert.ok(!/skills_hub/.test(stdout.replace(/^#.*$/gm, '')), 'no skills hub anywhere in the config');
  assert.deepEqual(cfg.skills.external_dirs, ['/Users/Shared/Helios/hermes-skills']);
});

test('a Hermes job runs as helios-agent with the task in a job file, never in argv', async () => {
  const { agents } = await setup();
  const spec = launchSpec(agents.get('hermes')!, 'hermes', 'Find three papers on lactate', { jobDir: '/tmp/j', token: 'secret-token', url: 'http://127.0.0.1:4100', mcp: { command: 'node', args: ['m.ts'] } });
  assert.deepEqual(spec.args.slice(0, 4), ['-n', '-u', 'helios-agent', '-H']);
  assert.ok(spec.args.includes('hermes') && spec.args.includes('chat'));
  assert.ok(!spec.args.join(' ').includes('lactate') && !spec.args.join(' ').includes('secret-token'));
  assert.match(spec.files['task.md'], /Find three papers on lactate/);
  assert.equal(spec.env.HELIOS_JOB_TOKEN, 'secret-token');
});

test('Hermes gets only the hub skills linked to it; unlinked copies are removed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hermes-skills-'));
  await mkdir(join(dir, 'stale')); await writeFile(join(dir, 'stale/SKILL.md'), 'old');
  const hub = await mkdtemp(join(tmpdir(), 'hub-skills-'));
  for (const n of ['pdf', 'research', 'deploy']) { await mkdir(join(hub, n)); await writeFile(join(hub, n, 'SKILL.md'), `# ${n}`); }
  await mkdir(join(hub, 'pdf/reference')); await writeFile(join(hub, 'pdf/reference/tables.md'), 'Tables');
  await mkdir(join(dir, 'pdf/reference'), { recursive: true }); await writeFile(join(dir, 'pdf/reference/old.md'), 'old');
  const master = { skillDir: async (n: string) => join(hub, n) };
  await linkHermesSkills({ master, dir, linked: ['pdf', 'research', 'missing'] });
  assert.deepEqual((await readdir(dir)).sort(), ['pdf', 'research']);
  assert.equal(await readFile(join(dir, 'pdf/SKILL.md'), 'utf8'), '# pdf');
  assert.equal(await readFile(join(dir, 'pdf/reference/tables.md'), 'utf8'), 'Tables', 'the whole folder');
  assert.deepEqual(await readdir(join(dir, 'pdf/reference')), ['tables.md'], 'the folder is the hub\'s: it matches the master exactly');
});
