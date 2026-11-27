import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'xhigh', 'max'];
export interface ModelCaps { levels: Level[]; fast: string | null; ultra: boolean }   // fast: the note to show, null when absent
export interface Capabilities { claude: Record<string, ModelCaps>; codex: Record<string, ModelCaps>; codexDefault: string }

export const CLAUDE_FALLBACK: ModelCaps = { levels: [...LEVELS], fast: null, ultra: false };
export const CODEX_FALLBACK: ModelCaps = { levels: ['low', 'medium', 'high'], fast: null, ultra: false };
export const FREE_CAPS: ModelCaps = { levels: ['low', 'medium', 'high'], fast: null, ultra: false };

const CLAUDE_FAST_NOTE = 'Uses extra usage credits';
const DAY = 24 * 3600_000, FAIL_WAIT = 5 * 60_000;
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

// The nearest level the model has at or below the wanted one.
export function clamp(levels: readonly Level[], wanted: Level): Level | undefined {
  const w = LEVELS.indexOf(wanted);
  return [...levels].filter(l => LEVELS.indexOf(l) <= w).sort((a, b) => LEVELS.indexOf(b) - LEVELS.indexOf(a))[0];
}

const ARGS = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--setting-sources', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--tools', '', '--disallowedTools', '*'];
// An initialize control request: no model call, no usage.
function probeClaude(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', ARGS, { stdio: ['pipe', 'pipe', 'ignore'] });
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

export function createCapabilities(o: { probe?: () => Promise<unknown>; home?: string; now?: () => number } = {}) {
  const probe = o.probe ?? probeClaude, home = o.home ?? homedir(), now = o.now ?? Date.now;
  let cached: { at: number; value: Capabilities } | undefined, failedAt: number | undefined, inflight: Promise<Record<string, ModelCaps>> | undefined;
  async function readCodex() {
    const codex = await readFile(join(home, '.codex/models_cache.json'), 'utf8').then(s => parseCodexCache(JSON.parse(s))).catch(() => ({}));
    const codexDefault = await readFile(join(home, '.codex/config.toml'), 'utf8').then(s => /^model\s*=\s*"([^"]+)"/m.exec(s)?.[1] ?? '').catch(() => '');
    return { codex, codexDefault };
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
    const at = now(), codex = await readCodex();
    // A failed probe is remembered for 5 minutes: the fallback serves meanwhile, without a 10-second stall per call.
    if (failedAt !== undefined && at - failedAt < FAIL_WAIT) return { claude: {}, ...codex };
    try { cached = { at, value: { claude: await probeOnce(), ...codex } }; failedAt = undefined; return cached.value; }
    catch { failedAt = at; return { claude: {}, ...codex }; }
  }
  return {
    all,
    claude: async (model: string) => { const { claude } = await all(); return Object.hasOwn(claude,model) ? claude[model] : CLAUDE_FALLBACK; },
    codex: async (model: string) => { const c = await all(), id = model || c.codexDefault; return Object.hasOwn(c.codex,id) ? c.codex[id] : CODEX_FALLBACK; },
  };
}
