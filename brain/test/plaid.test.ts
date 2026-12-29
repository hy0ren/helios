import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { ConnectorCache } from '../src/connector-cache.ts';
import { createPlaid } from '../src/connectors/plaid.ts';

function fakePlaid() {
  const calls: { path: string; body: any }[] = []; let mutateOnce = false;
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input)), body = JSON.parse(String(init?.body)); calls.push({ path: u.pathname, body });
    assert.equal(u.origin, 'https://sandbox.plaid.com'); assert.equal(body.secret, 'shh');
    switch (u.pathname) {
      case '/item/public_token/exchange': return Response.json({ access_token: 'access-sandbox-1', item_id: 'item1' });
      case '/accounts/get': return Response.json({ accounts: [
        { account_id: 'brk', name: 'Brokerage', mask: '0001', type: 'investment', balances: { available: 1200, current: 1200, iso_currency_code: 'USD' } },
        { account_id: 'chk', name: 'Checking', mask: '0002', type: 'depository', balances: { available: 900, current: 950, iso_currency_code: 'USD' } },
        { account_id: 'eur', name: 'Euro account', type: 'depository', balances: { current: 50, iso_currency_code: 'EUR' } },
        { account_id: 'cc', name: 'Card', mask: '0003', type: 'credit', balances: { current: 300, limit: 5000, iso_currency_code: 'USD' } } ] });
      case '/investments/holdings/get': return Response.json({
        securities: [{ security_id: 's1', ticker_symbol: 'VTI', name: 'Vanguard Total', iso_currency_code: 'USD' }, { security_id: 'cash', is_cash_equivalent: true, iso_currency_code: 'USD' }],
        holdings: [{ account_id: 'brk', security_id: 's1', quantity: 10, institution_price: 250, cost_basis: 2000, iso_currency_code: 'USD', institution_price_as_of: '2026-10-27' }, { account_id: 'brk', security_id: 'cash', quantity: 1200, iso_currency_code: 'USD' }] });
      case '/transactions/sync':
        if (body.cursor === 'page2' && mutateOnce) { mutateOnce = false; return Response.json({ error_code: 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' }, { status: 400 }); }
        if (!body.cursor) return Response.json({ added: [{ transaction_id: 't1', account_id: 'chk', date: '2026-10-19', amount: 12.5, iso_currency_code: 'USD', merchant_name: 'Cafe' }], modified: [], removed: [], next_cursor: 'page2', has_more: true });
        return Response.json({ added: [{ transaction_id: 't2', account_id: 'chk', date: '2026-10-20', amount: -212.4, iso_currency_code: 'USD', name: 'Etsy payout' }, { transaction_id: 't3', account_id: 'eur', date: '2026-10-20', amount: 5, iso_currency_code: 'EUR' }], modified: [], removed: [], next_cursor: 'done', has_more: false });
      case '/liabilities/get': return Response.json({ liabilities: { credit: [{ account_id: 'cc', minimum_payment_amount: 35, next_payment_due_date: '2026-11-15', aprs: [{ apr_percentage: 24.99 }] }] } });
      default: return Response.json({ error_code: 'UNEXPECTED' }, { status: 400 });
    }
  };
  return { calls, fetcher, mutate: () => { mutateOnce = true; } };
}

async function fixture(t: any, at = new Date('2026-10-28T12:00:00Z')) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-plaid-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const index = new Index(join(dir, 'index.db')), cache = new ConnectorCache(join(dir, 'index.db')), log = new EventLog(vault), p = fakePlaid();
  const store = new Map([['plaid-client', JSON.stringify({ client_id: 'id', secret: 'shh', env: 'sandbox' })]]);
  const secrets = { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async (k: string) => { store.delete(k); } };
  const plaid = createPlaid({ vault, index, log, secrets, cache, fetch: p.fetcher, now: () => at });
  t.after(() => cache.close());
  return { vault, index, log, store, plaid, p, cache, secrets };
}

test('a holding price with no as-of date is dated by the local day, not UTC', async t => {
  const local = new Date(2026, 9, 28, 20); // 8 pm local: already Oct 29 in UTC for New York
  const f = await fixture(t, local);
  const fetch: typeof fetch = async (input, init) => {
    const r = await f.p.fetcher(input, init);
    if (!String(input).endsWith('/investments/holdings/get')) return r;
    const body = await r.json(); for (const x of body.holdings) delete x.institution_price_as_of;
    return Response.json(body);
  };
  const plaid = createPlaid({ vault: f.vault, index: f.index, log: f.log, secrets: f.secrets, cache: f.cache, fetch, now: () => local });
  await plaid.exchange('public-sandbox-abc'); await plaid.sync();
  const [h] = f.index.list('holdings') as any[];
  assert.equal(h.plaid[0].date, '2026-10-28');
});

test('holdings map to the Holding shape with Plaid basis; accounts, cards and signed transactions sync', async t => {
  const f = await fixture(t);
  await f.plaid.exchange('public-sandbox-abc'); assert.equal(f.store.get('plaid-item1'), 'access-sandbox-1');
  assert.ok(!JSON.stringify((await f.vault.read('System/Plaid.md')).fm).includes('access-sandbox'));
  await f.plaid.sync();
  const [h] = f.index.list('holdings') as any[];
  assert.deepEqual({ t: h.t, sh: h.sh, px: h.px, plaid: h.plaid }, { t: 'VTI', sh: 10, px: 250, plaid: [{ sh: 10, px: 200, date: '2026-10-27' }] });
  assert.deepEqual((f.index.list('accounts') as any[]).map(a => a.name).sort(), ['Brokerage', 'Card', 'Checking']);
  const card = (f.index.list('cards') as any[])[0]; assert.equal(card.min, 35); assert.equal(card.apr, '24.99%'); assert.equal(card.days, 18);
  const tx = f.plaid.transactions() as any[];
  assert.deepEqual(tx.map(x => [x.merchant, x.amount]), [['Etsy payout', 212.4], ['Cafe', -12.5]]);
  assert.equal((await f.vault.read('System/Plaid.md')).fm.cursors, undefined, 'cursors live with the cache, not the vault');
});

test("Daniel's basisOverride survives a sync; non-USD is skipped with a warning", async t => {
  const f = await fixture(t); await f.plaid.exchange('public-sandbox-abc'); await f.plaid.sync();
  const [h] = f.index.list('holdings') as any[], note = await f.vault.read(h.provenance.ref);
  const override = [{ sh: 10, px: 180, date: '2025-01-02' }];
  await f.vault.write(note.path, { ...note.fm, basisOverride: override } as any, note.body);
  await f.plaid.sync();
  assert.deepEqual((f.index.list('holdings') as any[])[0].plaid, override);
  assert.deepEqual((await f.vault.read(note.path)).fm.basisOverride, override);
  assert.ok((await f.log.all()).some(e => e.type === 'warn' && /Euro account/.test(e.title)));
  assert.ok(!(f.plaid.transactions() as any[]).some(x => x.currency !== 'USD'));
});

test('a change during transaction paging restarts from the saved cursor', async t => {
  const f = await fixture(t); await f.plaid.exchange('public-sandbox-abc'); f.p.mutate(); await f.plaid.sync();
  assert.equal((f.plaid.transactions() as any[]).length, 2);
});

test('a basis Daniel enters survives the next Plaid sync and shows as his', async t => {
  const f = await fixture(t);
  await f.plaid.exchange('public-sandbox-abc'); await f.plaid.sync();
  const { setBasis } = await import('../src/finance.ts');
  const [h] = f.index.list('holdings') as any[];
  assert.equal(h.basisSource, 'plaid');
  assert.equal(await setBasis(f.vault, f.index, h.id, [{ sh: 4, px: 150, date: '2024-03-01' }, { sh: 6, px: 210 }] as never), 'invalid');
  assert.equal(await setBasis(f.vault, f.index, 'hold-nope', [{ sh: 10, px: 1, date: '2024-03-01' }]), null);
  await setBasis(f.vault, f.index, h.id, [{ sh: 4, px: 150, date: '2024-03-01' }, { sh: 6, px: 210, date: '2025-01-02' }]);
  await f.plaid.sync();
  const after = (f.index.list('holdings') as any[])[0];
  assert.equal(after.basisSource, 'you');
  assert.deepEqual(after.plaid, [{ sh: 4, px: 150, date: '2024-03-01' }, { sh: 6, px: 210, date: '2025-01-02' }]);
  await setBasis(f.vault, f.index, h.id, null);
  assert.equal((f.index.list('holdings') as any[])[0].basisSource, 'plaid');
});

test('deleting the cache loses no transaction history: the next sync starts over', async t => {
  const f = await fixture(t); await f.plaid.exchange('public-sandbox-abc'); await f.plaid.sync();
  const dir = await mkdtemp(join(tmpdir(), 'helios-plaid-fresh-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const cache = new ConnectorCache(join(dir, 'index.db')); t.after(() => cache.close());   // as if index.db was deleted
  const secrets = { get: async (k: string) => f.store.get(k) ?? null, set: async () => {}, del: async () => {} };
  const again = createPlaid({ vault: f.vault, index: f.index, log: f.log, secrets, cache, fetch: f.p.fetcher, now: () => new Date('2026-10-28T12:00:00Z') });
  await again.sync();
  assert.deepEqual((again.transactions() as any[]).map(x => x.merchant), ['Etsy payout', 'Cafe']);
});

test('a sold holding and a closed account or card leave the totals after the next sync, and stay out after a rebuild', async t => {
  const f = await fixture(t); await f.plaid.exchange('public-sandbox-abc'); await f.plaid.sync();
  let gone = false;
  const fetcher: typeof fetch = async (input, init) => {
    const r = await f.p.fetcher(input, init), path = new URL(String(input)).pathname;
    if (!gone || !['/accounts/get', '/investments/holdings/get', '/liabilities/get'].includes(path)) return r;
    const j: any = await r.json();
    if (j.accounts) j.accounts = j.accounts.filter((a: any) => a.account_id !== 'cc');
    if (j.holdings) j.holdings = j.holdings.filter((h: any) => h.security_id !== 's1');
    if (j.liabilities) j.liabilities.credit = [];
    return Response.json(j);
  };
  const secrets = { get: async (k: string) => f.store.get(k) ?? null, set: async () => {}, del: async () => {} };
  const cache = new ConnectorCache(join(await mkdtemp(join(tmpdir(), 'helios-plaid-c-')), 'c.db')); t.after(() => cache.close());
  const later = createPlaid({ vault: f.vault, index: f.index, log: f.log, secrets, cache, fetch: fetcher, now: () => new Date('2026-10-29T12:00:00Z') });
  await writeFile(await f.vault.resolve('Pillars/Financial/Holdings/broken.md'), 'no frontmatter');   // one unreadable note doesn't keep sold ones in
  gone = true; await later.sync();
  const now = () => [(f.index.list('holdings') as any[]).length, (f.index.list('accounts') as any[]).map(a => a.name).sort(), (f.index.list('cards') as any[]).length];
  assert.deepEqual(now(), [0, ['Brokerage', 'Checking'], 0]);
  await f.index.rebuild(f.vault, f.log);
  assert.deepEqual(now(), [0, ['Brokerage', 'Checking'], 0]);
});

test('one item failing does not stop the others syncing; the first error is rethrown after the loop', async t => {
  const f = await fixture(t);
  await f.plaid.exchange('public-sandbox-abc');
  f.store.set('plaid-broken', 'access-broken');
  const note = await f.vault.read('System/Plaid.md');
  await f.vault.write('System/Plaid.md', { ...note.fm, items: ['broken', 'item1'] } as never, note.body);
  const fetch: typeof fetch = async (input, init) => String(init?.body).includes('access-broken')
    ? Response.json({ error_code: 'INTERNAL_SERVER_ERROR' }, { status: 500 }) : f.p.fetcher(input, init);
  const secrets = { get: async (k: string) => f.store.get(k) ?? null, set: async () => {}, del: async () => {} };
  const cache = new ConnectorCache(join(await mkdtemp(join(tmpdir(), 'helios-plaid-e-')), 'c.db')); t.after(() => cache.close());
  const plaid = createPlaid({ vault: f.vault, index: f.index, log: f.log, secrets, cache, fetch, now: () => new Date('2026-10-28T12:00:00Z') });
  await assert.rejects(plaid.sync(), /Plaid unavailable/);
  assert.deepEqual((f.index.list('accounts') as any[]).map(a => a.name).sort(), ['Brokerage', 'Card', 'Checking']);
});
