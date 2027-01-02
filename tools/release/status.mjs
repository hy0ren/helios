import { createHash, randomUUID } from 'node:crypto';
import { readFile, lstat, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { identify, repository } from './build.mjs';
import { history } from './ledger.mjs';

const crates=['activity-filter','file-search','folder-index'];
async function checksum(file) {
  if (!(await lstat(file)).isFile()) throw Error('Expected a regular file');
  return createHash('sha256').update(await readFile(file)).digest('hex');
}
export async function stampHelper(root,name,file) {
  if (!crates.includes(name)) throw Error('Unknown helper');
  const manifest=await readFile(join(root,'tools',name,'Cargo.toml'),'utf8');
  const version=manifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  if (!version) throw Error('Missing helper version');
  const stamp={version,source:(await identify(root)).components[name],digest:await checksum(file),builtAt:new Date().toISOString()};
  const tmp=file+'.'+randomUUID()+'.tmp';
  await writeFile(tmp,JSON.stringify(stamp),{flag:'wx',mode:0o600});
  await rename(tmp,file+'.build.json');
}

async function helper(root,name,source) {
  const file=join(root,'tools',name,'bin','helios-'+name);
  const digest=await checksum(file).catch(()=>null);
  if(!digest) return {name,state:'missing'};
  try {
    const receipt=JSON.parse(await readFile(file+'.build.json','utf8'));
    const state=receipt.digest!==digest?'changed':receipt.source!==source?'stale':'current';
    return {name,state,version:receipt.version,builtAt:receipt.builtAt};
  } catch { return {name,state:'unknown'}; }
}

export async function releaseStatus(running,root=repository,appDir=join(root,'app/dist')) {
  const [available,ui,releases]=await Promise.all([
    identify(root),readFile(join(appDir,'build.json'),'utf8').then(text=>JSON.parse(text)).catch(()=>null),
    history(join(root,'releases'))
  ]);
  const pending=[];
  for (const [name,stamp] of [['brain',running],['ui',ui]]) {
    if((available.number && stamp?.number!==available.number) || stamp?.components?.[name]!==available.components[name] || stamp?.components?.shared!==available.components.shared) pending.push(name);
  }
  const helpers=await Promise.all(crates.map(name=>helper(root,name,available.components[name])));
  return {running,ui,available,pending,helpers,releases:releases.reverse()};
}

if(import.meta.main) await stampHelper(repository,process.argv[2],process.argv[3]);
