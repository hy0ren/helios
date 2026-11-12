import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startBackground, listJobs, followJob } from '../src/jobs.ts';

test('helios run --bg starts a team job and says how to follow it', async () => {
  const posted: any[] = [];
  const brain = { post: async (p: string, b: any) => { posted.push([p, b]); return { jobId: 'job-1' }; } } as any;
  const out = await startBackground(brain, { team: 'web-build', task: 'add a form', cwd: '/w' });
  assert.deepEqual(posted[0], ['/api/team-jobs', { team: 'web-build', task: 'add a form', cwd: '/w' }]);
  assert.match(out, /job-1[\s\S]*helios attach job-1/);
});

test('helios jobs lists jobs newest first with their state', async () => {
  const brain = { get: async () => [
    { id: 'job-a', t: 'Price brands', agent: 'Scout', st: 'done', prog: 'Done', updatedAt: '2026-11-01T10:00:00Z' },
    { id: 'job-b', t: 'add a form', agent: 'web-build team', st: 'need', prog: 'Needs you', updatedAt: '2026-11-02T10:00:00Z' }] } as any;
  const out = await listJobs(brain);
  assert.ok(out.indexOf('job-b') < out.indexOf('job-a')); assert.match(out, /job-b\s+Needs you\s+web-build team: add a form/);
  assert.equal(await listJobs({ get: async () => [] } as any), 'No jobs yet.');
});

test('helios attach <job> prints each new step once and stops when the job ends', async () => {
  let tick = 0;
  const states = [
    { job: { id: 'job-b', st: 'run', prog: 'Step 1', out: 'run' }, steps: [['9:00 AM', 'Read src/form.tsx']] },
    { job: { id: 'job-b', st: 'need', prog: 'Needs you', out: 'need', appr: 'Bash npm install' }, steps: [['9:00 AM', 'Read src/form.tsx'], ['9:01 AM', 'Bash npm test']] },
    { job: { id: 'job-b', st: 'done', prog: 'Done', out: 'done' }, steps: [['9:00 AM', 'Read src/form.tsx'], ['9:01 AM', 'Bash npm test']], x: 'Built the form' },
  ];
  const brain = { get: async (p: string) => { const s = states[Math.min(tick, 2)]; if (p === '/api/runs') { tick++; return [{ key: 'job-b', steps: s.steps, out: s.job.out, x: s.x ?? '' }]; } return [s.job]; } } as any;
  const lines: string[] = [];
  const code = await followJob(brain, 'job-b', s => lines.push(s), { intervalMs: 1 });
  assert.equal(code, 0);
  assert.equal(lines.filter(l => l.includes('Read src/form.tsx')).length, 1);
  assert.ok(lines.some(l => /Needs you: Bash npm install/.test(l)) && lines.some(l => /Approve it in Helios/.test(l)));
  assert.match(lines.at(-1)!, /Done: Built the form/);
  assert.equal(await followJob({ get: async () => [] } as any, 'job-x', () => {}, { intervalMs: 1 }), 1);
});

test('a later approval with the same text is shown again', async () => {
  const states = ['need', 'need', 'run', 'need', 'done'];
  let poll = 0;
  const brain = { get: async (path: string) => {
    if (path === '/api/runs') return [];
    const out = states[poll++];
    return [{ id: 'job-b', st: out, out, appr: 'Read the report', prog: out }];
  } };
  const lines: string[] = [];
  assert.equal(await followJob(brain, 'job-b', s => lines.push(s), { intervalMs: 1 }), 0);
  assert.equal(lines.filter(line => line.startsWith('Needs you')).length, 2);
});

test('aborting during the poll interval ends the follow promptly', { timeout: 1000 }, async () => {
  const controller = new AbortController();
  const brain = { get: async (path: string) => {
    if (path === '/api/runs') return [];
    setImmediate(() => controller.abort());
    return [{ id: 'job-b', st: 'run', out: 'run' }];
  } };
  assert.equal(await followJob(brain, 'job-b', () => {}, { signal: controller.signal, intervalMs: 2500 }), 1);
});
