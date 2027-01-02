import { appendFile, readFile, mkdir, readdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Vault } from './vault.ts';
import { filteredRows } from './activity-filter.ts';
import { localDay } from './dates.ts';

export type Action = 'read'|'draft'|'local.write'|'send'|'calendar.write'|'install'|'purchase'|'money.move'|'delete'|'publish';

export interface HeliosEvent {
  id: string; at: string;
  type: 'run'|'action'|'approval'|'notify'|'notify.read'|'system'|'warn'|'team-run'|'job.review';
  review?: 'accepted'|'reverted';
  agent?: string; action?: Action; tool?: string; model?: string;
  outcome?: 'run'|'done'|'fail'|'need'|'cancel'|'pause'|'success'|'error'|'permission_denied';
  title: string; detail?: string; steps?: [string, string][]; touched?: string[]; link?: [string, string];
  jobId?: string; schedule?: string; occurrence?: string; scheduledAt?: string;
  team?: string; kind?: string; reorderKey?: string; lost?: unknown; event?: string;
  connectorTransition?: string; // durable deduplication key for connector sign-in transitions
  ids?: string[]; // notify.read: ids of the notify events marked read
  tone?: 'need'|'done'|'warn'|'info';
  source?: 'agent'|'job'|'connector'|'system'; by?: string; // notify: who it came from; agent jobs: the agent's name
  proj?: string; needs?: 'claude'|'codex'; prog?: string; // agent jobs: project, required target, progress line
  approvalId?: string; // approval: the request it belongs to (detail stays the action detail)
  execution?: {
    origin?: 'job' | 'comms' | 'crew' | 'delegated' | 'team' | 'overnight' | 'watch';
    parent?: string; parentAttempt?: number; requestedByJob?: string; requester?: string; scope?: string; paths?: string[]; blockedBy?: string;
    started?: true; attempt?: number; interrupted?: true;
    passed?: number; failed?: number;
    toolSteps?: number;
    usage?: { input:number; output:number; costUsd?:number };
    routeReason?: string;
    limit?: 'runtime' | 'steps' | 'repeats';
  };
}

export class EventLog {
  #vault: Vault;
  #chain: Promise<unknown> = Promise.resolve();
  #listeners: ((e: HeliosEvent) => void)[] = [];
  constructor(vault: Vault) { this.#vault = vault; }

  append(e: Omit<HeliosEvent, 'id' | 'at'>): Promise<HeliosEvent> {
    const now = new Date();
    const ev: HeliosEvent = { ...e, id: randomUUID(), at: now.toISOString() };
    const run = async () => {
      const file = await this.#vault.resolve(`System/Log/${localDay(now)}.jsonl`);
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, JSON.stringify(ev) + '\n');
      for (const fn of this.#listeners) { try { fn(ev); } catch { /* listener errors never fail an append */ } }
      return ev;
    };
    const res = this.#chain.then(run);
    this.#chain = res.catch(() => {}); // failed append must not break the chain
    return res;
  }

  async day(date: string): Promise<HeliosEvent[]> {
    let raw: string;
    try { raw = await readFile(await this.#vault.resolve(`System/Log/${date}.jsonl`), 'utf8'); }
    catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []; throw err; }
    const out: HeliosEvent[] = [];
    for (const l of raw.split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* skip corrupt */ } }
    return out;
  }

  async #logDays(): Promise<string[]> {
    await this.#chain;
    const names = await readdir(await this.#vault.resolve('System/Log')).catch(e => {
      if (e.code === 'ENOENT') return [];
      throw e;
    });
    return names.filter(n => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort();
  }

  async history(mode: 'activity' | 'jobs' | 'schedule' | 'team'): Promise<HeliosEvent[]> {
    const days = await this.#logDays();
    const files = await Promise.all(days.map(name => this.#vault.resolve('System/Log/' + name)));
    return filteredRows(files, mode);
  }

  async activity(): Promise<HeliosEvent[]> { return this.history('activity'); }

  // Read every event from the source log in day-file order.
  async all(): Promise<HeliosEvent[]> {
    const days = await this.#logDays();
    return (await Promise.all(days.map(n => this.day(n.slice(0, -6))))).flat();
  }

  on(fn: (e: HeliosEvent) => void): void { this.#listeners.push(fn); }
}
