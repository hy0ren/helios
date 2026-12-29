import { realpath, lstat, stat } from 'node:fs/promises';
import { resolve as absolute, relative, isAbsolute, dirname, basename, sep, parse } from 'node:path';
import { homedir } from 'node:os';
import { protectionPolicy, deniedByPolicy, permissionComponent, type ProtectionPolicy } from './protected.ts';
export interface ScopeContext { cwd: string; dirs: string[]; protectedPaths?: string[]; homeForTests?: string }
export const inside = (root: string, path: string) => {
 const r = relative(root, path);
 return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r);
};
// macOS folders ignore case.
export const contains = (root: string, path: string) => process.platform === 'darwin' ? inside(root.toLowerCase(), path.toLowerCase()) : inside(root, path);
// A synthetic home may be injected by trusted tests; production never probes the
// real home vault to build its lexical policy.
export async function protection(ctx: ScopeContext) {
 const policy = protectionPolicy();
 if (ctx.homeForTests) policy.readPatterns.push(...protectionPolicy(await canonical(ctx.homeForTests)).readPatterns);
 return policy;
}

export async function canonical(path: string): Promise<string> {
 const p = absolute(path);
 try { return await realpath(p); } catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  if (await lstat(p).then(() => true, () => false)) throw new Error('Outside the working folder');
  if (dirname(p) === p) throw e;
  return absolute(await canonical(dirname(p)), basename(p));
 }
}
// Undefined only when nothing is there; every other failure still throws.
export const lstatIfExists = (path: string) => lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
// Protected data on, above or below the path, or a path the write policy denies.
export const touchesProtected = (path: string, policy: ProtectionPolicy, protectedPaths: string[]) =>
 deniedByPolicy(path, policy, true) || protectedPaths.some(root => inside(root, path) || inside(path, root));
export async function protectedRoots(ctx: ScopeContext) {
 return Promise.all((ctx.protectedPaths ?? []).map(p => canonical(absolute(ctx.cwd, p))));
}
export async function roots(ctx: ScopeContext) {
 const paths = await Promise.all([ctx.cwd, ...ctx.dirs].map(async p => {
  if (deniedByPolicy(absolute(p), await protection(ctx))) throw new Error('Outside the working folder');
  // Grants are stored canonical: one that now resolves elsewhere was swapped for a link and grants nothing.
  const r = await realpath(p);
  if (r !== absolute(p) || !(await stat(r)).isDirectory() || r === parse(r).root || r === homedir()
   || /^\/(?:System|usr|bin|sbin|etc|opt|Library)(?:\/|$)/.test(r)
   || /^\/(?:var|private)\/?$/.test(r) || deniedByPolicy(r, await protection(ctx))) throw new Error('Outside the working folder');
  return r;
 }));
 return [...new Set(paths)];
}
export async function resolve(path: string, ctx: ScopeContext, write = false) {
 if (typeof path !== 'string' || !path || path.includes('\0') || path.startsWith('~')) throw new Error('Outside the working folder');
 const lexical = absolute(ctx.cwd, path), policy = await protection(ctx);
 if (deniedByPolicy(lexical, policy)) throw new Error('Outside the working folder');
 const allowed = await roots(ctx);
 if (![ctx.cwd, ...ctx.dirs].some(r => inside(absolute(r), lexical)) && !allowed.some(r => inside(r, lexical))) throw new Error('Outside the working folder');
 const p = await canonical(lexical);
 if (!allowed.some(r => inside(r, p)) || deniedByPolicy(p, policy) || (await protectedRoots(ctx)).some(r => inside(r, p))) throw new Error('Outside the working folder');
 if (write && (allowed.includes(p) || permissionComponent(p) || /\/(?:settings|permissions)\.json$/i.test(p) && /helios/i.test(p))) throw new Error('Forbidden protected configuration write');
 return p;
}
