import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'xhigh', 'max'];
export interface ModelCaps { levels: Level[]; fast: string | null; ultra: boolean }   // fast: the note to show, null when absent
export interface Capabilities { claude: Record<string, ModelCaps>; codex: Record<string, ModelCaps>; codexDefault: string; antigravity?: { id: string; label: string }[] }

export const CLAUDE_FALLBACK: ModelCaps = { levels: [...LEVELS], fast: null, ultra: false };
export const CODEX_FALLBACK: ModelCaps = { levels: ['low', 'medium', 'high'], fast: null, ultra: false };
export const FREE_CAPS: ModelCaps = { levels: ['low', 'medium', 'high'], fast: null, ultra: false };

const CLAUDE_FAST_NOTE = 'Uses extra usage credits';
const DAY = 24 * 3600_000, FAIL_WAIT = 5 * 60_000, WINDOWS_FOR = 60_000;
const isLevel = (x: unknown): x is Level => LEVELS.includes(x as Level);

export function parseClaudeInit(answer: unknown): Record<string, ModelCaps> {
  const out: Record<string, ModelCaps> = {};
  for (const m of ((answer as any)?.models ?? []) as any[]) {
    if (typeof m?.value !== 'string') continue;
    out[m.value] = { levels: (Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels : []).filter(isLevel), fast: m.supportsFastMode ? CLAUDE_FAST_NOTE : null, ultra: false };
  }
  return out;
}

export function parseCodexCache(json: unknown): Record<string, ModelCaps> {
  const out: Record<string, ModelCaps> = {};
  for (const m of ((json as any)?.models ?? []) as any[]) {
    if (m?.visibility !== 'list' || typeof m.slug !== 'string') continue;
    const efforts = ((m.supported_reasoning_levels ?? []) as any[]).map(x => x?.effort);
    const tier = ((m.service_tiers ?? []) as any[]).find(t => t?.id === 'priority');
    out[m.slug] = { levels: efforts.filter(isLevel), ultra: efforts.includes('ultra'), fast: tier ? String(tier.description ?? tier.name ?? 'Fast') : null };
  }
  return out;
}

// Each model's context window, for the project windows' Context panel.
export function parseCodexWindows(json: unknown): Record<string, number> {
  const models = (json as any)?.models;
  return Object.fromEntries((Array.isArray(models) ? models : []).filter(m => typeof m?.slug === 'string' && Number.isSafeInteger(m.context_window) && m.context_window > 0).map(m => [m.slug, m.context_window]));
}

// The nearest level the model has at or below the wanted one.
export function clamp(levels: readonly Level[], wanted: Level): Level | undefined {
  const w = LEVELS.indexOf(wanted);
  return [...levels].filter(l => LEVELS.indexOf(l) <= w).sort((a, b) => LEVELS.indexOf(b) - LEVELS.indexOf(a))[0];
}

const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--disallowedTools', '*'];
// An initialize control request: no model call, no usage.
type Track = <T extends ChildProcess>(child: T) => T;

function probeClaude(signal?: AbortSignal, track: Track = c => c): Promise<unknown> {
  if (signal?.aborted) return Promise.reject(new Error('capabilities closed'));
  return new Promise((resolve, reject) => {
    const child = track(spawn('claude', ARGS, { stdio: ['pipe', 'pipe', 'ignore'], signal }));
    let buf = '', done = false;
    const end = (err?: Error, v?: unknown) => { if (done) return; done = true; clearTimeout(timer); child.kill(); err ? reject(err) : resolve(v); };
    const timer = setTimeout(() => end(new Error('claude initialize timed out')), 10_000);
    child.on('error', end);
    child.on('exit', () => end(new Error('claude exited without an answer')));
    child.stdout.on('data', d => {
      buf += d; let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const j = JSON.parse(line); if (j.type === 'control_response') return end(undefined, j.response?.response); } catch { /* not JSON */ }
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.write('{"type":"control_request","request_id":"caps","request":{"subtype":"initialize"}}\n');
  });
}

export function parseAntigravityModels(stdout: string): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [], seen = new Set<string>();
  const clean = stdout.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  for (const raw of clean.split(/\r?\n/)) {
    const line = raw.split('\r').pop()!.trim();
    const m = /^([a-zA-Z0-9][a-zA-Z0-9._:-]{1,79})\s{2,}(.+)$/.exec(line);
    if (!m || !/^gemini-/i.test(m[1]) || seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ id: m[1], label: m[2].trim() });
  }
  return out;
}

async function probeAntigravity(home: string, signal?: AbortSignal, track: Track = c => c): Promise<{ id: string; label: string }[]> {
  for (const bin of ['agy', join(home, '.local/bin/agy'), join(home, '.antigravity/bin/agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy']) {
    if (signal?.aborted) break;
    try {
      const stdout = await new Promise<string>((ok, bad) => { track(execFile(bin, ['models'], { timeout: 10_000, signal }, (e, out) => e ? bad(e) : ok(out))); });
      const parsed = parseAntigravityModels(stdout);
      if (parsed.length) return parsed;
    } catch { /* try next path */ }
  }
  return [];
}

export function createCapabilities(o: { probe?: () => Promise<unknown>; probeAgy?: () => Promise<{ id: string; label: string }[]>; home?: string; now?: () => number } = {}) {
  // Closing kills probes still running and waits for them to exit (claude writes ~/.claude.json on its way out),
  // so no claude or agy process outlives the brain.
  const closing = new AbortController(), live = new Set<ChildProcess>();
  const track: Track = child => {
    live.add(child);
    child.once('exit', () => live.delete(child)).once('error', () => { if (child.pid === undefined) live.delete(child); });
    return child;
  };
  const probe = o.probe ?? (() => probeClaude(closing.signal, track)), home = o.home ?? homedir(), now = o.now ?? Date.now;
  const probeAgy = o.probeAgy ?? (o.probe ? async () => [] : () => probeAntigravity(home, closing.signal, track));
  let cached: { at: number; value: Capabilities } | undefined, failedAt: number | undefined, inflight: Promise<Record<string, ModelCaps>> | undefined;
  let agyCached: { at: number; models: { id: string; label: string }[] } | undefined, agyInflight: Promise<{ id: string; label: string }[]> | undefined;
  const readCodexDefault = () => readFile(join(home, '.codex/config.toml'), 'utf8').then(s => /^model\s*=\s*"([^"]+)"/m.exec(s)?.[1] ?? '').catch(() => '');
  async function readCodex() {
    const codex = await readFile(join(home, '.codex/models_cache.json'), 'utf8').then(s => parseCodexCache(JSON.parse(s))).catch(() => ({}));
    return { codex, codexDefault: await readCodexDefault() };
  }
  async function readAgy(): Promise<{ id: string; label: string }[]> {
    const at = now();
    if (agyCached && at - agyCached.at < (agyCached.models.length ? DAY : FAIL_WAIT)) return agyCached.models;
    const models = await (agyInflight ??= probeAgy().catch(() => []).finally(() => { agyInflight = undefined; }));
    agyCached = { at: now(), models };
    return models;
  }
  // Read apart from all(): the Context panel asks often and must never start a CLI probe.
  let windows: { at: number; read: Promise<{ models: Record<string, number>; codexDefault: string }> } | undefined;
  function readWindows() {
    if (!windows || now() - windows.at >= WINDOWS_FOR) windows = { at: now(), read: Promise.all([
      readFile(join(home, '.codex/models_cache.json'), 'utf8').then(s => parseCodexWindows(JSON.parse(s))).catch(() => ({})), readCodexDefault(),
    ]).then(([models, codexDefault]) => ({ models, codexDefault })) };
    return windows.read;
  }
  // One probe at a time, shared by concurrent callers. An answer without a model list counts as a failure.
  function probeOnce() {
    return inflight ??= probe().then(a => {
      if (!Array.isArray((a as any)?.models)) throw new Error('no models in the answer');
      return parseClaudeInit(a);
    }).finally(() => { inflight = undefined; });
  }
  async function all(): Promise<Capabilities> {
    if (cached && now() - cached.at < DAY) return cached.value;
    const at = now(), [codex, antigravity] = await Promise.all([readCodex(), readAgy()]);
    // A failed probe is remembered for 5 minutes: the fallback serves meanwhile, without a 10-second stall per call.
    if (failedAt !== undefined && at - failedAt < FAIL_WAIT) return { claude: {}, ...codex, ...(antigravity.length ? { antigravity } : {}) };
    try { cached = { at, value: { claude: await probeOnce(), ...codex, ...(antigravity.length ? { antigravity } : {}) } }; failedAt = undefined; return cached.value; }
    catch { failedAt = at; return { claude: {}, ...codex, ...(antigravity.length ? { antigravity } : {}) }; }
  }
  return {
    all,
    close: async () => {
      closing.abort();
      const exited = Promise.all([...live].map(child => new Promise(ok => child.once('exit', ok))));
      await Promise.race([exited, new Promise(ok => setTimeout(ok, 3000).unref())]);
    },
    claude: async (model: string) => { const { claude } = await all(); return Object.hasOwn(claude,model) ? claude[model] : CLAUDE_FALLBACK; },
    codexWindow: async (model: string): Promise<number | undefined> => { const w = await readWindows(), id = model || w.codexDefault; return Object.hasOwn(w.models, id) ? w.models[id] : undefined; },
    codex: async (model: string) => { const c = await all(), id = model || c.codexDefault; return Object.hasOwn(c.codex,id) ? c.codex[id] : CODEX_FALLBACK; },
  };
}
