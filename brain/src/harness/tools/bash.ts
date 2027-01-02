import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { roots, protectedRoots, protection } from '../scope.ts';
import { captureShellCommit, observeWorkspace } from '../git-review.ts';
import { validateCommand } from './command.ts';
import { profile, runSandboxed } from './sandbox.ts';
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
  const config = await profile(scopes, scratch, protectedPaths, undefined, await protection(ctx), undefined,
   ctx.readOnlyCheckout ? {roots:[scratch]} : undefined);
  const uploads = (ctx.harness as HarnessContext | undefined)?.prepareProjectUploads;
  const uploadDir = join(scratch, 'project-uploads');
  await uploads?.(uploadDir);
  const {writes,commit,observe} = await validateCommand(input.command, ctx, !ctx.readOnlyCheckout);
  const changesAfter = writes.size ? await shellChanges(writes, scopes, {...ctx,protectedPaths}) : undefined;
  const commitAfter = commit ? await captureShellCommit({...ctx,cwd:commit.repository,dirs:[],protectedPaths},ctx.signal,commit.operation).catch(()=>undefined) : undefined;
  const observations = observe ? await Promise.all(scopes.slice(0,4).map(async cwd=>({
   cwd,compare:await observeWorkspace({...ctx,cwd,dirs:[],protectedPaths}).catch(()=>undefined),
  }))) : [];
  ctx.signal.throwIfAborted();
  const {settled,...result}: ToolResult & {settled:boolean} = await runSandboxed({
   args: ['-p', config.source, '/bin/bash', '--noprofile', '--norc', '-c', input.command], cwd: ctx.cwd,
   env: { PATH: [dirname(config.node), ...config.bin, '/usr/bin:/bin:/usr/sbin:/sbin'].join(':'), GIT_CONFIG_NOSYSTEM: '1', HOME: scratch, TMPDIR: scratch, LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null', ...(uploads ? {HELIOS_UPLOADS:uploadDir} : {}) },
   signal: ctx.signal, timeoutMs: (input.timeout_s ?? 60) * 1000, limit: 29970,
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
