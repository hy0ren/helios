import type { Sessions } from './session.ts';
import type { WireEvent } from './tui/model.ts';

export interface PrintOptions { task: string; cwd: string; mode: string; backend: string; team?: string; output: 'text' | 'json' | 'stream-json' }
export interface PrintIO { out(s: string): void; err(s: string): void }

// One-shot, no prompts: anything that would ask is refused by the brain and reported.
// Exit codes: 0 success, 1 error or interruption, 3 a needed permission was denied.
export async function runPrint(api: Sessions, o: PrintOptions, io: PrintIO, signal?: AbortSignal): Promise<number> {
  const { id } = await api.create({ cwd: o.cwd, backend: o.backend, mode: o.mode, ...(o.team ? { team: o.team } : {}), noninteractive: true });
  const { turnId } = await api.send(id, o.task);
  let result = '', backend = '', done: WireEvent | undefined; const tools: { id: string; name: string; input: unknown; ok?: boolean }[] = [], errors: string[] = [];
  try {
    for await (const e of api.events(id, 0, signal)) {
      if (e.turnId !== turnId || e.live) continue;
      if (o.output === 'stream-json') io.out(JSON.stringify(e) + '\n');
      if (e.t === 'text' && e.sub === undefined) { result += e.v; if (o.output === 'text') io.out(e.v); }
      else if (e.t === 'backend') backend = e.target;
      else if (e.t === 'tool_call') tools.push({ id: e.id, name: e.name, input: e.input });
      else if (e.t === 'tool_result') { const t = tools.findLast(x => x.id === e.id && x.ok === undefined); if (t) t.ok = e.ok; }
      else if (e.t === 'error') { errors.push(e.message); io.err(e.message + '\n'); }
      else if (e.t === 'done') { done = e; break; }
    }
  } catch (e) {
    if (!(signal?.aborted || (e instanceof Error && e.name === 'AbortError'))) throw e;
  } finally {
    if (!done) await api.interrupt?.(id).catch(() => {});
  }
  const denied: string[] = done?.deniedTools ?? [];
  if (o.output === 'text' && result && !result.endsWith('\n')) io.out('\n');
  if (denied.length) io.err(`Permission needed for: ${denied.join(', ')}. Run interactively or choose --mode acceptEdits.\n`);
  if (o.output === 'json') io.out(JSON.stringify({ result, tools: tools.map(({ id: _id, ...tool }) => tool), backend, sessionId: id, outcome: done?.outcome ?? 'interrupted', ...(denied.length ? { deniedTools: denied } : {}), ...(errors.length ? { errors } : {}) }) + '\n');
  return done?.outcome === 'success' ? 0 : done?.outcome === 'permission_denied' ? 3 : 1;
}

export async function readStdin(stdin: NodeJS.ReadableStream & { isTTY?: boolean }): Promise<string> {
  if (stdin.isTTY) return '';
  let text = ''; for await (const chunk of stdin) { text += chunk; if (text.length > 1_000_000) throw new Error('Piped input is too large'); }
  return text;
}
