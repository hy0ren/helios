import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const maxBytes = 3 * 1024 * 1024, maxReports = 12, maxSessions = 24;
const sessionFile = /^chat-[0-9a-f-]{36}\.json$/;
const validReport = r => r && typeof r === 'object' && /^[0-9a-f]{64}$/.test(r.key)
  && typeof r.name === 'string' && r.name.length <= 200
  && typeof r.output === 'string' && r.output.length <= 30000 && typeof r.ok === 'boolean';
const validBinding = b => b && typeof b.id === 'string' && sessionFile.test(b.id+'.json')
  && typeof b.path === 'string' && b.path.length > 0 && b.path.length <= 4096
  && typeof b.project === 'string' && b.project.length > 0 && b.project.length <= 4096;

export function projectActionOutput(userData) {
  const dir = join(userData,'action-output');
  function checkDirectory(path, mask) {
    const info = lstatSync(path);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & mask)) throw Error('Unsafe action output directory');
  }
  function check() { checkDirectory(userData,0o022); checkDirectory(dir,0o077); }
  function file(binding) {
    if (!validBinding(binding)) throw Error('Invalid action output session');
    return join(dir,binding.id+'.json');
  }
  function load(binding) {
    let fd;
    try {
      check();
      fd = openSync(file(binding),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.nlink !== 1 || info.size > maxBytes) throw Error('Unsafe action output file');
      const data = Buffer.alloc(info.size+1);
      let offset = 0, count;
      while (offset < data.length && (count = readSync(fd,data,offset,data.length-offset))) offset += count;
      if (offset !== info.size) throw Error('Invalid action output file');
      const state = JSON.parse(data.toString('utf8',0,offset));
      if (state?.version !== 1 || state.id !== binding.id || state.path !== binding.path || state.project !== binding.project
        || !Array.isArray(state.entries) || state.entries.length > maxReports || !state.entries.every(validReport)
        || new Set(state.entries.map(r=>r.key)).size !== state.entries.length) throw Error('Invalid action output file');
      return state.entries.map(({key,name,output,ok})=>({key,name,output,ok}));
    } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    finally { if (fd !== undefined) closeSync(fd); }
  }
  function prune(current) {
    const files = readdirSync(dir).filter(name=>sessionFile.test(name));
    const others = files.filter(name=>join(dir,name)!==current)
      .map(name=>({name,mtime:lstatSync(join(dir,name)).mtimeMs})).sort((a,b)=>a.mtime-b.mtime || a.name.localeCompare(b.name));
    for (const {name} of others.slice(0,Math.max(0,files.length-maxSessions))) rmSync(join(dir,name),{force:true});
  }
  return {
    read(binding) { try { return load(binding); } catch { return []; } },
    write(binding,report) {
      const path = file(binding);
      if (!validReport(report)) throw Error('Invalid action output report');
      mkdirSync(userData,{recursive:true,mode:0o700});
      checkDirectory(userData,0o022);
      try { mkdirSync(dir,{mode:0o700}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      check();
      const entries = load(binding);
      if (entries.some(entry=>entry.key===report.key)) return;
      const {key,name,output,ok} = report;
      entries.push({key,name,output,ok});
      const data = JSON.stringify({version:1,id:binding.id,path:binding.path,project:binding.project,entries:entries.slice(-maxReports)});
      if (Buffer.byteLength(data)>maxBytes) throw Error('Action output exceeds storage limit');
      const temp = join(dir,'.'+randomUUID());
      try {
        writeFileSync(temp,data,{mode:0o600,flag:'wx'});
        renameSync(temp,path);
      } finally { rmSync(temp,{force:true}); }
      prune(path);
    },
  };
}
