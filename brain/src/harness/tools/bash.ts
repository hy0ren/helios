import { spawn } from 'node:child_process';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { roots, protectedRoots, protection } from '../scope.ts';
import { validateCommand } from './command.ts';
import { profile } from './sandbox.ts';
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
  return await new Promise<ToolResult>(done => {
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
    done({ ok: ok && !stopped, output: (output + suffix).slice(0, 30000) });
   };
   child.on('error', error => finish(false, 'Sandbox startup failed: ' + error.message));
   child.on('close', code => finish(code === 0));
  });
 } finally { await rm(scratch, { recursive: true, force: true }); }
});
