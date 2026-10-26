import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { createPolicy, type Approval, type AgentPolicy } from '../src/policy.ts';

const today = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const mk = async (now?: () => number) => {
  const log = new EventLog(new Vault(join(await mkdtemp(join(tmpdir(), 'pol-')), 'Helios')));
  return { log, p: createPolicy(log, { now }) };
};
const ag = (o: Partial<AgentPolicy> = {}): AgentPolicy => ({ id: 'scout', builtin: true, limits: {}, ...o });
const appr = (o: Partial<Approval> = {}, at = new Date()): Approval => ({ id: 'a1', agent: 'scout', action: 'send', detail: 'd', at: at.toISOString(), by: 'passkey', ...o });

test('decision rules', async () => {
  const { p } = await mk();
  assert.equal(p.decision(undefined, 'read'), 'deny');
  assert.equal(p.decision(ag(), 'bogus' as never), 'deny');
  for (const a of ['purchase', 'money.move'] as const) {
    assert.equal(p.decision(ag(), a), 'deny');
    assert.equal(p.decision(ag({ limits: { [a]: 'allow' } }), a), 'deny');
    assert.equal(p.decision(ag({ builtin: false }), a), 'deny');
  }
  assert.equal(p.decision(ag({ limits: { install: 'allow' } }), 'install'), 'ask');
  assert.equal(p.decision(ag({ limits: { install: 'deny' } }), 'install'), 'deny');
  assert.equal(p.decision(ag({ id: 'recruiter' }), 'send'), 'deny');
  assert.equal(p.decision(ag({ id: 'recruiter', limits: { send: 'allow' } }), 'send'), 'deny');
  for (const a of ['read', 'draft', 'local.write'] as const) assert.equal(p.decision(ag(), a), 'allow');
  for (const a of ['send', 'calendar.write', 'delete', 'publish', 'install'] as const) assert.equal(p.decision(ag(), a), 'ask');
  assert.equal(p.decision(ag({ builtin: false }), 'read'), 'ask');
  assert.equal(p.decision(ag({ builtin: false, limits: { read: 'allow' } }), 'read'), 'allow');
  assert.equal(p.decision(ag({ limits: { read: 'deny' } }), 'read'), 'deny');
});

test('default lookup knows 13 builtins; unknown fails closed', async () => {
  const { p, log } = await mk();
  let ran = 0;
  const run = async () => { ran++; return 1; };
  assert.deepEqual(await p.execute('scout', 'read', { detail: 'x' }, run), { ok: true, value: 1 });
  const r = await p.execute('nobody', 'read', { detail: 'x' }, run);
  assert.deepEqual(r, { ok: false, decision: 'deny', reason: 'Unknown agent or action.' });
  assert.equal(ran, 1);
  const evs = (await log.day(today())).filter((e) => e.type === 'action');
  assert.equal(evs.length, 2);
  assert.equal(evs[1].outcome, 'fail');
});

test('ask: approval required, single-use, exactly scoped', async () => {
  const { p, log } = await mk();
  let ran = 0;
  const run = async () => ++ran;
  const none = await p.execute('scout', 'send', { detail: 'd' }, run);
  assert.deepEqual(none, { ok: false, decision: 'ask', reason: 'Your explicit approval is required for this action.' });
  assert.equal(ran, 0);
  assert.equal((await p.execute('scout', 'send', { detail: 'other', approval: appr() }, run)).ok, false);
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({ agent: 'tailor' }) }, run)).ok, false);
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({ action: 'publish' }) }, run)).ok, false);
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({ by: 'pin' as never }) }, run)).ok, false);
  assert.equal(ran, 0);
  assert.deepEqual(await p.execute('scout', 'send', { detail: 'd', approval: appr() }, run), { ok: true, value: 1 });
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr() }, run)).ok, false);
  assert.equal(ran, 1);
  const evs = await log.day(today());
  assert.ok(evs.some((e) => e.type === 'approval' && e.detail === 'a1'));
  const acts = evs.filter((e) => e.type === 'action');
  assert.equal(acts.length, 7);
  assert.equal(acts[5].outcome, 'done');
  assert.equal(acts[0].agent, 'scout'); assert.equal(acts[0].action, 'send');
  assert.match(acts[0].title, /needs approval/); assert.equal(acts[0].outcome, 'need');
});

test('approval expires after 10 minutes, future-dated rejected', async () => {
  let t = Date.parse('2026-01-01T00:00:00Z');
  const { p } = await mk(() => t);
  const a = appr({}, new Date(t));
  t += 10 * 60_000 + 1;
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: a }, async () => 1)).ok, false);
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({ id: 'f' }, new Date(t + 60_000)) }, async () => 1)).ok, false);
  t = Date.parse(a.at) + 10 * 60_000;
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: a }, async () => 1)).ok, true);
});

test('deny never runs, even with approval; money reason', async () => {
  const { p } = await mk();
  let ran = 0;
  const r = await p.execute('ledger', 'money.move', { detail: 'd', approval: appr({ agent: 'ledger', action: 'money.move' }) }, async () => ++ran);
  assert.deepEqual(r, { ok: false, decision: 'deny', reason: 'Finances are read-only. No agent can buy, pay, move money or trade.' });
  const s = await p.execute('recruiter', 'send', { detail: 'd', approval: appr({ agent: 'recruiter' }) }, async () => ++ran);
  assert.equal(s.ok === false && s.reason, 'Recruiter drafts applications and messages, but never sends them.');
  assert.equal(ran, 0);
});

test('run throwing logs fail and rethrows; replay rebuilds used set', async () => {
  const { p, log } = await mk();
  await assert.rejects(p.execute('scout', 'read', { detail: 'd' }, async () => { throw new Error('boom'); }), /boom/);
  const evs = (await log.day(today())).filter((e) => e.type === 'action');
  assert.equal(evs[0].outcome, 'fail');
  assert.deepEqual(await p.execute('scout', 'send', { detail: 'd', approval: appr() }, async () => 1), { ok: true, value: 1 });
  const p2 = createPolicy(log);
  await p2.replayUsed();
  assert.equal((await p2.execute('scout', 'send', { detail: 'd', approval: appr() }, async () => 2)).ok, false);
});

test('setAgentLookup replaces lookup', async () => {
  const { p } = await mk();
  p.setAgentLookup((id) => (id === 'custom' ? { id, builtin: false, limits: {} } : undefined));
  assert.equal((await p.execute('scout', 'read', { detail: 'd' }, async () => 1)).ok, false);
  assert.equal((await p.execute('custom', 'read', { detail: 'd' }, async () => 1)).ok, false);
});

test('throwing approved run still burns approval across restart', async () => {
  const { p, log } = await mk();
  await assert.rejects(p.execute('scout', 'send', { detail: 'd', approval: appr() }, async () => { throw new Error('x'); }), /x/);
  const p2 = createPolicy(log);
  await p2.replayUsed();
  let ran = 0;
  assert.equal((await p2.execute('scout', 'send', { detail: 'd', approval: appr() }, async () => ++ran)).ok, false);
  assert.equal(ran, 0);
});

test('replayUsed covers yesterday across midnight', async () => {
  const t0 = new Date(); t0.setHours(23, 58, 0, 0);
  let t = t0.getTime();
  const { p, log } = await mk(() => t);
  assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({}, t0) }, async () => 1)).ok, true);
  t += 5 * 60_000; // 00:03 next day, still inside the 10 min window
  const p2 = createPolicy(log, { now: () => t });
  await p2.replayUsed();
  assert.equal((await p2.execute('scout', 'send', { detail: 'd', approval: appr({}, t0) }, async () => 1)).ok, false);
});

test('approval needs a non-empty string id', async () => {
  const { p } = await mk();
  for (const id of [undefined, '', 5] as never[])
    assert.equal((await p.execute('scout', 'send', { detail: 'd', approval: appr({ id }) }, async () => 1)).ok, false);
});

test('lookup agent without limits/builtin does not throw and is logged', async () => {
  const { p, log } = await mk();
  p.setAgentLookup((id) => ({ id } as never));
  const r = await p.execute('x', 'read', { detail: 'd' }, async () => 1);
  assert.equal(r.ok, false); // builtin not === true -> ask
  assert.equal((await log.day(today())).filter((e) => e.type === 'action').length, 1);
});
