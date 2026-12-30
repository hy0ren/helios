import { dirname } from 'node:path';
import type { Sensitivity } from './types.ts';
import { tool } from './types.ts';
import { noteTitle } from '../../index-db.ts';
import type { Note } from '../../vault.ts';
import { sensitivityOf, strictest } from '../../router.ts';
export interface VaultBroker { root:string; resolve(path:string):Promise<string>; read(path:string):Promise<Note>; sensitivityFor(path:string):Promise<Sensitivity> }
export interface SearchIndex { search(q:string):unknown[] }

// About 240 characters around the first query word, without cutting a surrogate pair.
function snippet(body:string,q:string){
 const words=q.match(/[\p{L}\p{N}]+/gu);
 const at=words?body.search(new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})`,'iu')):-1;
 const start=Math.max(0,at-80);
 return body.slice(start,start+240).replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g,'');
}

export function vaultTool(vault?:VaultBroker,index?:SearchIndex){return tool('vault_search','read',{properties:{q:{type:'string'}},required:['q']},async(i)=>{if(i.q.length>2000)throw new Error('Query too long');},async(i,c)=>{
 if(!vault||!index)throw new Error('Vault search unavailable');
 let sensitivity:Sensitivity='cloud';const sources=[];
 for(const row of index.search(i.q).slice(0,200)){
  if(!row||typeof row!=='object'||typeof (row as any).path!=='string')throw new Error('Invalid vault result');
  const path:string=(row as any).path;
  // Memories and suggestions reach a model through memory.recall or not at all.
  if(/^system\/memory\//i.test(path))continue;
  // The index lags the files and only says where to look. A note that fails to open in any way is left out,
  // without its error: that names the path, which can itself be private.
  try{
   await vault.resolve(path);
   const note=await vault.read(path);
   // Read the level after the text, and apply the rule for attached notes too: no level of its own means local.
   const level=strictest(await vault.sensitivityFor(path),sensitivityOf([note]));
   sensitivity=strictest(sensitivity,level);
   sources.push({path,title:noteTitle(note),folder:dirname(path),snippet:snippet(note.body,i.q),sensitivity:level});
  }catch{}
 }
 await c.onSensitivity?.(sensitivity);
 return {ok:true,output:JSON.stringify(sources),sources,sensitivity};
});}
