import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemory } from '../src/memory.ts';
import { createChatService } from '../src/chat.ts';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { Caps } from '../src/caps.ts';
import { EventLog } from '../src/log.ts';

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-memory-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  return { vault, dir, memory: createMemory(vault) };
}
const add = (topic: string, text: string, cloud = false) => ({ action: 'add', topic, text, cloud });
const change = (item: { id: string; revision: string }, action: string) => ({ action, id: item.id, revision: item.revision });

test('memory is local by default, vault-backed, relevant, pinnable and revocable', async t => {
  const { vault, memory } = await fixture(t);
  const [item] = await memory.update(add('Coffee', 'Black'));
  assert.equal(item.sensitivity, 'local');
  assert.deepEqual(await memory.recall('coffee', false), []);
  assert.deepEqual(await memory.recall('tomorrow', true), []);
  assert.equal((await createMemory(vault).recall('coffee', true))[0].text, 'Black');
  const [pin] = await memory.update(change(item, 'pin'));
  assert.equal((await memory.recall('tomorrow', true))[0].text, 'Black');
  await assert.rejects(memory.update(change(item, 'forget')), /changed/);
  const [edited] = await memory.update({ ...change(pin, 'edit'), topic: 'Coffee', text: 'With milk' });
  assert.equal(edited.created, item.created);
  assert.equal(edited.pinned, true);
  assert.equal(edited.source, 'settings');
  assert.equal((await memory.recall('coffee', true))[0].text, 'With milk');
  await memory.update(change(edited, 'forget'));
  assert.deepEqual(await createMemory(vault).list(), []);
  assert.deepEqual(await vault.list('System/Memory'), []);
});

test('conflicts and stale memories are withheld until reviewed, including pinned ones', async t => {
  const { vault, memory } = await fixture(t);
  const [first] = await memory.update(add('Meeting time', '10 AM', true));
  const list = await memory.update(add('meeting   TIME', '2 PM'));
  assert.equal(list.length, 2);
  assert.ok(list.every(m => m.conflict));
  assert.deepEqual(await memory.recall('meeting', true), []);
  assert.deepEqual(await memory.recall('meeting', false), []);
  const [remaining] = await memory.update(change(list.find(m => m.id !== first.id)!, 'forget'));
  assert.equal(remaining.conflict, false);
  const later = createMemory(vault, () => Date.now() + 181 * 86400000);
  const [old] = await later.update(change(remaining, 'pin'));
  assert.equal(old.stale, true);
  assert.deepEqual(await later.recall('meeting', true), []);
  await later.update({ ...change(old, 'edit'), topic: old.topic, text: old.text });
  assert.equal((await later.recall('meeting', false)).length, 1);
});

test('expired, turned-off and duplicate memories: never used, never a conflict, and pointed out', async t => {
  const { vault, memory } = await fixture(t), today = new Date().toLocaleDateString('en-CA'), text = 'I take the early train to the lab on Mondays';
  await assert.rejects(memory.update({ ...add('Trip', 'x'), until: '2020-01-01' }), /later date/);
  await assert.rejects(memory.update({ ...add('Trip', 'x'), until: '2099-99-99' }), /later date/);
  const [trip] = await memory.update({ ...add('Trip', 'Staying in Lisbon'), until: today });
  assert.equal((await memory.recall('trip', true)).length, 1, 'the last day still counts');
  const later = createMemory(vault, () => Date.now() + 2 * 86400000);
  assert.equal((await later.list())[0].expired, true); assert.deepEqual(await later.recall('trip', true), []);
  assert.equal((await later.update(add('Trip', 'Staying in Porto'))).some(m => m.conflict), false);
  const kept = (await memory.update({ ...change(trip, 'edit'), topic: 'Trip', text: 'Staying in Lisbon', until: '' })).find(m => m.id === trip.id)!;
  assert.equal(kept.until, ''); assert.equal(kept.conflict, true);
  const off = (await memory.update(change(kept, 'use'))).find(m => m.id === trip.id)!;
  assert.equal(off.off, true); assert.equal((await memory.recall('trip', true))[0].text, 'Staying in Porto');
  await memory.update(add('Commute', text));
  const all = await memory.update(add('Mondays', text + ' usually')); assert.equal(all.find(m => m.topic === 'Commute')!.duplicate, 'Mondays');
  assert.equal((await memory.recall('commute', true)).length, 1, 'a duplicate still works');
  const old = createMemory(vault, () => Date.now() + 200 * 86400000), stale = (await old.list()).find(m => m.topic === 'Commute')!; assert.equal(stale.stale, true);
  const fresh = (await old.update(change(stale, 'confirm'))).find(m => m.id === stale.id)!; assert.equal(fresh.stale, false); assert.equal(fresh.text, text);
});

test('memory honors stricter folder rules and never promotes chat-derived preferences to cloud', async t => {
  const { vault, memory } = await fixture(t);
  await memory.update(add('Writing', 'Use short sentences', true));
  assert.equal((await memory.recall('writing', false)).length, 1);
  await vault.write('System/Sensitivity.md', { id: 'sensitivity', type: 'settings', sensitivity: 'local', source: { kind: 'user', ref: 'test' }, folders: { 'System/Memory': 'local' } }, '');
  assert.deepEqual(await memory.recall('writing', false), []);
  assert.equal((await memory.list())[0].sensitivity, 'local');
  for (const input of [null, {}, { ...add('x', 'X'), cloud: 'false' }, add('', 'X'), add('x', 'x'.repeat(1001)),
    { ...add('x', 'X', true), chatId: 'chat-11111111-1111-4111-8111-111111111111' }, { ...add('x', 'X'), chatId: '../../Secrets' },
    { action: 'forget', id: '../Instructions', revision: 'x' }]) await assert.rejects(memory.update(input));
});

test('private recall marks an explicit Local chat local on future turns, cloud recall never resumes forgotten context', async t => {
  const { vault, dir, memory } = await fixture(t);
  await memory.update(add('Lunch', 'PRIVATE'));
  const cloud = (await memory.update(add('Dinner', 'PUBLIC', true))).find(m => m.topic === 'Dinner')!;
  const called: any[] = [];
  const chat = createChatService({ vault, index: new Index(':memory:'), caps: new Caps(dir), dataDir: dir, memory,
    internet: async () => true, models: { url: () => 'http://127.0.0.1:1' },
    claude: async function* (opts) { called.push(opts); yield { kind: 'text', text: 'Okay' }; yield { kind: 'done', sessionId: 'session' }; },
    local: async function* (_, messages) { called.push({ messages }); yield { kind: 'text', text: 'Title' }; yield { kind: 'done' }; },
  });
  t.after(() => chat.close());
  async function ask(choice: 'Local general' | 'Claude', chatId?: string) {
    const events = await Array.fromAsync(chat.stream({ chatId, choice, text: 'Lunch and dinner?', effort: 'Medium', context: [] }, new AbortController().signal));
    assert.equal(events.at(-1)?.event, 'done');
    if (!chatId) assert.deepEqual(events[0].data.memoryTopics, [choice === 'Claude' ? 'Dinner' : 'Lunch']);
    return events[0].data.chatId as string;
  }
  const cloudId = await ask('Claude');
  assert.match(called[0].prompt, /PUBLIC/); assert.doesNotMatch(called[0].prompt, /PRIVATE/);
  await memory.update(change(cloud, 'forget'));
  called.length = 0;
  await ask('Claude', cloudId);
  assert.doesNotMatch(called[0].prompt, /PUBLIC|PRIVATE/);
  assert.equal(called[0].resume, undefined);
  called.length = 0;
  const localId = await ask('Local general');
  assert.match(JSON.stringify(called[0].messages), /PRIVATE/);
  called.length = 0;
  await ask('Claude', localId);
  assert.ok(called[0].messages, 'a local memory cannot flow to a future cloud turn');
});

test('saving a chat excerpt keeps its provenance and local ceiling across edits', async t => {
  const { vault, memory } = await fixture(t);
  const chatId = 'chat-11111111-1111-4111-8111-111111111111';
  await vault.write('Chats/chat.md', { id: chatId, type: 'chat', source: { kind: 'user', ref: chatId }, sensitivity: 'local' }, 'Private');
  const [item] = await memory.update({ ...add('Writing', 'Short sentences'), chatId });
  assert.equal(item.source, chatId);
  await assert.rejects(memory.update({ ...change(item, 'edit'), topic: 'Writing', text: 'Short sentences', cloud: true }), /local/);
  const [pinned, rejected] = await Promise.allSettled([memory.update(change(item, 'pin')), memory.update(change(item, 'forget'))]);
  assert.equal(pinned.status, 'fulfilled');
  assert.equal(rejected.status, 'rejected');
  assert.deepEqual(await memory.recall('writing', false), []);
  assert.equal((await memory.recall('writing', true))[0].source, chatId);
});

test('recall prioritizes pins, deduplicates answers and bounds the amount of prompt context', async t => {
  const { memory } = await fixture(t);
  const [pin] = await memory.update(add('Language', 'Korean'));
  await memory.update(change(pin, 'pin'));
  for (let i = 0; i < 7; i++) await memory.update(add('Travel ' + i, 'Preference ' + i));
  await memory.update(add('Travel 6', 'Preference 6'));
  const recalled = await memory.recall('Travel', true);
  assert.equal(recalled.length, 6);
  assert.equal(recalled[0].topic, 'Language');
  assert.equal(new Set(recalled.map(x => x.topic)).size, 6);
});

test('recall ranks precise topic matches, deduplicates equivalent text and reports freshness confidence', async t => {
  const {memory, vault} = await fixture(t);
  await memory.update(add('Product launch','Schedule a dry run'));
  await memory.update(add('Launch','Schedule a dry run'));
  await memory.update(add('Product research','Read reports'));
  const results = await memory.recall('product launch',true);
  assert.deepEqual(results.map(m=>m.topic),['Product launch','Product research']);
  assert.equal(results[0].confidence,100);
  const older = await createMemory(vault,()=>Date.now()+90*86400000).recall('product launch',true);
  assert.equal(older[0].confidence,50);
});

test('project memories remain scoped across restart, correction and forgetting', async t => {
  const { vault, memory } = await fixture(t);
  const [first] = await memory.update({ ...add('Deploy', 'Use staging first'), scope: 'project:alpha' });
  const all = await memory.update({ ...add('Deploy', 'Use a preview first'), scope: 'project:beta' });
  assert.equal(all.some(m => m.conflict), false);
  await memory.update(add('Deploy', 'Use the normal process'));
  assert.deepEqual(await memory.recall('deploy', true).then(ms => ms.map(m => m.text)), ['Use the normal process']);
  assert.deepEqual(await memory.recall('deploy', true, false, 'project:beta').then(ms => ms.map(m => m.text)), ['Use a preview first']);
  const reopened = createMemory(vault);
  assert.deepEqual(await reopened.recall('deploy', true, false, 'project:alpha').then(ms => ms.map(m => m.text)), ['Use staging first']);
  const corrected = (await reopened.update({ ...change(first, 'edit'), topic: 'Deploy', text: 'Run checks first' })).find(m => m.id === first.id)!;
  assert.equal(corrected.scope, 'project:alpha');
  assert.deepEqual(await reopened.recall('deploy', false, true, 'project:alpha'), []);
  await reopened.update(change(corrected, 'forget'));
  assert.deepEqual(await createMemory(vault).recall('deploy', true, false, 'project:alpha').then(ms => ms.map(m => m.text)), ['Use the normal process']);
  await assert.rejects(memory.update({ ...add('Deploy', 'Bad', true), scope: 'project:alpha' }));
  await assert.rejects(memory.update({ ...add('Deploy', 'Bad'), scope: '../other' }));
});

test('explicit memory commands save, recall, correct and forget only the selected scope', async t => {
  const { vault, memory } = await fixture(t);
  assert.equal(await memory.command('ordinary conversation'), null);
  assert.match((await memory.command('remember Deploy: Run staging first', 'project:alpha'))!, /saved/i);
  assert.match((await createMemory(vault).command('what do you remember about deploy?', 'project:alpha'))!, /Run staging first/);
  assert.doesNotMatch((await memory.command('what do you remember about deploy?', 'project:beta'))!, /Run staging first/);
  assert.match((await memory.command('correct Deploy: Run checks first', 'project:alpha'))!, /updated/i);
  assert.match((await memory.command('what do you remember about deploy?', 'project:alpha'))!, /Run checks first/);
  assert.match((await memory.command('forget Deploy', 'project:alpha'))!, /forgot/i);
  assert.doesNotMatch((await createMemory(vault).command('what do you remember about deploy?', 'project:alpha'))!, /Run checks first/);
  await assert.rejects(memory.command('remember Deploy: bad', '../bad'));
  assert.match((await memory.command('remember this', 'project:alpha', 'Use the preview branch'))!, /saved/i);
  assert.match((await memory.command('what do you remember about preview?', 'project:alpha'))!, /Use the preview branch/);
  assert.match((await memory.command('remember this', 'project:alpha'))!, /previous/i);
});

test('merge keeps an explicitly edited result and rejects stale or cross-scope sources', async t => {
  const { memory } = await fixture(t);
  const [one] = await memory.update(add('Deploy', 'First'));
  const two = (await memory.update(add('Deploy', 'Second'))).find(m => m.id !== one.id)!;
  await assert.rejects(memory.update({ action: 'merge', id: one.id, revision: one.revision, otherId: two.id, otherRevision: 'stale', topic: 'Deploy', text: 'Combined' }), /changed/);
  const merged = await memory.update({ action: 'merge', id: one.id, revision: one.revision, otherId: two.id, otherRevision: two.revision, topic: 'Deploy', text: 'Combined' });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].text, 'Combined');
  const chat = { id: 'chat-11111111-1111-4111-8111-111111111111', path: 'Chats/chat.md' };
  assert.equal(await memory.suggest(chat, [{ topic: 'Deploy', text: 'First' }, { topic: 'Deploy', text: 'Second' }]), 0);
  const [project] = (await memory.update({ ...add('Deploy', 'Project'), scope: 'project:alpha' })).filter(m => m.scope !== 'personal');
  await assert.rejects(memory.update({ action: 'merge', id: merged[0].id, revision: merged[0].revision, otherId: project.id, otherRevision: project.revision, topic: 'Deploy', text: 'Combined' }), /scope/);
});

test('forgotten content is not suggested again after reopening the vault', async t => {
  const { vault, memory } = await fixture(t);
  const chat = { id: 'chat-11111111-1111-4111-8111-111111111111', path: 'Chats/chat.md' };
  await vault.write(chat.path, { id: chat.id, type: 'chat', source: { kind: 'user', ref: chat.id }, sensitivity: 'local' }, 'Source');
  const [item] = await memory.update(add('Preference', 'Use a preview branch'));
  await memory.update(change(item, 'forget'));
  const reopened = createMemory(vault);
  assert.equal(await reopened.suggest(chat, [{ topic: 'Preference', text: 'Use a preview branch' }]), 0);
  assert.deepEqual(await reopened.recall('preference', true), []);
});

test('forgetting a chat source removes its memories and pending suggestions after reopening', async t => {
  const { vault, memory } = await fixture(t);
  const chat = { id: 'chat-11111111-1111-4111-8111-111111111111', path: 'Chats/chat.md' };
  await vault.write(chat.path, { id: chat.id, type: 'chat', source: { kind: 'user', ref: chat.id }, sensitivity: 'local' }, 'Source');
  await memory.update({ ...add('Preference', 'Use preview'), chatId: chat.id });
  await memory.suggest(chat, [{ topic: 'Plan', text: 'Run checks' }]);
  await memory.update({ action: 'forget-source', source: chat.id });
  const reopened = createMemory(vault);
  assert.deepEqual(await reopened.list(), []);
  assert.deepEqual(await reopened.suggestions(), []);
  assert.equal(await reopened.suggest(chat, [{ topic: 'Plan', text: 'Run checks' }]), 0);
  assert.equal(await reopened.suggest(chat, [{ topic: 'Preference', text: 'Use preview' }]), 0);
});

test('memory text is absent from search cache across forgetting and rebuild', async t => {
  const { vault, memory } = await fixture(t);
  const index = new Index(':memory:');
  const [item] = await memory.update(add('Secret preference', 'uniqueforgottenphrase'));
  await index.rebuild(vault, new EventLog(vault), 0);
  assert.deepEqual(index.search('uniqueforgottenphrase'), []);
  await memory.update(change(item, 'forget'));
  await index.rebuild(vault, new EventLog(vault), 0);
  assert.deepEqual(index.search('uniqueforgottenphrase'), []);
  assert.deepEqual(await createMemory(vault).recall('uniqueforgottenphrase', true), []);
});
