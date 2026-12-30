import { mkdir, readdir, readFile, open, link, unlink, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

function validate({version,revision,source,notes}) {
  if (!/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version))
    throw Error('Expected a stable major.minor.patch version');
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(revision) || !/^[0-9a-f]{64}$/.test(source))
    throw Error('Missing source identity');
  if (!notes || !['improvements','fixes','known'].every(k=>Array.isArray(notes[k]) &&
    notes[k].every(item=>typeof item==='string' && item.trim() && item.length<=500)) ||
    Object.keys(notes).length!==3 || !Object.values(notes).flat().length)
    throw Error('Expected categorized release notes');
}

function newer(version, last) {
  const previous = last.split('.');
  for (const [i,v] of version.split('.').entries()) if (v !== previous[i]) return Number(v)>Number(previous[i]);
  return false;
}

export async function history(dir) {
  const files = await readdir(dir).catch(e=>{ if(e.code==='ENOENT') return []; throw e; });
  const names = files.filter(n=>n.endsWith('.json')).sort((a,b)=>parseInt(a)-parseInt(b));
  const rows = [], seen = new Set();
  for (const name of names) {
    const path = join(dir,name);
    if (name !== (rows.length+1)+'.json' || !(await lstat(path)).isFile()) throw Error('Release history gap or invalid entry');
    const record = JSON.parse(await readFile(path,'utf8'));
    validate(record);
    if (record.number!==rows.length+1 || !Number.isFinite(Date.parse(record.at)) || seen.has(record.source) ||
      (rows.length && !newer(record.version,rows.at(-1).version))) throw Error('Corrupt release history');
    rows.push(record);
    seen.add(record.source);
  }
  return rows;
}

// A hard link publishes a complete, flushed record exactly once, even across processes.
async function publish(dir, record) {
  const tmp = join(dir,'.'+randomUUID()+'.tmp');
  const file = await open(tmp,'wx',0o600);
  try {
    try { await file.writeFile(JSON.stringify(record,null,2)+'\n'); await file.sync(); }
    finally { await file.close(); }
    try { await link(tmp,join(dir,record.number+'.json')); }
    catch (e) { if(e.code==='EEXIST') return false; throw e; }
    const parent = await open(dir,'r');
    try { await parent.sync(); } finally { await parent.close(); }
    return true;
  } finally { await unlink(tmp); }
}

export async function promote({archive,catalog}, candidate) {
  validate(candidate);
  for (const dir of [archive,catalog]) {
    await mkdir(dir,{recursive:true,mode:0o700});
    if (!(await lstat(dir)).isDirectory()) throw Error('Invalid release directory');
  }
  for (;;) {
    const [local,portable] = await Promise.all([history(archive),history(catalog)]);
    const common = Math.min(local.length,portable.length);
    if (!isDeepStrictEqual(local.slice(0,common),portable.slice(0,common))) throw Error('Release history conflict');
    if (local.length!==portable.length) {
      const [dir,missing]=local.length>portable.length?[catalog,local]:[archive,portable];
      for (const row of missing.slice(common)) await publish(dir,row);
      continue;
    }
    const existing = local.find(r=>r.source===candidate.source);
    if (existing) return existing;
    if (local.length && !newer(candidate.version,local.at(-1).version)) throw Error('Increase the version before promotion');
    const {version,revision,source,notes}=candidate;
    const record={number:local.length+1,version,revision,source,at:new Date().toISOString(),notes};
    if (!await publish(archive,record)) continue;
    if (await publish(catalog,record)) return record;
  }
}
