import { spawn as nodeSpawn, execFile, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { EventLog, HeliosEvent } from '../log.ts';
import type { Agents, AgentDef, AgentTool } from '../agents.ts';
import type { AgentControl } from '../agent-control.ts';
import { launchSpec, selectedModel, parseEvent, notInstalled, AGENT_USERS, type McpCommand } from './launch.ts';
import { foldJobs, type JobRecord } from './store.ts';
import { localDay, localClock } from '../dates.ts';
import { overlappingPath, relativeEdit, workspacePath, workspaceScope } from './coordination.ts';
import type { LocalEndpoint } from '../omlx.ts';

type Spawn = (cmd: string, args: string[], opts: SpawnOptions) => ChildProcess;
type Execution = NonNullable<HeliosEvent['execution']>;
type StartOptions = { overnight?: boolean; watch?: boolean; user?: string; parent?: string; proj?: string; onCreate?: (id: string) => void;
  origin?: Execution['origin']; requester?: string; requestedByJob?: string; title?: string; beforeStart?: (live: () => boolean) => Promise<boolean> };
interface Running {
  overnight?: boolean;
  watch?: boolean;   // a standing watch's check (watches.ts): it only looks, and its question stays out of the log
  id: string; agent: AgentDef; task: string; proj?: string; needs?: 'claude' | 'codex';
  phase: 'starting' | 'waiting' | 'workspace' | 'slot' | 'running' | 'ending';
  target?: AgentTool; child?: ChildProcess; closed?: Promise<void>; token?: string; end?: Promise<void>;
  user?: string; parent?: string; final?: string; jobDir?: string;   // team runs (CLI Task 12): run-as user, the orchestrator's job, the last answer
  execution: Execution; title: string; workspace: string; workspaceBlocker?: string; beforeStart?: StartOptions['beforeStart']; timer?: NodeJS.Timeout;
}
export interface JobEnd { outcome: 'done' | 'fail' | 'cancel'; detail?: string; text?: string }
export interface RunnerDeps {
  log: EventLog; agents: Pick<Agents, 'get' | 'load'>;
  caps: { capped(t: 'claude' | 'codex'): boolean; hit(t: 'claude' | 'codex', resetsAt?: string): void };
  jobsDir: string; url: string; mcp: McpCommand; localEndpoint?: (role: 'general' | 'coder') => LocalEndpoint | null;
  spawn?: Spawn; exec?: (argv: string[]) => Promise<void>;
  claudeToken?: () => Promise<string | null>; // .env's long-lived subscription token, if Daniel set one
  guard?: string[]; // folders the agents read (job configs, the MCP server): each must be Daniel's and writable only by him
  agentControl?: AgentControl;
}

export function createRunner(d: RunnerDeps) {
  const spawn = d.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, args, opts));
  const exec = d.exec ?? (async ([cmd, ...args]) => { await promisify(execFile)(cmd, args); });
  const active = new Map<string, Running>(), tokens = new Map<string, string>();
  const resuming = new Set<string>();
  const ended: ((jobId: string, end: JobEnd) => void)[] = [];
  const waiters = new Map<string, ((e: JobEnd) => void)[]>(), results = new Map<string, JobEnd>();

  const privateTask = (r: Running) => r.overnight || r.watch || r.execution.origin === 'comms' || r.execution.origin === 'crew';
  const event = (r: Running, e: Partial<HeliosEvent>) => d.log.append({ type: 'run', jobId: r.id, agent: r.agent.id, by: r.agent.n, ...e,
    title: r.overnight ? 'Overnight task' : r.title, execution: { ...r.execution, ...e.execution },
    ...(privateTask(r) ? { detail: undefined, steps: undefined, touched: undefined } : {}),
    ...(r.watch ? { link: ['briefing', 'watches'] } : r.overnight ? { link: ['briefing', 'overnight'] } : {}),
  });
  function running(agent: AgentDef, task: string, opts: StartOptions & { id?: string; needs?: Running['needs']; attempt?: number } = {}): Running {
    const workspace = workspacePath(agent.realm.workspace), inherited = opts.parent ? active.get(opts.parent)?.overnight : opts.overnight;
    return { id: opts.id ?? `job-${randomUUID()}`, agent, task, title: opts.watch ? 'Watch check' : opts.title ?? task, proj: opts.proj ?? (opts.parent ? active.get(opts.parent)?.proj : undefined), user: opts.user, parent: opts.parent,
      overnight: inherited, watch: opts.watch,
      // A watch waits for its own agent's limit: it never moves to another model.
      needs: opts.watch && agent.grp !== 'always' && (agent.tool === 'claude' || agent.tool === 'codex') ? agent.tool : opts.needs, phase: 'starting', workspace, beforeStart: opts.beforeStart,
      execution: { origin: opts.origin ?? (opts.watch ? 'watch' : inherited ? 'overnight' : opts.parent ? 'delegated' : 'job'), parent: opts.parent, requester: opts.requester ?? 'Daniel',
        parentAttempt: opts.parent ? active.get(opts.parent)?.execution.attempt : undefined,
        requestedByJob: opts.requestedByJob, scope: workspaceScope(workspace), attempt: opts.attempt } };
  }
  function ancestor(id: string, r: Running): boolean {
    for (let parent = r.parent; parent; parent = active.get(parent)?.parent) if (parent === id) return true;
    return false;
  }
  function busy(r: Running) {
    // A watch only reads, so it neither waits for a workspace nor holds one.
    return d.agentControl && !r.watch && [...active.values()].find(other => other !== r && !other.watch && !['workspace', 'waiting'].includes(other.phase) &&
      overlappingPath(r.workspace, other.workspace) && !ancestor(other.id, r) && !ancestor(r.id, other));
  }
  async function recent(): Promise<HeliosEvent[]> {
    const now = new Date(), y = new Date(now); y.setDate(y.getDate() - 1);
    return [...await d.log.day(localDay(y)), ...await d.log.day(localDay(now))];
  }

  // grp 'always' agents stay local; `needs` waits for its target; otherwise a capped Claude/Codex falls back to the local coder.
  function target(r: Running): AgentTool | 'wait' {
    if (r.needs) return d.caps.capped(r.needs) ? 'wait' : r.needs;
    const tool = r.agent.tool;
    if (r.agent.grp === 'always') return tool === 'local-coder' ? 'local-coder' : 'local-general';
    if ((tool === 'claude' || tool === 'codex') && d.caps.capped(tool)) return 'local-coder';
    return tool;
  }

  async function terminate(r: Running) {
    const child = r.child;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM'); // sudo relays it to the agent CLI
    const timer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); }, 5000);
    timer.unref();
    try { await r.closed; } finally { clearTimeout(timer); }
  }

  function finish(r: Running, outcome: JobEnd['outcome'], detail?: string, stopChild = false, limit?: Execution['limit']): Promise<void> {
    if (r.end) return r.end;
    r.phase = 'ending';
    clearTimeout(r.timer);
    if (r.token) tokens.delete(r.token);
    r.token = undefined;
    r.end = (async () => {
      const members = [...active.values()].filter(c => c.parent === r.id);
      const stoppingMembers = Promise.allSettled(members.map(c => finish(c, outcome === 'fail' ? 'fail' : 'cancel', detail, true)));
      let end: JobEnd = { outcome, ...(detail ? { detail } : {}), ...(r.final ? { text: r.final } : {}) };
      try {
        await event(r, { outcome, tool: r.target, ...(detail ? { detail } : {}), ...(limit ? { execution: { limit } } : {}) });
      } catch (error) {
        end = { outcome: 'fail', detail: 'The job could not record its result' };
        throw error;
      } finally {
        try {
          await Promise.all([stoppingMembers, stopChild ? terminate(r) : r.closed]);
        } finally {
          if (r.jobDir) { const dir = r.jobDir; r.jobDir = undefined; await rm(dir, { recursive: true, force: true }).catch(() => {}); }
          active.delete(r.id);
          const wait = waiters.get(r.id); waiters.delete(r.id);
          if (wait) wait.forEach(fn => fn(end));
          else if (r.parent) {
            results.set(r.id, end);
            while (results.size > 500) results.delete(results.keys().next().value!);
            setTimeout(() => { results.delete(r.id); }, 5 * 60_000).unref();
          }
          for (const fn of ended) { try { fn(r.id, end); } catch { /* a listener never blocks the job's end */ } }
          void tick().catch(() => console.error('helios: could not start a queued agent job'));
        }
      }
      // A team member reports to its orchestrator. Standalone jobs notify Daniel when they finish or fail.
      if (outcome !== 'cancel' && !r.parent && !r.watch) await d.log.append({ type: 'notify', tone: outcome === 'done' ? 'done' : 'warn', source: 'job', by: r.agent.n,
        title: `${r.agent.n} ${outcome === 'done' ? 'finished' : 'stopped'}${r.overnight ? ' overnight work' : ': ' + r.title}`,
        ...(detail && !privateTask(r) ? { detail } : {}), link: r.overnight ? ['briefing', 'overnight'] : ['command', 'jobs'] });
    })();
    return r.end;
  }

  async function start(r: Running): Promise<void> {
    active.set(r.id, r);
    const t = target(r);
    if (t === 'wait') {
      if (r.phase !== 'waiting') {
        r.phase = 'waiting';
        try { await event(r, { outcome: 'run', prog: 'Waiting on limit', proj: r.proj, needs: r.needs, tool: r.needs }); }
        catch (error) { if (!r.end) active.delete(r.id); throw error; }
      }
      return;
    }
    const blocker = busy(r);
    if (blocker) {
      if (r.phase !== 'workspace' || r.workspaceBlocker !== blocker.id) {
        r.phase = 'workspace';
        r.workspaceBlocker = blocker.id;
        try { await event(r, { outcome: 'run', prog: 'Waiting for workspace', proj: r.proj, tool: t, execution: { blockedBy: blocker.id } }); }
        catch (error) { if (!r.end) active.delete(r.id); throw error; }
      }
      return;
    }
    r.phase = 'starting'; r.target = t;
    const startFailure = 'The agent could not start. Is the helios-agent user set up?';
    const token = randomBytes(32).toString('hex');
    let child: ChildProcess, input: string, missing: string, secret: string | null = null;
    try {
      if (r.beforeStart) {
        r.phase = 'slot';
        await event(r, { outcome: 'run', prog: 'Waiting for crew capacity', proj: r.proj, tool: t, model: selectedModel(r.agent, t) });
        if (r.end) return r.end;
        if (!await r.beforeStart(() => !r.end)) return finish(r, 'cancel');
        if (r.end) return r.end;
        r.beforeStart = undefined;
        r.phase = 'starting';
      }
      r.execution.routeReason = r.needs ? 'Required provider' : r.agent.grp === 'always' ? 'Local background work' :
        t !== r.agent.tool ? 'Provider limit reached. Using local coder.' : 'Selected agent provider';
      await event(r, { outcome: 'run', tool: t, model: selectedModel(r.agent, t), proj: r.proj, needs: r.needs });
      const endpoint = t === 'local-coder' || t === 'local-general' ? d.localEndpoint?.(t === 'local-coder' ? 'coder' : 'general') : undefined;
      // Job prompts can grow to include private workspace files and tool results.
      if (endpoint && typeof endpoint !== 'string') return finish(r, 'fail', 'Background jobs need a loaded llama.cpp model for this role because they may read private data.');
      // /Users/Shared is world-writable: a folder an agent user created first could swap the MCP gatekeeper or job configs.
      for (const dir of [...(d.guard ?? []), d.jobsDir]) {
        const s = await lstat(dir).catch(() => null);
        if (r.end) return r.end;
        if (s && (!s.isDirectory() || (s.uid !== process.getuid!() && s.uid !== 0) || (s.mode & 0o022))) {
          return finish(r, 'fail', `${dir} is not safe: it must be yours or root's, and writable only by its owner`);
        }
      }
      const jobDir = join(d.jobsDir, `${r.id}-${randomUUID().slice(0, 8)}`); // Resume gets a fresh launch directory.
      // An unreadable .env leaves Claude to its own saved login.
      if (t === 'claude') secret = await d.claudeToken?.().catch(() => null) ?? null;
      const spec = launchSpec(r.agent, t, r.task, { jobDir, token, url: d.url, mcp: d.mcp, localUrl: endpoint, user: r.user, claudeToken: secret, watch: r.watch });
      // Job configs hold no secrets; helios-agent must be able to read them, so they live outside Daniel's home.
      await mkdir(d.jobsDir, { recursive: true, mode: 0o755 });
      await mkdir(jobDir, { mode: 0o755 }); // never a folder that already exists
      r.jobDir = jobDir;
      for (const [name, text] of Object.entries(spec.files)) await writeFile(join(jobDir, name), text, { mode: 0o644, flag: 'wx' });
      if (r.end) { const dir = r.jobDir; r.jobDir = undefined; await rm(dir, { recursive: true, force: true }).catch(() => {}); return r.end; }
      if (workspacePath(r.agent.realm.workspace) !== r.workspace) {
        return finish(r, 'fail', 'The workspace changed while this job was waiting. Check the agent’s workspace before retrying.');
      }
      child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'] });
      input = spec.input; missing = notInstalled(spec);
    } catch {
      if (r.jobDir) { const dir = r.jobDir; r.jobDir = undefined; await rm(dir, { recursive: true, force: true }).catch(() => {}); }
      return finish(r, 'fail', startFailure);
    }
    r.child = child;
    r.closed = new Promise(resolve => child.once('close', () => resolve()));
    r.phase = 'running';
    const budget = d.agentControl?.limits();
    const stopOnBudget = (limit: NonNullable<Execution['limit']>, detail: string) => {
      chain = chain.then(() => finish(r, 'fail', detail, true, limit)).catch(reportEndFailure);
    };
    if (budget) {
      r.timer = setTimeout(() => stopOnBudget('runtime', 'Execution exceeded its runtime budget.'), budget.minutes * 60_000);
      r.timer.unref();
    }
    r.token = token; tokens.set(token, r.id);
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
    child.stderr?.resume(); // never relayed: it can hold workspace paths and prompts
    let ended: { ok: boolean; message?: string } | undefined, buffer = '', chain: Promise<unknown> = Promise.resolve();
    let stepCount = 0, repeatCount = 0, lastCall: string | undefined, budgetTripped = false, discardLine = false;
    child.stdout?.setEncoding('utf8');
    const handleLine = (raw: string) => {
      const line = (secret ? raw.replaceAll(secret, '[token]') : raw).replaceAll(token, '[token]'); // an agent may print it; the log never holds it
      if (r.phase !== 'running' || budgetTripped) return;
      if (t === 'hermes') {
        if ((r.final?.length ?? 0) < 100_000) r.final = ((r.final === undefined ? '' : r.final + '\n') + line.replace(/\r$/, '')).slice(0, 100_000);
        return;
      }
      if (!line.trim()) return;
      let parsed;
      try { parsed = parseEvent(t, JSON.parse(line)); } catch { return; }
      const at = new Date(), stamp = localClock(at);
      for (const [i, [summary, touched]] of parsed.steps.entries()) {
        const paths = touched.flatMap(path => relativeEdit(r.workspace, path) ?? []);
        const call = parsed.calls?.[i];
        repeatCount = call !== undefined && call === lastCall ? repeatCount + 1 : 1;
        lastCall = call;
        stepCount++;
        chain = chain.then(() => {
          if (r.phase === 'running') return event(r, { steps: [[stamp, summary]], touched,
            execution: { toolSteps: 1, paths: privateTask(r) ? undefined : paths, ...(parsed.check === 'passed' ? { passed: 1 } : parsed.check === 'failed' ? { failed: 1 } : {}) } });
        }).catch(() => { console.error('helios: could not record job progress', r.id); });
        if (budget && (stepCount >= budget.steps || repeatCount >= budget.repeats)) {
          budgetTripped = true;
          if (stepCount >= budget.steps) stopOnBudget('steps', 'Execution reached its tool step budget.');
          else stopOnBudget('repeats', 'Execution repeated the same tool step too many times.');
          return;
        }
      }
      if (parsed.usage) r.execution.usage = parsed.usage;
      if (parsed.text) r.final = parsed.text.slice(0, 100_000);
      if (parsed.end) {
        ended = parsed.end;
        if (!parsed.end.ok && parsed.end.cap && (t === 'claude' || t === 'codex')) d.caps.hit(t, parsed.end.cap.resetsAt);
      }
    };
    child.stdout?.on('data', (chunk: string) => {
      buffer += chunk;
      let i: number;
      while ((i = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        if (!discardLine && line.length <= 512 * 1024) handleLine(line);
        discardLine = false;
      }
      if (buffer.length > 512 * 1024) { buffer = ''; discardLine = true; }
    });
    const reportEndFailure = () => { console.error('helios: could not record job result', r.id); };
    child.on('error', () => { chain = chain.then(() => finish(r, 'fail', startFailure)).catch(reportEndFailure); });
    child.on('close', code => {
      if (!discardLine && buffer.trim()) handleLine(buffer); // a final line with no trailing newline
      buffer = '';
      chain = chain.then(() => {
        if (ended?.ok || (!ended && code === 0 && t !== 'claude' && t !== 'codex')) return finish(r, 'done');
        return finish(r, 'fail', ended?.message ?? (code === 127 ? missing : 'The agent stopped unexpectedly'));
      }).catch(reportEndFailure);
    });
  }

  async function createJob(o: { agent: string; task: string; project?: string; needs?: 'claude' | 'codex' }, overnight?: { matches: (agent: AgentDef) => boolean }): Promise<JobRecord> {
    await d.agents.load();
    const agent = d.agents.get(o.agent);
    if (!agent || (overnight && !overnight.matches(agent))) throw new Error('Unknown agent');
    if (agent.paused) throw new Error(`${agent.n} is paused`);
    const r = running(agent, o.task, { overnight: !!overnight, proj: o.project, needs: o.needs });
    await start(r);
    return foldJobs(await recent()).jobs.get(r.id)!;
  }

  async function cancelJob(id: string, outcome: 'cancel' | 'fail' = 'cancel', detail?: string): Promise<boolean> {
    const r = active.get(id);
    if (!r || r.phase === 'ending') return false;
    await finish(r, outcome, detail, true);
    return true;
  }

  async function resumeJob(id: string, remaining?: string, version?: string): Promise<boolean> {
    if (active.has(id) || resuming.has(id)) return false;
    resuming.add(id);
    try {
      const job = foldJobs(await d.log.history('jobs')).jobs.get(id);
      const previous = await d.agentControl?.get(id);
      const expected = version ?? previous?.version;
      await d.agents.load();
      const checkpoint = await d.agentControl?.get(id);
      if (checkpoint?.version !== expected) return false;
      if (!job || job.overnight || job.watch || !['fail', 'cancel'].includes(job.out) && !(remaining && checkpoint?.review === 'reverted')) return false;
      if (checkpoint && (checkpoint.parent || checkpoint.origin && checkpoint.origin !== 'job' || checkpoint.attempt > d.agentControl!.limits().retries)) return false;
      if (checkpoint?.interrupted && !remaining?.trim()) return false;
      const agent = d.agents.get(job.agentId);
      if (!agent || agent.paused) return false;
      const scope = workspaceScope(workspacePath(agent.realm.workspace));
      if (checkpoint?.scope && checkpoint.scope !== scope) return false;
      if (checkpoint?.tool?.startsWith('local-') && (job.needs || !agent.tool.startsWith('local-'))) return false;
      const paths = checkpoint ? [...checkpoint.paths.keys()].slice(-20) : [];
      const task = remaining || checkpoint ? [remaining ?? job.t,
        'Review the current work before editing. Preserve completed work. Continue only unfinished work. Do not repeat any earlier outward action.',
        ...(paths.length && checkpoint?.tool === agent.tool && checkpoint.scope === scope ?
          [`Recently reported workspace paths:\n${paths.map(p => JSON.stringify(p)).join('\n')}`] : [])].join('\n\n') : job.t;
      await start(running(agent, task, { id, title: job.t, proj: job.proj || undefined, needs: job.needs as Running['needs'], attempt: (checkpoint?.attempt ?? 1) + 1 }));
      return true;
    } finally { resuming.delete(id); }
  }

  // Jobs left open by a previous brain can't still be reporting; leftover agent processes are stopped.
  async function recover(killAgents = true): Promise<void> {
    for (const job of foldJobs(await d.log.history('jobs')).jobs.values()) {
      if (active.has(job.id) || !['run', 'need'].includes(job.out)) continue;
      await d.log.append({ type: 'run', jobId: job.id, agent: job.agentId, by: job.agent, title: job.t, outcome: 'fail',
        detail: 'Interrupted when Helios restarted', execution: { interrupted: true } });
    }
    if (killAgents) for (const u of AGENT_USERS) await exec(['sudo', '-n', '-u', u, '/usr/bin/pkill', '-u', u]).catch(() => {}); // pkill exits 1 when nothing matched
  }

  async function tick(): Promise<void> {
    await Promise.all([...active.values()].filter(r => r.phase === 'waiting' || r.phase === 'workspace').map(r => start(r)));
  }

  const runner = {
    createJob, cancelJob: (id: string) => cancelJob(id), resumeJob, recover, tick,
    // Team runs (CLI Task 12): a definition built for the run (not an agent note), as the run's user, under its orchestrator.
    async startDef(agent: AgentDef, task: string, o: StartOptions = {}): Promise<string> {
      if (o.parent && active.get(o.parent)?.phase !== 'running') throw Error('The orchestrator has stopped');
      const r = running(agent, task, o);
      o.onCreate?.(r.id);
      await start(r); return r.id;
    },
    waitEnd: (id: string) => new Promise<JobEnd>(ok => {
      const done = results.get(id); if (done) { results.delete(id); return ok(done); }
      waiters.set(id, [...(waiters.get(id) ?? []), ok]);
    }),
    // Approvals (approvals.ts) drive these: a job waits on Daniel, resumes, or fails when no answer comes.
    isRunning: (id: string) => active.get(id)?.phase === 'running',
    mark: async (id: string, state: 'need' | 'run', detail?: string) => { const r = active.get(id); if (r && r.phase !== 'ending') await event(r, { outcome: state, ...(detail ? { detail } : {}) }); },
    fail: async (id: string, detail: string) => { await cancelJob(id, 'fail', detail); },
    onEnd: (fn: (jobId: string, end: JobEnd) => void) => { ended.push(fn); },
    token: (id: string) => active.get(id)?.token,
    byToken: (token: string) => { const id = tokens.get(token), r = id ? active.get(id) : undefined; return r?.phase === 'running' && r.target ? { jobId: r.id, agent: r.agent, target: r.target, ...(r.watch ? { watch: true } : {}) } : undefined; },
  };
  d.agentControl?.bind(runner);
  return runner;
}
export type Runner = ReturnType<typeof createRunner>;
