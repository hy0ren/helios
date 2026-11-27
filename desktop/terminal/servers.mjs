import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const options = {encoding:'utf8',timeout:2500,maxBuffer:1024*1024};
const pidLimit = 512;

export function projectProcessOwners(text, roots) {
  const children = new Map();
  for (const line of text.split('\n')) {
    const [pid,parent] = line.trim().split(/\s+/).map(Number);
    if (!Number.isSafeInteger(pid) || pid<2 || !Number.isSafeInteger(parent) || parent<1) continue;
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(pid);
  }
  const owners = new Map(roots);
  const queue = [...owners.keys()];
  for (let index=0; index<queue.length && owners.size<pidLimit; index++) {
    const pid = queue[index];
    for (const child of children.get(pid) || []) {
      if (owners.has(child)) continue;
      owners.set(child,owners.get(pid));
      queue.push(child);
      if (owners.size>=pidLimit) break;
    }
  }
  return owners;
}

export function projectServerRows(text, owners, brainPort=process.env.HELIOS_PORT) {
  const found = new Map();
  let shell, family;
  for (const field of text.split('\n')) {
    const tag = field[0], value = field.slice(1);
    if (tag==='p') { shell=owners.get(Number(value)); family=undefined; }
    else if (tag==='f') family=undefined;
    else if (tag==='t') family=value;
    else if (tag==='n' && shell && (family==='IPv4' || family==='IPv6')) {
      const match = /^(\*|0\.0\.0\.0|127\.0\.0\.1|\[::\]|\[::1\]):(\d{1,5})$/.exec(value);
      if (!match) continue;
      const port = Number(match[2]);
      if (port<1 || port>65535 || port===4100 || port===Number(brainPort)) continue;
      const host = family==='IPv6' ? '[::1]' : '127.0.0.1';
      const address = 'http://'+host+':'+port+'/';
      if (!found.has(address)) found.set(address,{address,port,shell});
    }
  }
  return [...found.values()].sort((a,b)=>a.port-b.port || a.address.localeCompare(b.address)).slice(0,48);
}

export async function findProjectServers(roots) {
  if (!roots.size) return [];
  const processTable = () => exec('/bin/ps',['-axo','pid=,ppid='],options).then(result=>result.stdout);
  const owners = projectProcessOwners(await processTable(),roots);
  const {stdout} = await exec('/usr/sbin/lsof',['-nP','-a','-p',[...owners.keys()].join(','),'-iTCP','-sTCP:LISTEN','-Fpftn'],options)
    .catch(error=>{
      if (error.code===1 && !error.stderr) return {stdout:error.stdout || ''};
      throw error;
    });
  if (!stdout) return [];
  const current = projectProcessOwners(await processTable(),roots);
  for (const [pid,shell] of owners) if (current.get(pid)!==shell) owners.delete(pid);
  return projectServerRows(stdout,owners);
}
