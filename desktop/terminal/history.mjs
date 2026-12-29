import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkDirectory, pruneSessions, readPrivate, sessionFile, writeAtomic } from './private-file.mjs';
import { scrollbackBytes, scrollbackRows } from './screen.mjs';

const maxTabs = 4;
// UTF-8 JSON can use three bytes for a single UTF-16 code unit.
const maxBytes = maxTabs * scrollbackBytes * 1.5 + 1024 * 1024;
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
  const file = id => {
    const name = id + '.json';
    if (!sessionFile.test(name)) throw Error('Invalid terminal session');
    return join(dir, name);
  };
  function read(id, path) {
    try {
      checkDirectory(dir);
      const state = JSON.parse(readPrivate(file(id),maxBytes));
      if (state?.version !== 1 || state.path !== path || !Array.isArray(state.tabs)
        || state.tabs.length < 1 || state.tabs.length > maxTabs || state.tabs.some(tab=>!tab || typeof tab.name !== 'string'
          || !visible.test(tab.name) || tab.name.length > 60 || !rowsValid(tab.rows)
          || !actionOutputValid(tab.actionOutput))) return null;
      return state;
    } catch { return null; }
  }
  return {
    read,
    write(id, state) {
      const path = file(id);
      const data = JSON.stringify({version:1,...state});
      if (Buffer.byteLength(data) > maxBytes) throw Error('Terminal history exceeds the storage limit');
      try {
        mkdirSync(dir,{mode:0o700,recursive:true});
        checkDirectory(dir);
        writeAtomic(path,data);
      } catch { throw Error('Could not save terminal history on this Mac'); }
      try { pruneSessions(dir,path); } catch {}
    },
    remove(id) {
      try {
        checkDirectory(dir);
        rmSync(file(id),{force:true});
      } catch (error) {
        if (error.code !== 'ENOENT') throw Error('Could not remove saved terminal history');
      }
    },
  };
}
