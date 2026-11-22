import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { flags, cushion, interestYTD, monthlySpend, vsBenchmark, readGoals } from '../src/finance.ts';
import { Vault } from '../src/vault.ts';

const tx = (id: string, date: string, merchant: string, amount: number, account = 'chk', category = 'Other') => ({ id, date, merchant, amount, account, category });

test('two charges of the same amount from one merchant within 3 days: the later one is a possible duplicate', () => {
  const r = flags([tx('a', '2026-10-14', 'Bluebird Cafe', -42.10), tx('b', '2026-10-16', 'Bluebird Cafe', -42.10), tx('c', '2026-10-25', 'Bluebird Cafe', -42.10), tx('d', '2026-10-16', 'Other Cafe', -42.10)]);
  assert.deepEqual(r.dup, ['b']);
});

test('a repeat charge across the November DST fall-back is still a duplicate (calendar days, not elapsed hours)', () => {
  const r = flags([tx('a', '2026-10-31', 'Bluebird Cafe', -42.10), tx('b', '2026-11-03', 'Bluebird Cafe', -42.10)]);
  assert.deepEqual(r.dup, ['b']);
});

test('readGoals leaves an unreadable Goals.md alone and returns the defaults', async () => {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'goals-bad-')), 'Helios')); await vault.ensureLayout();
  const bad = '# no frontmatter here\n';
  const abs = await vault.resolve('System/Goals.md');
  await writeFile(abs, bad);
  assert.deepEqual(await readGoals(vault), { limits: {}, emergencyMonths: 6 });
  assert.equal(await readFile(abs, 'utf8'), bad, 'not overwritten with the seed');
});

test('Strava $11.99 for three months, then $14.99: a price rise', () => {
  const r = flags([tx('1', '2026-07-03', 'Strava', -11.99), tx('2', '2026-08-03', 'Strava', -11.99), tx('3', '2026-09-03', 'Strava', -11.99), tx('4', '2026-10-03', 'Strava', -14.99),
    tx('5', '2026-10-01', 'Grocer', -20), tx('6', '2026-10-08', 'Grocer', -25), tx('7', '2026-10-15', 'Grocer', -30), tx('8', '2026-10-22', 'Grocer', -45)]);
  assert.deepEqual(r.up, [{ merchant: 'Strava', from: 11.99, to: 14.99 }]);
  assert.deepEqual(flags([tx('1', '2026-08-03', 'Strava', -11.99), tx('2', '2026-09-03', 'Strava', -11.99), tx('3', '2026-10-03', 'Strava', -14.99)]).up, [], 'two months is not yet recurring');
});

test('cushion, monthly spend and interest earned this year', () => {
  assert.equal(cushion(11240, 2500), 4.5);
  assert.equal(cushion(1000, 0), null);
  const rows = [tx('1', '2026-08-02', 'Rent', -1500), tx('2', '2026-09-02', 'Rent', -1500), tx('3', '2026-10-02', 'Rent', -1500), tx('4', '2026-10-05', 'Payroll', 3000, 'chk', 'INCOME'),
    tx('5', '2026-10-06', 'Card payment', -900, 'chk', 'LOAN_PAYMENTS'), tx('6', '2026-10-07', 'To savings', -500, 'chk', 'TRANSFER_OUT'),
    tx('i1', '2026-01-31', 'Interest paid', 31.2, 'sav', 'INCOME'), tx('i2', '2026-09-30', 'Interest paid', 38.9, 'sav', 'INCOME'), tx('i0', '2025-12-31', 'Interest paid', 30, 'sav', 'INCOME')];
  assert.equal(monthlySpend(rows, new Date('2026-10-20T12:00:00')), 1500, 'transfers, card payments and income are not spending');
  assert.equal(interestYTD('sav', rows, 2026), 70.1);
});

test('portfolio vs the S&P 500 over a year, from Stooq daily closes', async () => {
  const csv: Record<string, string> = {
    'vti.us': 'Date,Open,High,Low,Close,Volume\n2025-10-17,1,1,1,200,1\n2025-10-20,1,1,1,210,1\n2026-10-20,1,1,1,250,1\n',
    'nvda.us': 'Date,Open,High,Low,Close,Volume\n2025-10-20,1,1,1,100,1\n2026-10-20,1,1,1,150,1\n',
    '^spx': 'Date,Open,High,Low,Close,Volume\n2025-10-20,1,1,1,5000,1\n2026-10-20,1,1,1,5600,1\n',
  };
  const urls: string[] = [];
  const fetcher = async (u: string) => { urls.push(u); const s = new URL(u).searchParams.get('s')!; return new Response(csv[s] ?? 'No data', { headers: { 'content-type': 'text/csv' } }); };
  const r = await vsBenchmark([{ t: 'VTI', sh: 10 }, { t: 'NVDA', sh: 4 }], 365, { fetch: fetcher as never });
  assert.deepEqual(r, { portfolioPct: 24, spxPct: 12 }); // (2500+600)/(2100+400) - 1, closes on the day a year back
  assert.ok(urls.every(u => u.startsWith('https://stooq.com/q/d/l/?')));
});

test('yearly limits come from System/Goals.md, seeded once', async () => {
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'goals-')), 'Helios')); await vault.ensureLayout();
  assert.equal((await readGoals(vault)).limits.iraContribution, 7000);
  const n = await vault.read('System/Goals.md');
  await vault.write('System/Goals.md', { ...n.fm, limits: { iraContribution: 7500 } } as never, n.body);
  assert.equal((await readGoals(vault)).limits.iraContribution, 7500);
  assert.equal(n.fm.sensitivity, 'local');
});

test('finance code has no payment, transfer or trading endpoint', async () => {
  for (const [f, forbidden] of [
    ['../src/finance.ts', /\/transfer|payment_initiation|\/orders|place_order|bill_pay/i],
    ['../src/connectors/plaid.ts', /transfer|payment_initiation|\/orders|place_order|bill_pay/i],
  ] as const) {
    const source = await readFile(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(source, forbidden, f);
  }
});

test('GET /api/finance and PATCH /api/holdings/:id/basis over a passkey session', async t => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { EventLog } = await import('../src/log.ts');
  const { Index } = await import('../src/index-db.ts');
  const { startServer } = await import('../src/server.ts');
  const { createPolicy } = await import('../src/policy.ts');
  const { Authenticator, Client } = await import('./helpers/authenticator.ts');
  const dir = await mkdtemp(join(tmpdir(), 'fin-'));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), index = new Index(join(dir, 'index.db'));
  await vault.write('Pillars/Financial/Holdings/h1.md', { id: 'hold-1', type: 'holding', sensitivity: 'local', source: { kind: 'service', ref: 'plaid:hold-1' }, t: 'VTI', n: 'Vanguard', sh: 10, px: 250, plaid: null } as never, '');
  await index.rebuild(vault, log);
  const appDir = join(dir, 'dist'); await mkdir(appDir); await writeFile(join(appDir, 'index.html'), '<html></html>');
  const srv = await startServer({ config: { vault: dir, root: join(dir, 'Helios'), port: 0, dataDir: dir, owner: '', hosts: [], socket: join(dir, 'b.sock') } as never,
    vault, log, index, policy: createPolicy(log), appDir, probe: async () => true, finance: { view: async () => ({ flags: { dup: [], up: [] } }) } });
  t.after(() => srv.close());
  const host = `localhost:${new URL(srv.url).port}`, mac = new Client(srv.url, host);
  await mac.register(new Authenticator());
  assert.deepEqual((await mac.req('GET', '/api/finance')).body, { flags: { dup: [], up: [] } });
  const patch = (id: string, body: unknown) => mac.req('PATCH', `/api/holdings/${id}/basis`, body, { origin: `http://${host}` });
  assert.equal((await patch('hold-1', { lots: [{ sh: -1, px: 1, date: '2024-01-01' }] })).status, 400);
  assert.equal((await patch('hold-x', { lots: null })).status, 404);
  const ok = await patch('hold-1', { lots: [{ sh: 10, px: 180, date: '2024-01-01' }] });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.basisSource, 'you');
  assert.equal((await mac.req('PATCH', '/api/holdings/hold-1/basis', { lots: null }, { origin: 'http://evil.example' })).status, 403);
});

test('the finance view: HYSA cushion and interest from savings accounts, no network when the benchmark is off', async () => {
  const { createFinance } = await import('../src/finance.ts');
  const vault = new Vault(join(await mkdtemp(join(tmpdir(), 'finv-')), 'Helios')); await vault.ensureLayout();
  await vault.write('Pillars/Financial/Accounts/sav.md', { id: 'acct-sav', type: 'account', sensitivity: 'local', source: { kind: 'service', ref: 'plaid' }, name: 'Ally', account: 'sav', sub: 'savings', current: 9000 } as never, '');
  await vault.write('Pillars/Financial/Accounts/old.md', { id: 'acct-old', type: 'account', sensitivity: 'local', source: { kind: 'service', ref: 'plaid' }, name: 'Closed', account: 'old', sub: 'savings', current: 4000, gone: true } as never, '');
  const rows = [tx('r1', '2026-08-02', 'Rent', -1500), tx('r2', '2026-09-02', 'Rent', -1500), tx('r3', '2026-10-02', 'Rent', -1500), tx('i', '2026-09-30', 'Interest paid', 38.9, 'sav', 'INCOME')];
  let fetched = 0;
  const v = await createFinance({ vault, index: { list: () => [] }, transactions: () => rows, benchmark: false, fetch: (async () => { fetched++; return new Response(''); }) as never, now: () => new Date('2026-10-20T12:00:00') }).view();
  assert.equal(v.hysa, 9000); assert.equal(v.cushion, 6); assert.deepEqual(v.interestYTD, { 'acct-sav': 38.9 });
  assert.equal(v.goals.limits.iraContribution, 7000);
  assert.deepEqual(v.benchmark, { portfolioPct: null, spxPct: null });
  assert.equal(fetched, 0);
});

test('account records carry kind, subtype, mask and current balance for the Financial pages', async () => {
  const { accountRecord } = await import('../src/finance.ts');
  const r = accountRecord({ path: 'Pillars/Financial/Accounts/a.md', body: '', fm: { id: 'acct-a', type: 'account', name: 'Ally', kind: 'depository', sub: 'savings', mask: '0042', cash: 100, current: 120, created: 'x', updated: 'y' } } as never) as any;
  assert.deepEqual([r.kind, r.sub, r.mask, r.cash, r.current], ['depository', 'savings', '0042', 100, 120]);
});
