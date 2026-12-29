import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';

export function checkDirectory(path, mask = 0o077) {
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & mask)) throw Error('Unsafe private directory');
}

export function readPrivate(path, max, {nlink} = {}) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || (nlink !== undefined && info.nlink !== nlink)
      || info.size > max) throw Error('Unsafe private file');
    const data = Buffer.alloc(info.size + 1);
    let offset = 0, count;
    while (offset < data.length && (count = readSync(fd, data, offset, data.length - offset))) offset += count;
    if (offset !== info.size) throw Error('Private file changed while reading it');
    return data.toString('utf8', 0, offset);
  } finally { closeSync(fd); }
}

export function writeAtomic(path, data) {
  const temp = path + '.' + randomUUID();
  try {
    writeFileSync(temp, data, {mode:0o600, flag:'wx'});
    renameSync(temp, path);
  } finally { rmSync(temp, {force:true}); }
}

export const sessionFile = /^chat-[0-9a-f-]{36}\.json$/;
// Keeps the 24 newest session files, always including the current one.
export function pruneSessions(dir, current) {
  const files = readdirSync(dir).filter(name=>sessionFile.test(name)).map(name=>join(dir,name));
  const others = files.filter(path=>path!==current)
    .map(path=>({path,mtime:lstatSync(path).mtimeMs})).sort((a,b)=>a.mtime-b.mtime || a.path.localeCompare(b.path));
  for (const {path} of others.slice(0,Math.max(0,files.length-24))) rmSync(path,{force:true});
}
