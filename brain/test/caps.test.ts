import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Caps } from '../src/caps.ts';

function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'helios-caps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let time = Date.parse('2026-10-27T00:00:00Z');
  return { dir, now: () => time, advance: (ms: number) => { time += ms; } };
}

test('caps are independent and expire exactly at the reset time', t => {
  const f = fixture(t);
  const caps = new Caps(f.dir, { now: f.now });
  assert.deepEqual(caps.snapshot(), { claude: { capped: false, resetsAt: null }, codex: { capped: false, resetsAt: null } });
  caps.hit('claude', '2026-10-27T00:01:00Z');
  assert.equal(caps.capped('claude'), true);
  assert.equal(caps.capped('codex'), false);
  f.advance(60_000);
  assert.equal(caps.capped('claude'), false);
  assert.deepEqual(caps.snapshot().claude, { capped: false, resetsAt: null });
});

test('missing and invalid reset times use one hour from hit', t => {
  const f = fixture(t);
  const caps = new Caps(f.dir, { now: f.now });
  caps.hit('claude');
  caps.hit('codex', 'invalid');
  assert.deepEqual(caps.snapshot(), {
    claude: { capped: true, resetsAt: '2026-10-27T01:00:00.000Z' },
    codex: { capped: true, resetsAt: '2026-10-27T01:00:00.000Z' },
  });
  f.advance(3_599_999);
  assert.equal(caps.capped('claude'), true);
  f.advance(1);
  assert.equal(caps.capped('codex'), false);
});

test('caps survive restart and snapshot clears expired caps without a capped call', t => {
  const f = fixture(t);
  new Caps(f.dir, { now: f.now }).hit('codex');
  const restarted = new Caps(f.dir, { now: f.now });
  assert.equal(restarted.capped('codex'), true);
  f.advance(3_600_000);
  assert.deepEqual(restarted.snapshot().codex, { capped: false, resetsAt: null });
  assert.deepEqual(new Caps(f.dir, { now: f.now }).snapshot().codex, { capped: false, resetsAt: null });
  assert.doesNotThrow(() => JSON.parse(readFileSync(join(f.dir, 'caps.json'), 'utf8')));
  assert.deepEqual(readdirSync(f.dir), ['caps.json']);
});

test('restart expires elapsed caps and ignores malformed persisted entries', t => {
  const f = fixture(t);
  new Caps(f.dir, { now: f.now }).hit('claude');
  f.advance(3_600_000);
  assert.equal(new Caps(f.dir, { now: f.now }).capped('claude'), false);
  writeFileSync(join(f.dir, 'caps.json'), JSON.stringify({ claude: 'bad', codex: {} }));
  assert.equal(new Caps(f.dir, { now: f.now }).capped('claude'), false);
  writeFileSync(join(f.dir, 'caps.json'), '{broken');
  assert.equal(new Caps(f.dir, { now: f.now }).capped('codex'), false);
});

test('snapshots cannot mutate cap state and a past reset does not leave a cap', t => {
  const f = fixture(t);
  const caps = new Caps(f.dir, { now: f.now });
  caps.hit('claude');
  caps.snapshot().claude.resetsAt = null;
  assert.equal(caps.capped('claude'), true);
  caps.hit('claude', '2026-10-26T00:00:00Z');
  assert.equal(caps.capped('claude'), false);
});
