import { lstat } from 'node:fs/promises';
import { relative } from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { inside, resolve } from '../scope.ts';
import { projectFiles } from './filesystem.ts';
import type { ToolContext, ToolFileChange } from './types.ts';

const MAX_FILES = 8, MAX_FILE_BYTES = 32 * 1024, MAX_PATCH_BYTES = 64 * 1024;

// null is a missing file. undefined means we could not safely read the path.
export async function readShellFile(path: string, ctx: ToolContext): Promise<string | null | undefined> {
 try {
  if (ctx.signal.aborted || await resolve(path, ctx, true) !== path) return;
  const info = await lstat(path).catch((e: NodeJS.ErrnoException) => {
   if (e.code === 'ENOENT') return null;
   throw e;
  });
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1 || info.size > MAX_FILE_BYTES) return;
  const view = await projectFiles({kind:'file',path:relative(ctx.cwd,path)},ctx);
  if ('binary' in view && !view.binary && !view.truncated && typeof view.text === 'string' && Buffer.byteLength(view.text) <= MAX_FILE_BYTES) return view.text;
 } catch { /* A failed snapshot cannot make the command fail. */ }
}

export function shellPatch(path: string, before: string | null, after: string | null) {
 if (before===after) return;
 return createTwoFilesPatch(before === null ? '/dev/null' : path, after === null ? '/dev/null' : path,
  before ?? '', after ?? '', undefined, undefined, {timeout:100});
}

export async function shellChanges(paths: Set<string>, scopes: string[], ctx: ToolContext) {
 const roots = [...scopes].sort((a,b)=>b.length-a.length);
 const candidates = [...paths].slice(0,MAX_FILES).flatMap(path=>{
  const root = roots.find(root=>inside(root,path));
  if (!root) return [];
  const label = root === ctx.cwd ? relative(root,path) : path;
  if (!label || label.length > 2048) return [];
  return [{path,label,cwd:root}];
 });
 const capture = (files: typeof candidates) => {
  const signal = AbortSignal.any([ctx.signal,AbortSignal.timeout(2500)]);
  return Promise.all(files.map(({path,cwd})=>readShellFile(path,{...ctx,cwd,dirs:[],signal})));
 };
 const before = await capture(candidates);
 return async (): Promise<ToolFileChange[]> => {
  const readable = candidates.flatMap((candidate,i)=>before[i] === undefined ? [] : [{...candidate,old:before[i]}]);
  const after = await capture(readable), changes: ToolFileChange[] = [];
  let remaining = MAX_PATCH_BYTES;
  for (const [index,{label,old}] of readable.entries()) {
   const next = after[index];
   if (next === undefined) continue;
   const diff = shellPatch(label,old,next);
   if (!diff) continue;
   const bytes = Buffer.byteLength(diff);
   if (bytes > remaining) continue;
   remaining -= bytes;
   const status = old===null ? 'A' : next===null ? 'D' : undefined;
   changes.push({path:label,diff,...(status ? {status} : {})});
  }
  return changes;
 };
}
