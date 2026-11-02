import type { Brain } from './session.ts';

// Background team runs (CLI Task 12): start one, list jobs, follow one. All authority stays in the brain; the CLI
// can't approve anything (approvals happen in the app or on the phone).
export async function startBackground(brain: Pick<Brain, 'post'>, o: { team: string; task: string; cwd: string }): Promise<string> {
  const { jobId } = await brain.post('/api/team-jobs', o);
  return `Started ${jobId} with the ${o.team} team. It runs in its own workspace; your folder isn't touched.\nFollow it: helios attach ${jobId}`;
}

export async function listJobs(brain: Pick<Brain, 'get'>): Promise<string> {
  const jobs = (await brain.get('/api/jobs') as any[]).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return jobs.length ? jobs.slice(0, 30).map(j => `${j.id}  ${j.prog}  ${j.agent}: ${j.t}`).join('\n') : 'No jobs yet.';
}

// Polls until the job ends: each new step once, a line when it needs Daniel, and how it finished. 0 done, 1 otherwise.
export async function followJob(brain: Pick<Brain, 'get'>, id: string, out: (line: string) => void, o: { intervalMs?: number; signal?: AbortSignal } = {}): Promise<number> {
  let shown = 0, asked = '';
  while (!o.signal?.aborted) {
    const [jobs, runs] = await Promise.all([brain.get('/api/jobs') as Promise<any[]>, brain.get('/api/runs') as Promise<any[]>]);
    const job = jobs.find(j => j.id === id), run = runs.find(r => r.key === id);
    if (!job) { out(`No job ${id}. See helios jobs.`); return 1; }
    for (const [at, step] of (run?.steps ?? []).slice(shown)) out(`${at}  ${step}`);
    shown = Math.max(shown, run?.steps?.length ?? 0);
    if (job.st === 'need' && job.appr !== asked) { asked = job.appr; out(`Needs you: ${job.appr}. Approve it in Helios on the Mac or your phone.`); }
    if (['done', 'fail', 'cancel'].includes(job.out)) { out(`${job.prog}${run?.x ? `: ${run.x}` : ''}`); return job.out === 'done' ? 0 : 1; }
    await new Promise(r => setTimeout(r, o.intervalMs ?? 2000));
  }
  return 1;
}
