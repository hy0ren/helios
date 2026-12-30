import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const run=promisify(execFile);
const exists=path=>lstat(path).catch(error=>{if(error.code!=='ENOENT') throw error;});
const manifest=path=>join(path,'Contents/Resources/app/package.json');

async function identity(bundle) {
  await run('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{timeout:60000});
  const {stderr}=await run('/usr/bin/codesign',['-d','--verbose=4',bundle]);
  const hash=stderr.match(/^CDHash=([a-f0-9]+)$/mi)?.[1];
  if (!hash || !/^Identifier=com\.helios\.desktop$/m.test(stderr)) throw Error('Unexpected desktop signature.');
  return hash;
}

// RENAME_SWAP keeps the installed path valid even if the machine loses power.
async function exchange(a,b) {
  await run('/usr/bin/python3',['-I','-c',`import ctypes,sys,os
lib=ctypes.CDLL(None,use_errno=True)
if lib.renamex_np(os.fsencode(sys.argv[1]),os.fsencode(sys.argv[2]),2):
    raise OSError(ctypes.get_errno(),"Cannot exchange application bundles")`,a,b]);
}

export function createUpdates(dir,fingerprint=identity,swap=exchange) {
  const installed=join(dir,'Helios.app'), store=join(dir,'.helios-updates');
  const candidate=join(store,'Ready.app'), previous=join(store,'Previous.app');
  async function privateStore() {
    await mkdir(store,{recursive:true,mode:0o700});
    const stat=await lstat(store);
    if(!stat.isDirectory() || stat.uid!==process.getuid() || stat.mode&0o077) throw Error('The update directory must be private.');
  }
  async function checkBundle(path) {
    const stat=await lstat(path);
    if(!stat.isDirectory() || stat.uid!==process.getuid() || stat.mode&0o022) throw Error('Unsafe application bundle.');
    const hash=await fingerprint(path);
    if(!/^[0-9a-f]{40,64}$/.test(hash)) throw Error('Unknown application identity.');
    const pkg=JSON.parse(await readFile(manifest(path),'utf8'));
    if(pkg.heliosBuild!==true || pkg.name!=='helios-desktop-app' || !/^[0-9a-f]{64}$/.test(pkg.build?.source) ||
       typeof pkg.checkout!=='string' || !pkg.checkout.startsWith('/')) throw Error('Unrecognized application.');
    return {hash,pkg};
  }
  async function atomic(name,value) {
    const path=join(store,name),tmp=path+'.'+randomUUID();
    await writeFile(tmp,JSON.stringify(value),{flag:'wx',mode:0o600});
    await rename(tmp,path);
  }
  // Only the local build tool provisions a receipt. No renderer or network path can add one.
  async function trust(path) {
    await privateStore();
    const {hash,pkg}=await checkBundle(path);
    await atomic(hash+'.json',{source:pkg.build.source,checkout:pkg.checkout});
    return pkg;
  }
  async function verified(path) {
    await privateStore();
    const {hash,pkg}=await checkBundle(path);
    const receipt=join(store,hash+'.json'), stat=await exists(receipt);
    if(!stat?.isFile() || stat.mode&0o077 || stat.uid!==process.getuid()) throw Error('No trusted local build receipt.');
    const approved=JSON.parse(await readFile(receipt,'utf8'));
    if(approved.source!==pkg.build.source || approved.checkout!==pkg.checkout) throw Error('Build identity changed.');
    return pkg;
  }
  const lock=join(store,'.installing'), journal=join(store,'recovery.json');
  async function recover() {
    await privateStore();
    const owner=await exists(lock);
    if (owner) {
      if (!owner.isFile() || owner.uid!==process.getuid() || owner.mode&0o077) throw Error('Invalid installer lock.');
      const pid=Number(await readFile(lock,'utf8'));
      if (!Number.isSafeInteger(pid) || pid<1) throw Error('Invalid installer process.');
      try { process.kill(pid,0); return false; }
      catch (error) { if(error.code!=='ESRCH') throw error; }
    }
    if (!owner && !await exists(journal)) return true;
    const guard=join(store,'.recovering');
    await mkdir(guard,{mode:0o700});
    try {
      const current=await exists(lock);
      if (current?.ino!==owner?.ino) return false;
      if (await exists(journal)) {
        const {action,before,after}=JSON.parse(await readFile(journal,'utf8'));
        const path=action==='install'?candidate:previous;
        await verified(installed);
        const active=await fingerprint(installed);
        if(active!==before) {
          if(active!==after || (await fingerprint(path))!==before) throw Error('Cannot confirm the previous installation.');
          await verified(path);
          await swap(installed,path);
        }
        await rm(journal);
      }
      if (owner) await rm(lock);
      return true;
    } finally { await rm(guard,{recursive:true}); }
  }
  async function exclusive(fn) {
    if(!await recover()) throw Error('Another update is already running.');
    try { await writeFile(lock,String(process.pid),{flag:'wx',mode:0o600}); }
    catch(e) {
      if(e.code!=='EEXIST') throw e;
      throw Error('Another update is already running.');
    }
    try { return await fn(); } finally { await rm(lock,{force:true}); }
  }
  async function prepare(path) {
    return exclusive(async()=>{
      const pkg=await trust(path);
      if(await exists(candidate)) {
        await verified(candidate);
        await swap(path,candidate);
      } else await rename(path,candidate);
      return pkg;
    });
  }
  async function inspect() {
    const current=await verified(installed);
    const other=async path=>{
      if(!await exists(path)) return null;
      const pkg=await verified(path);
      if(resolve(current.checkout)!==resolve(pkg.checkout)) throw Error('Build belongs to a different checkout.');
      return pkg.build;
    };
    return {installed:current.build,candidate:await other(candidate),previous:await other(previous)};
  }
  async function activate() {
    await verified(installed);
    await atomic('active',{enabled:true});
  }
  async function apply(action,restart,expected) {
    return exclusive(async()=>{
      if(!['install','rollback'].includes(action)) throw Error('Unknown update action.');
      const status=await inspect(), path=action==='install'?candidate:previous;
      const next=action==='install'?status.candidate:status.previous;
      if(!next || expected && expected!==next.source) throw Error('The selected build has changed. Check again.');
      await activate();
      await atomic('recovery.json',{action,before:await fingerprint(installed),after:await fingerprint(path)});
      await swap(installed,path);
      try {
        const pkg=await verified(installed);
        if(pkg.build.source!==next.source) throw Error('Installed build changed.');
        await restart(next);
        await rm(journal);
      } catch(error) {
        await swap(installed,path);
        await rm(journal,{force:true});
        throw error;
      }
      if(action==='install') {
        if(status.previous) await swap(path,previous);
        else await rename(path,previous);
        if(status.previous) await rm(path,{recursive:true,force:true});
      }
      return next;
    });
  }
  return {installed,store,candidate,previous,trust,verified,prepare,inspect,apply,activate,recover};
}
