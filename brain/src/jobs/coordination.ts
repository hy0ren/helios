import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export function workspacePath(path: string) {
  const abs = resolve(path);
  try { return realpathSync.native(abs); } catch { return abs; }
}

export function workspaceScope(path: string) {
  return createHash('sha256').update(process.platform === 'darwin' ? path.toLowerCase() : path).digest('hex');
}

export function relativeEdit(workspace: string, path: string): string | undefined {
  if (!path || path.length > 1024 || /[\x00-\x1f]/.test(path)) return;
  const requested = resolve(workspace, path);
  if (!overlappingPath(workspace, requested)) return;
  const result = relative(workspace, workspacePath(requested));
  if (!result || isAbsolute(result) || result === '..' || result.startsWith('..' + sep)) return;
  if (result.split(sep).some(part => /^\.env(?:\.|$)|^\.git$/i.test(part))) return;
  return result.split(sep).join('/');
}

export function overlappingPath(a: string, b: string): boolean {
  const key = (p: string) => process.platform === 'darwin' ? p.toLowerCase() : p;
  const x = key(a), y = key(b);
  return x === y || x.startsWith(y.endsWith('/') ? y : y + '/') || y.startsWith(x.endsWith('/') ? x : x + '/');
}
