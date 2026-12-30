import { spawn as nodeSpawn, execFile, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { EventLog, HeliosEvent } from '../log.ts';
import type { Agents, AgentDef, AgentTool } from '../agents.ts';
import { launchSpec, selectedModel, parseEvent, notInstalled, AGENT_USERS, type McpCommand } from './launch.ts';
import { foldJobs, type JobRecord } from './store.ts';
import { localDay, localClock } from '../dates.ts';

type Spawn = (cmd: string, args: string[], opts: SpawnOptions) => ChildProcess;
interface Running {
  overnight?: boolean;
  watch?: boolean;   // a standing watch's check (watches.ts): it only looks, and its question stays out of the log
  id: string; agent: AgentDef; task: string; proj?: string; needs?: 'claude' | 'codex';
  phase: 'starting' | 'waiting' | 'running' | 'ending';
  target?: AgentTool; child?: ChildProcess; closed?: Promise<void>; token?: string; end?: Promise<void>;
  user?: string; parent?: string; final?: string; jobDir?: string;   // team runs (CLI Task 12): run-as user, the orchestrator's job, the last answer
}
export interface JobEnd { outcome: 'done' | 'fail' | 'cancel'; detail?: string; text?: string }
export interface RunnerDeps {
  log: EventLog; agents: Pick<Agents, 'get' | 'load'>;
  caps: { capped(t: 'claude' | 'codex'): boolean; hit(t: 'claude' | 'codex', resetsAt?: string): void };
  jobsDir: string; url: string; mcp: McpCommand; localUrl?: (role: 'general' | 'coder') => string | null;
  spawn?: Spawn; exec?: (argv: string[]) => Promise<void>;
  claudeToken?: () => Promise<string | null>; // .env's long-lived subscription token, if Daniel set one
  guard?: string[]; // folders the agents read (job configs, the MCP server): each must be Daniel's and writable only by him
}

export function createRunner(d: RunnerDeps) {
  const spawn = d.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, args, opts));
  const exec = d.exec ?? (async ([cmd, ...args]) => { await promisify(execFile)(cmd, args); });
  const active = new Map<string, Running>(), tokens = new Map<string, string>();
  const resuming = new Set<string>();
  const ended: ((jobId: string, end: JobEnd) => void)[] = [];
  const waiters = new Map<string, ((e: JobEnd) => void)[]>(), results = new Map<string, JobEnd>();

  const event = (r: Running, e: Partial<HeliosEvent>) => d.log.append({ type: 'run', jobId: r.id, agent: r.agent.id, by: r.agent.n, ...e,
    ...(r.watch ? { title: 'Watch check', detail: undefined, link: ['briefing', 'watches'] } : r.overnight ? { title: 'Overnight task', detail: undefined, link: ['briefing', 'overnight'] } : { title: r.task }) } as never);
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

  function finish(r: Running, outcome: JobEnd['outcome'], detail?: string, stopChild = false): Promise<void> {
    if (r.end) return r.end;
    r.phase = 'ending';
    if (r.token) tokens.delete(r.token);
    r.token = undefined;
    r.end = (async () => {
      const members = [...active.values()].filter(c => c.parent === r.id);
      const stoppingMembers = Promise.allSettled(members.map(c => finish(c, outcome === 'fail' ? 'fail' : 'cancel', detail, true)));
      let end: JobEnd = { outcome, ...(detail ? { detail } : {}), ...(r.final ? { text: r.final } : {}) };
      try {
        await event(r, { outcome, tool: r.target, ...(detail ? { detail } : {}) });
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
        }
      }
      // A team member reports to its orchestrator. Standalone jobs notify Daniel when they finish or fail.
      if (outcome !== 'cancel' && !r.parent && !r.watch) await d.log.append({ type: 'notify', tone: outcome === 'done' ? 'done' : 'warn', source: 'job', by: r.agent.n,
        title: `${r.agent.n} ${outcome === 'done' ? 'finished' : 'stopped'}${r.overnight ? ' overnight work' : ': ' + r.task}`,
        ...(detail && !r.overnight ? { detail } : {}), link: r.overnight ? ['briefing', 'overnight'] : ['command', 'jobs'] });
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
    r.phase = 'starting'; r.target = t;
    const startFailure = 'The agent could not start. Is the helios-agent user set up?';
    const token = randomBytes(32).toString('hex');
    let child: ChildProcess, input: string, missing: string, secret: string | null = null;
    try {
      await event(r, { outcome: 'run', tool: t, model: selectedModel(r.agent, t), proj: r.proj, needs: r.needs });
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
      const spec = launchSpec(r.agent, t, r.task, { jobDir, token, url: d.url, mcp: d.mcp, localUrl: d.localUrl?.(t === 'local-coder' ? 'coder' : 'general'), user: r.user, claudeToken: secret, watch: r.watch });
      // Job configs hold no secrets; helios-agent must be able to read them, so they live outside Daniel's home.
      await mkdir(d.jobsDir, { recursive: true, mode: 0o755 });
      await mkdir(jobDir, { mode: 0o755 }); // never a folder that already exists
      r.jobDir = jobDir;
      for (const [name, text] of Object.entries(spec.files)) await writeFile(join(jobDir, name), text, { mode: 0o644, flag: 'wx' });
      if (r.end) { const dir = r.jobDir; r.jobDir = undefined; await rm(dir, { recursive: true, force: true }).catch(() => {}); return r.end; }
      child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'] });
      input = spec.input; missing = notInstalled(spec);
    } catch {
      if (r.jobDir) { const dir = r.jobDir; r.jobDir = undefined; await rm(dir, { recursive: true, force: true }).catch(() => {}); }
      return finish(r, 'fail', startFailure);
    }
    r.child = child;
    r.closed = new Promise(resolve => child.once('close', () => resolve()));
    r.phase = 'running';
    r.token = token; tokens.set(token, r.id);
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
    child.stderr?.resume(); // never relayed: it can hold workspace paths and prompts
    let ended: { ok: boolean; message?: string } | undefined, buffer = '', chain: Promise<unknown> = Promise.resolve();
    child.stdout?.setEncoding('utf8');
    const handleLine = (raw: string) => {
      const line = (secret ? raw.replaceAll(secret, '[token]') : raw).replaceAll(token, '[token]'); // an agent may print it; the log never holds it
      if (r.phase !== 'running') return;
      if (t === 'hermes') {
        if ((r.final?.length ?? 0) < 100_000) r.final = ((r.final === undefined ? '' : r.final + '\n') + line.replace(/\r$/, '')).slice(0, 100_000);
        return;
      }
      if (!line.trim()) return;
      let parsed;
      try { parsed = parseEvent(t, JSON.parse(line)); } catch { return; }
      const at = new Date(), stamp = localClock(at);
      for (const [summary, touched] of r.overnight || r.watch ? [] : parsed.steps) {
        chain = chain.then(() => {
          if (r.phase === 'running') return event(r, { steps: [[stamp, summary]], touched });
        }).catch(() => { console.error('helios: could not record job progress', r.id); });
      }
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
        handleLine(line);
      }
    });
    const reportEndFailure = () => { console.error('helios: could not record job result', r.id); };
    child.on('error', () => { chain = chain.then(() => finish(r, 'fail', startFailure)).catch(reportEndFailure); });
    child.on('close', code => {
      if (buffer.trim()) handleLine(buffer); // a final line with no trailing newline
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
    const r: Running = { id: `job-${randomUUID()}`, agent, overnight: !!overnight, task: o.task, proj: o.project, needs: o.needs, phase: 'starting' };
    await start(r);
    return foldJobs(await recent()).jobs.get(r.id)!;
  }

  async function cancelJob(id: string, outcome: 'cancel' | 'fail' = 'cancel', detail?: string): Promise<boolean> {
    const r = active.get(id);
    if (!r || r.phase === 'ending') return false;
    await finish(r, outcome, detail, true);
    return true;
  }

  async function resumeJob(id: string): Promise<boolean> {
    if (active.has(id) || resuming.has(id)) return false;
    resuming.add(id);
    try {
      const job = foldJobs(await d.log.history('jobs')).jobs.get(id);
      if (!job || job.overnight || job.watch || !['fail', 'cancel'].includes(job.out)) return false;
      await d.agents.load();
      const agent = d.agents.get(job.agentId);
      if (!agent || agent.paused) return false;
      await start({ id, agent, task: job.t, proj: job.proj || undefined, needs: job.needs as Running['needs'], phase: 'starting' });
      return true;
    } finally { resuming.delete(id); }
  }

  // Jobs left open by a previous brain can't still be reporting; leftover agent processes are stopped.
  async function recover(killAgents = true): Promise<void> {
    for (const job of foldJobs(await d.log.history('jobs')).jobs.values()) {
      if (active.has(job.id) || !['run', 'need'].includes(job.out)) continue;
      await d.log.append({ type: 'run', jobId: job.id, agent: job.agentId, by: job.agent, title: job.t, outcome: 'fail', detail: 'Interrupted when Helios restarted' });
    }
    if (killAgents) for (const u of AGENT_USERS) await exec(['sudo', '-n', '-u', u, '/usr/bin/pkill', '-u', u]).catch(() => {}); // pkill exits 1 when nothing matched
  }

  async function tick(): Promise<void> {
    for (const r of [...active.values()]) if (r.phase === 'waiting') await start(r);
  }

  return {
    createJob, cancelJob: (id: string) => cancelJob(id), resumeJob, recover, tick,
    // Team runs (CLI Task 12): a definition built for the run (not an agent note), as the run's user, under its orchestrator.
    async startDef(agent: AgentDef, task: string, o: { overnight?: boolean; watch?: boolean; user?: string; parent?: string; proj?: string; onCreate?: (id: string) => void } = {}): Promise<string> {
      if (o.parent && active.get(o.parent)?.phase !== 'running') throw Error('The orchestrator has stopped');
      const r: Running = { id: `job-${randomUUID()}`, agent, task, proj: o.proj, user: o.user, parent: o.parent, overnight: o.parent ? active.get(o.parent)?.overnight : o.overnight,
        // A watch waits for its own agent's limit: it never moves to another model.
        ...(o.watch ? { watch: true, ...(agent.grp !== 'always' && (agent.tool === 'claude' || agent.tool === 'codex') ? { needs: agent.tool } : {}) } : {}), phase: 'starting' };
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
}
export type Runner = ReturnType<typeof createRunner>;
