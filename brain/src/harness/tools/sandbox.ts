import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath } from 'node:fs/promises';
import { dirname, resolve, basename } from 'node:path';
import { protectionPolicy } from '../protected.ts';
import type { ProtectionPolicy } from '../protected.ts';
const exec = promisify(execFile), quote = (path: string) => JSON.stringify(path);
export interface Runtime { node: string; paths: string[] }
let resolvedRuntime: Promise<Runtime> | undefined;
// ponytail: resolved once per process (it runs ~60 otool calls); a brew upgrade of Node's libraries needs a brain restart.
export function runtimePaths(): Promise<Runtime> {
 return resolvedRuntime ??= findRuntime().catch(error => { resolvedRuntime = undefined; throw error; });
}
async function findRuntime(): Promise<Runtime> {
 const node = await realpath(process.execPath);
 if (!node.includes('/node@24/') && !node.startsWith('/usr/')) throw new Error('Unsupported Node runtime: use Node 24');
 const found = new Set<string>(), aliases = new Set<string>(), queue = [node];
 while (queue.length) {
  const path = queue.shift()!;
  if (found.has(path)) continue;
  found.add(path);
  const { stdout } = await exec('/usr/bin/otool', ['-L', path]);
  const loads = (await exec('/usr/bin/otool', ['-l', path])).stdout;
  const rpaths = [...loads.matchAll(/cmd LC_RPATH\s+cmdsize \d+\s+path (.+) \(offset/g)]
   .map(match => match[1].replace('@loader_path', dirname(path)).replace('@executable_path', dirname(node)));
  for (const line of stdout.split('\n').slice(1)) {
   let dep = line.trim().split(' (')[0];
   if (dep.startsWith('@loader_path/')) dep = resolve(dirname(path), dep.slice(13));
   if (dep.startsWith('@rpath/')) {
    let located: string | undefined;
    for (const root of [...rpaths, resolve(dirname(node), '../lib')]) {
     try { located = await realpath(resolve(root, dep.slice(7))); break; } catch {}
    }
    if (!located) throw new Error('Unresolved runtime dependency ' + dep);
    dep = located;
   }
   if (dep.startsWith('@')) throw new Error('Unresolved runtime dependency ' + dep);
   if (dep.startsWith('/opt/homebrew/')) {
    // dyld opens version aliases as well as canonical dylib basenames. Grant
    // precisely those files, never all contents of their library directories.
    aliases.add(dep);
    aliases.add(resolve(await realpath(dirname(dep)), basename(dep)));
    dep = await realpath(dep);
    if (!found.has(dep)) queue.push(dep);
   } else if (dep && !dep.startsWith('/usr/lib/') && !dep.startsWith('/System/')) throw new Error('Unsupported runtime dependency ' + dep);
  }
 }
 return { node, paths: [...found, ...aliases] };
}
let developer: Promise<string | null> | undefined;
// The active Apple developer directory (xcode-select), resolved once. Its real git, python3 and make are
// put on PATH so commands never go through the /usr/bin shims, which need far wider access.
export function developerDir(): Promise<string | null> {
 return developer ??= realpath('/private/var/select/developer_dir').then(
  dir => /^\/Applications\/Xcode[^/]*\.app\/Contents\/Developer$|^\/Library\/Developer\/CommandLineTools$/.test(dir) ? dir : null, () => null);
}
// runtime is a trusted test seam for synthetic runtime-directory sentinels.
export async function profile(scopes: string[], scratch: string | null, protectedPaths: string[], suppliedRuntime?: Runtime, policy: ProtectionPolicy = protectionPolicy(), restrictedExecutable?: string, writable?: { roots: string[]; paths?: string[] }) {
 const runtime = restrictedExecutable ? { node: restrictedExecutable, paths: [] } : suppliedRuntime ?? await runtimePaths();
 const dev = await developerDir();
 const os = ['/System/Library', '/System/Volumes/Preboot/Cryptexes/OS', '/usr/bin', '/usr/lib', '/usr/share', '/bin', '/sbin', '/private/var/db/dyld', '/dev', ...(dev ? [dev] : [])];
 const ancestors = new Set<string>();
 const locations = scratch ? [...scopes, scratch] : scopes;
 for (const path of [...locations, ...runtime.paths, ...(dev ? [dev] : [])]) {
  for (let ancestor = dirname(path); ancestor !== '/'; ancestor = dirname(ancestor)) ancestors.add(ancestor);
 }
 const source = `(version 1) (deny default)
 (allow process-fork sysctl-read)
 ${restrictedExecutable ? `(allow process-exec (literal ${quote(restrictedExecutable)}))` : '(allow process-exec)'}
 (allow file-read* ${os.map(path => `(subpath ${quote(path)})`).join(' ')} (literal "/"))
 (allow signal (target same-sandbox))
 (allow file-read-metadata ${[...ancestors].map(path => `(literal ${quote(path)})`).join(' ')})
 (allow file-read* ${restrictedExecutable || writable ? '' : 'file-write* '}${locations.map(path => `(subpath ${quote(path)})`).join(' ')})
 ${writable ? `(allow file-write* ${writable.roots.map(path => `(subpath ${quote(path)})`).join(' ')} ${(writable.paths ?? []).map(path => `(literal ${quote(path)})`).join(' ')})` : ''}
 ${runtime.paths.length ? `(allow file-read* ${runtime.paths.map(path => `(literal ${quote(path)})`).join(' ')})` : ''}
 (allow file-write* (literal "/dev/null"))
 (allow file-read-metadata (subpath "/opt/homebrew/opt") (literal "/opt") (literal "/opt/homebrew") (literal "/opt/homebrew/Cellar"))
 ${protectedPaths.map(path => `(deny file-read* file-write* (subpath ${quote(path)}))`).join('\n')}
 ${policy.readPatterns.map(pattern => `(deny file-read* file-write* (regex ${quote(pattern)}))`).join('\n')}
 ${policy.writePatterns.map(pattern => `(deny file-write* (regex ${quote(pattern)}))`).join('\n')}`;
 return { source, node: runtime.node, bin: dev ? [`${dev}/usr/bin`] : [] };
}

// One sandboxed shell in its own process group: SIGTERM on abort or timeout, SIGKILL 150 ms later, output capped at `limit` characters.
// `settled` is false once it was stopped or never started. Callers build the profile and check scopes.
export function runSandboxed({ args, cwd, env, input, signal, timeoutMs, limit }: {
 args: string[]; cwd: string; env: Record<string, string>; input?: string; signal: AbortSignal; timeoutMs: number; limit: number;
}): Promise<{ ok: boolean; output: string; settled: boolean; exitCode?: number }> {
 return new Promise(done => {
  let output = '', truncated = false, finished = false, stopped = '';
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const child = spawn('/usr/bin/sandbox-exec', args, { cwd, detached: true, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], env });
  const stop = (reason: string) => {
   if (stopped) return;
   stopped = reason;
   try { process.kill(-child.pid!, 'SIGTERM'); } catch {}
   killTimer = setTimeout(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch {} }, 150);
  };
  const abort = () => stop('Aborted');
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const timer = setTimeout(() => stop('Timed out'), timeoutMs);
  const append = (buffer: Buffer) => {
   const chunk = buffer.toString();
   if (output.length + chunk.length > limit) truncated = true;
   output = (output + chunk).slice(0, limit);
  };
  child.stdout!.on('data', append); child.stderr!.on('data', append);
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
  const finish = (code: number | null, error?: string) => {
   if (finished) return;
   finished = true;
   clearTimeout(timer); signal.removeEventListener('abort', abort);
   if (!stopped && killTimer) clearTimeout(killTimer);
   const suffix = (truncated ? '\n[output truncated]' : '') + (stopped ? '\n' + stopped : '') + (error ? '\n' + error : '');
   done({ ok: code === 0 && !stopped, output: (output + suffix).slice(0, 30000), settled: !stopped && !error,
    ...(!stopped && !error && code !== null ? {exitCode:code} : {}) });
  };
  child.on('error', error => finish(null, 'Sandbox startup failed: ' + error.message));
  child.on('close', code => finish(code));
 });
}
