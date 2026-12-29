import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkDirectory, pruneSessions, readPrivate, sessionFile, writeAtomic } from './private-file.mjs';

const maxBytes = 3 * 1024 * 1024, maxReports = 12;
const validReport = r => r && typeof r === 'object' && /^[0-9a-f]{64}$/.test(r.key)
  && typeof r.name === 'string' && r.name.length <= 200
  && typeof r.output === 'string' && r.output.length <= 30000 && typeof r.ok === 'boolean';
const validBinding = b => b && typeof b.id === 'string' && sessionFile.test(b.id+'.json')
  && typeof b.path === 'string' && b.path.length > 0 && b.path.length <= 4096
  && typeof b.project === 'string' && b.project.length > 0 && b.project.length <= 4096;

export function projectActionOutput(userData) {
  const dir = join(userData,'action-output');
  function check() { checkDirectory(userData,0o022); checkDirectory(dir); }
  function file(binding) {
    if (!validBinding(binding)) throw Error('Invalid action output session');
    return join(dir,binding.id+'.json');
  }
  function load(binding) {
    try {
      check();
      const state = JSON.parse(readPrivate(file(binding),maxBytes,{nlink:1}));
      if (state?.version !== 1 || state.id !== binding.id || state.path !== binding.path || state.project !== binding.project
        || !Array.isArray(state.entries) || state.entries.length > maxReports || !state.entries.every(validReport)
        || new Set(state.entries.map(r=>r.key)).size !== state.entries.length) throw Error('Invalid action output file');
      return state.entries.map(({key,name,output,ok})=>({key,name,output,ok}));
    } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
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
      writeAtomic(path,data);
      pruneSessions(dir,path);
    },
  };
}
