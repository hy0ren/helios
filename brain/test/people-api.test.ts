import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';
import { localDay, DAY } from '../src/dates.ts';

// Days relative to the real clock: the server refuses log days in the future.
const ago = (n: number) => new Date(Date.now() - n * DAY), recent = localDay(ago(3)), older = localDay(ago(30));

const fm = { id: 'person-ann', type: 'person', sensitivity: 'local', source: { kind: 'service', ref: 'contacts:C1' },
  contactId: 'C1', name: 'Ann Lee', bday: '03-14', groups: ['College'], handles: ['+15125550100'], inContacts: true,
  lastContact: { at: ago(10).toISOString(), via: 'imessage' },
  circle: 'Friendship', cadence: 30, bring: [['Ask about the trip', false]], log: [], updates: [], line: 'From the lab.' } as const;

async function setup(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'people-api-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  await vault.write('People/Ann Lee.md', fm as never, 'Her notes.\n');
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db'));
  await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const socket = join(dir, 'b.sock');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  const patch = (id: string, body: unknown, headers: Record<string, string> = { origin: `http://${host}` }) => mac.req('PATCH', `/api/people/${id}`, body, headers);
  return { vault, index, srv, mac, host, socket, patch };
}

test('PATCH changes cadence only, through the vault and the index', async t => {
  const f = await setup(t);
  const before = await f.vault.read('People/Ann Lee.md');
  const r = await f.patch('person-ann', { cadence: 14 });
  assert.equal(r.status, 200);
  assert.equal(r.body.id, 'person-ann'); assert.equal(r.body.cadence, 14); assert.equal(r.body.name, 'Ann Lee');
  const after = await f.vault.read('People/Ann Lee.md');
  const strip = (x: Record<string, unknown>) => { const { cadence, updated, ...rest } = x; return rest; };
  assert.deepEqual(strip(after.fm), strip(before.fm)); assert.equal(after.fm.cadence, 14); assert.equal(after.body, 'Her notes.\n');
  assert.equal((f.index.list('people') as any[])[0].cadence, 14);
});

test('PATCH finds a person in a People subfolder past a plain note without frontmatter', async t => {
  const f = await setup(t);
  const n = await f.vault.read('People/Ann Lee.md');
  await f.vault.write('People/College/Ann Lee.md', n.fm as never, n.body); await f.vault.remove('People/Ann Lee.md');
  await writeFile(join(f.vault.root, 'People', 'plain.md'), 'just text');
  const r = await f.patch('person-ann', { cadence: 7 });
  assert.equal(r.status, 200); assert.equal(r.body.cadence, 7);
  assert.equal((await f.vault.read('People/College/Ann Lee.md')).fm.cadence, 7);
});

test('PATCH accepts bring, log, circle and romantic; a newer manual log entry moves last contact', async t => {
  const f = await setup(t);
  const r = await f.patch('person-ann', { bring: [['Ask about the trip', true]], circle: 'Family', romantic: true, log: [[recent, 'Coffee', 'Blue Bottle']] });
  assert.equal(r.status, 200);
  const n = await f.vault.read('People/Ann Lee.md');
  assert.deepEqual(n.fm.bring, [['Ask about the trip', true]]); assert.equal(n.fm.circle, 'Family'); assert.equal(n.fm.romantic, true);
  assert.deepEqual(n.fm.log, [[recent, 'Coffee', 'Blue Bottle']]);
  assert.equal((n.fm.lastContact as any).via, 'manual'); assert.equal(r.body.last, recent); assert.equal(r.body.lastWhat, 'Manual');
  // An older entry doesn't move it back.
  const at = (n.fm.lastContact as any).at;
  assert.equal((await f.patch('person-ann', { log: [[older, 'Call', '']] })).body.last, recent);
  assert.equal(((await f.vault.read('People/Ann Lee.md')).fm.lastContact as any).at, at);
});

test('PATCH rejects anything but Daniel\'s fields with valid values', async t => {
  const f = await setup(t);
  const raw = await readFile(join(f.vault.root, 'People/Ann Lee.md'), 'utf8');
  for (const body of [{ name: 'X' }, { cadence: 45 }, { cadence: '14' }, { circle: 'Enemies' }, { bring: [['x']] }, { bring: [[1, true]] },
    { log: [['10/25', 'x', 'y']] }, { log: [['2026-13-45', 'x', 'y']] }, { log: [['2026-02-31', 'x', 'y']] }, { log: [['2999-01-01', 'x', 'y']] }, { log: [['2026-10-25', 'x']] }, { romantic: 'yes' }, { lastContact: { at: '2026-10-27' } }, {}, [], null, { cadence: 14, handles: [] }])
    assert.equal((await f.patch('person-ann', body)).status, 400, JSON.stringify(body));
  assert.equal(await readFile(join(f.vault.root, 'People/Ann Lee.md'), 'utf8'), raw);
  assert.equal((await f.patch('person-nobody', { cadence: 14 })).status, 404);
});

test('PATCH keeps the guards: session and Origin on TCP, the owner-only socket trusted', async t => {
  const f = await setup(t);
  assert.equal((await f.patch('person-ann', { cadence: 7 }, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await f.patch('person-ann', { cadence: 7 }, { origin: `http://${f.host}`, 'x-helios-session': 'nope' })).status, 401);
  const viaSocket = await new Promise<number>((ok, bad) => {
    request({ socketPath: f.socket, path: '/api/people/person-ann', method: 'PATCH', headers: { host: 'localhost', 'content-type': 'application/json' } },
      r => { r.resume(); r.on('end', () => ok(r.statusCode!)); }).on('error', bad).end(JSON.stringify({ cadence: 7 }));
  });
  assert.equal(viaSocket, 200);
  assert.equal((await f.vault.read('People/Ann Lee.md')).fm.cadence, 7);
});

test('POST /api/people adds someone to a circle with their relationship; an existing name is updated, not duplicated', async t => {
  const f = await setup(t);
  const post = (body: unknown) => f.mac.post('/api/people', body);
  const mom = await post({ name: 'Linda Mastick', circle: 'Family', relation: 'Mother', cadence: 7, bday: '1968-04-02', email: 'Linda@Example.com' });
  assert.equal(mom.status, 201);
  assert.deepEqual([mom.body.name, mom.body.circle, mom.body.relation, mom.body.cadence, mom.body.bday, mom.body.inContacts], ['Linda Mastick', 'Family', 'Mother', 7, '1968-04-02', false]);
  const saved = await f.vault.read(mom.body.provenance.ref);
  assert.deepEqual([saved.path, saved.fm.sensitivity, saved.fm.handles], ['People/Linda Mastick.md', 'local', ['linda@example.com']]);
  assert.ok(f.index.list('people').some((p: any) => p.id === mom.body.id));
  // Ann came from Contacts: adding her by name moves her into Mentorship with a relationship, and keeps her note.
  const ann = await post({ name: 'ann lee', circle: 'Mentorship', relation: 'Mentor' });
  assert.equal(ann.status, 200); assert.deepEqual([ann.body.id, ann.body.circle, ann.body.relation], ['person-ann', 'Mentorship', 'Mentor']);
  assert.equal((await f.vault.read('People/Ann Lee.md')).body, 'Her notes.\n');
  for (const bad of [{ name: '', circle: 'Family' }, { name: 'X', circle: 'Coworkers' }, { name: 'X', circle: 'Family', relation: 'x'.repeat(41) }, { name: 'X', circle: 'Family', cadence: 3 },
    { name: 'X', circle: 'Family', bday: '2026-02-31' }, { name: 'X', circle: 'Romantic', since: '2024' }, { name: 'X', circle: 'Family', email: 'nope' }, { name: 'X', circle: 'Family', extra: 1 }])
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
});

test('a partner is added to Romantic with since; relationship and since can change later; Contacts still owns its birthdays', async t => {
  const f = await setup(t);
  const alex = await f.mac.post('/api/people', { name: 'Alex Kim', circle: 'Romantic', relation: 'Partner', since: '2024-06' });
  assert.deepEqual([alex.status, alex.body.circle, alex.body.romantic, alex.body.since, alex.body.cadence], [201, 'Romantic', true, '2024-06', 7]);
  const r = await f.patch(alex.body.id, { relation: 'Fiancée', since: '2024-05', bday: '01-17' });
  assert.deepEqual([r.status, r.body.relation, r.body.since, r.body.bday], [200, 'Fiancée', '2024-05', '01-17']);
  assert.equal((await f.patch('person-ann', { bday: '05-01' })).status, 400, 'a Contacts person’s birthday is changed in Contacts');
  assert.equal((await f.patch(alex.body.id, { since: 'June' })).status, 400);
});
