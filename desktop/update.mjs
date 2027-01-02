import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const run=promisify(execFile);
const exists=path=>lstat(path).catch(error=>{if(error.code!=='ENOENT') throw error;});
const manifest=path=>join(path,'Contents/Resources/app/package.json');
const receiptId=/^[0-9a-f]{40,64}$/;

async function identity(bundle) {
  await run('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{timeout:60000});
  const {stderr}=await run('/usr/bin/codesign',['-d','--verbose=4',bundle]);
  const hash=stderr.match(/^CDHash=([a-f0-9]+)$/mi)?.[1];
  if (!hash || !/^Identifier=com\.helios\.desktop$/m.test(stderr)) throw Error('Unexpected desktop signature.');
  return hash;
}

// RENAME_SWAP keeps the installed path valid during an interruption.
async function exchange(a,b) {
  await run('/usr/bin/python3',['-I','-c',`import ctypes,sys,os
lib=ctypes.CDLL(None,use_errno=True)
if lib.renamex_np(os.fsencode(sys.argv[1]),os.fsencode(sys.argv[2]),2):
    raise OSError(ctypes.get_errno(),"Cannot exchange application bundles")`,a,b]);
}

// The helper's pipe closes when its parent dies, so the kernel releases its lock.
export async function acquireUpdateLock(path) {
  const child=spawn('/usr/bin/python3',['-I','-c',`import fcntl,os,stat,sys
fd=os.open(sys.argv[1],os.O_RDONLY|os.O_CREAT|os.O_NOFOLLOW|os.O_NONBLOCK,0o600)
info=os.fstat(fd)
if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.getuid() or info.st_mode & 0o077 or info.st_nlink!=1:
    sys.exit(2)
try:
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
except BlockingIOError:
    os.write(1,b"busy")
    sys.exit(0)
os.write(1,b"held")
os.read(0,1)
`,path],{stdio:['pipe','pipe','ignore']});
  child.stdin.on('error',()=>{});
  const closed=new Promise(ok=>child.once('close',ok));
  const state=await new Promise((ok,bad)=>{
    child.stdout.once('data',value=>ok(String(value)));
    child.once('error',bad);
    void closed.then(()=>bad(Error('Could not acquire a safe update lock.')));
  });
  if(state==='busy') { await closed; return null; }
  if(state!=='held') { child.stdin.end(); await closed; throw Error('Could not acquire a safe update lock.'); }
  return async()=>{ child.stdin.end(); await closed; };
}

async function syncDir(path) {
  const dir=await open(path,'r');
  try { await dir.sync(); } finally { await dir.close(); }
}

export function createUpdates(dir,fingerprint=identity,swap=exchange) {
  const installed=join(dir,'Helios.app'), store=join(dir,'.helios-updates');
  const candidate=join(store,'Ready.app'), previous=join(store,'Previous.app');
  const lease=join(store,'.update-lock'), legacyLock=join(store,'.installing');
  const journal=join(store,'recovery.json'), retired=join(store,'.Retired.app');
  async function privateStore() {
    await mkdir(store,{recursive:true,mode:0o700});
    const stat=await lstat(store);
    if(!stat.isDirectory() || stat.uid!==process.getuid() || stat.mode&0o077) throw Error('The update directory must be private.');
  }
  async function checkBundle(path) {
    const stat=await lstat(path);
    if(!stat.isDirectory() || stat.uid!==process.getuid() || stat.mode&0o022) throw Error('Unsafe application bundle.');
    const hash=await fingerprint(path);
    if(!receiptId.test(hash)) throw Error('Unknown application identity.');
    const pkg=JSON.parse(await readFile(manifest(path),'utf8'));
    if(pkg.heliosBuild!==true || pkg.name!=='helios-desktop-app' || !/^[0-9a-f]{64}$/.test(pkg.build?.source) ||
       typeof pkg.checkout!=='string' || !pkg.checkout.startsWith('/')) throw Error('Unrecognized application.');
    return {hash,pkg};
  }
  async function atomic(name,value) {
    const path=join(store,name),tmp=path+'.'+randomUUID();
    const file=await open(tmp,'wx',0o600);
    try {
      try { await file.writeFile(JSON.stringify(value)); await file.sync(); }
      finally { await file.close(); }
      await rename(tmp,path);
      await syncDir(store);
    } finally { await rm(tmp,{force:true}); }
  }
  // Only the local build tool provisions a receipt.
  async function trustBundle(path) {
    await privateStore();
    const {hash,pkg}=await checkBundle(path);
    await atomic(hash+'.json',{source:pkg.build.source,checkout:pkg.checkout});
    return {hash,pkg};
  }
  async function verifiedBundle(path) {
    await privateStore();
    const {hash,pkg}=await checkBundle(path);
    const receipt=join(store,hash+'.json'), stat=await exists(receipt);
    if(!stat?.isFile() || stat.mode&0o077 || stat.uid!==process.getuid()) throw Error('No trusted local build receipt.');
    const approved=JSON.parse(await readFile(receipt,'utf8'));
    if(approved.source!==pkg.build.source || approved.checkout!==pkg.checkout) throw Error('Build identity changed.');
    return {hash,pkg};
  }
  const trustedHash=async path=>(await verifiedBundle(path)).hash;
  const optionalHash=async path=>await exists(path) ? trustedHash(path) : null;
  const describe=({hash,pkg})=>({...pkg.build,artifact:hash});

  async function reserveLegacy() {
    const owner=await exists(legacyLock);
    if(owner) {
      if(!owner.isFile() || owner.uid!==process.getuid() || owner.mode&0o077) throw Error('Invalid installer lock.');
      const pid=Number(await readFile(legacyLock,'utf8'));
      if(!Number.isSafeInteger(pid) || pid<1) throw Error('Invalid installer process.');
      try { process.kill(pid,0); return false; }
      catch(error) { if(error.code!=='ESRCH') throw error; }
      await rm(legacyLock,{force:true});
    }
    const marker=legacyLock+'.'+randomUUID();
    await writeFile(marker,String(process.pid),{flag:'wx',mode:0o600});
    try { await link(marker,legacyLock); }
    catch(error) { if(error.code==='EEXIST') return false; throw error; }
    finally { await rm(marker,{force:true}); }
    return true;
  }

  async function completeInstall({before,previous:older}) {
    const [ready,backup]=await Promise.all([optionalHash(candidate),optionalHash(previous)]);
    if(backup===before) {
      if(ready===null) return;
      if(ready!==older) throw Error('Unexpected prepared bundle during rollback recovery.');
    } else {
      if(ready!==before || backup!==older) throw Error('Cannot verify the previous version.');
      if(older) await swap(candidate,previous);
      else { await rename(candidate,previous); return; }
    }
    await rm(retired,{recursive:true,force:true});
    await rename(candidate,retired);
  }

  async function reconcile() {
    const stat=await exists(journal);
    if(!stat) return;
    if(!stat.isFile() || stat.uid!==process.getuid() || stat.mode&0o077) throw Error('Invalid update journal.');
    const entry=JSON.parse(await readFile(journal,'utf8'));
    const {action,before,after,phase}=entry;
    if(!['install','rollback'].includes(action) || !receiptId.test(before) || !receiptId.test(after) ||
      ![undefined,'pending','confirmed'].includes(phase) ||
      (phase==='confirmed' && action==='install' && entry.previous!==null && !receiptId.test(entry.previous))) throw Error('Invalid update journal.');
    const active=await trustedHash(installed);
    if(phase==='confirmed') {
      if(active!==after) throw Error('Cannot verify the confirmed installation.');
      if(action==='install') await completeInstall(entry);
    } else if(active!==before) {
      const path=action==='install'?candidate:previous;
      if(active!==after || await trustedHash(path)!==before) throw Error('Cannot confirm the previous installation.');
      await swap(installed,path);
      await syncDir(dir);
    }
    await syncDir(store);
    await rm(journal);
    await syncDir(store);
    await rm(retired,{recursive:true,force:true}).catch(()=>{});
  }

  async function withLease(fn,unavailable) {
    await privateStore();
    const release=await acquireUpdateLock(lease);
    if(!release) return unavailable();
    let reserved=false;
    try {
      if(!(reserved=await reserveLegacy())) return unavailable();
      const abandoned=join(store,'.recovering');
      const stat=await exists(abandoned);
      if(stat?.isDirectory() && stat.uid===process.getuid() && !(stat.mode&0o077)) await rmdir(abandoned);
      await reconcile();
      return await fn();
    } finally {
      try { if(reserved) await rm(legacyLock,{force:true}); }
      finally { await release(); }
    }
  }
  const unavailable=()=>{ throw Error('Another update is already running.'); };
  const exclusive=fn=>withLease(fn,unavailable);
  const recover=()=>withLease(()=>true,()=>false);

  async function prepare(path) {
    return exclusive(async()=>{
      const bundle=await trustBundle(path);
      if(await exists(candidate)) {
        await verifiedBundle(candidate);
        await swap(path,candidate);
      } else await rename(path,candidate);
      await syncDir(store);
      return describe(bundle);
    });
  }
  async function status() {
    const current=await verifiedBundle(installed);
    const other=async path=>{
      if(!await exists(path)) return null;
      const bundle=await verifiedBundle(path);
      if(resolve(current.pkg.checkout)!==resolve(bundle.pkg.checkout)) throw Error('Build belongs to a different checkout.');
      return describe(bundle);
    };
    return {installed:describe(current),candidate:await other(candidate),previous:await other(previous)};
  }
  async function activate() {
    await verifiedBundle(installed);
    await atomic('active',{enabled:true});
  }
  async function apply(action,restart,expected) {
    return exclusive(async()=>{
      if(!['install','rollback'].includes(action)) throw Error('Unknown update action.');
      const state=await status(), path=action==='install'?candidate:previous;
      const next=action==='install'?state.candidate:state.previous;
      if(!next || (expected && expected!==next.artifact)) throw Error('The selected build has changed. Check again.');
      const before=state.installed.artifact, after=next.artifact;
      if(before===after) throw Error('The selected build is already installed.');
      const entry={action,before,after,previous:state.previous?.artifact ?? null};
      await activate();
      await atomic('recovery.json',{...entry,phase:'pending'});
      try {
        await swap(installed,path);
        await syncDir(dir);
        await syncDir(store);
        if(await trustedHash(installed)!==after) throw Error('Installed build changed.');
        await restart(next);
      } catch(error) {
        await reconcile();
        throw error;
      }
      await atomic('recovery.json',{...entry,phase:'confirmed'});
      await reconcile();
      return next;
    });
  }
  return {installed,store,candidate,previous,trust:async path=>(await trustBundle(path)).pkg,
    verified:async path=>(await verifiedBundle(path)).pkg,prepare,inspect:()=>exclusive(status),apply,activate,recover};
}
