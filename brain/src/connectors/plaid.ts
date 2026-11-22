import { createHash } from 'node:crypto';
import type { Vault, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import type { Secrets } from '../secrets.ts';
import type { ConnectorCache, TransactionRow } from '../connector-cache.ts';
import { NeedsSignIn, type ConnectorDef } from './base.ts';
import { accountRecord, holdingRecord, cardRecord } from '../finance.ts';
import { localDay } from '../dates.ts';

// Read-only by construction: these are the only Plaid endpoints Helios ever calls.
const ENDPOINTS = ['/link/token/create', '/item/public_token/exchange', '/accounts/get', '/investments/holdings/get', '/transactions/sync', '/liabilities/get'] as const;
type Endpoint = typeof ENDPOINTS[number];
const HOSTS: Record<string, string> = { sandbox: 'https://sandbox.plaid.com', production: 'https://production.plaid.com' };
const ITEMS = 'System/Plaid.md';
export class PlaidError extends Error { status: number; constructor(status = 503, message = 'Plaid unavailable') { super(message); this.status = status; } }
interface Options { vault: Vault; index: Pick<Index, 'upsert' | 'remove' | 'list'>; log: EventLog; secrets: Secrets; cache: Pick<ConnectorCache, 'putTransactions' | 'transactions' | 'cursor'>; fetch?: typeof fetch; now?: () => Date }
const short = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
const local = (ref: string) => ({ sensitivity: 'local' as const, source: { kind: 'service' as const, ref } });
const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null;

export function createPlaid(o: Options) {
  const fetcher = o.fetch ?? fetch, now = o.now ?? (() => new Date());
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  async function client() {
    const raw = await o.secrets.get('plaid-client').catch(() => null);
    let c: any; try { c = JSON.parse(raw ?? ''); } catch { throw new PlaidError(503, 'Plaid is not set up: add PLAID_CLIENT to the Helios .env'); }
    if (typeof c?.client_id !== 'string' || typeof c?.secret !== 'string' || !HOSTS[c.env ?? 'production']) throw new PlaidError(503, 'Plaid is not set up: add PLAID_CLIENT to the Helios .env');
    return { client_id: c.client_id as string, secret: c.secret as string, host: HOSTS[c.env ?? 'production'] };
  }
  async function post(endpoint: Endpoint, body: Record<string, unknown>): Promise<any> {
    if (!ENDPOINTS.includes(endpoint)) throw new PlaidError();
    const c = await client();
    let r: Response;
    try { r = await fetcher(c.host + endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_id: c.client_id, secret: c.secret, ...body }) }); }
    catch { throw new PlaidError(); }
    const text = await r.text(); if (text.length > 20_000_000) throw new PlaidError();
    let value: any; try { value = JSON.parse(text); } catch { throw new PlaidError(); }
    if (!r.ok) {
      if (value?.error_code === 'ITEM_LOGIN_REQUIRED') throw new NeedsSignIn();
      const e = new PlaidError(); (e as any).code = value?.error_code; throw e;
    }
    return value;
  }
  const items = async (): Promise<{ note?: Note; ids: string[] }> => {
    const note = await o.vault.read(ITEMS).catch(e => { if (e.code === 'ENOENT') return undefined; throw e; });
    const ids = Array.isArray(note?.fm.items) ? (note!.fm.items as unknown[]).filter((i): i is string => typeof i === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(i)) : [];
    return { note, ids };
  };
  const saveItems = (ids: string[]) =>
    o.vault.write(ITEMS, { id: 'plaid', type: 'plaid', ...local('plaid'), items: ids }, 'Linked Plaid items. Access tokens live in the Helios .env, never here.\n');
  const warn = (title: string) => o.log.append({ type: 'warn', title });

  const linkToken = async (): Promise<string> => (await post('/link/token/create', {
    user: { client_user_id: 'daniel' }, client_name: 'Helios', language: 'en', country_codes: ['US'],
    products: ['transactions', 'investments', 'liabilities'], transactions: { days_requested: 730 },
  })).link_token;
  const exchange = (publicToken: unknown) => serial(async () => {
    if (typeof publicToken !== 'string' || !/^public-[A-Za-z0-9-]{1,200}$/.test(publicToken)) throw new PlaidError(400, 'Invalid Plaid token');
    const r = await post('/item/public_token/exchange', { public_token: publicToken });
    if (typeof r.access_token !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(r.item_id ?? '')) throw new PlaidError();
    await o.secrets.set(`plaid-${r.item_id}`, r.access_token);
    const { ids } = await items();
    await saveItems([...new Set([...ids, r.item_id])]);
    return { itemId: r.item_id as string };
  });

  async function save(folder: string, type: string, id: string, fm: Record<string, unknown>, collection: string, record: (n: Note) => object) {
    const path = `Pillars/Financial/${folder}/${id}.md`;
    const prev = await o.vault.read(path).catch(() => undefined);
    const next: Record<string, unknown> = { ...prev?.fm, id, type, ...local(`plaid:${id}`), ...fm }; delete next.gone;
    const note = await o.vault.write(path, next as never, prev?.body ?? '');
    o.index.upsert(collection, record(note), note);
  }
  // After a complete snapshot, this item's notes Plaid no longer lists (sold, closed) are marked gone and leave the
  // totals. The note stays, with anything Daniel added to it.
  async function close(folder: string, collection: string, itemId: string, seen: Set<string>) {
    for (const n of await o.vault.list(`Pillars/Financial/${folder}`).catch(() => [] as Note[])) {
      if (n.fm.item !== itemId || n.fm.gone || seen.has(String(n.fm.id))) continue;
      await o.vault.write(n.path, { ...n.fm, gone: true } as never, n.body); o.index.remove(collection, String(n.fm.id));
    }
  }
  async function syncItem(itemId: string) {
    const seen = { Accounts: new Set<string>(), Holdings: new Set<string>(), Cards: new Set<string>() };
    const write = (folder: keyof typeof seen, type: string, id: string, fm: Record<string, unknown>, collection: string, record: (n: Note) => object) => {
      seen[folder].add(id); return save(folder, type, id, { ...fm, item: itemId }, collection, record);
    };
    const access_token = await o.secrets.get(`plaid-${itemId}`);
    if (!access_token) throw new NeedsSignIn();
    const { accounts = [] } = await post('/accounts/get', { access_token });
    const usd = new Set<string>();
    for (const a of accounts) {
      // USD only: anything else is skipped before it can enter a total.
      if (a.balances?.iso_currency_code !== 'USD') { await warn(`Skipped ${a.name ?? 'an account'}: only USD accounts are supported`); continue; }
      usd.add(a.account_id);
      await write('Accounts', 'account', `acct-${short(itemId, a.account_id)}`, { name: String(a.name ?? 'Account'), account: String(a.account_id), mask: String(a.mask ?? ''), kind: String(a.type ?? ''), sub: String(a.subtype ?? ''), currency: 'USD', cash: num(a.balances.available) ?? num(a.balances.current), current: num(a.balances.current) }, 'accounts', accountRecord);
    }
    await close('Accounts', 'accounts', itemId, seen.Accounts);
    try {
      const h = await post('/investments/holdings/get', { access_token });
      const securities = new Map((h.securities ?? []).map((s: any) => [s.security_id, s]));
      for (const x of h.holdings ?? []) {
        const s: any = securities.get(x.security_id) ?? {};
        if (!usd.has(x.account_id) || (x.iso_currency_code ?? s.iso_currency_code) !== 'USD') { await warn('Skipped a holding: only USD is supported'); continue; }
        if (s.is_cash_equivalent) continue;
        const sh = num(x.quantity), basis = num(x.cost_basis);
        // Plaid gives one aggregate basis, not lots; it is shown as reported, never split into invented lots.
        await write('Holdings', 'holding', `hold-${short(itemId, x.account_id, x.security_id)}`, {
          t: String(s.ticker_symbol ?? s.name ?? '?'), n: String(s.name ?? ''), sh: sh ?? 0, px: num(x.institution_price) ?? 0, d: 0,
          plaid: basis !== null && sh ? [{ sh, px: basis / sh, date: String(x.institution_price_as_of ?? localDay(now())) }] : null,
          account: x.account_id,
        }, 'holdings', holdingRecord);
      }
      await close('Holdings', 'holdings', itemId, seen.Holdings);
    } catch (e) {
      if ((e as any).code === 'NO_INVESTMENT_ACCOUNTS') await close('Holdings', 'holdings', itemId, seen.Holdings);
      else if (!['PRODUCTS_NOT_SUPPORTED', 'PRODUCT_NOT_READY'].includes((e as any).code)) throw e;
    }
    // Transactions: page through from the saved cursor; a change mid-pagination restarts from it.
    for (let restart = 0; ; restart++) {
      const rows: TransactionRow[] = [], removed: string[] = []; let cursor = o.cache.cursor(itemId), pages = 0;
      try {
        while (true) {
          if (++pages > 200) throw new PlaidError();
          const r = await post('/transactions/sync', { access_token, ...(cursor ? { cursor } : {}), count: 500 });
          for (const t of [...(r.added ?? []), ...(r.modified ?? [])]) {
            if (!usd.has(t.account_id) || t.iso_currency_code !== 'USD') continue;
            // Plaid amounts are positive for money out; the app signs relative to the account.
            rows.push({ id: `tx-${short(itemId, t.transaction_id)}`, item: itemId, account: t.account_id, date: t.date, merchant: String(t.merchant_name ?? t.name ?? ''), category: String(t.personal_finance_category?.primary ?? t.category?.[0] ?? 'Other'), amount: -Number(t.amount), currency: 'USD' });
          }
          for (const t of r.removed ?? []) removed.push(`tx-${short(itemId, t.transaction_id)}`);
          cursor = r.next_cursor;
          if (!r.has_more) break;
        }
      } catch (e) { if ((e as any).code === 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' && restart < 3) continue; throw e; }
      o.cache.putTransactions(rows, removed, itemId, cursor); break;
    }
    try {
      const l = await post('/liabilities/get', { access_token });
      for (const c of l.liabilities?.credit ?? []) {
        const a = accounts.find((x: any) => x.account_id === c.account_id);
        if (!a || !usd.has(c.account_id)) continue;
        const due = typeof c.next_payment_due_date === 'string' ? c.next_payment_due_date : '';
        await write('Cards', 'card', `card-${short(itemId, c.account_id)}`, {
          name: String(a.name ?? 'Card'), bank: String(a.official_name ?? ''), mask: String(a.mask ?? ''), bal: num(a.balances.current) ?? 0,
          min: num(c.minimum_payment_amount) ?? 0, due, days: due ? Math.max(0, Math.ceil((Date.parse(due) - now().getTime()) / 864e5)) : 0, auto: false,
          last: [num(c.last_payment_amount) ?? 0, String(c.last_payment_date ?? '')], apr: c.aprs?.[0]?.apr_percentage != null ? `${c.aprs[0].apr_percentage}%` : '',
          limit: num(a.balances.limit), closed: String(c.last_statement_issue_date ?? ''), dueS: due, aprNote: '', fee: '', feeNext: '', pts: '', ptsName: '', ptsVal: 0,
        }, 'cards', cardRecord);
      }
      await close('Cards', 'cards', itemId, seen.Cards);
    } catch (e) {
      if ((e as any).code === 'NO_LIABILITY_ACCOUNTS') await close('Cards', 'cards', itemId, seen.Cards);
      else if (!['PRODUCTS_NOT_SUPPORTED', 'PRODUCT_NOT_READY'].includes((e as any).code)) throw e;
    }
  }
  const sync = () => serial(async () => {
    let first: { error: unknown } | null = null;
    for (const id of (await items()).ids) {
      try { await syncItem(id); } catch (error) { first ??= { error }; }
    }
    if (first) throw first.error;
  });
  const transactions = () => { const d = now(); d.setMonth(d.getMonth() - 24); return o.cache.transactions(localDay(d)).map(({ item, account, ...t }) => ({ ...t, displayDate: new Date(t.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), createdAt: t.date, updatedAt: t.date, provenance: { kind: 'service', ref: `plaid/${t.id}` } })); };
  const definition: ConnectorDef = { id: 'plaid', name: 'Plaid', logo: 'bank', what: 'Balances, holdings, cards and transactions', pillars: ['Financial'], tier: 'local', access: 'Read only', every: 'daily 05:00', sync: () => sync() };
  return { linkToken, exchange, sync, transactions, definition };
}

