import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { freemem, homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { Vault } from './vault.ts';
import type { EventLog } from './log.ts';

export interface Model {
  id: string; name: string; role: 'general' | 'coder'; repo: string; file: string;
  sizeGB: number; ctx: number; port: number; offlineDefaultFor: string[]; revision?: string;
}
export interface ModelStatus {
  id: string; name: string; role: 'general' | 'coder'; loaded: boolean; port: number; memGB: number; sizeGB: number;
}
export const DEFAULT_MODELS: Model[] = [
  { id: 'local-general', name: 'Helios General', role: 'general', repo: 'huihui-ai/Huihui-Qwen3.5-122B-A10B-abliterated-GGUF', file: 'Q4_K-GGUF/Q4_K-GGUF-00001-of-00008.gguf', sizeGB: 74.208240960, ctx: 32768, port: 4111, offlineDefaultFor: ['chat', 'summarize'], revision: '5d378336d96a1e40b5458b566bb5556ab44b64c2' },
  { id: 'local-coder', name: 'Helios Coder', role: 'coder', repo: 'unsloth/Qwen3-Coder-Next-GGUF', file: 'Qwen3-Coder-Next-Q4_K_M.gguf', sizeGB: 48.528320544, ctx: 32768, port: 4112, offlineDefaultFor: ['code'], revision: 'ce09c67b53bc8739eef83fe67b2f5d293c270632' },
];
interface Options { modelsDir?: string; executable?: string; freeMemory?: () => number; timeoutMs?: number }
interface Running { child: ChildProcess; loaded: boolean; stopping: boolean; exited: Promise<void>; error?: Error }

// macOS counts reclaimable cache as used, so os.freemem() alone refuses loads that would fit.
export function parseVmStat(text: string): number | null {
  const size = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  const pages = (name: string) => Number(new RegExp(`^Pages ${name}:\\s+(\\d+)`, 'm').exec(text)?.[1] ?? 0);
  return size ? size * (pages('free') + pages('inactive') + pages('speculative')) : null;
}
export function availableMemory(): number {
  if (process.platform !== 'darwin') return freemem();
  try { return parseVmStat(execFileSync('/usr/bin/vm_stat', { encoding: 'utf8' })) ?? freemem(); } catch { return freemem(); }
}

function validate(models: unknown): asserts models is Model[] {
  if (!Array.isArray(models)) throw new Error('Invalid model registry');
  const ids = new Set(), ports = new Set();
  for (const m of models) {
    if (!m || typeof m.id !== 'string' || !/^[\w-]+$/.test(m.id) || typeof m.name !== 'string' || !m.name || !['general', 'coder'].includes(m.role)
      || typeof m.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(m.repo) || m.repo.split('/').some((p: string) => p === '..' || p === '.')
      || typeof m.file !== 'string' || !m.file.endsWith('.gguf') || m.file.split('/').some((p: string) => !p || p === '..' || p === '.') || m.file.includes('\\')
      || !Number.isFinite(m.sizeGB) || m.sizeGB <= 0 || !Number.isInteger(m.ctx) || m.ctx < 1
      || !Number.isInteger(m.port) || m.port < 1024 || m.port > 65535 || ids.has(m.id) || ports.has(m.port)
      || !Array.isArray(m.offlineDefaultFor) || m.offlineDefaultFor.some((s: unknown) => typeof s !== 'string')) throw new Error('Invalid model registry');
    ids.add(m.id); ports.add(m.port);
  }
}

export class ModelManager {
  #models: Model[]; #log: EventLog; #options: Options;
  #running = new Map<string, Running>(); #queue: Promise<unknown> = Promise.resolve(); #closed = false;
  private constructor(models: Model[], log: EventLog, options: Options) { this.#models = models; this.#log = log; this.#options = options; }

  static async create(vault: Vault, log: EventLog, options: Options = {}): Promise<ModelManager> {
    let models: unknown;
    try { models = (await vault.read('System/Models.md')).fm.models; }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      models = structuredClone(DEFAULT_MODELS);
      await vault.write('System/Models.md', { id: 'models', type: 'models', source: { kind: 'service', ref: 'helios:models' }, sensitivity: 'local', models }, '# Local models\n');
    }
    validate(models);
    return new ModelManager(models, log, options);
  }

  status(): ModelStatus[] {
    return this.#models.map(({ id, name, role, port, sizeGB }) => ({ id, name, role, loaded: this.#running.get(id)?.loaded ?? false, port, sizeGB, memGB: this.#running.has(id) ? sizeGB * 1.1 : 0 }));
  }
  url(role: 'general' | 'coder'): string | null {
    const m = this.status().find(m => m.role === role && m.loaded);
    return m ? `http://127.0.0.1:${m.port}` : null;
  }
  #model(id: string): Model { const m = this.#models.find(m => m.id === id); if (!m) throw new Error(`Unknown model: ${id}`); return m; }
  #serial(fn: () => Promise<void>): Promise<void> {
    const next = this.#queue.then(fn); this.#queue = next.catch(() => {}); return next;
  }
  async #files(m: Model): Promise<string> {
    const root = await realpath(this.#options.modelsDir ?? join(homedir(), 'Helios/Models'));
    const first = resolve(root, m.repo, m.file);
    const split = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/.exec(first);
    if (split && (Number(split[2]) < 1 || Number(split[2]) > Number(split[3]) || Number(split[3]) > 1024)) throw new Error('Invalid model shard count');
    const files = split ? Array.from({ length: Number(split[3]) }, (_, i) => `${split[1]}-${String(i + 1).padStart(5, '0')}-of-${split[3]}.gguf`) : [first];
    for (const f of files) {
      const actual = await realpath(f);
      if (!actual.startsWith(root + sep) || !(await stat(actual)).isFile()) throw new Error('Invalid model file path');
    }
    return first;
  }
  load(id: string): Promise<void> { return this.#serial(async () => {
    if (this.#closed) throw new Error('Model manager closed');
    const m = this.#model(id); if (this.#running.get(id)?.loaded) return;
    const file = await this.#files(m);
    // Serialize loads so two processes cannot both reserve the same free memory snapshot.
    const needs = m.sizeGB * 1.1, free = (this.#options.freeMemory ?? availableMemory)() / 1e9;
    if (needs > free) throw new Error(`Not enough memory: needs ${needs.toFixed(2)} GB, ${free.toFixed(2)} GB free`);
    const probe = createServer();
    await new Promise<void>((ok, bad) => { probe.once('error', bad); probe.listen(m.port, '127.0.0.1', ok); });
    await new Promise<void>(ok => probe.close(() => ok()));
    if (this.#closed) throw new Error('Model manager closed');
    const child = spawn(this.#options.executable ?? 'llama-server', ['-m', file, '--host', '127.0.0.1', '--port', String(m.port), '-c', String(m.ctx), '--jinja'], { stdio: 'ignore' });
    let ended!: () => void;
    const running: Running = { child, loaded: false, stopping: false, exited: new Promise<void>(ok => { ended = ok; }) };
    this.#running.set(id, running);
    child.on('error', e => { running.error = e; });
    child.once('close', () => {
      this.#running.delete(id); ended();
      if (!running.stopping) void this.#log.append({ type: 'warn', title: `${m.name} stopped unexpectedly`, detail: running.error?.message ?? `Exit ${child.exitCode ?? child.signalCode}` }).catch(e => console.error('helios: model log failed', e));
    });
    try {
      const deadline = Date.now() + (this.#options.timeoutMs ?? 120_000);
      while (true) {
        if (this.#closed || this.#running.get(id) !== running || child.exitCode !== null || child.signalCode !== null || running.error) throw running.error ?? new Error(`${m.name} stopped before ready`);
        if (Date.now() >= deadline) throw new Error(`Timed out loading ${m.name}`);
        const healthy = await fetch(`http://127.0.0.1:${m.port}/health`, { signal: AbortSignal.timeout(Math.min(500, Math.max(1, deadline - Date.now()))) }).then(r => { void r.body?.cancel(); return r.status === 200; }, () => false);
        if (healthy && this.#running.get(id) === running && !this.#closed && child.exitCode === null && child.signalCode === null) break;
        await delay(25);
      }
      await this.#log.append({ type: 'system', title: `${m.name} loaded` });
      if (this.#closed || this.#running.get(id) !== running) throw new Error(`${m.name} stopped before ready`);
      running.loaded = true;
    } catch (e) { await this.#stop(id); throw e; }
  }); }
  async #stop(id: string): Promise<void> {
    const r = this.#running.get(id); if (!r) return;
    r.stopping = true; r.loaded = false; r.child.kill('SIGTERM');
    const timer = setTimeout(() => r.child.kill('SIGKILL'), 500);
    try { await r.exited; } finally { clearTimeout(timer); }
  }
  unload(id: string): Promise<void> { return this.#serial(async () => {
    const m = this.#model(id); if (!this.#running.has(id)) return;
    await this.#stop(id); await this.#log.append({ type: 'system', title: `${m.name} unloaded` });
  }); }
  async loadDefaults(): Promise<void> {
    for (const m of this.#models.filter(m => m.offlineDefaultFor.length)) {
      if (this.#closed) return;
      try { await this.load(m.id); }
      catch (e) { await this.#log.append({ type: 'warn', title: `${m.name} unavailable`, detail: (e as Error).message }); }
    }
  }
  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all([...this.#running.keys()].map(id => this.#stop(id)));
    await this.#queue;
  }
}
