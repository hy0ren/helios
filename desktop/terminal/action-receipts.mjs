import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fsyncSync, linkSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkDirectory, readPrivate } from './private-file.mjs';

export function projectActionReceipts(userData, now = Date.now) {
  const dir = join(userData, 'action-receipts');
  mkdirSync(userData, {recursive:true,mode:0o700});
  checkDirectory(userData, 0o022);
  try { mkdirSync(dir, {mode:0o700}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const check = () => { checkDirectory(userData, 0o022); checkDirectory(dir); };
  check();
  function readFile(path) {
    try { check(); return readPrivate(path, 64, {nlink:1}); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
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
