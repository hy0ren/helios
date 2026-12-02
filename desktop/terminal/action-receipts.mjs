import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function projectActionReceipts(userData, now = Date.now) {
  const dir = join(userData, 'action-receipts');
  function checkDirectory(path, privateMode) {
    const info = lstatSync(path);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & privateMode)) throw Error('Unsafe action receipt directory');
  }
  mkdirSync(userData, {recursive:true,mode:0o700});
  checkDirectory(userData, 0o022);
  try { mkdirSync(dir, {mode:0o700}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const check = () => { checkDirectory(userData, 0o022); checkDirectory(dir, 0o077); };
  check();
  function readFile(path) {
    let fd;
    try {
      check();
      fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.nlink !== 1 || info.size > 64) throw Error('Unsafe action receipt');
      const buffer = Buffer.alloc(info.size + 1);
      let offset = 0, count;
      while (offset < buffer.length && (count = readSync(fd, buffer, offset, buffer.length - offset))) offset += count;
      if (offset !== info.size) throw Error('Invalid action receipt');
      return buffer.toString('utf8', 0, offset);
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    finally { if (fd !== undefined) closeSync(fd); }
  }
  function syncDirectory() {
    const fd = openSync(dir, constants.O_RDONLY | constants.O_NOFOLLOW);
    try { fsyncSync(fd); } finally { closeSync(fd); }
  }
  function atomicWrite(path, data) {
    check();
    const temp = join(dir, '.' + randomUUID());
    try {
      writeFileSync(temp, data, {mode:0o600, flag:'wx'});
      const fd = openSync(temp, constants.O_RDONLY | constants.O_NOFOLLOW);
      try { fsyncSync(fd); } finally { closeSync(fd); }
      linkSync(temp, path);
    } finally { rmSync(temp, {force:true}); }
    syncDirectory();
  }
  const epochFile = join(dir, 'epoch');
  if (readFile(epochFile) === null) {
    const value = now();
    if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid action receipt epoch');
    try { atomicWrite(epochFile, String(value)); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const epochText = readFile(epochFile);
  if (epochText === null || !/^(0|[1-9]\d*)$/.test(epochText) || !Number.isSafeInteger(Number(epochText))) throw Error('Invalid action receipt epoch');
  const paths = key => {
    if (typeof key !== 'string' || !key) throw Error('Invalid action receipt key');
    const hash = createHash('sha256').update(key).digest('hex');
    return [join(dir, hash + '.claim'), join(dir, hash + '.result')];
  };
  const validMarker = marker => marker === '' || (/^[1-9]\d{0,8}$/.test(marker ?? '') && Number(marker)>1);
  return {
    epoch: Number(epochText),
    claim(key, {pid} = {}) {
      const [path] = paths(key);
      const marker=pid===undefined?'':String(pid);
      if (!validMarker(marker)) throw Error('Invalid action receipt owner');
      try {
        atomicWrite(path,marker);
        return true;
      } catch (error) { if (error.code === 'EEXIST') return false; throw error; }
    },
    read(key) {
      const [claim, result] = paths(key);
      const marker = readFile(claim);
      if (marker === null) return null;
      if (!validMarker(marker)) throw Error('Invalid action receipt');
      const outcome = readFile(result);
      if (outcome === null) return 'started';
      if (outcome !== 'succeeded' && outcome !== 'failed') throw Error('Invalid action receipt');
      return outcome;
    },
    running(key) {
      const marker=readFile(paths(key)[0]);
      if (!marker || !validMarker(marker)) return false;
      try { process.kill(Number(marker),0); return true; }
      catch (error) { if (error.code==='ESRCH') return false; throw error; }
    },
    finish(key, outcome) {
      if (outcome !== 'succeeded' && outcome !== 'failed') throw Error('Invalid action receipt outcome');
      const [claim, result] = paths(key);
      if (!validMarker(readFile(claim))) throw Error('Action receipt was not claimed');
      try { atomicWrite(result, outcome); }
      catch (error) {
        if (error.code !== 'EEXIST' || readFile(result) !== outcome) throw error;
      }
    },
  };
}
