import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { projectRecords, seedProjects, createProject, patchProject, trashProject, writeMetrics } from '../src/projects.ts';
import { createEtsy } from '../src/connectors/etsy.ts';
import { createYoutube } from '../src/connectors/youtube.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'projects-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  return { dir, vault, log: new EventLog(vault) };
}
const proj = (vault: Vault, folder: string, fm: object) =>
  vault.write(`Projects/${folder}/Project.md`, { id: `p-${folder.toLowerCase()}`, type: 'project', sensitivity: 'cloud', source: { kind: 'user', ref: folder }, name: folder, icon: 'folder', stage: 'Building', status: 'active', line: 'x', next: 'y', steps: [], ...fm } as never, '');

test('a folder with Project.md, two notes and a file is one project with 2 notes and the file', async () => {
  const { vault } = await setup();
  await proj(vault, 'Drone', { line: 'FPV build', steps: [['Order the frame', true], ['Flash the FC', false]], building: 'b-hq' });
  await vault.write('Projects/Drone/Parts list.md', { id: 'n1', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } } as never, 'Frame, motors, ESC.\n');
  await vault.write('Projects/Drone/Flight log.md', { id: 'n2', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } } as never, 'First hover.\n');
  await writeFile(join(await vault.resolve('Projects/Drone'), 'frame.stl'), Buffer.alloc(2048));
  const [p] = await projectRecords(vault) as any[];
  assert.equal(p.id, 'p-drone'); assert.equal(p.name, 'Drone');
  assert.deepEqual(p.notes.map((n: string[]) => n[0]).sort(), ['Flight log', 'Parts list']);
  assert.deepEqual(p.files.map((f: string[]) => [f[0], f[1]]), [['frame.stl', '2 KB']]);
  assert.deepEqual(p.steps, [['Order the frame', true], ['Flash the FC', false]]);
  assert.deepEqual(p.status, ['Building', 'run']);
  assert.deepEqual(p.building, ['b-hq', 'Helios HQ']);
});

test('a past project sorts under Past, after every active one', async () => {
  const { vault } = await setup();
  await proj(vault, 'Aardvark', { status: 'past', stage: 'Ended April 2024' });
  await proj(vault, 'Zebra', {});
  const list = await projectRecords(vault) as any[];
  assert.deepEqual(list.map(p => [p.name, p.past]), [['Zebra', false], ['Aardvark', true]]);
  assert.deepEqual(list[1].status, ['Ended April 2024', 'sched']);
});

test('starter projects: ten active and two past, created once, Daniel’s edits kept', async () => {
  const { vault } = await setup();
  assert.equal(await seedProjects(vault), 12);
  const list = await projectRecords(vault) as any[];
  assert.equal(list.filter(p => !p.past).length, 10);
  assert.ok(list.some(p => p.id === 'p-posting' && p.name === 'Posting'));
  assert.ok(list.some(p => p.id === 'p-clothing' && p.name === 'VYCE / Solace'));
  const n = await vault.read('Projects/Posting/Project.md');
  await vault.write(n.path, { ...n.fm, next: 'Mine' } as never, n.body);
  assert.equal(await seedProjects(vault), 0);
  assert.equal((await vault.read('Projects/Posting/Project.md')).fm.next, 'Mine');
});

test('creating a project: a folder from the New project dialog; an existing name is 409; PATCH changes steps and stage', async () => {
  const { vault } = await setup();
  await seedProjects(vault);
  assert.deepEqual(await createProject(vault, { name: 'posting' }), { error: 'You already have a project called posting', status: 409 });
  assert.deepEqual(await createProject(vault, { name: '../x' }), { error: 'Give the project a name with letters or numbers', status: 400 });
  const r = await createProject(vault, { name: 'Race-day nutrition guide', line: 'A one-page guide' }) as any;
  assert.equal(r.project.id, 'p-race-day-nutrition-guide');
  assert.equal((await vault.read('Projects/Race-day nutrition guide/Project.md')).fm.line, 'A one-page guide');
  assert.equal(await patchProject(vault, 'p-race-day-nutrition-guide', { steps: [['Outline', true]], stage: 'Drafting' }) !== null, true);
  const p = (await projectRecords(vault) as any[]).find(x => x.id === 'p-race-day-nutrition-guide');
  assert.deepEqual([p.steps, p.status[0]], [[['Outline', true]], 'Drafting']);
  assert.equal(await patchProject(vault, 'p-posting', { icon: 'x' }), 'invalid');
  assert.equal(await patchProject(vault, 'p-nope', { stage: 'x' }), null);
});

const secretsWith = (m: Record<string, string>) => { const s = new Map(Object.entries(m)); return { get: async (k: string) => s.get(k) ?? null, set: async (k: string, v: string) => { s.set(k, v); }, del: async (k: string) => { s.delete(k); } }; };

test('concurrent step edits merge and a reordered step is refused', async () => {
  const { vault } = await setup();
  await proj(vault, 'Drone', { steps: [['Frame', false], ['Controller', false]] });
  await Promise.all([
    patchProject(vault, 'p-drone', { step: [0, 'Frame', true] }),
    patchProject(vault, 'p-drone', { step: [1, 'Controller', true] }),
    patchProject(vault, 'p-drone', { stage: 'Assembly' }),
  ]);
  assert.equal(await patchProject(vault, 'p-drone', { step: [0, 'Controller', false] }), 'stale-step');
  const note = await vault.read('Projects/Drone/Project.md');
  assert.deepEqual(note.fm.steps, [['Frame', true], ['Controller', true]]);
  assert.equal(note.fm.stage, 'Assembly');
});

test('Etsy: orders and revenue onto projects whose metrics come from Etsy; 401 → need and the page still renders', async () => {
  const { dir, vault, log } = await setup();
  await seedProjects(vault);
  const index = new Index(join(dir, 'index.db'));
  const secrets = secretsWith({ 'etsy-client': '{"keystring":"k"}', 'etsy-tokens': JSON.stringify({ access: '1.at', refresh: 'rt', expires: Date.now() + 3_600_000 }) });
  const ok = async (u: string, init: any) => {
    assert.equal(init.headers['x-api-key'], 'k'); assert.equal(init.headers.authorization, 'Bearer 1.at');
    if (u.endsWith('/users/me')) return Response.json({ user_id: 1, shop_id: 42 });
    return Response.json({ count: 2, results: [{ grandtotal: { amount: 4500, divisor: 100 } }, { grandtotal: { amount: 2250, divisor: 100 } }] });
  };
  await createEtsy({ secrets, fetch: ok as never, redirectUri: 'http://127.0.0.1:4100/oauth/etsy/callback' }).definition.sync({ vault, index, log, secrets });
  const photo = (await projectRecords(vault) as any[]).find(p => p.id === 'p-photo');
  assert.deepEqual([photo.metrics.source, photo.metrics.orders30d, photo.metrics.revenue30d], ['etsy', 2, 67.5]);
  const denied = async () => new Response('{}', { status: 401 });
  await assert.rejects(createEtsy({ secrets, fetch: denied as never, redirectUri: 'http://127.0.0.1:4100/oauth/etsy/callback' }).definition.sync({ vault, index, log, secrets }), NeedsSignIn);
  assert.equal((await projectRecords(vault) as any[]).find(p => p.id === 'p-photo').metrics.orders30d, 2, 'last good figures stay');
});

test('YouTube: views and subscribers onto projects whose metrics come from YouTube; 403 → need', async () => {
  const { dir, vault, log } = await setup();
  await seedProjects(vault);
  const index = new Index(join(dir, 'index.db'));
  const fetcher = async (u: string, init: any) => {
    assert.equal(init.headers.authorization, 'Bearer g');
    if (u.startsWith('https://www.googleapis.com/youtube/v3/channels')) return Response.json({ items: [{ statistics: { subscriberCount: '1840', viewCount: '91000' } }] });
    return Response.json({ rows: [[12345]] });
  };
  await createYoutube({ token: async () => 'g', fetch: fetcher as never }).definition.sync({ vault, index, log, secrets: secretsWith({}) });
  const brand = (await projectRecords(vault) as any[]).find(p => p.metrics?.source === 'youtube');
  assert.deepEqual([brand.metrics.subscribers, brand.metrics.views30d], [1840, 12345]);
  await assert.rejects(createYoutube({ token: async () => 'g', fetch: (async () => new Response('{}', { status: 403 })) as never }).definition.sync({ vault, index, log, secrets: secretsWith({}) }),
    (e: any) => e instanceof NeedsSignIn && /YouTube/.test(e.need));
});

test('POST /api/projects and PATCH /api/projects/:id over a passkey session', async t => {
  const { dir, vault, log } = await setup();
  await seedProjects(vault);
  const index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true,
    projects: { create: (b: unknown) => createProject(vault, b), patch: (id: string, b: unknown) => patchProject(vault, id, b), trash: (id: string) => trashProject(vault, id) } });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  assert.equal((await mac.post('/api/projects', { name: 'Posting' })).status, 409);
  assert.equal((await mac.post('/api/projects', { name: 'Kite' })).status, 201);
  assert.equal((await mac.req('PATCH', '/api/projects/p-kite', { stage: 'Sketching' }, { origin: `http://${host}` })).status, 200);
  assert.equal((await mac.req('PATCH', '/api/projects/p-kite', { stage: 'x' }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await vault.read('Projects/Kite/Project.md')).fm.stage, 'Sketching');
  const list = await mac.get('/api/projects');
  assert.equal(list.status, 200, 'GET still lists the collection');
  assert.ok(list.body.some((p: any) => p.id === 'p-kite'));
  assert.equal((await mac.req('DELETE', '/api/projects/p-kite', undefined, { origin: 'http://evil.example' })).status, 403);
  await vault.write('Projects/Kite/Plan.md', { id: 'kite-plan', type: 'note', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } } as never, 'kiteword');
  await index.rebuild(vault, log);
  assert.equal(index.search('kiteword').length, 1);
  assert.equal((await mac.req('DELETE', '/api/projects/p-kite', undefined, { origin: `http://${host}` })).status, 200);
  assert.equal((await mac.req('DELETE', '/api/projects/p-kite', undefined, { origin: `http://${host}` })).status, 404);
  assert.ok(!(await mac.get('/api/projects')).body.some((p: any) => p.id === 'p-kite'), 'gone from the collection');
  assert.equal(index.search('kiteword').length, 0, 'its notes leave search at once');
  await index.rebuild(vault, log);
  assert.equal(index.search('kiteword').length, 0, 'and stay out after a rebuild, though they are kept in the trash');
});

test('a deleted project moves whole into the vault trash and stays deleted after seeding', async () => {
  const { dir, vault } = await setup();
  await seedProjects(vault);
  await writeFile(join(dir, 'Helios/Projects/Drone/shots.pdf'), 'pdf bytes');
  assert.equal(await trashProject(vault, 'p-nope'), null);
  const paths = await trashProject(vault, 'p-drone');
  assert.deepEqual(paths, ['Projects/Drone/Project.md']);
  assert.ok(!(await projectRecords(vault) as any[]).some(p => p.id === 'p-drone'));
  const [kept] = await readdir(join(dir, 'Helios/.trash/Projects'));
  assert.match(kept, /^Drone \d+$/);
  assert.equal(await readFile(join(dir, 'Helios/.trash/Projects', kept, 'shots.pdf'), 'utf8'), 'pdf bytes', 'files are kept');
  await seedProjects(vault);
  assert.ok(!(await projectRecords(vault) as any[]).some(p => p.id === 'p-drone'), 'a starter stays deleted');
  const second = await createProject(vault, { name: 'Drone' });
  assert.ok('project' in second, 'the name is free again');
  await trashProject(vault, 'p-drone');
  assert.equal((await readdir(join(dir, 'Helios/.trash/Projects'))).filter(f => !f.endsWith('.json')).length, 2, 'a second delete never overwrites the first');
});

test('Etsy: pages through every receipt in the 30 days, not just the first 100', async () => {
  const { dir, vault, log } = await setup();
  await seedProjects(vault);
  const index = new Index(join(dir, 'index.db'));
  const secrets = secretsWith({ 'etsy-client': '{"keystring":"k"}', 'etsy-tokens': JSON.stringify({ access: '1.at', refresh: 'rt', expires: Date.now() + 3_600_000 }) });
  const all = Array.from({ length: 250 }, () => ({ grandtotal: { amount: 100, divisor: 100 } }));
  const offsets: number[] = [];
  const paged = async (u: string) => {
    if (u.endsWith('/users/me')) return Response.json({ user_id: 1, shop_id: 42 });
    const offset = Number(new URL(u).searchParams.get('offset') ?? 0);
    offsets.push(offset);
    return Response.json({ count: all.length, results: all.slice(offset, offset + 100) });
  };
  await createEtsy({ secrets, fetch: paged as never, redirectUri: 'http://127.0.0.1:4100/oauth/etsy/callback' }).definition.sync({ vault, index, log, secrets });
  const photo = (await projectRecords(vault) as any[]).find(p => p.id === 'p-photo');
  assert.deepEqual([photo.metrics.orders30d, photo.metrics.revenue30d], [250, 250]);
  assert.deepEqual(offsets, [0, 100, 200]);
});
