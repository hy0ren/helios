import { randomUUID } from 'node:crypto';
import type { Vault, Note } from '../vault.ts';
import type { Index } from '../index-db.ts';
import type { EventLog } from '../log.ts';
import type { Scheduler } from '../scheduler.ts';
import type { Secrets } from '../secrets.ts';
import { connectorRecord, type ConnectorEntry } from '../collections.ts';
import { localDay } from '../dates.ts';
export type { Secrets } from '../secrets.ts';

export const timeoutSignal = (signal: AbortSignal | undefined, ms = 30_000): AbortSignal =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

export interface ConnectorContext { vault: Vault; index: Index; log: EventLog; secrets: Secrets; signal?: AbortSignal }
export interface ConnectorDef {
  id: string; name: string; logo: string; what: string; pillars: string[];
  tier: 'local' | 'summary' | 'cloud'; access: string; every: string;
  sync(context: ConnectorContext): Promise<void>;
}
export type ConnectorMetadata = Pick<ConnectorEntry, 'accountId' | 'itemId' | 'secretRef' | 'syncState' | 'expiry'>;
// A string detail is never shown (it may hold a token); { need } is user-facing text shown instead of 'Sign in again'.
export class NeedsSignIn extends Error {
  need?: string;
  constructor(detail?: string | { need: string }) { super('Connector needs sign-in'); this.name = 'NeedsSignIn'; if (typeof detail === 'object') this.need = detail.need; }
}
interface Options extends Omit<ConnectorContext, 'signal'> { enabled?: boolean; scheduler: Pick<Scheduler, 'add' | 'remove' | 'nextRun'>; now?: () => Date }
// Machine-managed snapshot: external edits require a stopped brain and restart.
const path = 'System/Connectors.md';
const validId = (id: string) => /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);

export async function createConnectorRegistry(options: Options) {
  const { vault, index, log, scheduler } = options, now = options.now ?? (() => new Date());
  let note: Note | undefined;
  try { note = await vault.read(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Connector registry unreadable'); }
  let entries = new Map<string, ConnectorEntry>();
  if (note) {
    if (!Array.isArray(note.fm.connectors)) throw new Error('Connector registry unreadable');
    for (const entry of note.fm.connectors as ConnectorEntry[]) {
      if (!entry || !validId(entry.id) || entries.has(entry.id)
        || !['name', 'logo', 'what', 'access', 'every'].every(key => typeof entry[key as keyof ConnectorEntry] === 'string')
        || !Array.isArray(entry.pillars) || !entry.pillars.every(p => typeof p === 'string') || !['local', 'summary', 'cloud'].includes(entry.tier)) throw new Error('Connector registry unreadable');
      entries.set(entry.id, entry);
    }
  }
  const definitions = new Map<string, ConnectorDef>(), running = new Map<string, { promise: Promise<void>; controller: AbortController }>();
  let chain: Promise<unknown> = Promise.resolve(), closed = false;
  const records = () => [...entries.values()].map(entry => connectorRecord({ ...entry, next: scheduler.nextRun(`connector-${entry.id}`) ?? entry.next }, note, now()));
  const persist = async (next: Map<string, ConnectorEntry>, publish?: () => void) => {
    for (const entry of next.values()) {
      entry.last ??= ''; entry.expiry ??= ''; entry.next = scheduler.nextRun(`connector-${entry.id}`) ?? entry.next ?? '';
      entry.err = connectorRecord(entry, note, now()).err;
    }
    const saved = await vault.write(path, { id: 'connectors', type: 'connectors', sensitivity: 'local', source: { kind: 'vault', ref: path }, connectors: [...next.values()] }, '')
      .catch(() => { throw new Error('Connector state unavailable'); });
    entries = next; note = saved; publish?.();
    try {
      for (const record of records()) index.upsert('connectors', record);
      index.upsertNote(note);
    } catch { throw new Error('Connector state saved; cache unavailable'); }
  };
  const change = (fn: (next: Map<string, ConnectorEntry>) => Promise<void>) => {
    const work = chain.then(() => fn(new Map(structuredClone([...entries]))));
    chain = work.catch(() => {}); return work;
  };
  const notify = async (entry: ConnectorEntry) => {
    if (!entry.needKey) return;
    try {
      if ((await log.all()).some(e => e.type === 'notify' && e.connectorTransition === entry.needKey)) return;
      await log.append({ type: 'notify', source: 'connector', by: entry.name, tone: 'need', title: entry.need && entry.need !== 'Sign in again' ? `${entry.name} ${entry.need.split(':')[0].replace(/^Needs/, 'needs')}` : `${entry.name} needs sign-in`, link: ['connectors', 'health'], connectorTransition: entry.needKey });
    } catch { throw new Error('Connector state saved; notification unavailable'); }
  };
  for (const record of records()) index.upsert('connectors', record);

  function sync(id: string, context: { signal?: AbortSignal } = {}): Promise<void> {
    if (closed) return Promise.reject(new Error('Connector registry closed'));
    if (options.enabled === false) return Promise.reject(new Error('Connector operations disabled'));
    const active = running.get(id); if (active) return active.promise;
    const def = definitions.get(id); if (!def) return Promise.reject(new Error('Unknown connector'));
    const controller = new AbortController();
    const abort = () => controller.abort();
    context.signal?.addEventListener('abort', abort, { once: true }); if (context.signal?.aborted) abort();
    const promise = (async () => {
      // Yield so the active run is visible even if a connector throws synchronously.
      await Promise.resolve();
      let failure: unknown;
      try { if (!controller.signal.aborted) await def.sync({ vault, index, log, secrets: options.secrets, signal: controller.signal }); }
      catch (e) { failure = e; }
      if (controller.signal.aborted) return;
      await change(async next => {
        const entry = next.get(id)!;
        if (!failure) { entry.last = now().toISOString(); delete entry.need; delete entry.needKey; }
        else {
          const today = localDay(now()); entry.errors ??= {};
          entry.errors[today] = (entry.errors[today] ?? 0) + 1;
          const days = new Set(Array.from({ length: 7 }, (_, i) => { const d = new Date(now()); d.setDate(d.getDate() - i); return localDay(d); }));
          for (const day of Object.keys(entry.errors)) if (!days.has(day)) delete entry.errors[day];
          if (failure instanceof NeedsSignIn) { entry.need = failure.need ?? 'Sign in again'; entry.needKey ??= randomUUID(); }
        }
        await persist(next); await notify(entry);
      });
      if (failure) throw failure instanceof NeedsSignIn ? new NeedsSignIn(failure.need ? { need: failure.need } : undefined) : new Error('Connector sync failed');
    })().finally(() => { running.delete(id); context.signal?.removeEventListener('abort', abort); });
    running.set(id, { promise, controller }); return promise;
  }
  return {
    records,
    getMetadata(id: string): ConnectorMetadata {
      const entry = entries.get(id); if (!entry) throw new Error('Unknown connector');
      const { accountId, itemId, secretRef, syncState, expiry } = entry;
      return structuredClone({ accountId, itemId, secretRef, syncState, expiry });
    },
    async register(def: ConnectorDef) {
      if (closed) throw new Error('Connector registry closed');
      if (!validId(def.id) || definitions.has(def.id) || !['local', 'summary', 'cloud'].includes(def.tier)) throw new Error('Invalid or duplicate connector');
      await change(async next => {
        if (definitions.has(def.id)) throw new Error('Invalid or duplicate connector');
        let ready!: (committed: boolean) => void;
        const registered = new Promise<boolean>(resolve => { ready = resolve; });
        const scheduled = options.enabled !== false && !!def.every;
        if (scheduled) scheduler.add({ id: `connector-${def.id}`, when: def.every, run: async ({ signal }) => { if (await registered) await sync(def.id, { signal }); } });
        const { id, name, logo, what, pillars, tier, access, every } = def;
        next.set(id, { ...next.get(id), id, name, logo, what, pillars: [...pillars], tier, access, every });
        let committed = false;
        try {
          await persist(next, () => { definitions.set(id, def); committed = true; ready(true); });
        } catch (e) {
          if (!committed) { ready(false); if (scheduled) scheduler.remove(`connector-${def.id}`); }
          throw e;
        }
        if (options.enabled !== false) await notify(entries.get(id)!);
      });
    },
    sync,
    // Callers must pass only nonsecret identity/cursors; credentials belong in Secrets.
    async updateMetadata(id: string, patch: ConnectorMetadata) {
      if (closed) throw new Error('Connector registry closed');
      if (!entries.has(id)) throw new Error('Unknown connector');
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(k => !['accountId', 'itemId', 'secretRef', 'syncState', 'expiry'].includes(k))) throw new Error('Invalid connector metadata');
      for (const [key, value] of Object.entries(patch)) {
        if (key === 'syncState') {
          if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(v => v !== null && typeof v !== 'string' && typeof v !== 'boolean' && !(typeof v === 'number' && Number.isFinite(v)))) throw new Error('Invalid connector metadata');
        } else if (typeof value !== 'string' || value.length > 1024) throw new Error('Invalid connector metadata');
      }
      if (JSON.stringify(patch).length > 16384) throw new Error('Invalid connector metadata');
      const copy = JSON.parse(JSON.stringify(patch));
      await change(async next => { Object.assign(next.get(id)!, copy); await persist(next); });
    },
    async close() {
      closed = true;
      for (const { controller } of running.values()) controller.abort();
      await Promise.allSettled([...running.values()].map(r => r.promise)); await chain;
    },
  };
}
export type ConnectorRegistry = Awaited<ReturnType<typeof createConnectorRegistry>>;
