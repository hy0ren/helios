import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Vault } from './vault.ts';
import { createQueue } from './queue.ts';
import { writeAtomic } from './write-atomic.ts';

type Item = {
  id:string; text:string; at:string; repeat:'once'|'daily'|'weekly'; thread?:string;
  paused:boolean; uncertain?:boolean;
};

// A claim is persisted before appending to Comms. A crash leaves a visible paused item.
export function createFollowUps(vault:Vault, now=Date.now) {
  const serial=createQueue();
  const path=()=>vault.resolve('System/Comms/follow-ups.json');
  async function list():Promise<Item[]> {
    const raw=await readFile(await path(),'utf8').catch((e:NodeJS.ErrnoException)=>{
      if (e.code==='ENOENT') return '[]';
      throw e;
    });
    const rows=JSON.parse(raw);
    if (!Array.isArray(rows) || rows.some(i=>!i || typeof i.text!=='string' || !Number.isFinite(Date.parse(i.at)) ||
      !['once','daily','weekly'].includes(i.repeat) || typeof i.paused!=='boolean')) throw Error('Unreadable follow-ups');
    return rows;
  }
  async function save(rows:Item[]) {
    const file=await path();
    await mkdir(dirname(file),{recursive:true,mode:0o700});
    await writeAtomic(file,JSON.stringify(rows));
  }
  return {
    list,
    apply:(input:unknown)=>serial(async()=>{
      if (!input || typeof input!=='object') throw Error('Choose a follow-up');
      const {action,id,text,at,repeat,thread}=input as Record<string,unknown>;
      const rows=await list();
      if (action==='create') {
        if (typeof text!=='string' || !text.trim() || text.length>2000 || typeof at!=='string' ||
            !Number.isFinite(Date.parse(at)) || Date.parse(at)<=now() ||
            (repeat!=='once' && repeat!=='daily' && repeat!=='weekly') ||
            (thread!==undefined && (typeof thread!=='string'||!/^m-[0-9a-f-]{36}$/.test(thread))))
          throw Error('Enter a reminder and a future date');
        if (rows.length>=100) throw Error('Remove a follow-up before adding another');
        const item:Item={id:randomUUID(),text:text.trim(),at:new Date(at).toISOString(),repeat,paused:false,...(thread?{thread}:{})};
        await save([...rows,item]);
        return item;
      }
      const item=rows.find(i=>i.id===id);
      if (!item) throw Error('Follow-up unavailable');
      if (action==='remove') rows.splice(rows.indexOf(item),1);
      else if (action==='pause') item.paused=true;
      else if (action==='resume') {
        if (item.uncertain) throw Error('Check Messages before replacing an interrupted follow-up');
        item.paused=false;
      } else throw Error('Unknown follow-up action');
      await save(rows);
      return item;
    }),
    tick:(deliver:(item:Item)=>Promise<unknown>)=>serial(async()=>{
      let rows=await list();
      for (const item of rows) {
        if (item.paused || Date.parse(item.at)>now()) continue;
        item.paused=true;
        item.uncertain=true;
        await save(rows);
        try { await deliver(item); } catch { continue; }
        if (item.repeat==='once') rows=rows.filter(i=>i!==item);
        else {
          const next=new Date(item.at);
          const step=item.repeat==='daily'?1:7;
          const intervals=Math.max(1,Math.floor((now()-next.getTime())/(step*86400000)));
          next.setDate(next.getDate()+intervals*step);
          while (next.getTime()<=now()) next.setDate(next.getDate()+step);
          item.at=next.toISOString();
          item.paused=false;
          delete item.uncertain;
        }
        await save(rows);
      }
    }),
  };
}
