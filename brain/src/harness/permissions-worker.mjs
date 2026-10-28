import {readFile,lstat,realpath,mkdir,open,rename,unlink} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const {cwd,folder,file,temp,rule}=JSON.parse(await readFile(join(dirname(fileURLToPath(import.meta.url)),'request.json'),'utf8'));
async function existing(path,directory=false){
 try{const s=await lstat(path);if(s.isSymbolicLink()||!(directory?s.isDirectory():s.isFile()))throw Error('Unsafe permission settings');if(await realpath(path)!==path)throw Error('Unsafe permission ancestor');return s;}catch(e){if(e.code==='ENOENT')return;throw e;}
}
try{
 if(await realpath(cwd)!==cwd)throw Error('Unsafe working folder');
 const parent=await existing(folder,true);
 if(!parent){if(rule===undefined){console.log('{}');process.exit(0);}await mkdir(folder,{mode:0o700});}
 await existing(folder,true);const info=await existing(file);
 if(info&&info.size>1_000_000)throw Error('Permission settings too large');
 let raw={};
 if(info){const handle=await open(file,'r');try{const data=Buffer.alloc(1_000_001);let count=0;while(count<data.length){const {bytesRead}=await handle.read(data,count,data.length-count,null);if(!bytesRead)break;count+=bytesRead;}if(count>1_000_000)throw Error('Permission settings too large');raw=JSON.parse(data.subarray(0,count).toString('utf8'));}finally{await handle.close();}}
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid permission settings');
 const settings=raw.permissions??raw;
 if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('Invalid permission settings');
 for(const key of ['allow','deny'])if(settings[key]!==undefined&&(!Array.isArray(settings[key])||settings[key].length>1000||settings[key].some(s=>typeof s!=='string'||s.length>1000)))throw Error('Invalid permission rules');
 if(rule!==undefined){
  const allow=[...new Set([...(settings.allow??[]),rule])];
  if(allow.length>1000)throw Error('Invalid permission rules');
  settings.allow=allow;
  const data=JSON.stringify(raw,null,2)+'\n';if(Buffer.byteLength(data)>1_000_000)throw Error('Permission settings too large');
  const handle=await open(temp,'wx',0o600);try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}
  await existing(folder,true);await existing(file);await rename(temp,file);
 }
 console.log(JSON.stringify(raw));
}catch(e){await unlink(temp).catch(()=>{});console.error(e.message);process.exitCode=1;}
