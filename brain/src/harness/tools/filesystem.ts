import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve as absolute } from 'node:path';
import { spawn } from 'node:child_process';
import { createPatch } from 'diff';
import { roots, protectedRoots, resolve, protection } from '../scope.ts';
import { profile } from './sandbox.ts';
import type { ToolContext, ToolResult } from './types.ts';

export type ProjectFileQuery = {kind:'directory'|'file'|'search'|'content';path:string;offset?:number;q?:string};
type ProjectFileView = { paths:string[]; capped:boolean }
 | { matches:{path:string;line:number;text:string}[]; capped:boolean }
 | { entries: {name:string;kind:'directory'|'file'}[]; more:boolean; capped:boolean }
 | { text?:string; binary:boolean; truncated:boolean };
type FilesystemResult = ToolResult & { view?:ProjectFileView };

// This process never opens model-selected files. Kernel confinement surrounds every
// pathname operation in the worker, including ancestor swaps after validation.
export async function filesystem(name: string, input: any, ctx: ToolContext): Promise<FilesystemResult> {
 if (process.platform !== 'darwin') throw new Error('Filesystem tools require macOS sandbox-exec; no unsandboxed fallback');
 const browsing = name === 'project_files';
 const target = await resolve(browsing ? './' + input.path : input.path ?? '.', ctx, name === 'write_file' || name === 'edit_file');
 const base = await realpath(ctx.cwd), scopes = await roots(ctx), protectedPaths = await protectedRoots(ctx);
 if (browsing && target !== absolute(base,input.path)) throw new Error('Project file links cannot be opened');
 const scratch = await realpath(await mkdtemp(join(tmpdir(), 'helios-file-worker-')));
 try {
  const policy = await protection(ctx);
  if (browsing) policy.readPatterns.push('/([.][gG][iI][tT]|[.][hH][eE][lL][iI][oO][sS])(/|$)');
  const config = await profile(scopes, scratch, protectedPaths, undefined, policy);
  const sandbox = browsing ? config.source + scopes.map(path=>'\n(deny file-write* (subpath ' + JSON.stringify(path) + '))').join('') : config.source;
  const script = join(scratch, 'worker.mjs');
  await writeFile(script, await readFile(new URL('./worker.mjs', import.meta.url)), { flag: 'wx', mode: 0o600 });
  await ctx.beforeIO?.();
  const result = await new Promise<any>((done, fail) => {
   const child = spawn('/usr/bin/sandbox-exec', ['-p', sandbox, config.node, script], {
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
   child.stdout.setEncoding('utf8').on('data', data => { output += data; if (output.length > 15_000_000) stop(); });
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

export async function projectFiles(query: ProjectFileQuery, ctx: ToolContext): Promise<ProjectFileView> {
 const {kind,path,offset,q} = query;
 if (typeof path !== 'string' || path.length > 2048 || path.includes('\0') || kind !== 'directory' && kind !== 'file' && kind !== 'search' && kind !== 'content'
     || path !== '.' && path.split('/').some(part=>!part||part==='.'||part==='..'||/^\.(git|helios)$/i.test(part))
     || kind === 'file' && (path === '.' || offset !== undefined)
     || (kind === 'search' || kind === 'content') && (path !== '.' || offset !== undefined || typeof q !== 'string' || q.length > 256 || q.includes('\0') || kind === 'content' && !q.length)
     || kind !== 'search' && kind !== 'content' && q !== undefined
     || offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0 || offset >= 10_000 || offset % 200 !== 0)) {
  throw Error('Invalid project file request');
 }
 ctx.signal.throwIfAborted();
 const result = await filesystem('project_files', query, { ...ctx, dirs:[] });
 if (!result.ok || !result.view) throw Error('Could not open this project path');
 return result.view;
}
