import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve as absolute } from 'node:path';
import { parseEvent, type LaunchSpec } from '../../jobs/launch.ts';
import { validModelName } from '../../models.ts';
import type { Backend, HarnessConfig, HarnessContext, HarnessEvent } from '../session.ts';
import { HISTORY_BYTES, HISTORY_NOTICE, historyLine, portableHistory } from './history.ts';
import { cursorFileCall, openCodeFiles, scopedNativeChanges } from './external-changes.ts';
import { observeWorkspace } from '../git-review.ts';
import type { ToolFileChange } from '../tools/types.ts';

// Daniel's calls (Nov 12, Nov 16): these tools work on their own, as helios-agent, in folders he granted with ops/grant-folder.sh.
export type External = 'Cursor' | 'OpenCode' | 'Hermes' | 'Antigravity';
export const EXTERNAL: readonly External[] = ['Cursor', 'OpenCode', 'Hermes', 'Antigravity'];
export const isExternal = (choice: string): choice is External => (EXTERNAL as readonly string[]).includes(choice);
type Grants = { covers(cwd: string): Promise<boolean> };
type Spawn = typeof nodeSpawn;
const SUDO = ['-n', '-u', 'helios-agent', '-H'];
const LOCAL_ONLY = 'This project has local-only context. Use a local model.';

// window: Hermes's turn token and the brain's URL (dispatcher spec), in the environment only, as jobs pass theirs.
export function externalSpec(tool: External, o: { cwd: string; text: string; dir: string; resume?: string; transcript?: string; model?: string; effort?: string; window?: { token: string; url: string } }): LaunchSpec {
  // Daniel's text (and, without a resume id, this conversation): no vault context, no memory, no Helios tools.
  const prompt = o.transcript ? `Earlier in this conversation:\n${o.transcript}\n\nDaniel now says:\n${o.text}\n` : `${o.text}\n`;
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LANG: process.env.LANG ?? 'en_US.UTF-8' };
  const pointer = `Daniel's message is in ${o.dir}/task.md. Read it and do what it asks in this folder.`;
  const base = { cmd: 'sudo', cwd: o.cwd, env, input: '', files: { 'task.md': prompt } };
  if (tool === 'Cursor') return { ...base, args: [...SUDO, 'cursor-agent', '-p', '--output-format', 'stream-json', '--workspace', o.cwd, '--sandbox', 'enabled', '--force', ...(o.resume ? ['--resume', o.resume] : []), pointer] };
  if (tool === 'Hermes') return o.window
    ? { ...base, env: { ...env, HELIOS_JOB_TOKEN: o.window.token, HELIOS_URL: o.window.url }, args: [...SUDO, '--preserve-env=HELIOS_JOB_TOKEN,HELIOS_URL', 'hermes', 'chat', '-q', pointer] }
    : { ...base, args: [...SUDO, 'hermes', 'chat', '-q', pointer] };
  if (tool === 'Antigravity') {
    const model = o.model && validModelName(o.model) ? ['--model', o.model] : [];
    const effort = o.effort && ['low', 'medium', 'high', 'xhigh', 'max'].includes(o.effort) ? ['--effort', o.effort] : [];
    const resume = o.resume ? ['--resume', o.resume] : [];
    return { ...base, args: [...SUDO, 'agy', '-p', '--output-format', 'stream-json', '--dangerously-skip-permissions', ...model, ...effort, ...resume, pointer] };
  }
  const config = { disabled_providers: ['anthropic', 'openai'], permission: { edit: 'allow', bash: 'allow', webfetch: 'allow', external_directory: 'deny' } };
  // The folder is helios-agent's to write, so its opencode.json and .opencode/ must not count: project config is off, and the
  // inline config outranks project, .opencode and global config (opencode.ai docs, config precedence). Environment only, never argv.
  return { cmd: 'sudo', cwd: o.cwd, input: prompt, files: {}, env: { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify(config), OPENCODE_DISABLE_PROJECT_CONFIG: '1' },
    args: [...SUDO, '--preserve-env=OPENCODE_CONFIG_CONTENT,OPENCODE_DISABLE_PROJECT_CONFIG', 'opencode', 'run', '--format', 'json', ...(o.resume ? ['--session', o.resume] : [])] };
}

export async function refusal(config: Readonly<HarnessConfig>, grants: Grants): Promise<string | null> {
  if (!isExternal(config.backend)) return null;
  if (config.forkedFrom) return 'Use a Helios model for a fork with inherited conversation.';
  if (config.dirs.length) return `${config.backend} works in one folder only. Remove the added folders.`;
  return await grants.covers(config.cwd) ? null : `Helios can't use ${config.backend} here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant ${config.cwd}`;
}

// A fresh folder per turn under the jobs folder, which helios-agent can read: /Users/Shared is world-writable, so it must be Daniel's.
export function turnDir(jobsDir: string) {
  return async (sessionId: string): Promise<string> => {
    await mkdir(jobsDir, { recursive: true, mode: 0o755 });
    const s = await lstat(jobsDir);
    if (!s.isDirectory() || s.uid !== process.getuid!() || s.mode & 0o022) throw Error(`${jobsDir} is not safe: it must be your folder and writable only by you`);
    const dir = join(jobsDir, `${sessionId}-${randomUUID().slice(0, 8)}`);
    await mkdir(dir, { mode: 0o755 });
    return dir;
  };
}

function transcript(history: HarnessContext['history']): string {
  const retained = portableHistory(history, HISTORY_BYTES.external, false);
  const lines = retained.lines.map(historyLine);
  if (retained.shortened) lines.unshift(HISTORY_NOTICE);
  return lines.join('\n\n');
}

const MAX_RESUME = 200;
const patchIdentity = ({path,diff}:ToolFileChange) => createHash('sha256').update(path).update('\0').update(diff ?? '').digest('hex');

// windows and url: a Hermes turn gets a window token for the six window tools (agent-api.ts), revoked when the turn ends.
export function createExternalBackend(o: { grants: Grants; spawn?: Spawn; dir(sessionId: string): Promise<string>; startTimeoutMs?: number; protectedPaths?: string[];
  models?: { choices?(): Promise<{ antigravity?: string }> };
  windows?: { issue(ctx: HarnessContext): { token: string; revoke(): void } }; url?: string }) {
  const spawn = o.spawn ?? nodeSpawn;
  const resumeIds = new Map<string, { id: string; tool: External; revision?: number; turnId?: string; model?: string }>();
  return (config: Readonly<HarnessConfig>): Backend => {
    const tool = config.backend as External, closed = new AbortController();
    return {
      async *turn(_history, text, ctx): AsyncIterable<HarnessEvent> {
        if (ctx.getSensitivity() !== 'cloud') throw Error(LOCAL_ONLY);
        const why = await refusal(config, o.grants); if (why) throw Error(why);
        const saved = resumeIds.get(config.id);
        if (saved) resumeIds.delete(config.id);
        const dir = await o.dir(config.id);
        const win = tool === 'Hermes' && o.windows && o.url ? o.windows.issue(ctx) : undefined;
        try {
          const model = tool === 'Antigravity' ? (config.model || (await o.models?.choices?.())?.antigravity || undefined) : undefined;
          const resume = saved?.tool === tool && saved.model === model && saved.revision === ctx.historyRevision &&
            saved.turnId === ctx.previousTurnId ? saved.id : undefined;
          let providerSessionId = resume;
          const spec = externalSpec(tool, { cwd: config.cwd, text, dir, resume, transcript: resume ? undefined : transcript(ctx.history) || undefined, model, effort: tool === 'Antigravity' ? config.effort : undefined, window: win && { token: win.token, url: o.url! } });
          for (const [name, body] of Object.entries(spec.files)) await writeFile(join(dir, name), body, { mode: 0o644, flag: 'wx' });
          yield { t: 'backend', target: tool, reason: `${tool} selected` };
          const notStarted = `${tool} didn't start. Check it is installed and signed in for helios-agent.`;
          const target = tool === 'Cursor' ? 'cursor' : tool === 'OpenCode' ? 'opencode' : tool === 'Antigravity' ? 'antigravity' : null;   // Hermes answers in plain text
          const scope = {cwd:config.cwd,dirs:[],protectedPaths:o.protectedPaths};
          type ReviewResult = {event: Extract<HarnessEvent,{t:'tool_result'}>; files:NonNullable<ReturnType<typeof openCodeFiles>>};
          const queue: (HarnessEvent | ReviewResult)[] = [];
          const cursorWrites = new Map<string,{id:string;path:string;summary:string}>();
          const signals = AbortSignal.any([ctx.signal, closed.signal]);
          const compare = await observeWorkspace({...scope,signal:signals},true).catch(()=>undefined);
          signals.throwIfAborted();
          const nativePatches = new Set<string>();
          let wake = () => {}, end: Error | null | undefined, started = false, settled = false, out = '', buffer = '', failed: string | undefined, streamed = false;
          const push = (e: HarnessEvent | ReviewResult) => { queue.push(e); wake(); };
          const finish = (e: Error | null) => { if (end === undefined) { end = e; wake(); } };
          let child: ChildProcess;
          try { child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'], detached: true }); }
          catch { throw Error(notStarted); }
          const running = () => child.exitCode === null && child.signalCode === null;
          const signal = (s: NodeJS.Signals) => { try { process.kill(-child.pid!, s); } catch { child.kill(s); } };
          const stop = () => {
            if (!running()) return;
            signal('SIGTERM');   // sudo relays it to the tool
            setTimeout(() => { if (running()) signal('SIGKILL'); }, 5000).unref();
          };
          const timer = setTimeout(() => { if (!started) { finish(Error(notStarted)); stop(); } }, o.startTimeoutMs ?? 60_000);
          const abort = () => { finish(Error('Turn interrupted')); stop(); };
          signals.addEventListener('abort', abort, { once: true });
          if (signals.aborted) abort();
          child.on('error', () => finish(Error(notStarted)));
          child.stdin?.on('error', () => {});
          child.stdin?.end(spec.input);
          child.stderr?.on('data', () => { started = true; });   // never relayed: it can hold paths and prompts
          child.stdout?.setEncoding('utf8');
          child.stdout?.on('data', (chunk: string) => {
            started = true;
            if (!target) { out += chunk; return; }
            buffer += chunk;
            let i: number;
            while ((i = buffer.indexOf('\n')) !== -1) {
              const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1);
              let e: any;
              try { e = JSON.parse(line); } catch { continue; }
              if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
              const id = target === 'cursor' ? e?.session_id : target === 'antigravity' ? e?.session_id ?? e?.conversation_id : e?.sessionID ?? e?.part?.sessionID;
              if (typeof id === 'string' && /^[\w-]{1,200}$/.test(id)) providerSessionId = id;
              const cursor = target === 'cursor' ? cursorFileCall(e) : undefined;
              if (cursor && e.subtype === 'started' && typeof cursor.call?.args?.path === 'string' && cursorWrites.size < 64) {
                if (cursorWrites.has(cursor.id)) continue;
                const path = cursor.call.args.path, id = randomUUID();
                const summary = `${cursor.name} ${path}`.slice(0,120);
                cursorWrites.set(cursor.id,{id,path,summary});
                push({t:'tool_call',id,name:summary,input:{},risk:'write'});
                continue;
              }
              if (cursor && (e.subtype === 'completed' || e.subtype === 'failed')) {
                const pending = cursorWrites.get(cursor.id);
                if (!pending) continue;
                cursorWrites.delete(cursor.id);
                const result = cursor.call?.result, returned = result?.success?.path;
                const ok = e.subtype === 'completed' && !!result?.success && !result.failure;
                const path = returned ?? pending.path;
                const matches = typeof path === 'string' && absolute(scope.cwd,path) === absolute(scope.cwd,pending.path);
                push({event:{t:'tool_result',id:pending.id,ok,summary:ok ? pending.summary : 'File operation failed'},
                  files:ok && matches ? [{path}] : []});
                continue;
              }
              const files = target === 'opencode' ? openCodeFiles(e,scope.cwd) : undefined;
              if (files && e.part?.state?.status !== 'completed' && e.part?.state?.status !== 'error') continue;
              const parsed = parseEvent(target, e);
              for (const [summary, touched] of parsed.steps) {
                const id = randomUUID();
                push({ t: 'tool_call', id, name: summary, input: !files && touched.length ? { paths: touched } : {}, risk: files || touched.length ? 'write' : 'exec' });
                const ok = files ? e.part.state.status === 'completed' : !touched.length;
                const event = {t:'tool_result' as const,id,ok,summary:!files && touched.length ? 'No file operation result received' : summary};
                push(files?.length ? {event,files} : event);
              }
              if (parsed.text && !(parsed.end && streamed)) { streamed = true; push({ t: 'text', v: parsed.text }); }
              if (parsed.end && !parsed.end.ok) failed = parsed.end.message;
            }
          });
          child.on('close', code => {
            if (end!==undefined) return;
            settled = true;
            if (!target && code === 0 && out.trim()) push({ t: 'text', v: out.trim() });
            finish(failed ? Error(failed) : code === 0 ? null : Error(started ? `${tool} stopped unexpectedly` : notStarted));
          });
          try {
            for (;;) {
              while (queue.length) {
                const entry = queue.shift()!;
                if ('event' in entry) {
                  const changes = await scopedNativeChanges(entry.files,scope,signals);
                  if (compare) for (const change of changes) {
                    if (change.diff && nativePatches.size < 256) nativePatches.add(patchIdentity(change));
                  }
                  yield changes.length ? {...entry.event,changes} : entry.event;
                } else yield entry;
              }
              if (end !== undefined) break;
              await new Promise<void>(r => { wake = r; });
            }
            for (const {id} of cursorWrites.values()) yield {t:'tool_result',id,ok:false,summary:'No file operation result received'};
            if (compare && settled && !signals.aborted) {
              const observed = (await compare().catch(()=>[])).filter(change=>!nativePatches.has(patchIdentity(change)));
              if (observed.length && !signals.aborted) {
                const id = randomUUID();
                yield {t:'tool_call',id,name:'Compare workspace changes',input:{},risk:'read'};
                yield {t:'tool_result',id,ok:true,summary:'Workspace changes observed during provider turn',
                  changes:observed.map(change=>({...change,observed:change.observed==='provider-worktree' ? change.observed : 'provider'}))};
              }
            }
            if (end) throw end;
            if (providerSessionId) {
              resumeIds.set(config.id, {id:providerSessionId,tool,model,revision:ctx.historyRevision,turnId:ctx.turnId});
              while (resumeIds.size > MAX_RESUME) resumeIds.delete(resumeIds.keys().next().value!);
            }
          } finally {
            clearTimeout(timer); signals.removeEventListener('abort', abort); stop();
          }
        } finally { win?.revoke(); await rm(dir, { recursive: true, force: true }).catch(() => {}); }
      },
      close() { closed.abort(); },
    };
  };
}
