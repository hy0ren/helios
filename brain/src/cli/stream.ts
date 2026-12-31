import { spawn } from 'node:child_process';

// What the CLI said about a finished call: the prompt's tokens (cached ones too) and the model's context window, when it gives one.
export interface Usage { input: number; window?: number; output?: number }
export const count = (n: unknown): number => typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
// thinking: the model's reasoning as it streams, shown live and never saved.
export type Delta = { kind: 'text'; text: string } | { kind: 'thinking'; text: string } | { kind: 'done'; sessionId?: string; usage?: Usage; truncated?: boolean }   // truncated: the reply hit its length limit
  | { kind: 'error'; message: string; cap?: { resetsAt?: string } };
export interface RunOptions { prompt: string; cwd: string; signal: AbortSignal; executable?: string }
export const CODEX_APP_BIN = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin';
export type Event = Record<string, any>;
export type Parser = (event: Event) => Delta[];

export function failure(message: string, resetsAt?: unknown): Delta {
  return { kind: 'error', message, ...(/usage.?limit|hit your limit|rate.?limit|quota|too many requests/i.test(message)
    ? { cap: typeof resetsAt === 'string' ? { resetsAt } : {} } : {}) };
}

function environment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TMP|TEMP|LANG|LC_[A-Z_]+|SYSTEMROOT)$/i.test(key)) env[key] = value;
  }
  // The Codex CLI ships inside ChatGPT.app; appended last so a codex already on PATH wins.
  if (process.platform === 'darwin') env.PATH = [env.PATH, CODEX_APP_BIN].filter(Boolean).join(':');
  return env;
}

export async function* stream(executable: string, args: string[], opts: RunOptions, parse: Parser): AsyncIterable<Delta> {
  if (opts.signal.aborted) { yield failure('CLI request aborted'); return; }
  const child = spawn(opts.executable ?? executable, args, {
    cwd: opts.cwd, env: environment(), stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  });
  // The prompt goes over stdin: no argv size limit for long sessions, and nothing visible in `ps`.
  child.stdin.on('error', () => {});
  child.stdin.end(opts.prompt);
  let spawnFailed = false, closed = false, killTimer: ReturnType<typeof setTimeout> | undefined;
  const exited = new Promise<number | null>(resolve => {
    child.on('error', () => { spawnFailed = true; });
    child.once('close', code => { closed = true; resolve(code); });
  });
  // Drain stderr, but never relay credentials, prompts or workspace paths from it.
  child.stderr.resume();
  function kill(signal: NodeJS.Signals) {
    if (closed) return;
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch { /* The process may have exited between checking and signaling. */ }
  }
  function stop() {
    kill('SIGTERM');
    killTimer ??= setTimeout(() => kill('SIGKILL'), 300);
  }
  opts.signal.addEventListener('abort', stop, { once: true });
  if (opts.signal.aborted) stop();
  let terminal: Delta | undefined, buffer = '';
  function line(text: string): Delta[] {
    if (!text.trim()) return [];
    let event: unknown;
    try { event = JSON.parse(text); } catch { throw new Error('Invalid CLI JSON output'); }
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('Invalid CLI event');
    const deltas = parse(event as Event), output: Delta[] = [];
    if (terminal) {
      if (terminal.kind === 'error' && deltas.every(delta => delta.kind === 'error')) {
        terminal = deltas.find(delta => delta.kind === 'error' && delta.cap) ?? terminal;
        return [];
      }
      if (!deltas.length) return [];
      throw new Error('Unexpected CLI output after terminal event');
    }
    for (const delta of deltas) {
      if (delta.kind === 'text' || delta.kind === 'thinking') output.push(delta);
      else terminal = delta;
    }
    return output;
  }
  try {
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout) {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        if (newline > 1024 * 1024) throw new Error('CLI event exceeds size limit');
        const text = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        for (const delta of line(text)) yield delta;
      }
      if (buffer.length > 1024 * 1024) throw new Error('CLI event exceeds size limit');
      if (opts.signal.aborted) break;
    }
    if (!opts.signal.aborted && buffer) for (const delta of line(buffer)) yield delta;
    const code = await exited;
    if (opts.signal.aborted) yield failure('CLI request aborted');
    else if (spawnFailed) yield failure(`Unable to start ${executable} CLI`);
    else if (terminal?.kind === 'error') yield terminal;
    else if (code !== 0) yield failure(`${executable} CLI exited unsuccessfully (${code ?? 'signal'})`);
    else if (!terminal) yield failure(`${executable} CLI ended without a result`);
    else yield terminal;
  } catch (error) {
    stop();
    yield failure(opts.signal.aborted ? 'CLI request aborted' : (error as Error).message);
  } finally {
    opts.signal.removeEventListener('abort', stop);
    if (!closed) stop();
    await exited;
    clearTimeout(killTimer);
  }
}
