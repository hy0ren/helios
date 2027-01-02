import { randomUUID } from 'node:crypto';
import type { Mission } from './missions.ts';
import { createQueue } from './queue.ts';
import type { Vault } from './vault.ts';

const folder='System/Decisions';
const pathFor=(id:string)=>folder+'/'+id+'.md';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const reference=/^[a-z\d][a-z\d._-]{0,179}$/i;
const object=(v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const bounded=(v:unknown,length:number):v is string => typeof v==='string' && v.length<=length && !v.includes('\0') && !!v.trim();
const statuses=['confirmed','inferred'] as const;
const linkTypes=['mission','project','chat','evidence'] as const;
type Status=typeof statuses[number];
type Link={type:typeof linkTypes[number];ref:string};
type SourceMission=Pick<Mission,'id'|'title'|'links'|'decisions'>;
type Sources={missions:readonly SourceMission[];projects:readonly {id?:string}[];chats:readonly {id?:string}[]};
export type DecisionRecord={id:string;text:string;reason:string;status:Status;at:string;supersedes?:string;
  supersededBy?:string;links:Link[];mission?:string};

export class DecisionError extends Error {
  status:number;
  constructor(status:number,message:string) { super(message); this.status=status; }
}

function validLink(v:unknown):v is Link {
  return object(v) && linkTypes.includes(v.type as Link['type']) && bounded(v.ref,1000) &&
    (v.type==='evidence'||reference.test(v.ref));
}
function validLinks(value:unknown):value is Link[] {
  return Array.isArray(value) && value.length<=12 && value.every(validLink);
}

export function createDecisionHistory(vault:Vault) {
  const queue=createQueue();

  async function list(missions:readonly SourceMission[] = []) {
    let unreadable=0;
    const notes=await vault.list(folder,()=>unreadable++);
    const decisions:DecisionRecord[]=[];
    for(const note of notes) {
      const f=note.fm;
      if(f.type!=='decision'||f.version!==1||f.sensitivity!=='local'||typeof f.id!=='string'||!uuid.test(f.id)||
        note.path!==pathFor(f.id)||!bounded(f.summary,2000)||!bounded(note.body,4000)||
        !statuses.includes(f.status as Status)||typeof f.decidedAt!=='string'||!Number.isFinite(Date.parse(f.decidedAt))||
        !validLinks(f.links)||(f.supersedes!==undefined&&!(typeof f.supersedes==='string'&&uuid.test(f.supersedes)))) {
        unreadable++;
        continue;
      }
      decisions.push({id:f.id,text:f.summary,reason:note.body,at:f.decidedAt,status:f.status as Status,links:f.links,
        ...(f.supersedes ? {supersedes:f.supersedes as string} : {})});
    }
    for (const m of missions) {
      const links:Link[]=[{type:'mission',ref:m.id}];
      for (const l of m.links) if (l.type==='project'||l.type==='chat') links.push({type:l.type,ref:l.ref});
      for(const c of m.decisions) decisions.push({...c,status:'confirmed',links,mission:m.title});
    }
    const revisions=new Map(decisions.flatMap(d=>d.supersedes?[[d.supersedes,d.id]]:[]));
    return {decisions:decisions.map(d=>({...d,supersededBy:revisions.get(d.id)}))
      .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id)),unreadable};
  }

  function add(input:unknown,sources:Sources):Promise<DecisionRecord> {
    return queue(async()=>{
      if(!object(input)||!bounded(input.text,2000)||!bounded(input.reason,4000)||!statuses.includes(input.status as Status))
        throw new DecisionError(400,'Enter a decision and a reason, and choose its confirmation status.');
      const {decisions}=await list();
      const original=decisions.find(d=>d.id===input.supersedes);
      if(input.supersedes!==undefined&&(!original||original.supersededBy))
        throw new DecisionError(409,'Choose a current decision to revise, then try again.');
      const links=input.links===undefined ? original?.links??[] : input.links;
      if(!validLinks(links)) throw new DecisionError(400,'Provide up to 12 valid source links or evidence references.');
      for(const link of links) {
        if (original?.links.some(l=>l.type===link.type&&l.ref===link.ref)) continue;
        if(link.type==='mission'&&!sources.missions.some(m=>m.id===link.ref))
          throw new DecisionError(400,'Link to an existing mission.');
        if(link.type==='project'&&!sources.projects.some(p=>p.id===link.ref))
          throw new DecisionError(400,'Link to an existing project.');
        if(link.type==='chat'&&!sources.chats.some(c=>c.id===link.ref))
          throw new DecisionError(400,'Link to a saved conversation.');
      }
      const id=randomUUID(), at=new Date().toISOString(), status=input.status as Status;
      const unique=links.filter((link,i)=>links.findIndex(l=>l.type===link.type&&l.ref===link.ref)===i);
      await vault.write(pathFor(id),{id,type:'decision',source:{kind:'user',ref:id},version:1,sensitivity:'local',
        summary:input.text.trim(),status,decidedAt:at,links:unique,...(original?{supersedes:original.id}:{})},input.reason.trim());
      return {id,at,text:input.text.trim(),reason:input.reason.trim(),status,links:unique,...(original?{supersedes:original.id}:{})};
    });
  }
  return {list,add};
}
