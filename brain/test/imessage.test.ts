import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lastContacts, createImessage } from '../src/connectors/imessage.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';

const EPOCH = Date.UTC(2001, 0, 1);
const apple = (iso: string) => BigInt(Date.parse(iso) - EPOCH) * 1_000_000n;
const localNoon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).toISOString();

// Synthetic chat.db with Messages' real table/column names (R7). Chat 1 and 2 are one-to-one, chat 3 is a group.
async function fixture(t: any, now = Date.now()) {
  const dir = await mkdtemp(join(tmpdir(), 'imessage-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'chat.db'), db = new DatabaseSync(path);
  db.exec(`CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY);
    CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY, handle_id INTEGER, date INTEGER, is_from_me INTEGER, text TEXT, attributedBody BLOB);
    INSERT INTO handle VALUES (1, '(512) 555-0100'), (2, 'Sam@Example.com'), (3, '+15125550199');
    INSERT INTO chat VALUES (1), (2), (3);
    INSERT INTO chat_handle_join VALUES (1, 1), (2, 2), (3, 1), (3, 3);`);
  const day = 86_400_000, msg = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?, NULL)'), join_ = db.prepare('INSERT INTO chat_message_join VALUES (?, ?)');
  const rows: [number, number, number, bigint, number][] = [
    // [message, chat, handle, date, fromMe]
    [1, 1, 1, apple(new Date(now - 200 * day).toISOString()), 0],
    [2, 1, 1, apple(new Date(now - 10 * day).toISOString()), 0],
    [3, 1, 1, apple(localNoon(2026, 10, 20)), 1],
    [4, 2, 2, apple(new Date(now - 5 * day).toISOString()), 0],
    [5, 3, 1, apple(new Date(now - 1 * day).toISOString()), 0],
    [6, 3, 3, apple(new Date(now - 1 * day).toISOString()), 0],
  ];
  for (const [id, chat, handle, date, fromMe] of rows) { msg.run(id, handle, date, fromMe, 'secret words'); join_.run(chat, id); }
  db.close();
  return { dir, path };
}

test('latest one-to-one message per handle wins; group chats ignored; handles normalized', async t => {
  const now = Date.parse('2026-10-28T12:00:00Z');
  const { path } = await fixture(t, now);
  const got = lastContacts(path, now);
  assert.deepEqual([...got.keys()].sort(), ['+15125550100', 'sam@example.com']);
  const alex = got.get('+15125550100')!;
  assert.equal(alex.at, localNoon(2026, 10, 20)); assert.equal(alex.fromMe, true);
  assert.equal(alex.count90, 2);
  assert.equal(got.get('sam@example.com')!.fromMe, false);
  assert.equal(got.get('+15125550199'), undefined);
  assert.ok(!JSON.stringify([...got]).includes('secret words'));
});

test('query never names message text or attributedBody columns and opens read-only', async () => {
  const src = await readFile(new URL('../src/connectors/imessage.ts', import.meta.url), 'utf8');
  const sql = [...src.matchAll(/`([^`]*SELECT[^`]*)`/gi)].map(m => m[1]).join('\n');
  assert.ok(sql.length > 0);
  assert.doesNotMatch(sql, /\btext\b/i); assert.doesNotMatch(sql, /attributedBody/i);
  assert.match(src, /readOnly: true/);
});

test('connector definition and cannot-open error become NeedsSignIn with Full Disk Access text', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'imessage-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const { definition } = createImessage({ dbPath: join(dir, 'missing.db') });
  assert.equal(definition.id, 'imessage'); assert.equal(definition.tier, 'local');
  assert.deepEqual(definition.pillars, ['Social']); assert.equal(definition.every, 'every 1h');
  await assert.rejects(definition.sync({} as any), (e: any) => !(e instanceof NeedsSignIn) && /not found/.test(e.message));
  const { path } = await fixture(t);
  await chmod(path, 0o000);
  await assert.rejects(createImessage({ dbPath: path }).definition.sync({} as any), (e: any) => e instanceof NeedsSignIn && /Full Disk Access/.test(e.need));
});

test('no chat.db at all is a plain error, not a Full Disk Access request', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'imessage-missing-')); t.after(() => rm(dir, { recursive: true, force: true }));
  assert.throws(() => lastContacts(join(dir, 'chat.db')), (e: any) => !(e instanceof NeedsSignIn) && /Messages database not found/.test(e.message));
});

test('a seconds-since-2001 date (older Messages rows) reads as the same moment as nanoseconds', async t => {
  const now = Date.parse('2026-10-28T12:00:00Z');
  const { path } = await fixture(t, now);
  const iso = localNoon(2026, 10, 1);
  const db = new DatabaseSync(path);
  db.exec(`INSERT INTO handle VALUES (4, '+15125550123'); INSERT INTO chat VALUES (4); INSERT INTO chat_handle_join VALUES (4, 4);`);
  db.prepare('INSERT INTO message VALUES (7, 4, ?, 0, ?, NULL)').run(BigInt((Date.parse(iso) - EPOCH) / 1000), 'old');
  db.prepare('INSERT INTO chat_message_join VALUES (4, 7)').run();
  db.close();
  assert.equal(lastContacts(path, now).get('+15125550123')!.at, iso);
});

test('the 90-day count uses calendar days, so a DST change does not move the window edge', async t => {
  const now = new Date(2026, 2, 9, 0, 30).getTime(); // just after spring-forward
  const { path } = await fixture(t, now);
  const db = new DatabaseSync(path);
  db.exec(`INSERT INTO handle VALUES (9, '+15125550177'); INSERT INTO chat VALUES (9); INSERT INTO chat_handle_join VALUES (9, 9);`);
  db.prepare('INSERT INTO message VALUES (9, 9, ?, 0, ?, NULL)').run(apple(new Date(2025, 11, 8, 23, 45).toISOString()), 'edge');
  db.prepare('INSERT INTO chat_message_join VALUES (9, 9)').run();
  db.close();
  assert.equal(lastContacts(path, now).get('+15125550177')!.count90, 0);
});
