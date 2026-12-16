import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface UsageWindow { label: string; usedPct: number; resetsAt: string | null }
export interface ToolUsage {
  tool: 'claude' | 'codex' | 'cursor' | 'antigravity'; name: string; status: 'ok' | 'not-linked' | 'signed-out' | 'not-installed' | 'unavailable';
  plan?: string; windows: UsageWindow[]; banked: { title: string; expiresAt: string | null }[]; bankedKnown: boolean; credits?: string; note?: string; seenAt?: string;
}
type Rpc = () => Promise<any>;
type Track = <T extends ChildProcess>(child: T) => T;
const when = (v: unknown): string | null => { const d = typeof v === 'number' ? new Date(v * (v < 1e12 ? 1000 : 1)) : typeof v === 'string' ? new Date(v) : null; return d && Number.isFinite(d.getTime()) ? d.toISOString() : null; };
const pct = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
const label = (mins: number) => mins === 300 ? '5 hours' : mins === 10080 ? 'Weekly' : mins % 1440 === 0 ? `${mins / 1440} days` : `${Math.round(mins / 60)} hours`;

// Only the limits and resets leave here; the account id and email Codex also knows do not.
export function parseCodex(r: any): ToolUsage {
  const l = r?.rateLimits ?? {};
  const windows = [l.primary, l.secondary].filter(Boolean).map((w: any) => ({ label: label(Number(w.windowDurationMins)), usedPct: pct(w.usedPercent), resetsAt: when(w.resetsAt) }));
  const banked = (r?.rateLimitResetCredits?.credits ?? []).filter((c: any) => c?.status === 'available').map((c: any) => ({ title: String(c.title ?? 'Limit reset'), expiresAt: when(c.expiresAt) }));
  const c = l.credits;
  return { tool: 'codex', name: 'Codex', status: 'ok', ...(l.planType ? { plan: String(l.planType) } : {}), windows, banked, bankedKnown: true,
    ...(c?.hasCredits ? { credits: c.unlimited ? 'Unlimited' : String(c.balance) } : {}), ...(l.rateLimitReachedType ? { note: 'A limit has been reached.' } : {}) };
}

// What Claude Code gave its status line last: its command line has no way to ask for this on demand.
export function parseClaude(d: any, now = Date.now()): ToolUsage {
  const win = (name: string, w: any): UsageWindow | null => { if (!w || typeof w.used_percentage !== 'number') return null; const resetsAt = when(w.resets_at), passed = !!resetsAt && Date.parse(resetsAt) <= now; return { label: name, usedPct: passed ? 0 : pct(w.used_percentage), resetsAt: passed ? null : resetsAt }; };
  const windows = [win('5 hours', d?.rate_limits?.five_hour), win('Weekly', d?.rate_limits?.seven_day)].filter(Boolean) as UsageWindow[];
  const seenAt = when(d?.at);
  return { tool: 'claude', name: 'Claude', status: windows.length ? 'ok' : 'not-linked', windows, banked: [], bankedKnown: false, ...(seenAt ? { seenAt } : {}),
    note: windows.length ? 'Updates whenever a Claude Code session is open.' : 'Open a Claude Code session to get a first reading.' };
}

function codexRpc(bin: string, track: Track, signal: AbortSignal): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = track(spawn(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], signal }));
    let buffer = '', settled = false;
    const done = (fn: (v: any) => void, v: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); child.kill(); fn(v);
    };
    const timer = setTimeout(() => done(reject, new Error('Codex took too long')), 15_000);
    child.on('error', e => done(reject, e));
    child.once('exit', code => done(reject, new Error(`Codex exited (${code ?? 'signal'})`)));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => {
      buffer += chunk;
      for (let i; (i = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(i + 1)) {
        let m: any; try { m = JSON.parse(buffer.slice(0, i)); } catch { continue; }
        if (m.id === 2) return m.error ? done(reject, new Error('Codex refused')) : done(resolve, m.result);
      }
    });
    child.stdin.write([{ id: 1, method: 'initialize', params: { clientInfo: { name: 'helios', version: '1' } } }, { method: 'initialized' }, { id: 2, method: 'account/rateLimits/read' }].map(m => JSON.stringify(m) + '\n').join(''));
  });
}
const CODEX_BINS = ['codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'];
const realCodex = (track: Track, signal: AbortSignal): Rpc => async () => { let last: unknown; for (const b of CODEX_BINS) try { return await codexRpc(b, track, signal); } catch (e) { last = e; } throw last; };

// A CLI probe whose child is tracked, so closing the brain can kill it.
const runTracked = (track: Track, signal: AbortSignal, bin: string, args: string[]) =>
  new Promise<string>((ok, bad) => { track(execFile(bin, args, { timeout: 15_000, signal }, (e, out) => e ? bad(e) : ok(out))); });

const realCursor = (track: Track, signal: AbortSignal) => () => runTracked(track, signal, 'cursor-agent', ['about']);
export function parseCursor(out: string): ToolUsage {
  const base = { tool: 'cursor' as const, name: 'Cursor', windows: [], banked: [], bankedKnown: false };
  if (/User Email\s+Not logged in/i.test(out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''))) return { ...base, status: 'signed-out', note: 'Run cursor-agent login to connect it.' };
  return { ...base, status: 'unavailable', note: 'Signed in, but Cursor’s command line doesn’t report usage. Its limits are monthly, on the Cursor dashboard.' };
}

const ANTIGRAVITY_APPS = ['/Applications/Antigravity.app', '/Applications/Antigravity IDE.app'];
const antigravityBins = (home: string) => ['agy', join(home, '.local/bin/agy'), join(home, '.antigravity/bin/agy'), '/opt/homebrew/bin/agy', '/usr/local/bin/agy'];
const realAntigravity = (home: string, track: Track, signal: AbortSignal) => async () => {
  let last: any;
  for (const bin of antigravityBins(home)) {
    try {
      return await runTracked(track, signal, bin, ['--version']);
    } catch (e: any) {
      last = e;
      if (e?.code !== 'ENOENT') throw e;
    }
  }
  for (const app of ANTIGRAVITY_APPS) {
    if (await stat(app).then(s => s.isDirectory(), () => false)) return 'app-installed';
  }
  throw last;
};
export function parseAntigravity(out: string | Record<string, any>, now = Date.now()): ToolUsage {
  const base = { tool: 'antigravity' as const, name: 'Antigravity', windows: [], banked: [], bankedKnown: false };
  if (out && typeof out === 'object') {
    const win = (name: string, w: any): UsageWindow | null => { if (!w || typeof w.used_percentage !== 'number') return null; const resetsAt = when(w.resets_at), passed = !!resetsAt && Date.parse(resetsAt) <= now; return { label: name, usedPct: passed ? 0 : pct(w.used_percentage), resetsAt: passed ? null : resetsAt }; };
    const windows = [win('5 hours', out.rate_limits?.five_hour), win('Weekly', out.rate_limits?.seven_day)].filter(Boolean) as UsageWindow[];
    const seenAt = when(out.at);
    if (windows.length) return { ...base, status: 'ok', windows, ...(seenAt ? { seenAt } : {}), note: 'Updates from Antigravity.' };
  }
  const text = typeof out === 'string' ? out : '';
  if (text === 'app-installed') return { ...base, status: 'unavailable', note: 'Installed, but Antigravity doesn’t expose quota limits outside the app. Check usage in Antigravity.' };
  if (/not logged in|sign in|unauthenticated/i.test(text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''))) return { ...base, status: 'signed-out', note: 'Run agy to sign in with your Google account.' };
  return { ...base, status: 'unavailable', note: 'Installed, but Antigravity’s CLI doesn’t report quota non-interactively. Check /usage in agy or the Antigravity app.' };
}

export function createUsage(o: { home?: string; codex?: Rpc; cursor?: () => Promise<string>; antigravity?: () => Promise<string>; now?: () => number } = {}) {
  const now = o.now ?? Date.now, home = o.home ?? homedir();
  // Closing kills the probes still running, so no codex, cursor-agent or agy process outlives the brain.
  const closing = new AbortController(), live = new Set<ChildProcess>();
  const track: Track = child => {
    live.add(child);
    child.once('exit', () => live.delete(child)).once('error', () => { if (child.pid === undefined) live.delete(child); });
    return child;
  };
  // Tests run the brain with the real CLIs off: nothing is spawned there.
  const off: Rpc = async () => { throw Object.assign(new Error('external tools off'), { code: 'ENOENT' }); };
  const noExternal = process.env.HELIOS_TEST_NO_EXTERNAL === '1';
  const codex = o.codex ?? (noExternal ? off : realCodex(track, closing.signal));
  const cursor = o.cursor ?? (noExternal ? off : realCursor(track, closing.signal));
  const antigravity = o.antigravity ?? (noExternal ? off : realAntigravity(home, track, closing.signal));
  let cached: { at: number; tools: ToolUsage[] } | null = null, running: Promise<ToolUsage[]> | null = null;
  const failed = (tool: ToolUsage['tool'], name: string, e: any): ToolUsage => ({ tool, name, status: e?.code === 'ENOENT' ? 'not-installed' : 'unavailable', windows: [], banked: [], bankedKnown: false, note: e?.code === 'ENOENT' ? 'Not installed on this Mac.' : 'Couldn’t read it just now.' });
  const readAntigravity = async () => {
    const snap = await readFile(join(home, '.gemini/antigravity/helios-usage.json'), 'utf8').then(s => parseAntigravity(JSON.parse(s), now())).catch(() => null);
    if (snap?.status === 'ok') return snap;
    return antigravity().then(out => parseAntigravity(out, now())).catch(e => failed('antigravity', 'Antigravity', e));
  };
  const read = async () => {
    const tools = await Promise.all([
      readFile(join(home, '.claude/helios-usage.json'), 'utf8').then(s => parseClaude(JSON.parse(s), now())).catch(() => parseClaude(null, now())),
      codex().then(parseCodex).catch(e => failed('codex', 'Codex', e)),
      cursor().then(parseCursor).catch(e => failed('cursor', 'Cursor', e)),
      readAntigravity(),
    ]);
    cached = { at: now(), tools };
    return tools;
  };
  return {
    async get(fresh = false): Promise<{ at: string; tools: ToolUsage[] }> {
      if (!cached || fresh || now() - cached.at > 60_000) await (running ??= read().finally(() => { running = null; }));
      return { at: new Date(cached!.at).toISOString(), tools: cached!.tools };
    },
    close: async () => {
      closing.abort();
      const exited = Promise.all([...live].map(child => new Promise(ok => child.once('exit', ok))));
      await Promise.race([exited, new Promise(ok => setTimeout(ok, 3000).unref())]);
    },
  };
}
export type Usage = ReturnType<typeof createUsage>;
