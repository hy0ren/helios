import { relative, resolve as absolute } from 'node:path';
import { createTwoFilesPatch } from 'diff';
import type { Event } from '../../cli/stream.ts';
import { resolve, type ScopeContext } from '../scope.ts';
import type { ToolFileChange } from '../tools/types.ts';

type NativeFile = {path:unknown; before?:unknown; after?:unknown; movedTo?:unknown};
const MAX_FILES = 8, MAX_FILE_BYTES = 32 * 1024, MAX_PATCH_BYTES = 64 * 1024;

const cursorEdits = new Set(['editToolCall','strReplaceToolCall','writeToolCall','deleteToolCall']);
export function cursorFileCall(e: Event) {
  if (e.type !== 'tool_call' || typeof e.call_id !== 'string' || !/^[\w-]{1,200}$/.test(e.call_id)) return;
  const [name,call] = Object.entries(e.tool_call ?? {})[0] ?? [];
  if (!cursorEdits.has(name)) return;
  return { id:e.call_id as string, name:name.replace(/ToolCall$/,''), call:call as Record<string,any> };
}

export function openCodeFiles(e: Event, cwd: string): NativeFile[] | undefined {
  if (e.type !== 'tool_use') return;
  const {tool,state} = e.part ?? {};
  if (!['edit','write','patch','apply_patch'].includes(tool)) return;
  if (state?.status !== 'completed') return [];
  const metadata = state.metadata;
  if (tool === 'patch' || tool === 'apply_patch') {
    if (!Array.isArray(metadata?.files)) return [];
    return metadata.files.slice(0,MAX_FILES).map((file:any)=>({
      path:file?.filePath, movedTo:file?.movePath,
      before:file?.type === 'add' ? null : file?.before,
      after:file?.type === 'delete' ? null : file?.after,
    }));
  }
  const path = state.input?.filePath ?? state.input?.file_path ?? state.input?.path ?? metadata?.filepath;
  const file = metadata?.filediff;
  const matches = typeof path === 'string' && typeof file?.file === 'string' && absolute(cwd,path) === absolute(cwd,file.file);
  return [{path,...(matches ? {before:file.before,after:file.after} : tool==='write' && metadata?.exists===false ? {before:null} : {})}];
}

export async function scopedNativeChanges(files: NativeFile[], scope: ScopeContext, signal: AbortSignal) {
  const changes: ToolFileChange[] = [], seen = new Set<string>();
  let remaining = MAX_PATCH_BYTES;
  const scoped = async (raw: unknown) => {
    if (signal.aborted || typeof raw !== 'string' || !raw || raw.length > 2048 || /[\x00-\x1f\x7f]/.test(raw) || raw.split('/').includes('..')) return;
    try {
      const target = await resolve(raw,scope,true);
      if (target !== absolute(scope.cwd,raw)) return;
      const path = relative(scope.cwd,target);
      if (path && !path.split('/').some(part=>/^\.(?:git|helios)$/i.test(part))) return path;
    } catch { /* A native report cannot expand the project scope. */ }
  };
  const text = (value: unknown): value is string | null => value === null ||
    typeof value === 'string' && value.length <= MAX_FILE_BYTES && !value.includes('\0') && Buffer.byteLength(value) <= MAX_FILE_BYTES;
  const record = (path: string, before: unknown, after: unknown) => {
    if (seen.has(path) || changes.length >= MAX_FILES || signal.aborted) return;
    if (text(before) && text(after) && before === after) return;
    seen.add(path);
    const diff = text(before) && text(after) && createTwoFilesPatch(before === null ? '/dev/null' : path,
      after === null ? '/dev/null' : path,before ?? '',after ?? '',undefined,undefined,{timeout:100});
    const bytes = diff ? Buffer.byteLength(diff) : 0;
    const status = before===null ? 'A' : after===null ? 'D' : undefined;
    const change:ToolFileChange = {path,...(status ? {status} : {})};
    if (diff && bytes<=remaining) { remaining-=bytes; change.diff=diff; }
    changes.push(change);
  };
  for (const file of files) {
    const path = await scoped(file.path);
    if (!path) continue;
    if (file.movedTo === undefined) record(path,file.before,file.after);
    else {
      const destination = await scoped(file.movedTo);
      if (!destination || destination === path) continue;
      record(path,file.before,null);
      record(destination,null,file.after);
    }
  }
  return changes;
}
