import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { projectChatId } from './project-references.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 20;
const MAX_HEADER = 2048;
const pending = new Map<string, number>();
const writing = new Set<string>();
const incoming = /^\.incoming-([1-9]\d{0,8})-([a-f0-9-]{36})$/;

async function clearInterrupted(dir:string) {
  for (const name of await readdir(dir)) {
    const match = incoming.exec(name);
    if (!match || !uuid.test(match[2]) || Number(match[1])===process.pid) continue;
    try { process.kill(Number(match[1]),0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code==='ESRCH') await rm(join(dir,name),{recursive:true,force:true});
    }
  }
}

async function privateDir(path: string) {
  await mkdir(path, {mode:0o700}).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.getuid && stat.uid !== process.getuid()) || (stat.mode & 0o077)) throw Error('Invalid attachment directory');
}

function displayName(name: string) {
  if (typeof name !== 'string' || !name.trim() || Buffer.byteLength(name) > 255 || /[\x00-\x1f\x7f/\\]/u.test(name) || name === '.' || name === '..') throw Error('Invalid attachment name');
  return name;
}

export function projectAttachmentStore(dataDir: string) {
  async function directory(session: string) {
    if (typeof session !== 'string' || !projectChatId.test(session)) throw Error('Invalid project session');
    const root = join(dataDir, 'project-attachments'), dir = join(root, session);
    await privateDir(root);
    await privateDir(dir);
    return dir;
  }
  async function readSlot(folder: string, id: string) {
    let info;
    try { info = await lstat(folder); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
    if (!info.isDirectory() || info.isSymbolicLink() || (process.getuid && info.uid !== process.getuid()) || (info.mode & 0o077)) throw Error('Invalid attachment directory');
    const file = await open(join(folder, id), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!file) return null;
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && stat.uid !== process.getuid()) || (stat.mode & 0o077)) throw Error('Invalid attachment');
      const prefix = Buffer.alloc(4);
      if ((await file.read(prefix, 0, 4, 0)).bytesRead !== 4) throw Error('Invalid attachment');
      const length = prefix.readUInt32BE();
      if (!length || length > MAX_HEADER) throw Error('Invalid attachment');
      const header = Buffer.alloc(length);
      if ((await file.read(header, 0, length, 4)).bytesRead !== length) throw Error('Invalid attachment');
      const meta = JSON.parse(header.toString('utf8'));
      const name = displayName(meta.name), size = stat.size - 4 - length;
      if (size < 0 || size > MAX_FILE) throw Error('Invalid attachment');
      return {file, folder, path:join(folder, id), name, size, offset:4 + length};
    } catch (error) { await file.close(); throw error; }
  }
  async function lookup(dir: string, id: string) {
    for (let slot = 0; slot < MAX_FILES; slot++) {
      const entry = await readSlot(join(dir, String(slot)), id);
      if (entry) return entry;
    }
    return null;
  }
  async function find(session: string, id: string) {
    if (typeof id !== 'string' || !uuid.test(id)) throw Error('Invalid attachment');
    const entry = await lookup(await directory(session), id);
    if (!entry) throw Error('Attachment not found');
    return entry;
  }
  return {
    async save(session: string, name: string, source: AsyncIterable<Uint8Array>, requestId?: string) {
      name = displayName(name);
      if (requestId !== undefined && !uuid.test(requestId)) throw Error('Invalid upload ID');
      const dir = await directory(session), id = requestId ?? randomUUID();
      const claim = join(dir, id);
      if (writing.has(claim)) throw Error('Upload is already in progress');
      const count = pending.get(dir) ?? 0;
      if (count >= MAX_FILES) throw Error('Too many uploads in progress');
      pending.set(dir, count + 1);
      writing.add(claim);
      const folder = join(dir, `.incoming-${process.pid}-${randomUUID()}`);
      const temporary = join(folder, '.upload'), completed = join(folder, id);
      let file;
      try {
        const previous = requestId && await lookup(dir, id);
        if (previous) {
          await previous.file.close();
          if (name !== previous.name) throw Error('Upload ID is already used');
          return {id, name, size:previous.size};
        }
        await mkdir(folder, {mode:0o700});
        file = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        const header = Buffer.from(JSON.stringify({name}));
        const prefix = Buffer.alloc(4); prefix.writeUInt32BE(header.length);
        await file.writeFile(Buffer.concat([prefix, header]));
        let size = 0;
        for await (const chunk of source) {
          if (!(chunk instanceof Uint8Array)) throw Error('Invalid attachment data');
          size += chunk.byteLength;
          if (size > MAX_FILE) throw Error('Attachment exceeds 10 MiB');
          await file.writeFile(chunk);
        }
        await file.close(); file = undefined;
        await rename(temporary, completed);
        for (let slot = 0; slot < MAX_FILES; slot++) {
          try {
            await rename(folder, join(dir, String(slot)));
            return {id, name, size};
          } catch (error) {
            if (!['EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
          }
        }
        throw Error('Project attachments are full');
      } finally {
        await file?.close().catch(() => {});
        await rm(folder, {recursive:true, force:true}).catch(() => {});
        writing.delete(claim);
        const remaining = (pending.get(dir) ?? 1) - 1;
        if (remaining) pending.set(dir, remaining); else pending.delete(dir);
      }
    },
    async list(session: string) {
      const dir = await directory(session);
      await clearInterrupted(dir);
      const entries: {id:string;name:string;size:number}[] = [];
      for (let slot = 0; slot < MAX_FILES; slot++) {
        const folder = join(dir, String(slot));
        const names = await readdir(folder).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
        for (const id of names.filter(name => uuid.test(name)).sort()) {
          const entry = await readSlot(folder, id);
          if (!entry) continue;
          await entry.file.close();
          entries.push({id, name:entry.name, size:entry.size});
        }
      }
      return entries;
    },
    async read(session: string, id: string) {
      const entry = await find(session, id);
      return {name:entry.name, size:entry.size, stream:entry.file.createReadStream({start:entry.offset, autoClose:true})};
    },
    async remove(session: string, id: string) {
      const entry = await find(session, id);
      await entry.file.close();
      await rm(entry.path);
      await rmdir(entry.folder).catch(error => { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; });
      return {ok:true as const};
    },
  };
}
