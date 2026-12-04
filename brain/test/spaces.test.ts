import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { syncPeople, addPerson, trashPerson } from '../src/people.ts';
import { createAgents } from '../src/agents.ts';
import { listTrash } from '../src/trash.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

async function serve(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'spaces-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db')); await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never, vault, log, index, policy: createPolicy(log), appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host), origin = { origin: `http://${host}` };
  await mac.register(new Authenticator());
  const call = (m: string, p: string, b?: unknown) => mac.req(m, p, b, origin);
  return { dir, vault, index, mac, call, origin };
}

test('concurrent pillar edits keep both folders and reject a duplicate name', async t => {
  const { vault, mac, call } = await serve(t);
  const results = await Promise.all(['Creative', 'Travel', 'creative'].map(label => call('POST', '/api/spaces', { kind: 'pillar', label })));
  assert.deepEqual(results.map(r => r.status).sort(), [201, 201, 409]);
  const saved = (await vault.read('System/Spaces.md')).fm.spaces as { id: string }[];
  assert.deepEqual(saved.map(s => s.id).sort(), ['u-creative', 'u-travel']);

  const [page, renamed] = await Promise.all([
    call('POST', '/api/spaces/u-creative/pages', { label: 'Writing' }),
    call('PATCH', '/api/spaces/u-creative', { label: 'Creative work' }),
  ]);
  assert.equal(page.status, 201);
  assert.equal(renamed.status, 200);
  const creative = (await mac.get('/api/spaces')).body.find((s: { id: string }) => s.id === 'u-creative');
  assert.equal(creative.label, 'Creative work');
  assert.equal(creative.pages[0].label, 'Writing');
});

test('a section, its page and a note are real files that survive a rebuilt index, rename and delete', async t => {
  const { dir, vault, index, mac, call } = await serve(t);
  const made = await call('POST', '/api/spaces', { kind: 'section', label: 'Travel', icon: 'plane' });
  assert.equal(made.status, 201);
  assert.deepEqual(made.body.pages, [{ id: 'home', label: 'Home', icon: 'note' }]);
  assert.equal((await call('POST', '/api/spaces', { kind: 'section', label: 'travel' })).status, 409);
  assert.equal((await call('POST', '/api/spaces', { kind: 'section', label: '../x' })).status, 201, 'a path in a name is only ever a name');
  assert.ok((await readdir(join(dir, 'Helios/Spaces'))).every(n => !n.includes('/')));
  assert.equal((await call('POST', '/api/spaces/u-travel/pages', { label: 'Japan' })).status, 201);
  const note = await call('POST', '/api/notes', { folder: 'u-travel/japan', title: 'Packing', body: 'umbrella' });
  assert.equal(note.status, 201);
  assert.equal(note.body.provenance.ref, 'Spaces/Travel/Japan/Packing.md');
  assert.equal((await vault.read('Spaces/Travel/Japan/Packing.md')).fm.sensitivity, 'local', 'private by default');
  assert.equal(await vault.sensitivityFor('Spaces/Travel/Japan/Packing.md'), 'local');
  assert.equal((await mac.get('/api/notes')).body.find((n: any) => n.id === note.body.id).body, 'umbrella');
  const edited = await call('PATCH', `/api/notes/${note.body.id}`, { title: 'Bags', body: 'raincoat' });
  assert.equal(edited.body.provenance.ref, 'Spaces/Travel/Japan/Bags.md');
  assert.equal(index.search('umbrella').length, 0); assert.equal(index.search('raincoat').length, 1);
  assert.equal((await call('PATCH', '/api/spaces/u-travel', { label: 'Trips' })).status, 200);
  assert.equal((await call('PATCH', '/api/spaces/u-travel/pages/japan', { label: 'Kyoto' })).status, 200);
  assert.equal((await mac.get('/api/notes')).body.find((n: any) => n.id === note.body.id).provenance.ref, 'Spaces/Trips/Kyoto/Bags.md');
  assert.equal(index.search('raincoat')[0].path, 'Spaces/Trips/Kyoto/Bags.md');
  assert.equal((await mac.get('/api/spaces')).body.find((s: any) => s.id === 'u-travel').label, 'Trips', 'a new index reads System/Spaces.md');
});

test('deleted things leave search, list in the trash, restore whole, and only emptying erases them', async t => {
  const { dir, index, mac, call } = await serve(t);
  await call('POST', '/api/spaces', { kind: 'section', label: 'Travel', pages: [{ label: 'Japan' }, { label: 'Italy' }] });
  const note = (await call('POST', '/api/notes', { folder: 'u-travel/japan', title: 'Packing', body: 'umbrella' })).body;
  assert.equal((await call('DELETE', `/api/notes/${note.id}`)).status, 200);
  assert.equal(index.search('umbrella').length, 0);
  assert.equal((await mac.get('/api/notes')).body.length, 0);
  let trash = (await mac.get('/api/trash')).body;
  assert.deepEqual(trash.map((x: any) => [x.name, x.from]), [['Packing', 'Spaces/Travel/Japan/Packing.md']]);
  assert.equal((await call('POST', `/api/trash/${trash[0].id}/restore`)).status, 200);
  assert.equal((await mac.get('/api/notes')).body[0].title, 'Packing');
  assert.equal(index.search('umbrella').length, 1);
  assert.equal((await call('DELETE', '/api/spaces/u-travel/pages/japan')).status, 200);
  assert.equal((await mac.get('/api/spaces')).body[0].pages.length, 1);
  assert.equal((await call('DELETE', '/api/spaces/u-travel/pages/italy')).status, 409, 'a section keeps one page');
  trash = (await mac.get('/api/trash')).body;
  assert.equal((await call('POST', `/api/trash/${trash[0].id}/restore`)).status, 200);
  assert.equal((await mac.get('/api/spaces')).body[0].pages.length, 2, 'the page comes back');
  assert.equal((await call('DELETE', '/api/spaces/u-travel')).status, 200);
  assert.deepEqual((await mac.get('/api/spaces')).body, []);
  assert.equal(index.search('umbrella').length, 0);
  trash = (await mac.get('/api/trash')).body;
  await call('POST', '/api/spaces', { kind: 'section', label: 'Travel' });
  assert.equal((await call('POST', `/api/trash/${trash[0].id}/restore`)).status, 409, 'never over something new');
  await call('DELETE', '/api/spaces/u-travel');
  assert.equal((await call('POST', `/api/trash/${Buffer.from('../../etc').toString('base64url')}/restore`)).status, 404);
  assert.equal((await call('DELETE', `/api/trash/${Buffer.from('Spaces/..').toString('base64url')}`)).status, 404);
  const [first] = (await mac.get('/api/trash')).body;
  assert.equal((await call('DELETE', `/api/trash/${first.id}`)).status, 200);
  assert.equal((await call('DELETE', '/api/trash')).status, 200);
  assert.deepEqual((await mac.get('/api/trash')).body, []);
  assert.ok(!(await readdir(join(dir, 'Helios'))).includes('.trash'));
});

test('writes need the right Origin and a session', async t => {
  const { mac } = await serve(t);
  assert.equal((await mac.req('DELETE', '/api/trash', undefined, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await mac.req('POST', '/api/spaces', { kind: 'section', label: 'X' }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await fetch(new URL('/api/trash', mac.base))).status, 401);
});

test('a deleted contact is not imported again until restored', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'people-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'i.db')), contacts = async () => [{ contactId: 'c1', name: 'Quinn', phones: [], emails: [], birthday: null, groups: [] }] as never;
  const sync = () => syncPeople({ vault, index, contacts, lastContacts: async () => null } as never);
  assert.equal((await sync()).created, 1);
  const { record } = await addPerson(vault, { name: 'Hand Added', circle: 'Friendship' }) as any;
  assert.ok(await trashPerson(vault, record.id));
  const id = (index.list('people') as any[])[0].id;
  assert.ok(await trashPerson(vault, id));
  assert.equal((await sync()).created, 0);
  assert.equal((await listTrash(vault)).length, 2);
});

test('any agent can be deleted, and a built-in one stays deleted', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agents-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const agents = createAgents({ vault, log: new EventLog(vault) }); await agents.seed(); await agents.load();
  const note = await vault.read('Agents/herald.md');
  assert.ok(Array.isArray(await agents.remove('herald')), 'built-in agents can be deleted');
  await agents.seed(); await agents.load();
  assert.equal(agents.get('herald'), undefined, 'and they stay deleted across a restart');
  await vault.write('Agents/mine.md', { ...note.fm, id: 'mine', n: 'Mine', source: { kind: 'user', ref: 'city' } } as never, note.body);
  await agents.load();
  assert.deepEqual(await agents.remove('mine'), ['Agents/mine.md']);
  assert.equal(agents.get('mine'), undefined);
  assert.equal(await agents.remove('nobody'), null);
});

test('renaming a note only by letter case keeps its file instead of making a "note 2" copy', async t => {
  const { vault, call } = await serve(t);
  assert.equal((await call('POST', '/api/spaces', { kind: 'section', label: 'Travel' })).status, 201);
  const note = await call('POST', '/api/notes', { folder: 'u-travel/home', title: 'Note', body: 'x' });
  assert.equal(note.status, 201);
  const renamed = await call('PATCH', `/api/notes/${note.body.id}`, { title: 'note' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.provenance.ref, note.body.provenance.ref);
  assert.equal((await vault.read(note.body.provenance.ref)).fm.title, 'note');
});
