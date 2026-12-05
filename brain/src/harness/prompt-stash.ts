import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_SCREENSHOTS, validScreenshot } from './image.ts';

type Excerpt = {name:string;text:string;at?:number} & ({kind?:undefined} | {kind:'file'|'diff';comment?:string} | {kind:'paste'} | {kind:'upload';uploadId:string} | {kind:'reply';source:number;comment?:string;localOnly?:boolean});
type PromptImage = {kind:'attachment'|'preview';data:string};
type PromptDraft = {text:string;excerpts?:Excerpt[];localOnly?:boolean;image?:PromptImage;images?:PromptImage[]};
type StashedPrompt = PromptDraft & {id:string;createdAt:string};
const MAX_TEXT = 200_000;
const MAX_ENTRIES = 20;
const MAX_BYTES = 4 * 1024 * 1024;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const record = (value: unknown): value is Record<string,unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function promptImage(value: unknown): PromptImage {
  if (!record(value) || (value.kind !== 'attachment' && value.kind !== 'preview') || !validScreenshot(value.data)) throw Error('Invalid prompt image');
  return {kind:value.kind,data:value.data};
}
export function stashMetadata({image,images,...entry}: StashedPrompt) {
  return {...entry,...(image?{imageKind:image.kind}:{}),...(images?{imageKinds:images.map(item=>item.kind)}:{})};
}

function draft(value: unknown): PromptDraft {
  const input = typeof value === 'string' ? {text:value} : value;
  if (!record(input) || typeof input.text !== 'string' || input.text.length > MAX_TEXT ||
      (input.localOnly !== undefined && typeof input.localOnly !== 'boolean') ||
      (input.excerpts !== undefined && !Array.isArray(input.excerpts))) throw Error('Invalid prompt draft');
  const excerpts: Excerpt[] = [];
  const splitPoints = new Set<number>();
  let size = input.text.length;
  for (const item of input.excerpts ?? []) {
    if (!record(item) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > MAX_TEXT ||
        typeof item.text !== 'string' || item.text.length > MAX_TEXT) throw Error('Invalid prompt excerpt');
    const at = item.at;
    if (at !== undefined && (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0 || at > input.text.length)) throw Error('Invalid prompt excerpt position');
    if (typeof at === 'number' && at > 0 && at < input.text.length && !splitPoints.has(at)) {
      splitPoints.add(at);
      size += 2;
    }
    const content = {name:item.name,text:item.text,...(at === undefined ? {} : {at})};
    size += (size ? 2 : 0) + (item.kind === 'upload' ? 0 : item.text.length + 2*item.text.split('\n').length);
    if (item.kind === 'upload') {
      if (item.text !== '' || /[\x00-\x1f\x7f/\\]/.test(item.name) || Buffer.byteLength(item.name, 'utf8') > 255 ||
          typeof item.uploadId !== 'string' || !uuid.test(item.uploadId)) throw Error('Invalid prompt upload');
      size += `Uploaded file: ${item.name}\n@upload:${item.uploadId}`.length;
      excerpts.push({...content,kind:'upload',uploadId:item.uploadId});
    } else if (item.kind === 'reply') {
      const {source,comment,localOnly} = item;
      if (!item.text.trim() || typeof source !== 'number' || !Number.isSafeInteger(source) || source <= 0 ||
          (comment !== undefined && (typeof comment !== 'string' || comment.length > 4000)) ||
          (localOnly !== undefined && typeof localOnly !== 'boolean')) throw Error('Invalid prompt quote');
      const note = comment?.trim();
      size += 'Assistant quote\n'.length + (note ? '\n\nComment: '.length + note.length : 0);
      excerpts.push({...content,kind:'reply',source,...(comment ? {comment} : {}),...(localOnly ? {localOnly} : {})});
    } else if (item.kind === 'paste') {
      size += 'Pasted text\n'.length;
      excerpts.push({...content,kind:'paste'});
    } else if (item.kind === 'file' || item.kind === 'diff') {
      const {comment} = item;
      if (comment !== undefined && (typeof comment !== 'string' || comment.length > 4000)) throw Error('Invalid excerpt comment');
      const note = comment?.trim();
      size += (item.kind === 'file' ? 'File excerpt from \n' : 'Diff excerpt from \n').length + item.name.length + (note ? '\n\nComment: '.length + note.length : 0);
      excerpts.push({...content,kind:item.kind,...(comment ? {comment} : {})});
    } else {
      if (item.kind !== undefined) throw Error('Invalid prompt excerpt');
      size += 'Terminal excerpt from \n'.length + item.name.length;
      excerpts.push(content);
    }
    if (size > MAX_TEXT) throw Error('Invalid prompt draft');
  }
  const image = input.image===undefined ? undefined : promptImage(input.image);
  let images: PromptImage[] | undefined;
  if (input.images!==undefined) {
    if (image || !Array.isArray(input.images) || input.images.length<1 || input.images.length>MAX_SCREENSHOTS) throw Error('Invalid prompt images');
    images = Array.from(input.images,promptImage);
  }
  if (!input.text.trim() && !excerpts.length && !image && !images) throw Error('Invalid prompt draft');
  return {text:input.text,...(excerpts.length ? {excerpts} : {}),...(input.localOnly ? {localOnly:true} : {}),...(image ? {image} : {}),...(images ? {images} : {})};
}

export function promptStashStore(dataDir: string) {
  function path(session: string) {
    if (!session.startsWith('chat-') || !uuid.test(session.slice(5))) throw Error('Invalid project session');
    return join(dataDir, `prompt-stash-${session}.json`);
  }
  async function list(session: string): Promise<StashedPrompt[]> {
    const file = await open(path(session), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw Error('Could not read saved prompts');
    });
    if (!file) return [];
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > MAX_BYTES) throw Error('Invalid saved prompts file');
      const value = JSON.parse(await file.readFile('utf8'));
      if (!Array.isArray(value) || value.length > MAX_ENTRIES || !value.every(e => e && typeof e.id === 'string' && uuid.test(e.id)
        && typeof e.createdAt === 'string' && Number.isFinite(Date.parse(e.createdAt)))
        || new Set(value.map(e => e.id)).size !== value.length) throw Error('Invalid saved prompts');
      return value.map(entry => ({ ...draft(entry), id:entry.id, createdAt:entry.createdAt }));
    } catch { throw Error('Could not read saved prompts'); }
    finally { await file.close(); }
  }
  async function write(session: string, entries: StashedPrompt[]) {
    const file = path(session), temp = file + '.' + randomUUID() + '.tmp';
    const contents = JSON.stringify(entries);
    if (Buffer.byteLength(contents) > MAX_BYTES) throw Error('Saved prompts are full. Restore one before saving another.');
    try {
      await writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
      await rename(temp, file);
    } catch {
      await unlink(temp).catch(() => {});
      throw Error('Could not save prompts');
    }
  }
  return {
    list,
    async get(session: string, id: string) {
      if (!uuid.test(id)) throw Error('Invalid saved prompt');
      const entry = (await list(session)).find(prompt=>prompt.id===id);
      if (!entry) throw Error('Saved prompt not found');
      return entry;
    },
    async add(session: string, value: unknown) {
      const prompt = draft(value);
      const entries = await list(session);
      if (entries.length >= MAX_ENTRIES) throw Error('Saved prompts are full. Restore one before saving another.');
      const entry = { ...prompt, id: randomUUID(), createdAt: new Date().toISOString() };
      await write(session, [entry, ...entries]);
      return entry;
    },
    async remove(session: string, id: unknown) {
      if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid saved prompt');
      const entries = await list(session), remaining = entries.filter(e => e.id !== id);
      if (remaining.length !== entries.length) await write(session, remaining);
      return { ok: true };
    },
  };
}
