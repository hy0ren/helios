import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { gpa, professionalView, seedProfessional } from '../src/professional.ts';
import { createGithub } from '../src/connectors/github.ts';
import { importLinkedIn, parseCsv } from '../src/connectors/linkedin.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'pro-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  return { dir, vault, log, index };
}
const note = (vault: Vault, rel: string, fm: object, body = '') =>
  vault.write(rel, { id: rel, sensitivity: 'cloud', source: { kind: 'user', ref: rel }, ...fm } as never, body);

test('GPA: two A courses and one at 88% (B+) project 3.81, and the B+ is the lowest', () => {
  const r = gpa([
    { name: 'Real analysis', credits: 4, grades: [{ item: 'Midterm', weight: 40, score: 95 }, { item: 'Homework', weight: 60, score: 94 }] },
    { name: 'Algorithms', credits: 4, grades: [{ item: 'All', weight: 1, score: 96 }] },
    { name: 'Stochastic processes', credits: 3, grades: [{ item: 'Midterm', weight: 50, score: 86 }, { item: 'Homework', weight: 50, score: 90 }] },
  ]);
  assert.deepEqual(r, { projected: 3.81, lowest: 'Stochastic processes' });
  assert.deepEqual(gpa([]), { projected: 0, lowest: '' });
  assert.deepEqual(gpa([{ name: 'Ungraded', credits: 3, grades: [] }]), { projected: 0, lowest: '' }, 'a class with no grades yet does not count');
});

test('a role with a deadline in 13 days is in "answer by"; one in 20 days and a rejected one are not', async () => {
  const { vault } = await setup();
  const day = (n: number) => new Date(Date.UTC(2026, 9, 20 + n)).toISOString().slice(0, 10);
  await note(vault, 'Pillars/Professional/Career/Roles/Harbor & Pine - Summer analyst.md', { type: 'role', stage: 'offer', deadline: day(13) });
  await note(vault, 'Pillars/Professional/Career/Roles/Fathom - Data science intern.md', { type: 'role', stage: 'applied', deadline: day(20) });
  await note(vault, 'Pillars/Professional/Career/Roles/Halyard - Quant intern.md', { type: 'role', stage: 'rejected', deadline: day(3) });
  const v = await professionalView(vault, new Date('2026-10-20T12:00:00'));
  assert.deepEqual(v.answerBy.map(r => [r.name, r.deadline, r.days]), [['Harbor & Pine - Summer analyst', day(13), 13]]);
  assert.deepEqual(v.roles.map(r => r.stage).sort(), ['applied', 'offer', 'rejected']);
});

test('the view reads classes, clubs, papers and repos, and templates are seeded once and never counted', async () => {
  const { vault } = await setup();
  await seedProfessional(vault);
  await note(vault, 'Pillars/Professional/Templates/Role.md', { type: 'template' }, 'edited');
  await seedProfessional(vault);
  assert.equal((await vault.read('Pillars/Professional/Templates/Role.md')).body, 'edited');
  await note(vault, 'Pillars/Professional/Academic/Classes/Algorithms.md', { type: 'class', credits: 4, grades: [{ item: 'All', weight: 1, score: 91 }] });
  await note(vault, 'Pillars/Professional/Clubs/Quant society.md', { type: 'club', role: 'Workshop lead', hoursPerWeek: 3 });
  await note(vault, 'Pillars/Professional/Research/Threshold paper.md', { type: 'paper', due: '2026-11-15', targetWords: 6000, draftPath: 'Pillars/Professional/Research/Draft.md' });
  await note(vault, 'Pillars/Professional/Research/Draft.md', { type: 'note' }, 'one two three four five');
  const v = await professionalView(vault, new Date('2026-10-20T12:00:00'));
  assert.deepEqual(v.classes.map(c => [c.name, c.letter, c.pct]), [['Algorithms', 'A-', 91]]);
  assert.equal(v.gpa.projected, 3.7);
  assert.deepEqual(v.clubs.map(c => [c.name, c.role, c.hoursPerWeek]), [['Quant society', 'Workshop lead', 3]]);
  assert.deepEqual(v.papers.map(p => [p.name, p.words, p.targetWords]), [['Threshold paper', 5, 6000]]);
  assert.equal(v.roles.length, 0);
});

test('GitHub: repos with last push and open PRs become project notes; 401 → connector need', async () => {
  const { vault, index, log } = await setup();
  const secrets = { get: async () => 'ghp_test', set: async () => {}, del: async () => {} };
  const calls: string[] = [];
  const ok = async (url: string, init: any) => {
    calls.push(url); assert.equal(init.headers.authorization, 'Bearer ghp_test');
    if (url.includes('/user/repos')) return new Response(JSON.stringify([{ name: 'helios', full_name: 'dan/helios', html_url: 'https://github.com/dan/helios', pushed_at: '2026-10-30T10:00:00Z', description: 'AI hub', private: true }]));
    if (url.includes('/pulls')) return new Response(JSON.stringify([{ number: 4 }, { number: 5 }]));
    return new Response('[]', { status: 404 });
  };
  await createGithub({ fetch: ok as never }).definition.sync({ vault, index, log, secrets });
  const n = await vault.read('Pillars/Professional/Projects/helios.md');
  assert.equal(n.fm.lastPush, '2026-10-30T10:00:00Z');
  assert.equal(n.fm.openPRs, 2);
  assert.ok(calls.every(u => u.startsWith('https://api.github.com/')));

  const denied = async () => new Response('{"message":"Bad credentials"}', { status: 401 });
  await assert.rejects(createGithub({ fetch: denied as never }).definition.sync({ vault, index, log, secrets }), NeedsSignIn);
  const none = { ...secrets, get: async () => null };
  await assert.rejects(createGithub({ fetch: ok as never }).definition.sync({ vault, index, log, secrets: none }), (e: any) => e instanceof NeedsSignIn && /GitHub token/.test(e.need));
});

test('LinkedIn import adds new connections to Professional network and never changes an existing person’s circle', async () => {
  const { dir, vault, index } = await setup();
  await vault.write('People/Marcus Lee.md', { id: 'person-marcus', type: 'person', sensitivity: 'local', source: { kind: 'service', ref: 'contacts:1' }, name: 'Marcus Lee', circle: 'Friendship', cadence: 14, bring: [], log: [], updates: [], handles: ['marcus@example.com'] } as never, '');
  await vault.write('People/Dana Wu.md', { id: 'person-dana', type: 'person', sensitivity: 'local', source: { kind: 'service', ref: 'contacts:2' }, name: 'Dana W.', circle: 'Family', cadence: 30, bring: [], log: [], updates: [], handles: ['dana@example.com'] } as never, '');
  const work = join(dir, 'export'); await mkdir(work);
  await writeFile(join(work, 'Connections.csv'), 'Notes:\n"When exporting your connection data, you may notice..."\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\n' +
    'Marcus,Lee,https://www.linkedin.com/in/marcus,,Lattice Pay,Engineer,12 Mar 2025\n' +
    'Dana,Wu,https://www.linkedin.com/in/dana,dana@example.com,Acme,Analyst,01 Jan 2024\n' +
    'Chris,Novak,https://www.linkedin.com/in/chris,,"Kestrel Partners, LLC",Recruiter,19 Oct 2026\n');
  await promisify(execFile)('zip', ['-q', join(dir, 'export.zip'), 'Connections.csv'], { cwd: work });
  const r = await importLinkedIn({ vault, index }, await readFile(join(dir, 'export.zip')));
  assert.deepEqual(r, { created: 1, matched: 2 });
  assert.equal((await vault.read('People/Marcus Lee.md')).fm.circle, 'Friendship');
  assert.equal((await vault.read('People/Dana Wu.md')).fm.circle, 'Family');
  const chris = await vault.read('People/Chris Novak.md');
  assert.equal(chris.fm.circle, 'Professional network');
  assert.equal(chris.fm.sensitivity, 'local');
  assert.deepEqual((chris.fm as any).linkedin, { company: 'Kestrel Partners, LLC', position: 'Recruiter', url: 'https://www.linkedin.com/in/chris', since: '19 Oct 2026' });
  assert.deepEqual(await importLinkedIn({ vault, index }, await readFile(join(dir, 'export.zip'))), { created: 0, matched: 3 }, 'importing twice adds nobody');
  await assert.rejects(importLinkedIn({ vault, index }, Buffer.from('not a zip')), /LinkedIn export/);
});

test('GET /api/professional and POST /api/import/linkedin over a passkey session', async t => {
  const { dir, vault, log, index } = await setup();
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Authenticator, Client } = await import('./helpers/authenticator.ts');
  await note(vault, 'Pillars/Professional/Clubs/Tri club.md', { type: 'club', role: 'Treasurer', hoursPerWeek: 2 });
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true,
    professional: { view: () => professionalView(vault), importLinkedIn: (zip: Buffer) => importLinkedIn({ vault, index }, zip) } });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  const v = await mac.req('GET', '/api/professional');
  assert.equal(v.status, 200);
  assert.equal(v.body.clubs[0].role, 'Treasurer');

  const work = join(dir, 'x'); await mkdir(work);
  await writeFile(join(work, 'Connections.csv'), 'First Name,Last Name,URL,Email Address,Company,Position,Connected On\nAna,Reyes,https://www.linkedin.com/in/ana,,University,Professor,01 Sep 2025\n');
  await promisify(execFile)('zip', ['-q', join(dir, 'x.zip'), 'Connections.csv'], { cwd: work });
  const zip = await readFile(join(dir, 'x.zip'));
  const { request } = await import('node:http');
  const raw = (body: Buffer, type: string) => new Promise<{ status: number; body: any }>((ok, bad) => {
    const u = new URL(srv.url);
    request({ host: u.hostname, port: u.port, path: '/api/import/linkedin', method: 'POST',
      headers: { host, origin: `http://${host}`, cookie: mac.cookie, 'x-helios-session': mac.session, 'content-type': type } }, r => {
      let t = ''; r.on('data', c => (t += c)); r.on('end', () => ok({ status: r.statusCode!, body: JSON.parse(t) }));
    }).on('error', bad).end(body);
  });
  assert.equal((await raw(zip, 'text/plain')).status, 415);
  const r = await raw(zip, 'application/zip');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { created: 1, matched: 0 });
  assert.equal((await raw(Buffer.from('nope'), 'application/zip')).status, 400);
});

test('GitHub: a repo whose PRs fail does not stop later repos; the first error is thrown after the loop', async () => {
  const { vault, index, log } = await setup();
  const secrets = { get: async () => 'ghp_test', set: async () => {}, del: async () => {} };
  const repo = (name: string) => ({ name, full_name: `dan/${name}`, html_url: `https://github.com/dan/${name}`, pushed_at: '2026-10-30T10:00:00Z', description: '', private: true });
  const ok = async (url: string) => {
    if (url.includes('/user/repos')) return new Response(JSON.stringify([repo('broken'), repo('fine')]));
    if (url.includes('/repos/dan/broken/')) return new Response('{}', { status: 500 });
    return new Response(JSON.stringify([{ number: 1 }]));
  };
  await assert.rejects(createGithub({ fetch: ok as never }).definition.sync({ vault, index, log, secrets }), /GitHub answered 500/);
  assert.equal((await vault.read('Pillars/Professional/Projects/fine.md')).fm.openPRs, 1);
});

test('GitHub: a 403 on one repo is a sign-in need and stops the sync at once', async () => {
  const { vault, index, log } = await setup();
  const secrets = { get: async () => 'ghp_test', set: async () => {}, del: async () => {} };
  const repo = (name: string) => ({ name, full_name: `dan/${name}`, html_url: '', pushed_at: '', description: '', private: true });
  const denied = async (url: string) => {
    if (url.includes('/user/repos')) return new Response(JSON.stringify([repo('locked'), repo('later')]));
    if (url.includes('/repos/dan/locked/')) return new Response('{}', { status: 403 });
    return new Response('[]');
  };
  await assert.rejects(createGithub({ fetch: denied as never }).definition.sync({ vault, index, log, secrets }), NeedsSignIn);
  await assert.rejects(vault.read('Pillars/Professional/Projects/later.md'));
});

test('CSV: a quote in the middle of a field is kept; a quoted field still unwraps', () => {
  assert.deepEqual(parseCsv('a,Head of "Growth",c\n"x, y","say ""hi"""'), [['a', 'Head of "Growth"', 'c'], ['x, y', 'say "hi"']]);
});

test('a negative score grades as F instead of crashing the GPA', () => {
  assert.deepEqual(gpa([{ name: 'Broken', credits: 3, grades: [{ item: 'x', weight: 1, score: -5 }] }]), { projected: 0, lowest: 'Broken' });
});
