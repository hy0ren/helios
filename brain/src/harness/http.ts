import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Harness } from './session.ts';
const json=(res:ServerResponse,status:number,value:unknown)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(value));
async function body(req:IncomingMessage) {
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>1024*1024){req.resume();throw Error('Request too large');}chunks.push(chunk);}
  const value=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid request');return value;
}
export async function harnessHttp(harness:Harness|undefined,path:string,req:IncomingMessage,res:ServerResponse) {
  if(!harness)return json(res,503,{error:'Harness unavailable'});
  const route=/^\/api\/harness\/sessions(?:\/(chat-[0-9a-f-]{36})(?:\/(messages|interrupt|events|config|permissions)(?:\/([^/]+))?)?)?$/.exec(path);
  if(!route)return json(res,404,{error:'Not found'});
  const [,id,action,pid]=route;
  try{
    if(req.method==='GET'){
      if(!id)return json(res,200,harness.list());
      if(!action)return json(res,200,harness.get(id));
      if(action==='events'){
        const raw=new URL(req.url!,'http://x').searchParams.get('after')??'0';if(!/^\d+$/.test(raw))throw Error('Invalid event cursor');
        const events=harness.events(id,Number(raw));
        res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
        const send=(e:any)=>{if(!res.destroyed)res.write(`id: ${e.seq}\nevent: data\ndata: ${JSON.stringify(e)}\n\n`);};
        for(const e of events)send(e);
        const unsubscribe=harness.subscribe(id,send);res.write(': ok\n\n');
        const timer=setInterval(()=>{if(!res.destroyed)res.write(': hb\n\n');},15000);
        res.once('close',()=>{clearInterval(timer);unsubscribe();});return;
      }
    }
    if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
    const input=await body(req);
    if(!id)return json(res,201,await harness.create(input));
    if(action==='messages'){if(Object.keys(input).some(k=>k!=='text'))throw Error('Invalid message');return json(res,202,{ok:true,...await harness.send(id,input.text)});}
    if(action==='config'||!action)return json(res,200,await harness.update(id,input));
    if(action==='interrupt'){if(Object.keys(input).length)throw Error('Invalid interrupt');await harness.interrupt(id);return json(res,200,{ok:true});}
    if(action==='permissions'&&pid){if(Object.keys(input).some(k=>k!=='decision'))throw Error('Invalid permission');await harness.permission(id,pid,input.decision);return json(res,200,{ok:true});}
    return json(res,404,{error:'Not found'});
  }catch(e){return json(res,(e as Error).message==='Session not found'?404:400,{error:(e as Error).message});}
}
