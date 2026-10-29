import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { createContacts, normalizePhone } from '../src/connectors/contacts.ts';

const fixture = () => readFile(new URL('./fixtures/contacts.json', import.meta.url), 'utf8');

test('reads contacts, normalizes handles and skips nameless ones', async () => {
  const seen: string[] = [];
  const { readContacts } = createContacts({ binPath: '/fake/helios-contacts', run: async bin => { seen.push(bin); return fixture(); } });
  const people = await readContacts();
  assert.deepEqual(seen, ['/fake/helios-contacts']);
  assert.deepEqual(people.map(p => p.name), ['Alex Rivera', 'Sam Lee', 'Jo']);
  const [alex, sam, jo] = people;
  assert.deepEqual(alex.phones, ['+15125550100']);
  assert.deepEqual(sam.phones, ['+15125550100', '+15125550199', '+442079460958']);
  assert.deepEqual(alex.emails, ['alex@example.com']);
  assert.equal(alex.birthday, '1995-03-14');
  assert.equal(sam.birthday, '07-04');
  assert.equal(jo.birthday, null);
  assert.deepEqual(jo.groups, ['Work', 'Climbing']);
  assert.deepEqual(jo.phones, ['5550123']);
});

test('normalizePhone follows the US default region', () => {
  assert.equal(normalizePhone('(512) 555-0100'), '+15125550100');
  assert.equal(normalizePhone('+1 512-555-0100'), '+15125550100');
  assert.equal(normalizePhone('15125550100'), '+15125550100');
  assert.equal(normalizePhone('555-0123'), '5550123');
});

test('missing helper names the build script', async () => {
  const { readContacts } = createContacts({ run: async () => { throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }); } });
  await assert.rejects(readContacts(), /tools\/contacts\/build\.sh/);
});

test('denied Contacts access needs sign-in with how to grant it', async () => {
  const { readContacts } = createContacts({ run: async () => { throw Object.assign(new Error('exit 3'), { code: 3 }); } });
  await assert.rejects(readContacts(), e => e instanceof NeedsSignIn && /^Needs Contacts access: System Settings › Privacy & Security › Contacts/.test(e.need ?? ''));
});

test('bad helper output is rejected', async () => {
  const { readContacts } = createContacts({ run: async () => '{"not":"a list"}' });
  await assert.rejects(readContacts(), /Contacts export unreadable/);
});

test('connector definition', () => {
  const { definition } = createContacts({ run: async () => '[]' });
  assert.equal(definition.id, 'contacts');
  assert.equal(definition.tier, 'local');
  assert.deepEqual(definition.pillars, ['Social']);
  assert.equal(definition.every, 'daily 04:30');
});

test('a phone field with no digits is dropped, not kept as "+"', () => {
  assert.equal(normalizePhone('+'), ''); assert.equal(normalizePhone(' ( ) - '), '');
});
