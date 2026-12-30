import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { history } from './ledger.mjs';

const run = promisify(execFile);
export const repository = resolve(import.meta.dirname,'../..');
const roots = {
  ui:['app/shell','app/sections','app/brand','app/icons','app/shell.html','app/assemble.py','app/sw.js','app/manifest.webmanifest','desktop/terminal'],
  brain:['brain/src','brain/bin'], cli:['cli/src','cli/bin','cli/package.json'],
  desktop:['desktop','app/brand','app/shell/06-themes.css','app/shell/20-orb.js','app/shell/29-composer-keys.js','app/shell/41-tab-order.js','app/shell/43-remote-brains.js'],
  shared:['tools/release','package.json','package-lock.json'],
  helpers:['tools/cargo-build.sh','tools/pdf-preview','tools/desktop','tools/voice','tools/contacts','tools/garmin','tools/reminders','tools/markets','tools/knowledge','tools/models','tools/secret-exec'],
  ...Object.fromEntries(['activity-filter','file-search','folder-index'].map(n=>[n,['tools/'+n]])),
};
const skip = new Set(['node_modules','target','__pycache__','recordings','dist','test.mjs']);
async function digest(root, paths) {
  const hash=createHash('sha256');
  async function visit(rel) {
    const file=join(root,rel);
    const stat=await lstat(file).catch(e=>{ if(e.code!=='ENOENT') throw e; });
    if(!stat) return;
    if(stat.isSymbolicLink()) throw Error('Unexpected symlink in application sources');
    if(stat.isDirectory()) {
      for(const name of (await readdir(file)).sort()) {
        if(name.startsWith('.') || skip.has(name) || name.endsWith('.test.mjs') ||
          (name==='bin' && rel.startsWith('tools/')) || name.endsWith('.onnx')) continue;
        await visit(rel+'/'+name);
      }
    } else if(stat.isFile()) {
      const data=await readFile(file);
      hash.update(rel+'\0'+(stat.mode&0o111)+'\0'+data.length+'\0').update(data);
    }
  }
  for (const rel of paths) await visit(rel);
  return hash.digest('hex');
}

async function checkout(root) {
  if(!await lstat(join(root,'.git')).catch(()=>null)) return {revision:null,dirty:null};
  const git=async args=>(await run('/usr/bin/git',['--no-optional-locks','-c','core.fsmonitor=false',...args],{cwd:root,timeout:4000})).stdout.trim();
  const revision=await git(['rev-parse','--verify','HEAD']);
  return {revision,dirty:!!await git(['status','--porcelain','--untracked-files=normal'])};
}

export async function identify(root=repository) {
  const [git, groups, releases, manifest] = await Promise.all([
    checkout(root).catch(()=>({revision:null,dirty:null})),
    Promise.all(Object.entries(roots).map(async ([name,paths])=>[name,await digest(root,paths)])),
    history(join(root,'releases')),readFile(join(root,'package.json'),'utf8')
  ]);
  const components=Object.fromEntries(groups);
  const version=JSON.parse(manifest).version;
  const source=createHash('sha256').update(JSON.stringify(components)).digest('hex');
  const released=releases.find(r=>r.source===source && r.version===version);
  return {version,number:released?.number??null,latest:releases.at(-1)?.number??0,
    source,components,...git,builtAt:new Date().toISOString()};
}

if(import.meta.main) console.log(JSON.stringify(await identify()));
