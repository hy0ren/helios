import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reviewHash } from './pull-drafts.ts';
import { pullRevision } from './pull-review.ts';

type GuideStop = {path:string;page:number;focus:boolean;note:string;anchor?:{side:'left'|'right';line:number}};
export type PullGuide = {revision:string;entries:GuideStop[];limited:boolean};
type SavedGuide = {guide:PullGuide;paths:string[]};
const maxBytes=65_536;
function valid(value:SavedGuide) {
  const guide=value?.guide, paths=value?.paths;
  return !!guide && typeof guide.revision==='string' && pullRevision.test(guide.revision) && typeof guide.limited==='boolean'
    && Array.isArray(paths) && paths.length<=160 && paths.every(path=>typeof path==='string' && path.length>0 && path.length<=4096 && !path.includes('\0'))
    && Array.isArray(guide.entries) && guide.entries.length>0 && guide.entries.length<=8 && guide.entries.every(stop=>
      stop && paths.includes(stop.path) && Number.isInteger(stop.page) && stop.page>=1 && stop.page<=4
      && (stop.anchor===undefined || stop.anchor && (stop.anchor.side==='left'||stop.anchor.side==='right')
        && Number.isSafeInteger(stop.anchor.line) && stop.anchor.line>0)
      && typeof stop.focus==='boolean' && typeof stop.note==='string' && !!stop.note.trim() && stop.note.length<=600 && !stop.note.includes('\0'));
}

export function pullGuideStore(dataDir:string) {
  const path=(id:string,cwd:string,link:string)=>join(dataDir,'pull-guide-'+reviewHash([id,cwd,link])+'.json');
  return {
    async read(id:string,cwd:string,link:string):Promise<SavedGuide|null> {
      const file=await open(path(id,cwd,link),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(error=>{
        if(error.code==='ENOENT')return null;
        throw Error('Could not read the saved review guide');
      });
      if(!file)return null;
      try {
        const info=await file.stat();
        if(!info.isFile()||info.size>maxBytes)throw Error();
        const data=Buffer.alloc(info.size+1);
        let offset=0;
        while(offset<data.length){
          const {bytesRead}=await file.read(data,offset,data.length-offset,null);
          if(!bytesRead)break;
          offset+=bytesRead;
        }
        if(offset!==info.size)throw Error();
        const saved=JSON.parse(data.toString('utf8',0,offset));
        if(!valid(saved))throw Error();
        return saved;
      } catch { throw Error('Could not read the saved review guide'); }
      finally { await file.close(); }
    },
    async save(id:string,cwd:string,link:string,saved:SavedGuide) {
      const contents=JSON.stringify(saved);
      if(!valid(saved)||Buffer.byteLength(contents)>maxBytes)throw Error('The review guide exceeds its save limits');
      const file=path(id,cwd,link), temporary=file+'.'+randomUUID()+'.tmp';
      try {
        await writeFile(temporary,contents,{flag:'wx',mode:0o600});
        await rename(temporary,file);
      } catch {
        await unlink(temporary).catch(()=>{});
        throw Error('Could not save the review guide');
      }
    },
  };
}
