import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUsage, parseAntigravity, parseClaude, parseCodex, parseCursor } from '../src/usage.ts';

const codexReply = { accountId: 'SECRET-ID', rateLimits: { planType: 'plus', primary: { usedPercent: 4, windowDurationMins: 300, resetsAt: 1794172142 }, secondary: { usedPercent: 1, windowDurationMins: 10080, resetsAt: 1794584554 }, credits: { hasCredits: false, unlimited: false, balance: '0' } },
  rateLimitResetCredits: { availableCount: 2, credits: [{ id: 'x', status: 'available', title: 'Full reset (Weekly + 5 hr)', expiresAt: 1796065347 }, { id: 'y', status: 'used', title: 'Old', expiresAt: 1 }] } };

test('Codex limits and banked resets, without the account id', () => {
  const u = parseCodex(codexReply);
  assert.deepEqual(u.windows.map(w => [w.label, w.usedPct]), [['5 hours', 4], ['Weekly', 1]]);
  assert.equal(u.plan, 'plus'); assert.equal(u.banked.length, 1); assert.equal(u.banked[0].title, 'Full reset (Weekly + 5 hr)'); assert.ok(u.banked[0].expiresAt);
  assert.ok(!JSON.stringify(u).includes('SECRET-ID'));
});

test('Claude reads the last status line snapshot, and a window that has passed counts as reset', () => {
  const now = Date.parse('2026-11-09T12:00:00Z'), soon = now / 1000 + 3600, gone = now / 1000 - 60;
  const u = parseClaude({ at: now / 1000, rate_limits: { five_hour: { used_percentage: 41.6, resets_at: soon }, seven_day: { used_percentage: 12, resets_at: gone } } }, now);
  assert.deepEqual(u.windows.map(w => [w.label, w.usedPct, !!w.resetsAt]), [['5 hours', 42, true], ['Weekly', 0, false]]);
  assert.equal(parseClaude(null, now).status, 'not-linked');
});

test('Cursor is reported honestly: signed out, or signed in with nothing to read', () => {
  assert.equal(parseCursor('\x1b[2KUser Email          Not logged in').status, 'signed-out');
  const in_ = parseCursor('User Email          someone@example.com'); assert.equal(in_.status, 'unavailable'); assert.ok(!JSON.stringify(in_).includes('someone'));
});

test('Antigravity is reported honestly: live snapshot, signed out, app-only, or CLI installed', () => {
  const now = Date.parse('2026-11-09T12:00:00Z'), soon = now / 1000 + 3600;
  const snap = parseAntigravity({ at: now / 1000, rate_limits: { five_hour: { used_percentage: 25, resets_at: soon } } }, now);
  assert.equal(snap.status, 'ok');
  assert.deepEqual(snap.windows.map(w => [w.label, w.usedPct]), [['5 hours', 25]]);
  assert.equal(parseAntigravity('Not logged in').status, 'signed-out');
  assert.equal(parseAntigravity('app-installed').status, 'unavailable');
  assert.match(parseAntigravity('app-installed').note ?? '', /Check usage in Antigravity/);
  assert.equal(parseAntigravity('agy 1.2.0').status, 'unavailable');
});

test('readings are cached for a minute, a broken tool does not take the others down, and a missing one says so', async t => {
  const home = await mkdtemp(join(tmpdir(), 'usage-')); t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, '.claude')); await writeFile(join(home, '.claude/helios-usage.json'), JSON.stringify({ rate_limits: { five_hour: { used_percentage: 10, resets_at: 4000000000 } } }));
  let calls = 0, clock = 1e12;
  const usage = createUsage({ home, now: () => clock, codex: async () => { calls++; throw new Error('boom'); }, cursor: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); }, antigravity: async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); } });
  const a = await usage.get(); await usage.get();
  assert.equal(calls, 1); assert.equal(a.tools[0].status, 'ok'); assert.equal(a.tools[1].status, 'unavailable'); assert.equal(a.tools[2].status, 'not-installed'); assert.equal(a.tools[3].tool, 'antigravity'); assert.equal(a.tools[3].status, 'not-installed');
  clock += 61_000; await usage.get(); assert.equal(calls, 2);
  await usage.get(true); assert.equal(calls, 3);
});
