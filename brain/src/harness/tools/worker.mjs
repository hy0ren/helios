import { constants, createReadStream, createWriteStream, lstatSync, renameSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { open, opendir, writeFile, rename, unlink, readdir, lstat, realpath } from 'node:fs/promises';
import { dirname, join, relative, matchesGlob } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const MAX_BYTES = 2_000_000;
const PROJECT_FILE_BYTES = 512 * 1024;
let request = '';
for await (const chunk of process.stdin) {
 request += chunk;
 if (request.length > 3_000_000) throw new Error('Tool input too large');
}
const { name, input, target, base, protectedPaths, policy } = JSON.parse(request);
const readPatterns = policy.readPatterns.map(pattern => new RegExp(pattern));
const writePatterns = policy.writePatterns.map(pattern => new RegExp(pattern));
const within = (root, path) => path === root || path.startsWith(root + '/');
function allowed(path, write = false) {
 if (readPatterns.some(pattern => pattern.test(path)) || protectedPaths.some(root => within(root, path)) || write && writePatterns.some(pattern => pattern.test(path))) throw new Error('Outside the working folder');
}
async function safe(path, write = false) {
 allowed(path, write);
 const canonical = await realpath(path);
 allowed(canonical, write);
 return canonical;
}
async function* lines(path) {
 const stream = createReadStream(path, { highWaterMark: 8192, encoding: 'utf8' });
 let bytes = 0, pending = '';
 try {
  for await (const chunk of stream) {
   bytes += Buffer.byteLength(chunk);
   if (bytes > MAX_BYTES) throw new Error('File exceeds 2000000-byte inspection budget');
   pending += chunk;
   let newline;
   while ((newline = pending.indexOf('\n')) !== -1) {
    yield pending.slice(0, newline).replace(/\r$/, '').slice(0, 16000);
    pending = pending.slice(newline + 1);
   }
  }
  if (pending) yield pending.slice(0, 16000);
 } finally { stream.destroy(); }
}
async function boundedRead(path) {
 const file = await open(path, 'r');
 try {
  const bytes = Buffer.alloc(MAX_BYTES + 1);
  let length = 0;
  while (length < bytes.length) {
   const result = await file.read(bytes, length, bytes.length - length, null);
   if (!result.bytesRead) break;
   length += result.bytesRead;
  }
  if (length > MAX_BYTES) throw new Error('File exceeds 2000000-byte edit budget');
  return bytes.subarray(0, length).toString('utf8');
 } finally { await file.close(); }
}
async function atomic(path, content) {
 const temp = join(dirname(path), '.helios-' + randomUUID() + '.tmp');
 try {
  await writeFile(temp, content, { flag: 'wx', mode: 0o600 });
  await rename(temp, path);
 } finally { await unlink(temp).catch(() => {}); }
}
let visited = 0;
async function* walk(dir) {
 for (const entry of await readdir(dir, { withFileTypes: true })) {
  if (++visited > 20000) throw new Error('Directory inspection budget exceeded');
  const path = join(dir, entry.name);
  try { await safe(path); } catch { continue; }
  if (entry.isDirectory()) yield* walk(path);
  else if (entry.isFile()) yield path;
 }
}
async function projectView() {
 if (!within(base,target) || await safe(target) !== target) throw Error('Outside the working folder');
 if (input.kind === 'search' || input.kind === 'content') {
  const content = input.kind === 'content';
  const query = content ? input.q.toLowerCase() : input.q.toLowerCase().replace(/^\.\//,''), pending = [target], matches = [];
  let bytesScanned = 0;
  const excluded = /^(?:\.git|\.helios|node_modules|vendor|dist|build|coverage|\.next|\.cache|__pycache__|\.venv)$/i;
  let scanned = 0, capped = false, stop = false;
  while (pending.length && !stop) {
   const dir = pending.pop();
   try {
    if (await safe(dir) !== dir) continue;
    const directory = await opendir(dir);
    for await (const entry of directory) {
     if (++scanned > 10_000) { capped = stop = true; break; }
     if (/[\u0000-\u001f\u007f-\u009f\ufffd]/u.test(entry.name) || excluded.test(entry.name)) continue;
     const child = join(dir, entry.name);
     try {
      allowed(child);
      if (entry.isDirectory()) { if (await safe(child) === child) pending.push(child); }
      else if (entry.isFile()) {
       const path = relative(base, child), lower = path.toLowerCase();
       if (path.length>2048 || !content && !lower.includes(query)) continue;
       const info = await lstat(child);
       if (!info.isFile() || info.nlink !== 1 || await safe(child) !== child) continue;
       if (!content) matches.push(path);
       else {
        if (info.size > PROJECT_FILE_BYTES) { capped = true; continue; }
        if (bytesScanned + info.size > 5_000_000) { capped = stop = true; break; }
        const file = await open(child, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
         const stat = await file.stat();
         if (!stat.isFile() || stat.nlink !== 1 || await safe(child) !== child) continue;
         if (stat.size > PROJECT_FILE_BYTES) { capped = true; continue; }
         const bytes = Buffer.alloc(stat.size + 1);
         let length = 0;
         while (length < bytes.length) {
          const part = await file.read(bytes,length,bytes.length-length,null);
          if (!part.bytesRead) break;
          length += part.bytesRead;
         }
         bytesScanned += length;
         if (length > stat.size) { capped = true; continue; }
         if (bytesScanned > 5_000_000) { capped = stop = true; break; }
         const data = bytes.subarray(0,length);
         if (data.includes(0)) continue;
         let text;
         try { text = new TextDecoder('utf-8',{fatal:true}).decode(data); } catch { continue; }
         if (await safe(child) !== child) continue;
         const lines = text.split('\n');
         for (let index = 0; index < lines.length; index++) {
          const line = lines[index].replace(/\r$/, '');
          if (line.toLowerCase().includes(query)) matches.push({path,line:index+1,text:line});
          if (matches.length > 20) { capped = stop = true; break; }
         }
        } finally { await file.close(); }
        if (stop) break;
       }
      }
     } catch { /* Inaccessible or protected paths are omitted. */ }
    }
    if (await safe(dir) !== dir) throw Error('Outside the working folder');
   } catch { /* Inaccessible folders are omitted. */ }
  }
  /* Every match in walk order: the brain ranks, sorts and trims them (filesystem.ts), for this worker and the Rust one alike. */
  return content ? {matches,capped} : {paths:matches,capped};
 }
 if (input.kind === 'directory') {
  const directory = await opendir(target), entries = [];
  let scanned = 0, capped = false;
  for await (const entry of directory) {
   if (++scanned > 10_000) { capped = true; break; }
   if (!entry.isDirectory() && !entry.isFile() || entry.name.includes('\ufffd')) continue;
   const child = join(target,entry.name);
   try { allowed(child); } catch { continue; }
   entries.push({ name:entry.name,kind:entry.isDirectory()?'directory':'file' });
  }
  if (await safe(target) !== target) throw Error('Outside the working folder');
  const compareNames = new Intl.Collator('en',{numeric:true}).compare;
  entries.sort((a,b)=>a.kind.localeCompare(b.kind)||compareNames(a.name,b.name)||(a.name > b.name)-(a.name < b.name));
  const offset = input.offset ?? 0, end = offset+200;
  return {entries:entries.slice(offset,end),more:end<entries.length,capped};
 }
 return (await readProjectFile()).view;
}
const fileStamp = info => [info.dev,info.ino,info.mode,info.nlink,info.uid,info.gid,info.size,info.mtimeNs,info.ctimeNs].join(':');
const fileRevision = (info,bytes) => createHash('sha256').update(fileStamp(info)+'\0').update(bytes).digest('hex');
const invalidText = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u;
const changed = () => Error('The file changed on disk. Reopen it to review the latest version.');
async function copyProjectPreview() {
 if (!within(base,target) || await safe(target)!==target) throw Error('Outside the working folder');
 const file=await open(target,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
 try {
  const info=await file.stat({bigint:true});
  if (!info.isFile() || info.nlink!==1n) throw Error('Only regular project files can be previewed');
  if (info.size>BigInt(input.limit)) throw Error('File exceeds the preview size limit');
  const size=Number(info.size);
  const source=file.createReadStream({start:0,end:size,autoClose:false});
  await pipeline(source,createWriteStream(join(process.env.TMPDIR,'preview.bin'),{flags:'wx',mode:0o600}));
  if (source.bytesRead!==size || await safe(target)!==target || fileStamp(await lstat(target,{bigint:true}))!==fileStamp(info)) throw changed();
  return size;
 } finally { await file.close(); }
}
async function readProjectFile(write = false) {
 if (!within(base,target) || await safe(target,write) !== target) throw Error('Outside the working folder');
 const file = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
 try {
  const info = await file.stat({bigint:true});
  if (!info.isFile() || info.nlink !== 1n) throw Error('Only regular project files can be previewed');
  if (/\.(pdf|zip)$/i.test(target)) return {info,view:{binary:true,truncated:info.size>BigInt(PROJECT_FILE_BYTES)}};
  const bytes = Buffer.alloc(PROJECT_FILE_BYTES + 1);
  let length = 0;
  while (length < bytes.length) {
   const { bytesRead } = await file.read(bytes,length,bytes.length-length,null);
   if (!bytesRead) break;
   length += bytesRead;
  }
  if (await safe(target,write) !== target) throw Error('Outside the working folder');
  if (fileStamp(await lstat(target,{bigint:true})) !== fileStamp(info)) throw changed();
  const truncated = length === bytes.length, preview = bytes.subarray(0,Math.min(length,bytes.length-1));
  if (!preview.includes(0)) {
   try {
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(preview,{stream:truncated});
    const crlf=text.includes('\r\n'), rest=crlf ? text.replaceAll('\r\n','') : text;
    const editable=!truncated && info.uid===BigInt(process.getuid()) && !(info.mode&0o7000n) &&
     Boolean(info.mode&0o200n) && !invalidText.test(text) && !rest.includes('\r') && !(crlf && rest.includes('\n'));
    return {info,crlf,bom:text.startsWith('\ufeff'),view:{text:text.replace(/^\ufeff/,''),binary:false,truncated,
     ...(editable ? {revision:fileRevision(info,preview)} : {})}};
   }
   catch { /* Bytes that are not UTF-8 are treated as binary. */ }
  }
  return {info,view:{binary:true,truncated}};
 } finally { await file.close(); }
}
async function saveProjectFile() {
 const {info,view,crlf,bom}=await readProjectFile(true);
 if (!view.revision || view.revision!==input.revision) throw changed();
 if (typeof input.text!=='string' || !input.text.isWellFormed() || invalidText.test(input.text) || input.text.includes('\r')) {
  throw Error('Enter valid UTF-8 text with standard line breaks');
 }
 const bytes=Buffer.from((bom?'\ufeff':'')+(crlf ? input.text.replaceAll('\n','\r\n') : input.text));
 if (bytes.length>PROJECT_FILE_BYTES) throw Error('File exceeds the 512 KiB edit limit');
 if (input.preview) return view.revision;
 const temp=join(dirname(target),'.helios-'+randomUUID()+'.tmp');
 const file=await open(temp,'wx',0o600);
 let replaced=false;
 try {
  if ((await file.stat({bigint:true})).gid!==info.gid) await file.chown(Number(info.uid),Number(info.gid));
  await file.writeFile(bytes);
  await file.chmod(Number(info.mode&0o777n));
  await file.sync();
  const replacement=await file.stat({bigint:true});
  if (await safe(target,true)!==target || fileStamp(lstatSync(target,{bigint:true}))!==fileStamp(info) ||
      fileStamp(lstatSync(temp,{bigint:true}))!==fileStamp(replacement)) throw changed();
  renameSync(temp,target);
  replaced=true;
  return fileRevision(await file.stat({bigint:true}),bytes);
 } finally {
  await file.close();
  if (!replaced) await unlink(temp).catch(()=>{});
 }
}
async function run() {
 allowed(target, name === 'write_file' || name === 'edit_file');
 if (name === 'project_files') return {ok:true,output:'',view:await projectView()};
 if (name === 'project_preview') return {ok:true,output:'',size:await copyProjectPreview()};
 if (name === 'project_save') return {ok:true,output:'',revision:await saveProjectFile()};
 if (name === 'read_file') {
  let n = 0, chars = 0;
  const output = [];
  for await (const line of lines(target)) {
   n++;
   if (n < (input.offset ?? 1)) continue;
   chars += line.length;
   if (chars > 1_000_000) { output.push('[output truncated]'); break; }
   output.push(`${n}: ${line}`);
   if (output.length === (input.limit ?? 2000)) break;
  }
  return { ok: true, output: output.join('\n') };
 }
 if (name === 'write_file') {
  const added = await lstat(target).then(()=>false,error=>error.code==='ENOENT');
  await atomic(target, input.content);
  return { ok: true, output: 'Written ' + input.path, touched: [target],
   ...(added && input.path.length<=2048 ? {changes:[{path:input.path,status:'A'}]} : {}) };
 }
 if (name === 'edit_file') {
  const before = await boundedRead(target), count = before.split(input.old).length - 1;
  if (!count || count > 1 && !input.all) throw new Error(`${count} matches; use all for multiple matches`);
  const after = input.all ? before.replaceAll(input.old, () => input.new) : before.replace(input.old, () => input.new);
  await atomic(target, after);
  return { ok: true, output: 'Edited ' + input.path, touched: [target], before, after };
 }
 const output = [], files = (await lstat(target)).isDirectory() ? walk(target) : (async function* () { yield target; })();
 const regex = name === 'grep' ? new RegExp(input.pattern) : undefined;
 let chars = 0;
 for await (const file of files) {
  const path = relative(base, file);
  if (name === 'glob') {
   if (matchesGlob(path, input.pattern)) output.push(path);
  } else {
   if (input.glob && !matchesGlob(path, input.glob)) continue;
   let n = 0;
   for await (const line of lines(file)) {
    n++;
    if (line.includes('\0')) break;
    if (regex.test(line)) { output.push(`${path}:${n}: ${line}`); chars += line.length; }
    if (output.length === 200 || chars > 1_000_000) break;
   }
  }
  if (output.length === 200 || chars > 1_000_000) break;
 }
 return { ok: true, output: output.join('\n') };
}
try { process.stdout.write(JSON.stringify(await run())); }
catch (error) { process.stdout.write(JSON.stringify({ ok: false, output: error.message })); }
