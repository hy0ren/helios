import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pullRevision } from './pull-review.ts';

const maxRevisions=4, maxFiles=3000, maxBytes=900_000;
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
type Revision = { revision:string; files:string[] };

export function pullViewedStore(dataDir:string) {
  const path=(link:string)=>join(dataDir,'pull-viewed-'+digest(link)+'.json');
  async function read(link:string):Promise<Revision[]> {
    const file=await open(path(link),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw Error('Could not read pull request review progress');
    });
    if(!file)return [];
    try{
      const info=await file.stat();
      if(!info.isFile()||info.size>maxBytes)throw Error('Invalid saved review progress');
      const data=Buffer.alloc(info.size+1);
      let offset=0;
      while(offset<data.length){
        const {bytesRead}=await file.read(data,offset,data.length-offset,null);
        if(!bytesRead)break;
        offset+=bytesRead;
      }
      if(offset!==info.size)throw Error('Invalid saved review progress');
      const rows=JSON.parse(data.toString('utf8',0,offset));
      if(!Array.isArray(rows)||rows.length>maxRevisions||rows.some(row=>!row||typeof row.revision!=='string'
        ||!pullRevision.test(row.revision)||!Array.isArray(row.files)||row.files.length>maxFiles
        ||row.files.some((key:unknown)=>typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))))throw Error('Invalid saved review progress');
      return rows;
    }catch{throw Error('Could not read pull request review progress');}
    finally{await file.close();}
  }
  return {
    async viewed(link:string,revision:string):Promise<(path:string)=>boolean> {
      const files=new Set((await read(link)).find(item=>item.revision===revision)?.files);
      return file=>files.has(digest(file));
    },
    async mark(link:string,revision:string,file:string,viewed:boolean) {
      if(!pullRevision.test(revision))throw Error('Invalid pull request revision');
      const rows=await read(link), key=digest(file), current=rows.find(item=>item.revision===revision);
      const files=new Set(current?.files);
      if(files.has(key)===viewed)return {viewed};
      if(viewed)files.add(key);else files.delete(key);
      if(files.size>maxFiles)throw Error('This revision has reached the saved file limit');
      const revisions=rows.filter(item=>item.revision!==revision);
      const next=files.size?[{revision,files:[...files]},...revisions].slice(0,maxRevisions):revisions;
      const filePath=path(link), temp=filePath+'.'+randomUUID()+'.tmp';
      try{
        await writeFile(temp,JSON.stringify(next),{flag:'wx',mode:0o600});
        await rename(temp,filePath);
      }catch{
        await unlink(temp).catch(()=>{});
        throw Error('Could not save pull request review progress');
      }
      return {viewed};
    },
  };
}
