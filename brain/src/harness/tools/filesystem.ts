import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createPatch } from 'diff';
import { roots, protectedRoots, resolve, protection } from '../scope.ts';
import { profile } from './sandbox.ts';
import type { ToolContext, ToolResult } from './types.ts';

// This process never opens model-selected files. Kernel confinement surrounds every
// pathname operation in the worker, including ancestor swaps after validation.
export async function filesystem(name: string, input: any, ctx: ToolContext): Promise<ToolResult> {
 if (process.platform !== 'darwin') throw new Error('Filesystem tools require macOS sandbox-exec; no unsandboxed fallback');
 const target = await resolve(input.path ?? '.', ctx, name === 'write_file' || name === 'edit_file');
 const base = await realpath(ctx.cwd), scopes = await roots(ctx), protectedPaths = await protectedRoots(ctx);
 const scratch = await realpath(await mkdtemp(join(tmpdir(), 'helios-file-worker-')));
 try {
  const policy = await protection(ctx);
  const config = await profile(scopes, scratch, protectedPaths, undefined, policy);
  const script = join(scratch, 'worker.mjs');
  await writeFile(script, await readFile(new URL('./worker.mjs', import.meta.url)), { flag: 'wx', mode: 0o600 });
  await ctx.beforeIO?.();
  const result = await new Promise<any>((done, fail) => {
   const child = spawn('/usr/bin/sandbox-exec', ['-p', config.source, config.node, script], {
    cwd: base, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { HOME: scratch, TMPDIR: scratch, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null' },
   });
   let output = '', error = '', stopped = false;
   const stop = () => {
    stopped = true;
    try { process.kill(-child.pid!, 'SIGKILL'); } catch {}
   };
   const timer = setTimeout(stop, 30000);
   ctx.signal.addEventListener('abort', stop, { once: true });
   if (ctx.signal.aborted) stop();
   child.stdout.on('data', data => { output += data.toString(); if (output.length > 15_000_000) stop(); });
   child.stderr.on('data', data => { error = (error + data).slice(0, 2000); });
   child.stdin.on('error', () => {});
   child.stdin.end(JSON.stringify({ name, input, target, base, protectedPaths, policy }));
   child.on('error', fail);
   child.on('close', code => {
    clearTimeout(timer); ctx.signal.removeEventListener('abort', stop);
    if (stopped || code !== 0) return fail(new Error(stopped ? 'Aborted or filesystem budget exceeded' : 'Filesystem sandbox failed: ' + error));
    try { done(JSON.parse(output)); } catch { fail(new Error('Invalid filesystem worker response')); }
   });
  });
  if (name === 'edit_file' && result.ok) {
   result.diff = createPatch(input.path, result.before, result.after);
   delete result.before; delete result.after;
  }
  return result;
 } finally { await rm(scratch, { recursive: true, force: true }); }
}
