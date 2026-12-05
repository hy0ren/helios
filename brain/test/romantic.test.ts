import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { Index } from '../src/index-db.ts';
import { createPolicy } from '../src/policy.ts';
import { startServer } from '../src/server.ts';
import { together, romanticView } from '../src/romantic.ts';
import { Authenticator, Client } from './helpers/authenticator.ts';

const note = (vault: Vault, rel: string, fm: Record<string, unknown>) =>
  vault.write(rel, { id: rel, type: 'romantic', sensitivity: 'local', source: { kind: 'user', ref: rel }, ...fm }, '');

const fixture = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rom-'));
  const vault = new Vault(join(dir, 'Helios'));
  await vault.ensureLayout();
  await vault.write('People/Alex.md', { id: 'alex', type: 'person', name: 'Alex', romantic: true, since: '2024-06', sensitivity: 'local', source: { kind: 'service', ref: 'contacts:a' } }, '');
  await vault.write('People/Ann.md', { id: 'ann', type: 'person', name: 'Ann', sensitivity: 'local', source: { kind: 'service', ref: 'contacts:b' } }, '');
  const R = 'Pillars/Romantic/';
  await note(vault, R + 'anniv.md', { kind: 'milestone', title: 'Anniversary', date: '2026-11-20' });
  await note(vault, R + 'dinner.md', { kind: 'date', title: 'Dinner at Lupa', date: '2026-10-30' });
  await note(vault, R + 'past.md', { kind: 'date', title: 'Old date', date: '2026-10-01' });
  await note(vault, R + 'far.md', { kind: 'date', title: 'Ski trip', date: '2027-01-15' });
  await note(vault, R + 'hike.md', { kind: 'idea', title: 'Sunrise hike' });
  await note(vault, R + 'scarf.md', { kind: 'gift', title: 'Green scarf' });
  await note(vault, R + 'tea.md', { kind: 'remember', title: 'Oat milk, no sugar' });
  return { dir, vault };
};

test('together in words', () => {
  assert.equal(together('2024-06', '2026-10-24'), 'two years and four months');
  assert.equal(together('2025-09', '2026-10-24'), 'one year and one month');
  assert.equal(together('2024-10', '2026-10-24'), 'two years');
  assert.equal(together('2026-07', '2026-10-24'), 'three months');
  assert.equal(together('2026-10', '2026-10-24'), 'less than a month');
  assert.equal(together('2012-01', '2026-10-24'), '14 years and nine months');
});

test('view: Alex, upcoming in 30 days in order, undated items in their lists', async () => {
  const { vault } = await fixture();
  const v = await romanticView(vault, '2026-10-24');
  assert.deepEqual(v.person, { id: 'alex', name: 'Alex', relation: '' });
  assert.equal(v.since, '2024-06');
  assert.equal(v.together, 'two years and four months');
  assert.deepEqual(v.upcoming.map(i => i.title), ['Dinner at Lupa', 'Anniversary']);
  assert.deepEqual(v.upcoming.map(i => i.date), ['2026-10-30', '2026-11-20']);
  assert.deepEqual(v.memories.map(i => i.title), ['Old date']);
  assert.deepEqual(v.ideas.map(i => i.title), ['Sunrise hike']);
  assert.deepEqual(v.gifts.map(i => i.title), ['Green scarf']);
  assert.deepEqual(v.remember.map(i => i.title), ['Oat milk, no sugar']);
});

test('view finds Alex in a People subfolder and skips a plain note without frontmatter', async () => {
  const { vault } = await fixture();
  await mkdir(join(vault.root, 'People', 'Close'));
  await writeFile(join(vault.root, 'People', 'Close', 'Alex.md'), (await import('node:fs')).readFileSync(join(vault.root, 'People', 'Alex.md')));
  await vault.remove('People/Alex.md');
  await writeFile(join(vault.root, 'People', 'plain.md'), 'just text');
  assert.deepEqual((await romanticView(vault, '2026-10-24')).person, { id: 'alex', name: 'Alex', relation: '' });
});

test('view without a romantic person is empty, not an error', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rom-'));
  const vault = new Vault(join(dir, 'Helios'));
  const v = await romanticView(vault, '2026-10-24');
  assert.deepEqual(v, { partners: [], person: null, since: null, together: '', upcoming: [], memories: [], ideas: [], gifts: [], remember: [] });
});

test('GET /api/romantic needs a session', async () => {
  const { dir, vault } = await fixture();
  const log = new EventLog(vault);
  const appDir = join(dir, 'dist');
  await mkdir(appDir);
  await writeFile(join(appDir, 'index.html'), '<html>hi</html>');
  const config = { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [] };
  const romantic = { view: () => romanticView(vault, '2026-10-24') };
  const srv = await startServer({ config, vault, log, index: new Index(join(dir, 'index.db')), policy: createPolicy(log), appDir, probe: async () => true, romantic });
  try {
    assert.equal((await fetch(srv.url + '/api/romantic')).status, 401);
    const mac = new Client(srv.url, `localhost:${new URL(srv.url).port}`);
    await mac.register(new Authenticator());
    const r = await fetch(srv.url + '/api/romantic', { headers: { cookie: mac.cookie, 'x-helios-session': mac.session } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).together, 'two years and four months');
  } finally { await srv.close(); }
});

test('every partner is listed, and each has a view; notes for one partner stay on that partner’s page', async () => {
  const { vault } = await fixture();
  await vault.write('People/Sam.md', { id: 'sam', type: 'person', name: 'Sam', romantic: true, since: '2026-01', sensitivity: 'local', source: { kind: 'user', ref: 'x' } }, '');
  await note(vault, 'Pillars/Romantic/sam-gift.md', { kind: 'gift', title: 'Climbing shoes', partner: 'sam' });
  const all = await romanticView(vault, '2026-10-20');
  assert.deepEqual(all.partners.map((p: any) => [p.id, p.name]), [['alex', 'Alex'], ['sam', 'Sam']]);
  const sam = await romanticView(vault, '2026-10-20', 'sam');
  assert.equal(sam.person!.name, 'Sam'); assert.deepEqual(sam.gifts.map((g: any) => g.title).sort(), ['Climbing shoes', 'Green scarf']);
  assert.ok(!(await romanticView(vault, '2026-10-20', 'alex')).gifts.some((g: any) => g.title === 'Climbing shoes'));
  assert.equal((await romanticView(vault, '2026-10-20', 'nobody')).person, null);
});
