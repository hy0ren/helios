import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EventLog, HeliosEvent } from './log.ts';
import { LIMITS } from './crew.ts';
import { isAgentJob } from './jobs/store.ts';
import type { Overnight } from './jobs/overnight.ts';
import { inferredTaskKind } from './harness/propose.ts';
import { createQueue } from './queue.ts';
import { writeAtomic } from './write-atomic.ts';
import { overlappingPath } from './jobs/coordination.ts';

const DEFAULTS = { crew: LIMITS.running, minutes: 120, steps: 1000, repeats: 25, retries: 2 };
const CEILING = { crew: LIMITS.running, minutes: 720, steps: 20_000, repeats: 500, retries: 20 };
const KEYS = Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[];
type Limits = typeof DEFAULTS;
type Status = 'active' | 'queued' | 'blocked' | 'completed' | 'failed' | 'cancelled';
type Origin = NonNullable<HeliosEvent['execution']>['origin'];
type Review = 'accepted' | 'reverted';
type Work = {
  usage?: NonNullable<HeliosEvent['execution']>['usage']; routeReason?: string;
  id: string; parent?: string; parentAttempt?: number; requestedByJob?: string; requester?: string; title: string; agent: string; agentId: string; tool?: string; model?: string; project?: string;
  origin?: Origin; scope?: string; claims?: string[]; attempt: number; status: Status; created: string; started?: string; updated: string;
  reason?: string; blockedBy?: string; steps: number; passed: number; failed: number; last: string; paths: Map<string, string>;
  review?: Review; reviewDetail?: string; interrupted?: boolean; queueId?: string; version?: string;
  previous?: { attempt: number; status: Status; steps: number; passed: number; failed: number; ended: string; paths: string[]; review?: Review }[];
};
type MissionRef = { mission: string; missionTitle: string; missionTask: string };
export type AgentMissionLinks = ReadonlyMap<string, MissionRef>;
const JOB = /^job-[0-9a-f-]{36}$/;
const terminal = (w: { status: Status }) => ['completed', 'failed', 'cancelled'].includes(w.status);
const budgetLimits = (v: unknown): v is Limits => !!v && typeof v === 'object' && Object.keys(v).length === KEYS.length &&
  KEYS.every(k => Object.hasOwn(v, k) && Number.isSafeInteger((v as Limits)[k]) && (v as Limits)[k] >= (k === 'retries' ? 0 : 1) && (v as Limits)[k] <= CEILING[k]);
const clean = (v: unknown, max: number): string | undefined => typeof v === 'string' && v ? v.slice(0, max) : undefined;
const seconds = (start: string, end: string) => Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 1000));
const blank = (id: string, at: string, title: string, agent: string, status: Status): Work =>
  ({ id, title, agent, agentId: '', status, attempt: 1, created: at, updated: at, steps: 0, passed: 0, failed: 0, last: '', paths: new Map() });

export async function createAgentControl(dir: string, log: EventLog) {
  const path = join(dir, 'agent-limits.json'), serial = createQueue();
  let limits = { ...DEFAULTS }, warning: string | undefined;
  try {
    const saved: unknown = JSON.parse(await readFile(path, 'utf8'));
    if (!budgetLimits(saved)) throw Error('Invalid limits');
    limits = saved;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      limits = { ...DEFAULTS, crew: 1, retries: 0 };
      warning = 'Saved limits could not be read. One crew slot is available and retries are disabled until you save limits.';
    }
  }
  const listeners = new Set<() => void>(), pending = new Map<string, Work>(), waiting = new Set<string>(), work = new Map<string, Work>();
  let loaded: Promise<void> | undefined, ready = false, recorded: HeliosEvent[] = [];
  let stop: ((id: string) => Promise<boolean>) | undefined, retry: ((id: string, detail: string, version?: string) => Promise<boolean>) | undefined;

  function ingest(e: HeliosEvent) {
    if (e.type === 'job.review' && e.jobId) {
      const row = work.get(e.jobId);
      if (row && terminal(row) && (e.review === 'accepted' || e.review === 'reverted')) {
        row.review = e.review;
        row.reviewDetail = clean(e.detail, 500);
        row.version = e.id;
      }
      return;
    }
    if (!isAgentJob(e) || !Number.isFinite(Date.parse(e.at))) return;
    const id = e.jobId!, ex = e.execution;
    let row = work.get(id);
    const restarted = row && terminal(row) && e.outcome === 'run';
    if (!row || restarted) {
      const prior = row;
      row = blank(id, e.at, clean(e.title, 240) ?? 'Agent job', clean(e.by ?? e.agent, 120) ?? 'Agent', 'active');
      row.created = prior?.created ?? e.at;
      row.attempt = ex?.attempt ?? (prior ? prior.attempt + 1 : 1);
      if (prior) {
        const { attempt, status, steps, passed, failed, updated: ended, paths, review } = prior;
        row.previous = [...(prior.previous ?? []), { attempt, status, steps, passed, failed, ended, paths: [...paths.keys()].slice(-20), review }].slice(-20);
      }
      work.set(id, row);
    }
    row.agentId = clean(e.agent, 120) ?? row.agentId;
    row.project = clean(e.proj, 200) ?? row.project;
    row.tool = clean(e.tool, 80) ?? row.tool;
    row.model = clean(e.model, 120) ?? row.model;
    row.routeReason = clean(ex?.routeReason, 160) ?? row.routeReason;
    if (ex?.usage) row.usage = ex.usage;
    row.parent = clean(ex?.parent, 80) ?? row.parent;
    row.parentAttempt = ex?.parentAttempt ?? row.parentAttempt;
    row.requestedByJob = clean(ex?.requestedByJob, 80) ?? row.requestedByJob;
    row.requester = clean(ex?.requester, 120) ?? row.requester;
    row.origin = ex?.origin ?? row.origin;
    row.scope = clean(ex?.scope, 128) ?? row.scope;
    const overnight = e.link?.[1] === 'overnight' || row.origin === 'overnight';
    if (overnight) { row.title = 'Overnight task'; row.origin = 'overnight'; row.project = undefined; }
    if (row.origin === 'comms' || /^You are [^\n]+ in Helios Comms/.test(row.title)) row.title = 'Comms request';
    row.updated = e.at;
    row.version = e.id;
    if (ex?.blockedBy && JOB.test(ex.blockedBy)) row.blockedBy = ex.blockedBy;
    else if (e.outcome) row.blockedBy = undefined;
    row.interrupted ||= ex?.interrupted === true || e.detail === 'Interrupted when Helios restarted';
    if (e.outcome === 'run') {
      row.reason = e.prog === 'Waiting on limit' ? 'Waiting for the requested model’s usage limit to reset.' :
        e.prog === 'Waiting for workspace' ? 'Another job is using this workspace. Helios runs its edits one at a time.' :
          e.prog === 'Waiting for crew capacity' ? 'Waiting for an available crew slot.' : undefined;
      row.status = row.reason ? 'queued' : 'active';
      if (row.status === 'active') row.started ??= e.at;
    } else if (e.outcome === 'need') {
      row.status = 'blocked';
      row.reason = 'Waiting for Daniel in approvals.';
    } else if (e.outcome === 'done' || e.outcome === 'fail' || e.outcome === 'cancel') {
      row.status = e.outcome === 'done' ? 'completed' : e.outcome === 'fail' ? 'failed' : 'cancelled';
      row.reason = clean(e.detail, 200);
    }
    if (ex?.toolSteps) row.steps += ex.toolSteps;
    if (!overnight && row.title !== 'Comms request' && row.origin !== 'crew') {
      if (Array.isArray(e.steps)) {
        if (!ex?.toolSteps) row.steps += e.steps.length;
        row.last = clean(e.steps.at(-1)?.[1], 120) ?? row.last;
      }
      if (Array.isArray(ex?.paths ?? e.touched)) for (const p of (ex?.paths ?? e.touched)!) {
        const touched = clean(p, 1024);
        if (touched && row.paths.size < 300) row.paths.set(touched, e.at);
      }
    }
    if (Number.isSafeInteger(ex?.passed) && ex!.passed! > 0) row.passed += ex!.passed!;
    if (Number.isSafeInteger(ex?.failed) && ex!.failed! > 0) row.failed += ex!.failed!;
  }

  log.on(e => {
    if (e.type !== 'job.review' && !isAgentJob(e)) return;
    if (ready) ingest(e); else if (loaded) recorded.push(e);
  });
  function load() {
    loaded ??= log.history('activity').then(events => {
      const seen = new Set(recorded.map(e => e.id));
      for (const e of events) { seen.delete(e.id); ingest(e); }
      for (const e of recorded) if (seen.has(e.id)) ingest(e);
      recorded = [];
      ready = true;
    }).catch(e => { loaded = undefined; recorded = []; throw e; });
    return loaded;
  }

  function gaps(row: Work, children: Map<string, Work[]>): string[] {
    const issues: string[] = [];
    if (row.failed) issues.push('A recorded check failed.');
    if (row.interrupted) issues.push('Helios restarted during this attempt. Verify the last checkpoint before continuing.');
    if (failedDescendant(row, children))
      issues.push('Some delegated work is unfinished, failed a check or was returned for correction.');
    if (!row.passed) issues.push('No check exit result was recorded. Verify the outcome independently.');
    return issues;
  }

  function childIndex(rows: ReadonlyMap<string, Work>) {
    const children = new Map<string, Work[]>();
    for (const row of rows.values()) if (row.parent && (row.parentAttempt ?? 1) === (rows.get(row.parent)?.attempt ?? 1)) {
      const siblings = children.get(row.parent) ?? [];
      siblings.push(row);
      children.set(row.parent, siblings);
    }
    return children;
  }

  function failedDescendant(row: Work, children: Map<string, Work[]>) {
    const remaining = [...(children.get(row.id) ?? [])], seen = new Set([row.id]);
    while (remaining.length) {
      const child = remaining.pop()!;
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (child.status !== 'completed' || child.failed || child.review === 'reverted') return true;
      remaining.push(...(children.get(child.id) ?? []));
    }
    return false;
  }

  async function report(overnight?: Pick<Overnight, 'list'> & Partial<Pick<Overnight, 'linked'>>, missionLinks?: AgentMissionLinks) {
    await load();
    const time = new Date().toISOString(), rows = new Map(work), queued = [...pending.values()];
    const scheduled = new Map([...(overnight?.list() ?? []), ...(overnight?.linked?.() ?? [])].map(item => [item.id, item]));
    for (const item of scheduled.values()) {
      const known = item.jobId ? rows.get(item.jobId) : undefined;
      if (known) { rows.set(known.id, { ...known, queueId: item.id }); continue; }
      const status = ({ queued: 'queued', starting: 'queued', running: 'active', done: 'completed', failed: 'failed', cancelled: 'cancelled' } as const)[item.state];
      rows.set(item.id, { ...blank(item.id, item.at, 'Overnight task', item.label, status), queueId: item.id, origin: 'overnight',
        agentId: item.agent ?? item.team ?? '', tool: item.tool, updated: item.updatedAt, reason: item.detail });
    }
    for (const row of queued) rows.set(row.id, row);
    const children = childIndex(rows);
    const counts = { active: 0, queued: 0, blocked: 0, completed: 0, failed: 0, cancelled: 0 };
    const currentStatus = (row: Work) => row.status === 'active' && waiting.has(row.id) ? 'blocked' : row.status;
    for (const row of rows.values()) counts[currentStatus(row)]++;
    const nodes = [...rows.values()].sort((a, b) => Number(terminal(a)) - Number(terminal(b)) || b.updated.localeCompare(a.updated));
    const formats = nodes.slice(0, 500).map(row => {
      const { paths, scope, ...fields } = row;
      const status = currentStatus(row);
      const reason = status !== row.status ? 'Waiting for delegated work to finish.' : row.reason;
      const end = terminal(row) ? row.updated : time;
      const mission = missionLinks?.get(row.id) ?? (row.queueId ? missionLinks?.get(row.queueId) : undefined);
      return { ...fields, ...mission, status, reason, paths: [...paths.keys()].slice(-20), pathCount: paths.size,
        seconds: row.started ? seconds(row.started, end) : 0, gaps: terminal(row) ? gaps(row, children) : [],
        children: children.get(row.id)?.length ?? 0, resumable: Boolean(retry && canRetry(row)),
        canAccept: row.status === 'completed' && !row.failed && !row.interrupted && !failedDescendant(row, children) };
    });
    const conflicts = findConflicts(rows.values());
    return { limits: { ...limits }, ceiling: CEILING, warning, counts, total: nodes.length, nodes: formats,
      conflicts, ranking: ranking(rows.values()).map(({agentId:_,...row})=>row), updated: time };
  }

  const canRetry = (row: Work) => (row.status === 'failed' || row.status === 'cancelled' || row.review === 'reverted') &&
    (row.origin === 'job' || !row.origin) && !row.parent && row.attempt <= limits.retries;

  async function act(input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Choose a command center action.' };
    const a = input as Record<string, unknown>;
    if (a.action === 'limits') {
      if (!budgetLimits(a.limits)) return { error: 'Enter whole numbers within the limits shown.' };
      const next = { ...a.limits };
      return serial(async () => {
        await writeAtomic(path, JSON.stringify(next) + '\n', 0o600);
        limits = next;
        warning = undefined;
        listeners.forEach(fn => fn());
        return { ok: true };
      });
    }
    if (typeof a.jobId !== 'string' || !JOB.test(a.jobId)) return { error: 'Choose a job.' };
    const id = a.jobId;
    await load();
    const row = work.get(id);
    if (!row) return { error: 'That job is unavailable.' };
    if (a.version !== undefined && a.version !== row.version) return { error: 'The job has changed. Refresh before continuing.' };
    if (a.action === 'stop' && stop) return await stop(id) ? { ok: true } : { error: 'That job has already stopped.' };
    const detail = typeof a.detail === 'string' && a.detail.trim().length <= 500 ? a.detail.trim() : '';
    if (a.action === 'retry' && retry) {
      if (!canRetry(row)) return { error: 'Use the original workflow to continue this job, or check its retry budget.' };
      if (!detail) return { error: 'Describe the remaining work before starting another attempt.' };
      return await retry(id, detail, row.version) ? { ok: true } : { error: 'This attempt could not resume. Verify the current review, agent and workspace before starting new work.' };
    }
    if (a.action !== 'review' || !terminal(row) || (a.review !== 'accepted' && a.review !== 'reverted') || !detail) {
      return { error: 'Choose a finished job and add independent review evidence.' };
    }
    const verdict = a.review;
    return serial(async () => {
      if (work.get(id) !== row || a.version !== undefined && a.version !== row.version) return { error: 'The job has changed. Refresh before continuing.' };
      if (verdict === 'accepted' && (row.status !== 'completed' || row.failed || row.interrupted ||
          failedDescendant(row, childIndex(new Map([...work, ...pending])))))
        return { error: 'Resolve failed checks and unfinished delegated work before accepting.' };
      await log.append({ type: 'job.review', jobId: id, review: verdict, detail, title: 'Job review' });
      return { ok: true };
    });
  }

  return {
    limits: () => ({ ...limits }),
    onLimits: (fn: () => void) => listeners.add(fn),
    bind(runner: { cancelJob: NonNullable<typeof stop>; resumeJob: NonNullable<typeof retry> }) {
      stop = runner.cancelJob;
      retry = runner.resumeJob;
    },
    waiting(job: string, on: boolean) { if (on) waiting.add(job); else waiting.delete(job); },
    async get(job: string) { await load(); return work.get(job); },
    enqueue(parent: string, role: string, tool?: string, model?: string, requester?: string) {
      const id = `queue-${randomUUID()}`, now = new Date().toISOString();
      pending.set(id, { ...blank(id, now, role, role, 'queued'), origin: 'crew', parent, requester, tool, model, reason: 'Waiting for a crew slot.' });
      return () => pending.delete(id);
    },
    async recommend(choices: {agent?: string; tool: string; model?: string}[]) {
      if (!choices.length) return [];
      await load();
      const eligible = new Map(choices.filter(c=>c.agent).map(c=>[c.agent,c]));
      const candidates = [...work.values()].filter(row=>{
        const choice = eligible.get(row.agentId);
        return choice && (!row.origin || row.origin==='job') && row.tool===choice.tool && row.model===choice.model;
      });
      return ranking(candidates).flatMap(row=> row.rank && row.rank <= 3 && row.kind !== 'general' && row.accepted > row.reverted ?
        [{agent:row.agentId,kind:row.kind,accepted:row.accepted,reviewed:row.accepted+row.reverted,rank:row.rank}] : []);
    },
    report, act,
  };
}
export type AgentControl = Awaited<ReturnType<typeof createAgentControl>>;

function findConflicts(rows: Iterable<Work>) {
  const groups = new Map<string, Work[]>();
  for (const row of rows) {
    const scope = row.scope || row.project;
    if (!scope || (!row.paths.size && !row.claims?.length)) continue;
    const group = groups.get(scope) ?? [];
    group.push(row);
    groups.set(scope, group);
  }
  const conflicts: { id: string; other: string; path: string; active: boolean }[] = [];
  for (const group of groups.values()) {
    const recent = group.sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 200);
    for (const [i, a] of recent.entries()) for (let j = i + 1; j < recent.length && conflicts.length < 40; j++) {
      const b = recent[j];
      if (a.parent === b.id || b.parent === a.id) continue;
      if ((terminal(a) && a.updated < (b.started ?? b.created)) || (terminal(b) && b.updated < (a.started ?? a.created))) continue;
      const paths = [...b.paths.keys(), ...(b.claims ?? [])];
      const path = [...a.paths.keys(), ...(a.claims ?? [])].find(p => paths.some(q => overlappingPath(p, q)));
      if (path) conflicts.push({ id: a.id, other: b.id, path, active: !terminal(a) && !terminal(b) });
    }
  }
  return conflicts;
}

function ranking(rows: Iterable<Work>) {
  type Entry = { agent: string; agentId: string; tool: string; model: string; kind: string; total: number; completed: number; failed: number;
    cancelled: number; accepted: number; reverted: number; runtime: number; retries: number; rank: number | null; score: number };
  const groups = new Map<string, Entry>();
  for (const row of rows) {
    if (!terminal(row) || !row.tool) continue;
    const kind = inferredTaskKind(row.title) || 'general', model = row.model || 'Default';
      const key = JSON.stringify([row.origin === 'crew' ? row.agent : row.agentId, row.tool, model, kind]);
    let r = groups.get(key);
    if (!r) {
      r = { agent: row.agent, agentId: row.agentId, tool: row.tool, model, kind, total: 0, completed: 0, failed: 0, cancelled: 0, accepted: 0,
        reverted: 0, runtime: 0, retries: 0, rank: null, score: 0 };
      groups.set(key, r);
    }
    r.total++;
    r[row.status as 'completed' | 'failed' | 'cancelled']++;
    if (row.review) r[row.review]++;
    if (row.started) r.runtime += seconds(row.started, row.updated);
    r.retries += row.attempt - 1;
  }
  const entries = [...groups.values()];
  for (const r of entries) {
    const n = r.accepted + r.reverted;
    if (n < 5) continue;
    const p = r.accepted / n, z = 1.96;
    r.score = (p + z ** 2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z ** 2 / (4 * n)) / n)) / (1 + z ** 2 / n);
    r.rank = 0;
  }
  const positions = new Map<string, number>();
  entries.sort((a, b) => Number(b.rank !== null) - Number(a.rank !== null) || b.score - a.score || b.total - a.total);
  for (const r of entries) if (r.rank !== null) { r.rank = (positions.get(r.kind) ?? 0) + 1; positions.set(r.kind, r.rank); }
  return entries.slice(0, 80).map(({ score, ...entry }) => entry);
}
