import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve as absolute } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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

const packagedSearch = fileURLToPath(new URL('../../../../tools/file-search/bin/helios-file-search', import.meta.url));
const owned = async (path: string) => {
 const info = await lstat(path).catch(() => null);
 return info?.isFile() && !(info.mode & 0o022) && info.mode & 0o100 && (!process.getuid || info.uid === process.getuid()) ? path : undefined;
};

function sandboxed(args: string[], stdin: string, cwd: string, env: Record<string, string>, ctx: ToolContext) {
 return new Promise<{ code: number | null; output: string; error: string; stopped: boolean }>((done, fail) => {
  const child = spawn('/usr/bin/sandbox-exec', args, { cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env });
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
  child.stdin.end(stdin);
  child.on('error', fail);
  child.on('close', code => {
   clearTimeout(timer); ctx.signal.removeEventListener('abort', stop);
   done({ code, output, error, stopped });
  });
 });
}

// Project search returns every match in walk order; ranking, snippets and the first 20 are decided here, in JavaScript, for both searchers.
function finish(input: any, view: any): ProjectFileView {
 const order = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) || (a > b ? 1 : a < b ? -1 : 0);
 if (Array.isArray(view.paths)) {
  const q = input.q.toLowerCase().replace(/^\.\//, ''), named = (path: string) => path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const rank = (path: string) => named(path) === q ? 0 : named(path).startsWith(q) ? 1 : named(path).includes(q) ? 2 : 3;
  const paths = view.paths.map((path: string) => ({ path, rank: rank(path) })).sort((a: any, b: any) => a.rank - b.rank || order(a.path, b.path));
  return { paths: paths.slice(0, 20).map((item: any) => item.path), capped: view.capped || paths.length > 20 };
 }
 if (Array.isArray(view.matches)) {
  const q = input.q.toLowerCase();
  const matches = view.matches.flatMap(({ path, line, text }: { path: string; line: number; text: string }) => {
   const match = text.toLowerCase().indexOf(q);
   if (match < 0) return [];
   const start = Math.max(0, match - 120), end = start + 498;
   return [{ path, line, text: (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '') }];
  }).sort((a: any, b: any) => order(a.path, b.path) || a.line - b.line);
  return { matches: matches.slice(0, 20), capped: view.capped };
 }
 return view;
}

// This process never opens model-selected files. Kernel confinement surrounds every
// pathname operation in the worker, including ancestor swaps after validation.
// grep and project search run first in the Rust searcher (tools/file-search) under a read-only profile that may exec only it;
// it hands anything it can't answer the same way back (exit 3), and so does a missing or untrusted binary.
export async function filesystem(name: string, input: any, ctx: ToolContext, searcher: string | null = packagedSearch): Promise<FilesystemResult> {
 if (process.platform !== 'darwin') throw new Error('Filesystem tools require macOS sandbox-exec; no unsandboxed fallback');
 const browsing = name === 'project_files';
 const target = await resolve(browsing ? './' + input.path : input.path ?? '.', ctx, name === 'write_file' || name === 'edit_file');
 const base = await realpath(ctx.cwd), scopes = await roots(ctx), protectedPaths = await protectedRoots(ctx);
 if (browsing && target !== absolute(base,input.path)) throw new Error('Project file links cannot be opened');
 const scratch = await realpath(await mkdtemp(join(tmpdir(), 'helios-file-worker-')));
 try {
  const policy = await protection(ctx);
  if (browsing) policy.readPatterns.push('/([.][gG][iI][tT]|[.][hH][eE][lL][iI][oO][sS])(/|$)');
  await ctx.beforeIO?.();
  let result: any;
  const kind = name === 'grep' || name === 'glob' ? name : browsing && (input.kind === 'search' || input.kind === 'content') ? input.kind : '';
  const q = !browsing ? input.pattern : kind === 'search' ? input.q.toLowerCase().replace(/^\.\//, '') : kind ? input.q.toLowerCase() : undefined;
  const filter = kind === 'grep' && input.glob ? [['g', input.glob]] : [];
  const helper = kind && searcher && typeof q === 'string' && filter.every(([, g]) => typeof g === 'string') ? await owned(searcher) : undefined;
  const fields = [['kind', kind], ['target', target], ['base', base], ['q', q], ...filter, ...protectedPaths.map(path => ['p', path]), ...policy.readPatterns.map(pattern => ['r', pattern])].flat();
  if (helper && !fields.some(field => field.includes('\0'))) {
   const { source } = await profile(scopes, null, protectedPaths, undefined, policy, helper);
   const run = await sandboxed(['-p', source, helper], fields.join('\0'), base, { PATH: '/usr/bin:/bin' }, ctx);
   if (run.stopped) throw new Error('Aborted or filesystem budget exceeded');
   if (run.code === 0) try { const parsed = JSON.parse(run.output); result = !browsing ? parsed : { ok: true, output: '', view: parsed }; } catch {}
  }
  if (!result) {
   const config = await profile(scopes, scratch, protectedPaths, undefined, policy);
   const sandbox = browsing ? config.source + scopes.map(path=>'\n(deny file-write* (subpath ' + JSON.stringify(path) + '))').join('') : config.source;
   const script = join(scratch, 'worker.mjs');
   await writeFile(script, await readFile(new URL('./worker.mjs', import.meta.url)), { flag: 'wx', mode: 0o600 });
   const run = await sandboxed(['-p', sandbox, config.node, script], JSON.stringify({ name, input, target, base, protectedPaths, policy }), base,
    { HOME: scratch, TMPDIR: scratch, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null' }, ctx);
   if (run.stopped || run.code !== 0) throw new Error(run.stopped ? 'Aborted or filesystem budget exceeded' : 'Filesystem sandbox failed: ' + run.error);
   try { result = JSON.parse(run.output); } catch { throw new Error('Invalid filesystem worker response'); }
  }
  if (browsing && result.view) result.view = finish(input, result.view);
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
