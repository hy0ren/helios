import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pullRevision } from './pull-review.ts';
import { changedLines, reviewHash } from './pull-drafts.ts';

const maxRevisions=4, maxFiles=3000, maxBytes=900_000;
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const hash=/^[a-f0-9]{64}$/;
type ViewedFile = { path:string; revision:string; identity?:string };
type PullFile = { blob?:string; previous?:string; status:string; additions:number; deletions:number; patch:string };

export function pullFileIdentity(file:PullFile,anchors=changedLines(file.patch)) {
  const additions=anchors.filter(line=>line.side==='right').length;
  if (!file.blob || !/^[a-f0-9]{40}$/.test(file.blob) || !anchors.length
    || additions!==file.additions || anchors.length-additions!==file.deletions) return;
  return reviewHash([file.blob,file.previous ?? null,file.status,file.patch]);
}

export function pullViewedStore(dataDir:string) {
  const path=(link:string)=>join(dataDir,'pull-viewed-'+digest(link)+'.json');
  async function read(link:string):Promise<ViewedFile[]> {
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
      const saved=JSON.parse(data.toString('utf8',0,offset));
      if(saved?.version===2 && Array.isArray(saved.files) && saved.files.length<=maxFiles
        && saved.files.every((file:ViewedFile)=>file && typeof file.path==='string' && hash.test(file.path)
          && typeof file.revision==='string' && pullRevision.test(file.revision)
          && (file.identity===undefined || typeof file.identity==='string' && hash.test(file.identity)))) return saved.files;
      if(!Array.isArray(saved)||saved.length>maxRevisions||saved.some(row=>!row||typeof row.revision!=='string'
        ||!pullRevision.test(row.revision)||!Array.isArray(row.files)||row.files.length>maxFiles
        ||row.files.some((key:unknown)=>typeof key!=='string'||!hash.test(key))))throw Error('Invalid saved review progress');
      const files=new Map<string,ViewedFile>();
      for(const row of [...saved].reverse())for(const path of row.files){
        files.delete(path);
        files.set(path,{path,revision:row.revision});
      }
      return [...files.values()].slice(-maxFiles);
    }catch{throw Error('Could not read pull request review progress');}
    finally{await file.close();}
  }
  return {
    async status(link:string,revision:string):Promise<(path:string,identity?:string)=>'viewed'|'changed'|'unviewed'> {
      const files=new Map((await read(link)).map(file=>[file.path,file]));
      return (path,identity)=>{
        const previous=files.get(digest(path));
        if(!previous)return 'unviewed';
        if(previous.revision===revision)return 'viewed';
        if(!identity||!previous.identity)return 'unviewed';
        return previous.identity===identity ? 'viewed' : 'changed';
      };
    },
    async mark(link:string,revision:string,file:string,viewed:boolean,identity?:string) {
      if(!pullRevision.test(revision) || identity!==undefined && !hash.test(identity))throw Error('Invalid pull request revision');
      const rows=await read(link), key=digest(file), current=rows.find(item=>item.path===key);
      if(viewed ? current?.revision===revision && current.identity===identity : !current)return {viewed};
      const files=rows.filter(item=>item.path!==key);
      if(viewed)files.push({path:key,revision,identity});
      const next={version:2,files:files.slice(-maxFiles)};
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
