import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scrollbackBytes, scrollbackRows } from './screen.mjs';

const maxTabs = 4, maxSessions = 24;
// UTF-8 JSON can use three bytes for a single UTF-16 code unit.
const maxBytes = maxTabs * scrollbackBytes * 1.5 + 1024 * 1024;
const sessionFile = /^chat-[0-9a-f-]{36}\.json$/;
const visible = /^[^\x00-\x1f\x7f-\x9f]*$/;
const color = n => Number.isInteger(n) && n >= -1 && n <= 0x1ffffff;
const styleValid = s => s && color(s.fg) && color(s.bg)
  && [s.bold,s.underline,s.reverse].every(v=>typeof v === 'boolean');
const rowsValid = rows => Array.isArray(rows) && rows.length <= scrollbackRows && rows.every(row=>Array.isArray(row)
  && row.length <= 160 && row.every(run=>Array.isArray(run) && run.length === 2
    && typeof run[0] === 'string' && visible.test(run[0]) && styleValid(run[1])));
const actionOutputValid = value => value === undefined || (value && typeof value.key === 'string'
  && /^[0-9a-f]{64}$/.test(value.key) && typeof value.ok === 'boolean');

export function terminalHistory(userData) {
  const dir = join(userData, 'terminal-history');
  function checkDirectory() {
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
      throw Error('The terminal history folder is not private');
    }
  }
  const file = id => {
    const name = id + '.json';
    if (!sessionFile.test(name)) throw Error('Invalid terminal session');
    return join(dir, name);
  };
  function read(id, path) {
    let fd;
    try {
      checkDirectory();
      fd = openSync(file(id), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0 || info.size > maxBytes) return null;
      const data = Buffer.alloc(info.size+1);
      let offset = 0, count;
      while (offset < data.length && (count = readSync(fd,data,offset,data.length-offset))) offset += count;
      if (offset !== info.size) return null;
      const state = JSON.parse(data.toString('utf8',0,offset));
      if (state?.version !== 1 || state.path !== path || !Array.isArray(state.tabs)
        || state.tabs.length < 1 || state.tabs.length > maxTabs || state.tabs.some(tab=>!tab || typeof tab.name !== 'string'
          || !visible.test(tab.name) || tab.name.length > 60 || !rowsValid(tab.rows)
          || !actionOutputValid(tab.actionOutput))) return null;
      return state;
    } catch { return null; }
    finally { if (fd !== undefined) closeSync(fd); }
  }
  function prune(path) {
    try {
      const files = readdirSync(dir).filter(name=>sessionFile.test(name));
      if (files.length <= maxSessions) return;
      const others = files.map(name=>join(dir,name)).filter(name=>name !== path)
        .map(name=>({name,mtime:lstatSync(name).mtimeMs})).sort((a,b)=>a.mtime-b.mtime);
      for (const {name} of others.slice(0,files.length-maxSessions)) rmSync(name,{force:true});
    } catch {}
  }
  return {
    read,
    write(id, state) {
      const path = file(id), temp = path + '.' + randomUUID();
      const data = JSON.stringify({version:1,...state});
      if (Buffer.byteLength(data) > maxBytes) throw Error('Terminal history exceeds the storage limit');
      try {
        mkdirSync(dir,{mode:0o700,recursive:true});
        checkDirectory();
        writeFileSync(temp,data,{mode:0o600,flag:'wx'});
        renameSync(temp,path);
      } catch {
        try { rmSync(temp,{force:true}); } catch {}
        throw Error('Could not save terminal history on this Mac');
      }
      prune(path);
    },
    remove(id) {
      try {
        checkDirectory();
        rmSync(file(id),{force:true});
      } catch (error) {
        if (error.code !== 'ENOENT') throw Error('Could not remove saved terminal history');
      }
    },
  };
}
