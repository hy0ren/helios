import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pullRevision } from './pull-review.ts';

type Anchor = { side:'left'|'right'; line:number };
export type PullDraft = Anchor & { revision:string; path:string; previous?:string; text:string };
export type DraftInput = Anchor & { revision:string; path:string; page:number; text:string };

export function hostedPatchAnchors(patch:string) {
  const header=patch.startsWith('diff --git ')?patch.indexOf('\n@@ ')+1:0;
  const first=header?patch.slice(0,header).split('\n').length-1:0;
  return changedLines(patch.slice(header)).map(anchor=>({...anchor,row:anchor.row+first}));
}

export function changedLines(patch:string) {
  const rows=patch.split('\n');
  if(rows.at(-1)==='')rows.pop();
  if(rows.length>3000)return [];
  const anchors:(Anchor & { row:number })[]=[];
  let left=0,right=0,leftCount=0,rightCount=0;
  for(const [row,value] of rows.entries()){
    const header=/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(value);
    if(header){
      if(leftCount||rightCount)return [];
      left=Number(header[1]); leftCount=Number(header[2]??1);
      right=Number(header[3]); rightCount=Number(header[4]??1);
      if(![left,right,leftCount,rightCount,left+leftCount,right+rightCount].every(Number.isSafeInteger)
        ||leftCount&&!left||rightCount&&!right)return [];
    }else if(value==='\\ No newline at end of file'){
      continue;
    }else if(value[0]==='-'&&leftCount){
      anchors.push({row,side:'left',line:left++}); leftCount--;
    }else if(value[0]==='+'&&rightCount){
      anchors.push({row,side:'right',line:right++}); rightCount--;
    }else if(value[0]===' '&&leftCount&&rightCount){
      left++; right++; leftCount--; rightCount--;
    }else return [];
  }
  return leftCount||rightCount ? [] : anchors;
}

const limit=100, maxBytes=2_000_000;
export const reviewHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const draftFingerprint=(draft:PullDraft)=>reviewHash([draft.revision,draft.path,draft.previous??null,draft.side,draft.line,draft.text]);
const isPath=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=4096&&!value.includes('\0');
export function validDraft(draft:PullDraft) {
  return !!draft&&typeof draft.revision==='string'&&pullRevision.test(draft.revision)&&isPath(draft.path)
    &&(draft.previous===undefined||isPath(draft.previous))&&(draft.side==='left'||draft.side==='right')
    &&Number.isSafeInteger(draft.line)&&draft.line>0&&typeof draft.text==='string'&&draft.text.length<=4000;
}

export function pullDraftStore(dataDir:string) {
  const path=(id:string,link:string)=>join(dataDir,'pull-drafts-'+createHash('sha256').update(id+'\0'+link).digest('hex')+'.json');
  async function list(id:string,link:string):Promise<PullDraft[]> {
    const file=await open(path(id,link),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw Error('Could not read pull request drafts');
    });
    if(!file)return [];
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
      const rows=JSON.parse(data.toString('utf8',0,offset));
      if(!Array.isArray(rows)||rows.length>limit||!rows.every(validDraft))throw Error();
      return rows;
    }catch{throw Error('Could not read pull request drafts');}
    finally{await file.close();}
  }
  async function write(id:string,link:string,rows:PullDraft[]){
    const contents=JSON.stringify(rows);
    if(rows.length>limit||Buffer.byteLength(contents)>maxBytes)throw Error('This pull request has reached the draft limit');
    const file=path(id,link), temp=file+'.'+randomUUID()+'.tmp';
    try{
      await writeFile(temp,contents,{flag:'wx',mode:0o600});
      await rename(temp,file);
    }catch{
      await unlink(temp).catch(()=>{});
      throw Error('Could not save pull request draft');
    }
  }
  return {
    list,
    async save(id:string,link:string,draft:PullDraft){
      const rows=(await list(id,link)).filter(row=>row.revision!==draft.revision||row.path!==draft.path
        ||row.side!==draft.side||row.line!==draft.line);
      if(draft.text)rows.push(draft);
      await write(id,link,rows);
    },
    async removeSubmitted(id:string,link:string,submitted:readonly string[]){
      const fingerprints=new Set(submitted);
      await write(id,link,(await list(id,link)).filter(row=>!fingerprints.has(draftFingerprint(row))));
    },
  };
}
