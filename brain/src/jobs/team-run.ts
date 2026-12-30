import { execFile, spawn } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { EventLog } from '../log.ts';
import { WORKSPACES, type AgentDef, type AgentTool } from '../agents.ts';
import type { JobContext } from '../agent-api.ts';
import type { Runner } from './runner.ts';
import { teamPrompt, type Team, type Teams } from '../harness/teams.ts';

// Background team runs (CLI Task 12). The team works as an agent user in its own workspace, never in Daniel's folder:
// - in: a tar of the project's tracked and untracked (not ignored) files, in a job folder Daniel owns and agents can
//   read; the agent user unpacks it and commits it as the base;
// - out: `git diff` of the workspace, run as the agent user and read by the brain, saved as a patch for Daniel to apply.
// The orchestrator is a job; `delegate` (Helios MCP) starts a member as a child job in the same workspace.
const TOOL: Record<Team['orchestrator']['model'], AgentTool> = { Claude: 'claude', Codex: 'codex', 'Local general': 'local-general', 'Local coder': 'local-coder', Auto: 'claude' };
type Sensitivity = 'cloud' | 'summary' | 'local';
interface Run { team: Team; short: string; ws: string; user: string; root: string }
// What a restarted brain needs to collect a run it lost: written when the run starts, removed once its patch is saved.
interface Left { team: string; ws: string; user: string; root: string }

export function createTeamRuns(d: {
  runner: Pick<Runner, 'startDef' | 'waitEnd' | 'onEnd' | 'isRunning'>; teams: Pick<Teams, 'get'>; log: EventLog; jobsDir: string; dataDir: string;
  makeWorkspace: (id: string, path: string, user: string) => Promise<void>;
  exec: (argv: string[]) => Promise<void>; execOut: (argv: string[]) => Promise<string>;
  sensitivityOf: (cwd: string) => Promise<Sensitivity>;
}) {
  const runs = new Map<string, Run>(), defs = new Map<string, AgentDef>();
  const git = (cwd: string, args: string[]) => promisify(execFile)('git', ['-C', cwd, ...args], { maxBuffer: 64 * 1024 * 1024 }).then(r => r.stdout);
  const as = (user: string, ...argv: string[]) => ['sudo', '-n', '-u', user, ...argv];
  // A definition for this run only (not an agent note); the policy finds it through `agent(id)`.
  // Only the orchestrator may delegate; a member can't start more members.
  const def = (id: string, n: string, tool: AgentTool, ws: string, brief: string, tools: string[]): AgentDef => {
    const a: AgentDef = { id, n, b: 'b-hq', fl: 0, role: n, tool, realm: { workspace: ws, folders: [], tools }, cadence: 'ask', grp: 'ask', builtin: false, limits: {}, paused: false, brief, path: '' };
    defs.set(id, a); return a;
  };

  async function start(o: { team: string; task: string; cwd: string }, overnight?: { matches: (team: Team) => boolean }): Promise<{ jobId: string }> {
    if (typeof o?.task !== 'string' || !o.task.trim() || o.task.length > 20_000 || typeof o.cwd !== 'string' || !o.cwd.startsWith('/')) throw new Error('Give a team, a task and a folder');
    const team = await d.teams.get(o.team);
    if (overnight && !overnight.matches(team)) throw Error('Team changed');
    const cloud = [team.orchestrator.model, ...team.members.map(m => m.model)].some(m => !m.startsWith('Local'));
    const rawRoot = await git(o.cwd, ['rev-parse', '--show-toplevel']).then(s => s.trim(), () => { throw new Error('Background team runs need a git repository'); });
    let root = rawRoot;
    try { root = realpathSync(rawRoot); } catch {}
    if (cloud && (await d.sensitivityOf(root) !== 'cloud' || await d.sensitivityOf(o.cwd) !== 'cloud')) {
      throw new Error('This folder holds local-only data: use a team whose models are all local');
    }
    const user = cloud ? 'helios-agent' : 'helios-agent-local', short = randomUUID().slice(0, 8), ws = `${WORKSPACES}/team-${short}`;
    // In: what git would commit (ignored files, like secrets and builds, stay behind).
    const stage = join(d.jobsDir, `team-${randomUUID()}`), tar = join(stage, 'project.tar');
    await mkdir(stage, { recursive: true, mode: 0o711 });
    try {
      const gone = new Set((await git(root, ['ls-files', '-d', '-z'])).split('\0'));   // deleted but not committed: nothing to pack
      const files = (await git(root, ['ls-files', '-co', '--exclude-standard', '-z'])).split('\0').filter(f => f && !gone.has(f)).map(f => f + '\0').join('');
      await new Promise<void>((ok, bad) => {
        const c = spawn('tar', ['-cf', tar, '--null', '-T', '-'], { cwd: root, stdio: ['pipe', 'ignore', 'ignore'] });
        c.on('error', bad); c.on('close', code => (code === 0 ? ok() : bad(new Error('Could not pack the project')))); c.stdin.end(files);
      });
      await chmod(tar, 0o644);
      await d.makeWorkspace(`team-${short}`, ws, user);
      await d.exec(as(user, '/usr/bin/tar', '-xf', tar, '-C', ws));
    } finally {
      await rm(stage, { recursive: true, force: true }).catch(() => {});
    }
    for (const step of [['init', '-q'], ['add', '-A', '-f'], ['-c', 'user.name=Helios', '-c', 'user.email=helios@localhost', 'commit', '-qm', 'Base', '--allow-empty']])
      await d.exec(as(user, '/usr/bin/git', '-C', ws, ...step));
    const brief = teamPrompt(team).replace('with the task tool', 'with the helios delegate tool (its role and a prompt)')
      + `\nYou and your members share the workspace ${ws}, a copy of Daniel's project. Leave your changes there: Helios turns them into a patch for Daniel.`;
    const orchestrator = def(`team-${short}`, `${team.name} team`, TOOL[team.orchestrator.model], ws, brief, ['delegate', 'notify', 'ask_daniel']);
    try {
      const jobId = await d.runner.startDef(orchestrator, o.task, {
        overnight: !!overnight,
        user, proj: team.name, origin: 'team', onCreate: id => {
          runs.set(id, { team, short, ws, user, root });
          mkdirSync(runsDir, { recursive: true, mode: 0o700 });
          writeFileSync(join(runsDir, `${id}.run.json`), JSON.stringify({ team: team.name, ws, user, root } satisfies Left), { mode: 0o600 });
        },
      });
      return { jobId };
    } catch (e) { defs.delete(orchestrator.id); throw e; }
  }

  // Out: the workspace's changes as a patch (read as the agent user), saved where only Daniel can read it. Then the
  // workspace goes; if collecting fails it stays (and its record with it) so Daniel, or the next restart, can recover it.
  const runsDir = join(d.dataDir, 'team-runs');
  async function collect(jobId: string, run: Left): Promise<void> {
    try {
      await d.exec(as(run.user, '/usr/bin/git', '-C', run.ws, 'add', '-A'));
      const patch = await d.execOut(as(run.user, '/usr/bin/git', '-C', run.ws, 'diff', '--cached', '--binary', 'HEAD'));
      if (!patch.trim()) await d.log.append({ type: 'notify', tone: 'info', source: 'job', title: `${run.team} team made no changes`, link: ['command', 'jobs'] });
      else {
        const file = join(runsDir, `${jobId}.patch`);
        await mkdir(runsDir, { recursive: true, mode: 0o700 });
        await writeFile(file, patch, { mode: 0o600, flag: 'wx' });
        await d.log.append({ type: 'notify', tone: 'done', source: 'job', title: `${run.team} team: changes ready to review`,
          detail: `Review the patch, then apply it with: git -C ${run.root} apply ${file}`, link: ['command', 'jobs'] });
      }
      await d.exec(as(run.user, '/bin/rm', '-rf', run.ws));
      await rm(join(runsDir, `${jobId}.run.json`), { force: true });
    } catch (e) { await d.log.append({ type: 'warn', title: `${run.team} team: couldn't collect its changes`, detail: (e as Error).message }).catch(() => {}); }
  }

  d.runner.onEnd(jobId => {
    const run = runs.get(jobId); if (!run) return;
    runs.delete(jobId);
    const prefix = `team-${run.short}`;
    for (const id of [...defs.keys()]) if (id === prefix || id.startsWith(`${prefix}-`)) defs.delete(id);
    void collect(jobId, { team: run.team.name, ws: run.ws, user: run.user, root: run.root });
  });

  // After a brain restart: the runner has already failed the interrupted jobs, so whatever their workspaces hold
  // is collected as a patch and the workspaces are removed. Run once at startup, before new runs begin.
  async function recover(): Promise<number> {
    let n = 0;
    for (const f of (await readdir(runsDir).catch(() => [] as string[])).filter(f => f.endsWith('.run.json'))) {
      const rec = JSON.parse(await readFile(join(runsDir, f), 'utf8').catch(() => 'null')) as Left | null;
      if (!rec?.ws?.startsWith(`${WORKSPACES}/team-`)) { await rm(join(runsDir, f), { force: true }); continue; }
      await collect(f.slice(0, -'.run.json'.length), rec); n++;
    }
    return n;
  }

  async function delegate(c: JobContext, a: any): Promise<Record<string, unknown>> {
    const run = runs.get(c.jobId);
    if (!run) return { status: 'error', reason: 'delegate works only in a team run' };
    if (!d.runner.isRunning(c.jobId)) return { status: 'error', reason: 'The orchestrator has stopped' };
    const member = run.team.members.find(m => m.role === a?.role);
    if (!member) return { status: 'error', reason: `No member ${String(a?.role)}. Members: ${run.team.members.map(m => m.role).join(', ')}` };
    if (typeof a.prompt !== 'string' || !a.prompt.trim() || a.prompt.length > 100_000) return { status: 'error', reason: 'Give the member a prompt' };
    const slug = member.role.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const agent = def(`team-${run.short}-${slug}`, `${run.team.name} ${member.role}`, TOOL[member.model], run.ws,
      `You are the ${member.role} on the ${run.team.name} team, working in ${run.ws} (a copy of Daniel's project). Do what you're asked there, then answer with what you did.`, ['notify', 'ask_daniel']);
    const id = await d.runner.startDef(agent, a.prompt, { user: run.user, parent: c.jobId, proj: run.team.name,
      requester: c.agent.n, title: member.role });
    const end = await d.runner.waitEnd(id);
    return end.outcome === 'done' ? { status: 'ok', answer: end.text ?? '(no answer)' } : { status: 'error', reason: end.detail ?? `${member.role} stopped` };
  }

  return { start, delegate, recover, agent: (id: string) => defs.get(id) };
}
export type TeamRuns = ReturnType<typeof createTeamRuns>;
