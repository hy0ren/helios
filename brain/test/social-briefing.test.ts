import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { syncPeople } from '../src/people.ts';
import { reachOut } from '../src/social.ts';
import { createDaily } from '../src/briefing/daily.ts';
import { route } from '../src/router.ts';

test('imported People feed the local Herald and survive in the daily note', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-social-herald-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'cache.db')), log = new EventLog(vault);
  await syncPeople({ vault, index, contacts: async () => [
    { contactId: 'birthday', name: 'Birthday Friend', birthday: '10-31', groups: ['Friends'], phones: ['+15125550100'], emails: [] },
    { contactId: 'drifting', name: 'Drifting Friend', birthday: null, groups: ['Friends'], phones: [], emails: ['drift@example.test'] },
    { contactId: 'recent', name: 'Recent Friend', birthday: null, groups: ['Friends'], phones: [], emails: ['recent@example.test'] },
  ], lastContacts: async () => new Map([
    ['+15125550100', { at: '2026-10-27T12:00:00Z', fromMe: true, count90: 1 }],
    ['drift@example.test', { at: '2026-08-01T12:00:00Z', fromMe: false, count90: 1 }],
    ['recent@example.test', { at: '2026-10-27T12:00:00Z', fromMe: true, count90: 1 }],
  ]) });
  const prompts: any[] = [], routes: any[] = [];
  const daily = createDaily({ vault, log,
    models: { url: role => { assert.equal(role, 'general'); return 'http://127.0.0.1:1'; } },
    route: request => { routes.push(request); return route(request); },
    local: async function* (url, messages) {
      assert.equal(url, 'http://127.0.0.1:1'); prompts.push(JSON.parse(messages[1].content));
      yield { kind: 'text', text: JSON.stringify({ headline: 'Two people to reach out to', prose: 'A birthday and a drifting friendship.', why: [] }) };
      yield { kind: 'done' };
    },
    sources: { mail: async () => [], events: async () => [], holdings: async () => [], quotes: async () => [], headlines: async () => [],
      people: async date => reachOut(index.list('people') as any[], date) },
  });
  const note = await daily.writeDaily('2026-10-28');
  const people = note.fm.people as { name: string; why: string }[];
  assert.deepEqual(people.map(p => p.name), ['Birthday Friend', 'Drifting Friend']);
  assert.match(people[0].why, /Birthday Oct 31/);
  assert.match(people[1].why, /days since you talked/);
  assert.deepEqual(prompts[0].reachOut, people);
  assert.equal(routes.length, 1); assert.equal(routes[0].kind, 'summarize'); assert.equal(routes[0].sensitivity, 'local');
  const saved = await vault.read(note.path);
  assert.deepEqual(saved.fm.people, people); assert.equal(await vault.sensitivityFor(note.path), 'local');
  const rebuilt = new Index(join(dir, 'rebuilt-cache.db')); await rebuilt.rebuild(vault, log);
  assert.deepEqual(reachOut(rebuilt.list('people') as any[], '2026-10-28'), people);
});
