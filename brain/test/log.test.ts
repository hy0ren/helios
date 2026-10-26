import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog, type HeliosEvent } from '../src/log.ts';

const mk = async () => {
  const v = new Vault(join(await mkdtemp(join(tmpdir(), 'log-')), 'Helios'));
  return { v, log: new EventLog(v) };
};
const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

test('append writes one line to local-date file and returns event with uuid', async () => {
  const { v, log } = await mk();
  const e = await log.append({ type: 'system', title: 'hi' });
  assert.match(e.id, /^[0-9a-f-]{36}$/);
  const raw = await readFile(await v.resolve(`System/Log/${today()}.jsonl`), 'utf8');
  assert.deepEqual(raw.trim().split('\n').map((l) => JSON.parse(l)), [e]);
  assert.deepEqual(await log.day(today()), [e]);
});

test('100 parallel appends yield 100 parseable lines', async () => {
  const { v, log } = await mk();
  await Promise.all(Array.from({ length: 100 }, (_, i) => log.append({ type: 'action', title: `t${i}` })));
  const lines = (await readFile(await v.resolve(`System/Log/${today()}.jsonl`), 'utf8')).trim().split('\n');
  assert.equal(lines.length, 100);
  lines.forEach((l) => JSON.parse(l));
});

test('day skips corrupt lines; missing file is []', async () => {
  const { v, log } = await mk();
  assert.deepEqual(await log.day('2020-01-01'), []);
  const e = await log.append({ type: 'warn', title: 'x' });
  const f = await v.resolve(`System/Log/${today()}.jsonl`);
  await writeFile(f, 'garbage\n' + (await readFile(f, 'utf8')) + '{bad\n');
  assert.deepEqual(await log.day(today()), [e]);
});

test('on listeners get every event; throwing listener does not fail append', async () => {
  const { log } = await mk();
  const seen: HeliosEvent[] = [];
  log.on(() => { throw new Error('boom'); });
  log.on((e) => seen.push(e));
  const a = await log.append({ type: 'notify', title: 'a' });
  const b = await log.append({ type: 'notify', title: 'b' });
  assert.deepEqual(seen, [a, b]);
});

test('failed append rejects that caller but not later ones', async () => {
  const { v, log } = await mk();
  await v.ensureLayout();
  const f = await v.resolve(`System/Log/${today()}.jsonl`);
  await mkdir(f); // directory in place of file -> appendFile fails
  await assert.rejects(log.append({ type: 'system', title: 'bad' }));
  const { rm } = await import('node:fs/promises');
  await rm(f, { recursive: true });
  const e = await log.append({ type: 'system', title: 'ok' });
  assert.deepEqual(await log.day(today()), [e]);
});
