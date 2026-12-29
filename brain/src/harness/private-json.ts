import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { writeAtomic } from '../write-atomic.ts';

// `check` validates or converts the parsed value; whatever it throws becomes `failure`. A missing file is undefined.
export async function readPrivateJson<T>(path:string,maxBytes:number,failure:string,check:(value:any)=>T):Promise<T|undefined> {
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(error=>{
    if(error.code==='ENOENT')return null;
    throw Error(failure);
  });
  if(!file)return;
  try{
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
    return check(JSON.parse(data.toString('utf8',0,offset)));
  }catch{throw Error(failure);}
  finally{await file.close();}
}

export const writePrivateJson=(path:string,contents:string,failure:string)=>
  writeAtomic(path,contents,0o600).catch(()=>{throw Error(failure);});
