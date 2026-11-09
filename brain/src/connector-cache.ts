import { DatabaseSync } from 'node:sqlite';
import type { Activity } from './training.ts';
import type { MarketSnapshot } from './connectors/markets.ts';

export interface TransactionRow { id: string; item: string; account: string; date: string; merchant: string; category: string; amount: number; currency: 'USD' }
export interface MailRaw { id: string; account: string; threadId: string; version: string; fetchedAt: string; messages: { id: string; text: string }[] }
// Bulky provider sources only. Durable summaries, drafts and cursors belong in the vault.
export class ConnectorCache {
  #db: DatabaseSync;
  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.exec('CREATE TABLE IF NOT EXISTS mail_raw (id TEXT PRIMARY KEY, json TEXT NOT NULL)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS transactions (id TEXT PRIMARY KEY, item TEXT NOT NULL, date TEXT NOT NULL, json TEXT NOT NULL)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS plaid_cursors (item TEXT PRIMARY KEY, cursor TEXT NOT NULL)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS market_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL)');
    this.#db.exec('CREATE TABLE IF NOT EXISTS activities (source TEXT NOT NULL, id TEXT NOT NULL, start TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (source, id))');
  }
  // The last good market prices: rebuildable from FRED and EIA, kept so the page still works offline.
  marketSnapshot(): MarketSnapshot | undefined { const r = this.#db.prepare('SELECT json FROM market_snapshot WHERE id=1').get(); return r ? JSON.parse(String(r.json)) : undefined; }
  putMarketSnapshot(s: MarketSnapshot): void { this.#db.prepare('INSERT OR REPLACE INTO market_snapshot(id,json) VALUES (1,?)').run(JSON.stringify(s)); }
  // Strava and Garmin activities: rebuildable from either service, so they live here.
  putActivities(source: Activity['source'], rows: Activity[]): void {
    const put = this.#db.prepare('INSERT OR REPLACE INTO activities(source,id,start,json) VALUES (?,?,?,?)');
    this.#db.exec('BEGIN');
    try { for (const r of rows) put.run(source, r.id, r.start, JSON.stringify({ ...r, source })); this.#db.exec('COMMIT'); } catch (e) { this.#db.exec('ROLLBACK'); throw e; }
  }
  activities(): Activity[] { return this.#db.prepare('SELECT json FROM activities ORDER BY start, source, id').all().map(r => JSON.parse(String(r.json))); }
  putMailRaw(raw: MailRaw): void { this.#db.prepare('INSERT OR REPLACE INTO mail_raw(id,json) VALUES (?,?)').run(raw.id, JSON.stringify(raw)); }
  getMailRaw(id: string): MailRaw | undefined { const r = this.#db.prepare('SELECT json FROM mail_raw WHERE id=?').get(id); return r ? JSON.parse(String(r.json)) : undefined; }
  clearMailRaw(): void { this.#db.exec('DELETE FROM mail_raw'); }
  // Plaid transactions: rebuildable from Plaid, so they live here rather than in the vault. Each item's sync cursor is
  // stored with them: deleting the cache drops both, and the next sync pulls the history again.
  cursor(item: string): string { return String(this.#db.prepare('SELECT cursor FROM plaid_cursors WHERE item=?').get(item)?.cursor ?? ''); }
  putTransactions(rows: TransactionRow[], removed: string[], item?: string, cursor?: string): void {
    this.#db.exec('BEGIN');
    try {
      const put = this.#db.prepare('INSERT OR REPLACE INTO transactions(id,item,date,json) VALUES (?,?,?,?)'), del = this.#db.prepare('DELETE FROM transactions WHERE id=?');
      for (const r of rows) put.run(r.id, r.item, r.date, JSON.stringify(r));
      for (const id of removed) del.run(id);
      if (item !== undefined && cursor !== undefined) this.#db.prepare('INSERT OR REPLACE INTO plaid_cursors(item,cursor) VALUES (?,?)').run(item, cursor);
      this.#db.exec('COMMIT');
    } catch (e) { this.#db.exec('ROLLBACK'); throw e; }
  }
  // The last 24 months, newest first.
  transactions(since: string): TransactionRow[] {
    return this.#db.prepare('SELECT json FROM transactions WHERE date >= ? ORDER BY date DESC, id').all(since).map(r => JSON.parse(String(r.json)));
  }
  close(): void { this.#db.close(); }
}
