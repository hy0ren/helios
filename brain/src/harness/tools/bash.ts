import { spawn } from 'node:child_process';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { roots, protectedRoots, protection } from '../scope.ts';
import { captureShellCommit, observeWorkspace } from '../git-review.ts';
import { validateCommand } from './command.ts';
import { profile } from './sandbox.ts';
import { shellChanges } from './shell-changes.ts';
import { tool } from './types.ts';
import type { ToolResult } from './types.ts';
import type { HarnessContext } from '../session-model.ts';
export const bashTool = tool('bash', 'exec', {
 properties: { command: { type: 'string' }, timeout_s: { type: 'number', minimum: 1, maximum: 600 } }, required: ['command'],
}, async (input, ctx) => { await validateCommand(input.command, ctx); }, async (input, ctx) => {
 if (process.platform !== 'darwin') throw new Error('Owned bash requires macOS sandbox-exec; no unsandboxed fallback');
 const scratch = await realpath(await mkdtemp(join(tmpdir(), 'helios-owned-shell-')));
 try {
  const scopes = await roots(ctx);
  const protectedPaths = await protectedRoots(ctx);
  const config = await profile(scopes, scratch, protectedPaths, undefined, await protection(ctx));
  const uploads = (ctx.harness as HarnessContext | undefined)?.prepareProjectUploads;
  const uploadDir = join(scratch, 'project-uploads');
  await uploads?.(uploadDir);
  const {writes,commit,observe} = await validateCommand(input.command, ctx, true);
  const changesAfter = writes.size ? await shellChanges(writes, scopes, {...ctx,protectedPaths}) : undefined;
  const commitAfter = commit ? await captureShellCommit({...ctx,cwd:commit.repository,dirs:[],protectedPaths},ctx.signal,commit.operation).catch(()=>undefined) : undefined;
  const observations = observe ? await Promise.all(scopes.slice(0,4).map(async cwd=>({
   cwd,compare:await observeWorkspace({...ctx,cwd,dirs:[],protectedPaths}).catch(()=>undefined),
  }))) : [];
  ctx.signal.throwIfAborted();
  const {result,settled} = await new Promise<{result:ToolResult;settled:boolean}>(done => {
   let output = '', truncated = false, finished = false, stopped = '';
   let killTimer: ReturnType<typeof setTimeout> | undefined;
   const child = spawn('/usr/bin/sandbox-exec', ['-p', config.source, '/bin/bash', '--noprofile', '--norc', '-c', input.command], {
    cwd: ctx.cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: [dirname(config.node), ...config.bin, '/usr/bin:/bin:/usr/sbin:/sbin'].join(':'), GIT_CONFIG_NOSYSTEM: '1', HOME: scratch, TMPDIR: scratch, LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null', ...(uploads ? {HELIOS_UPLOADS:uploadDir} : {}) },
   });
   const stop = (reason: string) => {
    if (stopped) return;
    stopped = reason;
    try { process.kill(-child.pid!, 'SIGTERM'); } catch {}
    killTimer = setTimeout(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch {} }, 150);
   };
   const abort = () => stop('Aborted');
   ctx.signal.addEventListener('abort', abort, { once: true });
   if (ctx.signal.aborted) abort();
   const timer = setTimeout(() => stop('Timed out'), (input.timeout_s ?? 60) * 1000);
   const append = (buffer: Buffer) => {
    const chunk = buffer.toString();
    if (output.length + chunk.length > 29970) truncated = true;
    output = (output + chunk).slice(0, 29970);
   };
   child.stdout.on('data', append); child.stderr.on('data', append);
   const finish = (ok: boolean, error?: string) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer); ctx.signal.removeEventListener('abort', abort);
    if (!stopped && killTimer) clearTimeout(killTimer);
    const suffix = (truncated ? '\n[output truncated]' : '') + (stopped ? '\n' + stopped : '') + (error ? '\n' + error : '');
    done({result:{ok:ok && !stopped,output:(output + suffix).slice(0,30000)},settled:!stopped && !error});
   };
   child.on('error', error => finish(false, 'Sandbox startup failed: ' + error.message));
   child.on('close', code => finish(code === 0));
  });
  if (!settled || ctx.signal.aborted) return result;
  let changes = commitAfter && result.ok ? await commitAfter().catch(()=>undefined) : await changesAfter?.();
  if (changes && commit && commit.repository!==ctx.cwd) changes = changes.map(change=>({...change,path:join(commit.repository,change.path)}));
  if (observations.some(entry=>entry.compare)) {
   const reviewed = await Promise.all(observations.map(async ({cwd,compare})=>{
    const files = await compare?.().catch(()=>[]) ?? [];
    return files.map(file=>cwd===ctx.cwd ? file : {...file,path:join(cwd,file.path)});
   }));
   changes ??= [];
   const recorded = new Set(changes.map(change=>change.path));
   let remaining = 64*1024-changes.reduce((bytes,change)=>bytes+Buffer.byteLength(change.diff ?? ''),0);
   for (const change of reviewed.flat()) {
    const size = Buffer.byteLength(change.diff ?? '');
    if (changes.length>=8 || change.path.length>2048 || size>remaining || recorded.has(change.path)) continue;
    remaining-=size;
    recorded.add(change.path);
    changes.push(change);
   }
  }
  return changes?.length ? {...result,changes} : result;
 } finally { await rm(scratch, { recursive: true, force: true }); }
});
