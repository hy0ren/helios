import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { availableMemory } from './memory-free.ts';
import { join, resolve, sep } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { Vault } from './vault.ts';
import type { EventLog } from './log.ts';
import { createQueue } from './queue.ts';
import { discoverOmlx, omlxOrigin, type LocalEndpoint, type OmlxEndpoint } from './omlx.ts';

interface ModelEntry { id: string; name: string; role: 'general' | 'coder'; ctx: number }
interface LlamaModel extends ModelEntry {
  runtime?: 'llama'; repo: string; file: string;
  sizeGB: number; port: number; offlineDefaultFor: string[]; revision?: string;
}
interface OmlxModel extends ModelEntry { runtime: 'omlx'; baseUrl: string; modelId: string }
export type Model = LlamaModel | OmlxModel;
type OmlxStatus = OmlxModel & { connected: boolean; loaded: boolean; state: 'ready' | 'checking' | 'disconnected' | 'failed'; error?: string };
interface LlamaStatus {
  runtime?: 'llama';
  id: string; name: string; role: 'general' | 'coder'; loaded: boolean; port: number; memGB: number; sizeGB: number;
  state: 'ready' | 'downloading' | 'failed'; error?: string;
}
export type ModelStatus = LlamaStatus | OmlxStatus;
export const DEFAULT_MODELS: LlamaModel[] = [
  // Daniel's pick (design spec §7f, made the default Nov 19): Qwen3.8-Flash-Next, Unsloth's 4-bit UD-Q4_K_XL, about 111 GB of weights.
  { id: 'local-general', name: 'Qwen3.8 Flash Next', role: 'general', repo: 'unsloth/Qwen3.8-Flash-Next-GGUF', file: 'UD-Q4_K_XL/Qwen3.8-Flash-Next-UD-Q4_K_XL-00001-of-00004.gguf', sizeGB: 111.334654778, ctx: 32768, port: 4111, offlineDefaultFor: ['chat', 'summarize', 'code'], revision: 'f5d175de2cf7f720d45d6064019a81fcf056e986' },
  // Daniel's call Dec 4: no separate coder by default (Qwen3-Coder-Next trailed Flash-Next on every shared test); it writes code too.
];
// Lists saved before that still hold the retired coder, and call the general model "Helios General" whatever its weights are.
const REAL_NAMES: Record<string, string> = { [DEFAULT_MODELS[0].repo]: DEFAULT_MODELS[0].name, 'huihui-ai/Huihui-Qwen3.5-122B-A10B-abliterated-GGUF': 'Qwen3.5 122B' };
const currentModels = (models: Model[]) => models.filter(m => !(m.runtime !== 'omlx' && m.name === 'Helios Coder' && m.repo === 'unsloth/Qwen3-Coder-Next-GGUF'))
  .map(m => m.runtime !== 'omlx' && m.name === 'Helios General' && REAL_NAMES[m.repo] ? { ...m, name: REAL_NAMES[m.repo] } : m);
// Daniel's chosen model per provider and per local role (System/Models.md `choices`). Claude: an alias or full name;
// Codex / Antigravity: '' for its own default, or a model name; general/coder: a registry id with that role.
export interface ModelChoices { claude: string; codex: string; antigravity: string; general: string; coder: string }
export const DEFAULT_CHOICES: ModelChoices = { claude: 'sonnet', codex: '', antigravity: '', general: 'local-general', coder: 'local-coder' };
const NAME = /^[A-Za-z0-9][\w.:-]{0,79}$/;
export const validModelName = (name: unknown): name is string => typeof name === 'string' && NAME.test(name);
interface Options {
  // Adding models (Task 15): Hugging Face lookups, whether `hf` is installed, and the download itself; tests inject all three.
  fetch?: typeof fetch; hasHf?: () => boolean; download?: (repo: string, file: string, revision: string) => Promise<void>;
  modelsDir?: string; executable?: string; freeMemory?: () => number | Promise<number>; timeoutMs?: number;
  omlxKey?: (origin: string) => Promise<string | null>;
}
interface Running { child: ChildProcess; loaded: boolean; stopping: boolean; exited: Promise<void>; error?: Error }
type CatalogResult = { models: Awaited<ReturnType<typeof discoverOmlx>> } | { error: string };
interface CatalogCache { expires: number; result?: CatalogResult; pending?: Promise<CatalogResult> }
const CATALOG_TTL = 3_000;
const NOT_LISTED = 'oMLX does not list this model. Check its model catalog and reconnect.';
const validOmlxId = (id: unknown): id is string => typeof id === 'string' && !!id.trim() && id.length <= 512 && !/[\x00-\x1f\x7f]/.test(id);
const OMLX_FIELDS = ['runtime', 'baseUrl', 'modelId', 'name', 'role', 'ctx'] as const;

// llama-server reserves the whole context's cache at launch, on top of the weights.
// ponytail: about 150 KB per token, typical for small and mid-size models; read the GGUF header if a model's cache is far off.
const footprintGB = (m: Pick<LlamaModel, 'sizeGB' | 'ctx'>) => Math.round((m.sizeGB * 1.1 + m.ctx * 150_000 / 1e9) * 100) / 100;

// A split model is named <prefix>-00001-of-0000N.gguf; every shard has to be present.
function shardNames(first: string): string[] {
  const split = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/.exec(first);
  if (split && (Number(split[2]) < 1 || Number(split[2]) > Number(split[3]) || Number(split[3]) > 1024)) throw new Error('Invalid model shard count');
  return split ? Array.from({ length: Number(split[3]) }, (_, i) => `${split[1]}-${String(i + 1).padStart(5, '0')}-of-${split[3]}.gguf`) : [first];
}
const DOWNLOAD = fileURLToPath(new URL('../../tools/models/download.sh', import.meta.url));
const hasHf = () => spawnSync('/bin/sh', ['-c', 'command -v hf'], { stdio: 'ignore' }).status === 0;
const downloader = (modelsDir: string) => (repo: string, file: string, revision: string) => new Promise<void>((ok, bad) => {
  const child = spawn('bash', [DOWNLOAD, repo, file, revision], { env: { ...process.env, HELIOS_MODELS_DIR: modelsDir }, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; child.stderr.on('data', d => { if (err.length < 4096) err += d; });
  child.on('error', bad); child.on('close', code => (code === 0 ? ok() : bad(new Error(err.trim() || `Download exited ${code}`))));
});

function validate(models: unknown): asserts models is Model[] {
  if (!Array.isArray(models)) throw new Error('Invalid model registry');
  const ids = new Set(), ports = new Set();
  for (const m of models) {
    if (!m || typeof m.id !== 'string' || !/^[\w-]+$/.test(m.id) || typeof m.name !== 'string' || !m.name || !['general', 'coder'].includes(m.role)
      || !Number.isInteger(m.ctx) || m.ctx < 1 || ids.has(m.id)) throw new Error('Invalid model registry');
    ids.add(m.id);
    if (m.runtime === 'omlx') {
      omlxOrigin(m.baseUrl);
      if (!validOmlxId(m.modelId) || !Number.isSafeInteger(m.ctx) || Object.keys(m).some(k => k !== 'id' && !OMLX_FIELDS.some(field => field === k))) throw new Error('Invalid oMLX model registry');
      continue;
    }
    if ((m.runtime !== undefined && m.runtime !== 'llama') || typeof m.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(m.repo) || m.repo.split('/').some((p: string) => p === '..' || p === '.')
      || typeof m.file !== 'string' || !m.file.endsWith('.gguf') || m.file.split('/').some((p: string) => !p || p === '..' || p === '.') || m.file.includes('\\')
      || !Number.isFinite(m.sizeGB) || m.sizeGB <= 0
      || !Number.isInteger(m.port) || m.port < 1024 || m.port > 65535 || ports.has(m.port)
      || !Array.isArray(m.offlineDefaultFor) || m.offlineDefaultFor.some((s: unknown) => typeof s !== 'string')) throw new Error('Invalid model registry');
    ports.add(m.port);
  }
}

export class ModelManager {
  #models: Model[]; #log: EventLog; #options: Options; #vault: Vault; #choices: ModelChoices; #codexUsed: string[];
  #downloads = new Map<string, { state: 'downloading' | 'failed'; error?: string }>();
  #running = new Map<string, Running>(); #queue: Promise<unknown> = Promise.resolve(); #write = createQueue(); #closed = false;
  #connected = new Set<string>(); #catalogs = new Map<string, CatalogCache>();
  private constructor(models: Model[], log: EventLog, options: Options, vault: Vault, choices: ModelChoices, codexUsed: string[]) {
    this.#models = models; this.#log = log; this.#options = options; this.#vault = vault; this.#choices = choices; this.#codexUsed = codexUsed;
  }

  static async create(vault: Vault, log: EventLog, options: Options = {}): Promise<ModelManager> {
    let models: unknown, fm: Record<string, any> = {};
    try { fm = (await vault.read('System/Models.md')).fm; models = fm.models; }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      models = structuredClone(DEFAULT_MODELS);
      await vault.write('System/Models.md', { id: 'models', type: 'models', source: { kind: 'service', ref: 'helios:models' }, sensitivity: 'local', models }, '# Local models\n');
    }
    validate(models);
    const saved = fm.choices && typeof fm.choices === 'object' ? fm.choices : {};
    const choices = Object.fromEntries(Object.entries(DEFAULT_CHOICES).map(([k, v]) => [k, typeof saved[k] === 'string' ? saved[k] : v])) as unknown as ModelChoices;
    const used = Array.isArray(fm.codexUsed) ? fm.codexUsed.filter(validModelName).slice(0, 20) : [];
    const current = currentModels(models), manager = new ModelManager(current, log, options, vault, choices, used);
    if (JSON.stringify(current) !== JSON.stringify(models)) await manager.#save();
    return manager;
  }

  #key(origin: string) { return () => this.#options.omlxKey?.(origin) ?? Promise.resolve(null); }
  #catalog(origin: string, refresh = false): CatalogCache {
    let cached = this.#catalogs.get(origin);
    if (!cached) { cached = { expires: 0 }; this.#catalogs.set(origin, cached); }
    if (cached.pending || (!refresh && cached.result && cached.expires > Date.now())) return cached;
    const entry = cached;
    entry.pending = discoverOmlx(origin, this.#key(origin), this.#options.fetch).then(
      models => ({ models }), e => ({ error: (e as Error).message }),
    ).then(result => { entry.expires = Date.now() + CATALOG_TTL; entry.result = result; entry.pending = undefined; return result; });
    return entry;
  }
  async discover(baseUrl: unknown): Promise<Awaited<ReturnType<typeof discoverOmlx>>> {
    const origin = omlxOrigin(baseUrl), cached = this.#catalog(origin);
    const result = (await cached.pending) ?? cached.result!;
    if ('error' in result) throw new Error(result.error);
    return result.models;
  }
  #newId(name: string): string {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'model';
    let id = `local-${slug}`; for (let i = 2; this.#models.some(m => m.id === id); i++) id = `local-${slug}-${i}`;
    return id;
  }
  async #addOmlx(input: Omit<OmlxModel, 'id'>): Promise<OmlxStatus | string> {
    const { modelId, ctx, name, role } = input;
    if (!validOmlxId(modelId) || !Number.isSafeInteger(ctx) || ctx < 1 || Object.keys(input).some(k => !OMLX_FIELDS.some(field => field === k)))
      return 'Select a model from oMLX and give it a positive context size';
    let baseUrl: string;
    try {
      baseUrl = omlxOrigin(input.baseUrl);
      if (!(await this.discover(baseUrl)).some(m => m.id === modelId)) return NOT_LISTED;
    } catch (e) { return (e as Error).message; }
    const m: OmlxModel = { runtime: 'omlx', id: this.#newId(name), name, role, baseUrl, modelId, ctx };
    this.#models.push(m);
    try { await this.#save(); }
    catch (e) { this.#models.splice(this.#models.indexOf(m), 1); throw e; }
    return this.#omlxStatus(m);
  }
  // Adding a GGUF pins its commit and downloads the weights in the background.
  async add(input: { runtime?: 'llama'; repo: string; file: string; name: string; role: 'general' | 'coder' } | Omit<OmlxModel, 'id'>): Promise<ModelStatus | string> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Give the model a name and a role (general or coder)';
    const { name, role } = input;
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || !['general', 'coder'].includes(role)) return 'Give the model a name and a role (general or coder)';
    if (input.runtime === 'omlx') return this.#addOmlx({ ...input, name: name.trim() });
    if (input.runtime !== undefined && input.runtime !== 'llama') return 'Choose a model runtime';
    const { repo, file } = input;
    try { validate([{ id: 'new', name, role, repo, file, sizeGB: 1, ctx: 1, port: 1024, offlineDefaultFor: [] }]); shardNames(file); }
    catch { return 'Use a Hugging Face repo like owner/name and a .gguf file in it'; }
    if (!(this.#options.hasHf ?? hasHf)()) return 'Install the Hugging Face CLI (hf) first';
    const get = (url: string) => (this.#options.fetch ?? fetch)(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) }).then(r => (r.ok ? r.json() : null), () => null);
    const info = await get(`https://huggingface.co/api/models/${repo}`);
    if (typeof info?.sha !== 'string' || !/^[0-9a-f]{40}$/.test(info.sha)) return `Hugging Face has no model ${repo}`;
    const tree = await get(`https://huggingface.co/api/models/${repo}/tree/${info.sha}?recursive=true`);
    const sizes = new Map<string, number>((Array.isArray(tree) ? tree : []).filter((f: any) => f?.type === 'file' && typeof f.path === 'string').map((f: any) => [f.path, Number(f.lfs?.size ?? f.size)]));
    const shards = shardNames(file);
    if (shards.some(f => !Number.isFinite(sizes.get(f)))) return `${file} isn't in ${repo}`;
    const id = this.#newId(name.trim());
    let port = 4113;
    while (this.#models.some(m => m.runtime === 'omlx' ? omlxOrigin(m.baseUrl) === `http://127.0.0.1:${port}` : m.port === port)) port++;
    const m: LlamaModel = { id, name: name.trim(), role, repo, file, revision: info.sha, sizeGB: Math.round(shards.reduce((s, f) => s + sizes.get(f)!, 0) / 1e6) / 1e3, ctx: 8192, port, offlineDefaultFor: [], ...(input.runtime === 'llama' ? { runtime: 'llama' } : {}) };
    validate([...this.#models, m]);
    this.#models.push(m); this.#downloads.set(id, { state: 'downloading' }); await this.#save();
    await this.#log.append({ type: 'system', title: `Downloading ${m.name}`, detail: `${repo} (${m.sizeGB} GB)` });
    void (this.#options.download ?? downloader(this.#options.modelsDir ?? join(homedir(), 'Helios/Models')))(repo, file, info.sha).then(
      () => this.#log.append({ type: 'system', title: `${m.name} downloaded` }).catch(() => {}).then(() => { this.#downloads.delete(id); }),
      e => { const error = String((e as Error).message).split('\n')[0].slice(0, 200);
        return this.#log.append({ type: 'warn', title: `${m.name} didn't download`, detail: error }).catch(() => {}).then(() => { this.#downloads.set(id, { state: 'failed', error }); }); });
    return this.status().find(x => x.id === id)!;
  }

  async choices(): Promise<ModelChoices> { return { ...this.#choices }; }
  codexUsed(): string[] { return [...this.#codexUsed]; }
  // Saves Daniel's choice; a local model chosen for a role starts loading if it isn't already.
  async choose(patch: Partial<ModelChoices>): Promise<ModelChoices | 'invalid'> {
    const role = (id: unknown, r: string) => typeof id === 'string' && this.#models.some(m => m.id === id && m.role === r);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) || !Object.keys(patch).length || Object.keys(patch).some(k => !(k in DEFAULT_CHOICES))
      || ('claude' in patch && !validModelName(patch.claude))
      || ('codex' in patch && !(patch.codex === '' || validModelName(patch.codex)))
      || ('antigravity' in patch && !(patch.antigravity === '' || validModelName(patch.antigravity)))
      || ('general' in patch && !role(patch.general, 'general')) || ('coder' in patch && !role(patch.coder, 'coder'))) return 'invalid';
    this.#choices = { ...this.#choices, ...patch };
    if (patch.codex) this.#codexUsed = [patch.codex, ...this.#codexUsed.filter(n => n !== patch.codex)].slice(0, 20);
    await this.#save();
    for (const id of [patch.general, patch.coder]) if (id && !this.#running.has(id))
      void this.#load(id, true).catch(e => this.#log.append({ type: 'warn', title: `${this.#model(id).name} unavailable`, detail: (e as Error).message }).catch(() => {}));
    return this.choices();
  }
  // One writer for System/Models.md: the registry, the choices and the Codex names used.
  #save(): Promise<void> {
    return this.#write(async () => {
      const prev = await this.#vault.read('System/Models.md').catch(() => null);
      await this.#vault.write('System/Models.md', { id: 'models', type: 'models', source: { kind: 'service', ref: 'helios:models' }, sensitivity: 'local', ...prev?.fm,
        models: this.#models, choices: this.#choices, codexUsed: this.#codexUsed } as never, prev?.body ?? '# Local models\n');
    });
  }

  #omlxStatus(m: OmlxModel): OmlxStatus {
    const connected = this.#connected.has(m.id);
    if (!connected) return { ...m, connected, loaded: false, state: 'disconnected' };
    const result = this.#catalog(omlxOrigin(m.baseUrl)).result;
    if (!result) return { ...m, connected, loaded: false, state: 'checking' };
    if ('error' in result) return { ...m, connected, loaded: false, state: 'failed', error: result.error };
    if (!result.models.some(listed => listed.id === m.modelId)) return { ...m, connected, loaded: false, state: 'failed', error: NOT_LISTED };
    return { ...m, connected, loaded: true, state: 'ready' };
  }
  status(): ModelStatus[] {
    return this.#models.map(m => {
      if (m.runtime === 'omlx') return this.#omlxStatus(m);
      const { id, name, role, port, sizeGB, ctx } = m;
      const d = this.#downloads.get(id);
      return { id, name, role, ...(m.runtime ? { runtime: m.runtime } : {}), loaded: this.#running.get(id)?.loaded ?? false, port, sizeGB, memGB: this.#running.has(id) ? footprintGB({ sizeGB, ctx }) : 0, state: d?.state ?? 'ready', ...(d?.error ? { error: d.error } : {}) };
    });
  }
  #loaded(role: Model['role'], id?: string, llamaOnly = false): Model | undefined {
    const allowed = this.#models.filter(m => !llamaOnly || m.runtime !== 'omlx');
    // With no coder in the registry, the general model writes code. A registered coder that isn't loaded stays null.
    if (!id && role === 'coder' && !allowed.some(m => m.role === 'coder')) role = 'general';
    const loaded = allowed.filter(m => m.role === role && (!id || m.id === id) && (m.runtime === 'omlx' ? this.#omlxStatus(m).loaded : this.#running.get(m.id)?.loaded));
    return loaded.find(m => m.id === this.#choices[role]) ?? loaded[0];
  }
  endpoint(role: Model['role'], id?: string, options?: { llamaOnly?: boolean }): LocalEndpoint | null {
    const m = this.#loaded(role, id, options?.llamaOnly);
    if (!m) return null;
    if (m.runtime !== 'omlx') return `http://127.0.0.1:${m.port}`;
    const baseUrl = omlxOrigin(m.baseUrl);
    return { runtime: 'omlx', baseUrl, modelId: m.modelId, key: this.#key(baseUrl) } satisfies OmlxEndpoint;
  }
  url(role: Model['role'], id?: string): string | null {
    const endpoint = this.endpoint(role, id); return typeof endpoint === 'string' ? endpoint : null;
  }
  ctx(role: Model['role'], id?: string, options?: { llamaOnly?: boolean }): number | null { return this.#loaded(role, id, options?.llamaOnly)?.ctx ?? null; }
  #model(id: string): Model { const m = this.#models.find(m => m.id === id); if (!m) throw new Error(`Unknown model: ${id}`); return m; }
  #serial(fn: () => Promise<void>): Promise<void> {
    const next = this.#queue.then(fn); this.#queue = next.catch(() => {}); return next;
  }
  async #files(m: LlamaModel): Promise<string> {
    const absent = (e: NodeJS.ErrnoException) => { throw e.code === 'ENOENT' ? new Error(`${m.name} isn't downloaded (${e.message})`) : e; };
    const root = await realpath(this.#options.modelsDir ?? join(homedir(), 'Helios/Models')).catch(absent);
    const first = resolve(root, m.repo, m.file), files = shardNames(first);
    for (const f of files) {
      const actual = await realpath(f).catch(absent);
      if (!actual.startsWith(root + sep) || !(await stat(actual)).isFile()) throw new Error('Invalid model file path');
    }
    return first;
  }
  load(id: string): Promise<void> { return this.#load(id); }
  async #connect(m: OmlxModel): Promise<void> {
    if (this.#closed) throw new Error('Model manager closed');
    const origin = omlxOrigin(m.baseUrl), last = this.#catalogs.get(origin)?.result;
    this.#connected.add(m.id);
    const cached = this.#catalog(origin, !!last && ('error' in last || !last.models.some(listed => listed.id === m.modelId)));
    const result = (await cached.pending) ?? cached.result!;
    if ('error' in result) throw new Error(result.error);
    if (!result.models.some(listed => listed.id === m.modelId)) throw new Error(NOT_LISTED);
  }
  // replace: Daniel chose this model for its role, so one already loaded for that role gives up its memory if both don't fit.
  async #load(id: string, replace = false): Promise<void> {
    const model = this.#model(id);
    if (model.runtime === 'omlx') return this.#connect(model);
    return this.#serial(async () => {
      const stopped: LlamaModel[] = [];
      const old = replace ? this.#models.filter((m): m is LlamaModel => m.runtime !== 'omlx' && m.role === model.role && m.id !== id && this.#running.has(m.id)) : [];
      try { await this.#start(model, old, stopped); }
      catch (e) { for (const back of stopped) await this.#start(back).catch(() => {}); throw e; }
    });
  }
  async #start(m: LlamaModel, replaceable: LlamaModel[] = [], stopped: LlamaModel[] = []): Promise<void> {
    if (this.#closed) throw new Error('Model manager closed');
    const { id } = m; if (this.#running.get(id)?.loaded) return;
    const d = this.#downloads.get(id);
    if (d) throw new Error(d.state === 'downloading' ? `${m.name}: Still downloading` : `${m.name}: download failed (${d.error})`);
    const file = await this.#files(m);
    // Serialize loads so two processes cannot both reserve the same free memory snapshot.
    const needs = footprintGB(m), free = await (this.#options.freeMemory ?? availableMemory)() / 1e9;
    if (needs > free) {
      if (needs > free + replaceable.reduce((sum, r) => sum + footprintGB(r), 0) || !replaceable.length) throw new Error(`Not enough memory: needs ${needs.toFixed(2)} GB, ${free.toFixed(2)} GB free`);
      for (const r of replaceable) { await this.#stop(r.id); stopped.push(r); }
    }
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
  }
  async #stop(id: string): Promise<void> {
    const r = this.#running.get(id); if (!r) return;
    r.stopping = true; r.loaded = false; r.child.kill('SIGTERM');
    const timer = setTimeout(() => r.child.kill('SIGKILL'), 500);
    try { await r.exited; } finally { clearTimeout(timer); }
  }
  async unload(id: string): Promise<void> {
    const m = this.#model(id);
    if (m.runtime === 'omlx') { this.#connected.delete(id); return; }
    return this.#serial(async () => {
      if (!this.#running.has(id)) return;
      await this.#stop(id); await this.#log.append({ type: 'system', title: `${m.name} unloaded` });
    });
  }
  async loadDefaults(): Promise<void> {
    // Daniel's own choice for a role comes before the registry's default for it.
    const chosen = (role: Model['role']) => this.#models.find(m => m.role === role && m.id === this.#choices[role] && (m.runtime === 'omlx' || m.id !== DEFAULT_CHOICES[role]));
    const defaults = this.#models.filter(m => { const c = chosen(m.role); return c ? c === m : m.runtime !== 'omlx' && m.offlineDefaultFor.length > 0; });
    const start = async (m: Model) => {
      try { await this.load(m.id); }
      catch (e) { await this.#log.append({ type: 'warn', title: `${m.name} unavailable`, detail: (e as Error).message }); }
    };
    const external = Promise.all(defaults.filter(m => m.runtime === 'omlx' && !this.#closed).map(start));
    for (const m of defaults) {
      if (this.#closed) break;
      if (m.runtime !== 'omlx') await start(m);
    }
    await external;
  }
  async close(): Promise<void> {
    this.#closed = true;
    this.#connected.clear(); this.#catalogs.clear();
    await Promise.all([...this.#running.keys()].map(id => this.#stop(id)));
    await this.#queue;
  }
}
