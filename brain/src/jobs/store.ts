import type { HeliosEvent } from '../log.ts';
import { localDay, localClock, localMidnight } from '../dates.ts';

// Agent jobs are folded from their `run` events (one record per job, not per event); scheduler runs use other ids.
export const isAgentJob = (e: HeliosEvent): boolean => e?.type === 'run' && typeof e.jobId === 'string' && /^job-[0-9a-f-]{36}$/.test(e.jobId);

const LABEL: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', 'local-coder': 'Local model', 'local-general': 'Local model', hermes: 'Hermes Agent', cursor: 'Cursor', opencode: 'OpenCode' };
const TERMINAL = new Set(['done', 'fail', 'cancel']);

export interface JobRecord {
  overnight?: true;
  watch?: true;
  id: string; t: string; agent: string; agentId: string; proj: string; tool: string; cat: string; st: 'run' | 'need' | 'sched' | 'done' | 'fail';
  prog: string; appr: string; when: string; ctx: string; steps: number; step: number; acts: string; needs?: string; out: string;
  createdAt: string; updatedAt: string; provenance: { kind: string; ref: string };
}
export interface RunRecord {
  key: string; id: string; d: number; t: string; tool: string; out: string; x: string; steps: [string, string][]; touched: string[]; go: [string, string];
  createdAt: string; updatedAt: string; provenance: { kind: string; ref: string };
}

export function foldJob(prev: { job: JobRecord; run: RunRecord } | undefined, e: HeliosEvent, now = new Date()): { job: JobRecord; run: RunRecord } {
  const at = new Date(e.at), started = prev ? new Date(prev.job.createdAt) : at;
  const out = e.outcome && ['run', 'need', 'done', 'fail', 'cancel'].includes(e.outcome) ? e.outcome : prev?.job.out ?? 'run';
  const steps = [...(prev?.run.steps ?? []), ...(Array.isArray(e.steps) ? e.steps : [])];
  const touched = [...new Set([...(prev?.run.touched ?? []), ...(Array.isArray(e.touched) ? e.touched : [])])];
  const task = prev?.job.t ?? e.title;
  const terminal = TERMINAL.has(out);
  const waiting = e.prog === 'Waiting on limit' || (!e.outcome && prev?.job.st === 'sched');
  const x = terminal ? (e.detail ?? (!e.outcome ? prev?.run.x : undefined) ?? (out === 'cancel' ? 'Cancelled' : task)) : waiting ? 'Waiting on limit' : task;
  const st = out === 'need' ? 'need' : out === 'done' ? 'done' : out === 'run' ? (waiting ? 'sched' : 'run') : 'fail';
  const prog = e.prog ?? (out === 'need' ? 'Needs you' : out === 'done' ? 'Done' : out === 'cancel' ? 'Cancelled' : out === 'fail' ? x : steps.length ? `Step ${steps.length}` : 'Starting');
  const tool = e.tool ? LABEL[e.tool] ?? e.tool : prev?.job.tool ?? '';
  const base = { createdAt: started.toISOString(), updatedAt: at.toISOString(), provenance: { kind: 'vault', ref: `System/Log/${localDay(started)}.jsonl#${e.jobId}` } };
  const job: JobRecord = {
    ...(prev?.job.watch || e.link?.[1] === 'watches' ? { watch: true } : {}),
    ...(prev?.job.overnight || e.link?.[1] === 'overnight' ? { overnight: true } : {}),
    id: e.jobId!, t: task, agent: e.by ?? prev?.job.agent ?? e.agent ?? '', agentId: e.agent ?? prev?.job.agentId ?? '', proj: e.proj ?? prev?.job.proj ?? '',
    tool, cat: prev?.job.cat ?? '', st, prog, appr: out === 'need' ? (e.detail ?? prev?.job.appr ?? '') : '', when: localClock(started), ctx: e.proj ?? prev?.job.ctx ?? '',
    steps: steps.length, step: steps.length, acts: steps.at(-1)?.[1] ?? '', ...(e.needs ?? prev?.job.needs ? { needs: e.needs ?? prev?.job.needs } : {}), out, ...base,
  };
  const run: RunRecord = {
    key: e.jobId!, id: job.agentId || 'helios', d: -Math.round((localMidnight(now) - localMidnight(started)) / 86_400_000), t: localClock(started),
    tool: e.tool ?? prev?.run.tool ?? 'gen', out: out === 'run' && e.prog === 'Waiting on limit' ? 'run' : out, x, steps, touched,
    go: job.watch ? ['Open watches', '#/briefing/watches'] : job.overnight ? ['Open overnight', '#/briefing/overnight'] : ['Open job', '#/command/jobs'], ...base,
  };
  return { job, run };
}

export function foldJobs(events: HeliosEvent[], now = new Date()): { jobs: Map<string, JobRecord>; runs: Map<string, RunRecord> } {
  const acc = new Map<string, { job: JobRecord; run: RunRecord }>();
  for (const e of events) if (isAgentJob(e)) acc.set(e.jobId!, foldJob(acc.get(e.jobId!), e, now));
  return { jobs: new Map([...acc].map(([k, v]) => [k, v.job])), runs: new Map([...acc].map(([k, v]) => [k, v.run])) };
}
