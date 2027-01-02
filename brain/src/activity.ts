import { basename } from 'node:path';
import { isAgentJob } from './jobs/store.ts';
import { inferredTaskKind } from './harness/propose.ts';
import type { HeliosEvent } from './log.ts';
import type { Mission } from './missions.ts';

export type ActivityRow = {
  at:string; kind:string; title:string; source:string; href:string;
  jobId?:string; outcome?:string; feedback?:string; mission?:string; missions?:string[];
  projects?:string[]; agent?:string; session?:string; reason?:string; by?:string;
};
type Note = { id?:string; name?:string; title?:string; updatedAt?:string; messages?:unknown[] };
type Session = { id:string; title:string; cwd:string; updatedAt:string; changes:{path:string;at:string}[] };
type Agent = { agent:string; name:string; done:number; failed:number; retries:number; seconds:number; accepted:number; reverted:number;
  tools:Record<string,number>; models:Record<string,number>; issues:Record<string,number>; byTask:Record<string,{done:number;failed:number}> };

const taskKey = (kind:string,tool:string,model?:string) => JSON.stringify([kind,tool,model]);

function taskHistory(stats:Agent,kind:string,tool:string,model?:string) {
  return stats.byTask[taskKey(kind,tool,model)]??={done:0,failed:0};
}

export function searchActivity(rows:ActivityRow[], query:string) {
  const terms = query.trim().toLowerCase().replace(/\?$/,'').replace(/\bwhile i was away$/,'')
    .replace(/^what (?:has )?changed\b(?: (?:in|on|for) )?/,'')
    .replace(/^why (?:did|do) (?:we|i) (?:(?:choose|use|pick|decide on) )?/,'')
    .split(/\s+/).filter(Boolean);
  return rows.filter(row=>{
    const text=[row.kind,row.title,row.source,row.outcome,row.feedback,row.reason,...(row.projects??[])].join(' ').toLowerCase();
    return terms.every(t=>text.includes(t));
  });
}

export function activityReport(events:HeliosEvent[], chats:Note[], projects:Note[], sessions:Session[], missions:(Pick<Mission,'id'|'title'|'history'|'decisions'> & Partial<Pick<Mission,'links'>>)[]=[]) {
  const rows:ActivityRow[]=[], agents=new Map<string,Agent>();
  const jobs=new Map<string,{row:ActivityRow; start:number; finished:boolean; tool?:string; model?:string; stats:Agent; files:Map<string,string>}>();
  const feedback=new Map<string,HeliosEvent>();
  for (const e of events) {
    if (e.type==='job.review' && e.jobId) { feedback.set(e.jobId,e); continue; }
    if (!isAgentJob(e)) {
      const kind=({approval:'Approval',action:'Action',system:'System',warn:'System',notify:'Notification',run:'Run','team-run':'Team'} as Record<string,string>)[e.type];
      if (typeof kind!=='string') continue;
      const link=e.link, href=Array.isArray(link) && link.length===2 && link.every(s=>typeof s==='string'&&/^[a-z\d_-]+$/i.test(s)) ?
        '#/'+(link[0]==='Chat'?'chats':link[0])+'/'+link[1] : e.type==='approval'?'#/briefing/jobs':e.type==='notify'?'#/command/inbox':'#/command/log';
      rows.push({kind,at:e.at,title:e.title,source:e.by||e.agent||e.team||'Helios',href,outcome:e.outcome,agent:e.agent,projects:e.proj?[e.proj]:undefined});
      continue;
    }
    const id=e.jobId!, agent=e.agent||'unknown';
    let job=jobs.get(id);
    if (!job) {
      const stats:Agent=agents.get(agent)??{agent,name:e.by||agent,done:0,failed:0,retries:0,seconds:0,accepted:0,reverted:0,
        tools:Object.create(null),models:Object.create(null),issues:Object.create(null),byTask:Object.create(null)};
      agents.set(agent,stats);
      const row:ActivityRow={agent,projects:e.proj?[e.proj]:undefined,at:e.at,kind:'Job',title:e.title,source:[stats.name,e.proj].filter(Boolean).join(' / '),href:e.link?.[1]==='overnight'?'#/briefing/overnight':'#/command/log?job='+id,jobId:id,by:stats.name};
      job={row,start:Date.parse(e.at),finished:false,stats,files:new Map()};
      jobs.set(id,job);
      rows.push(row);
    }
    const {stats,row}=job;
    if(e.proj&&!row.projects?.includes(e.proj)) row.projects=[...(row.projects??[]),e.proj];
    if (job.finished && e.outcome==='run') { stats.retries++; job.start=Date.parse(e.at); job.finished=false; job.tool=job.model=undefined; }
    if (job.finished) continue;
    if (typeof e.tool==='string') job.tool=e.tool;
    if (typeof e.model==='string') job.model=e.model;
    if (Array.isArray(e.touched)) for(const f of e.touched) if(typeof f==='string') job.files.set(f,e.at);
    if (!e.outcome) continue;
    row.outcome=e.outcome;
    row.at=e.at;
    if (!job.finished && ['done','fail','cancel'].includes(e.outcome)) {
      job.finished=true;
      stats.seconds+=Math.max(0,Math.round((Date.parse(e.at)-job.start)/1000));
      const tool=job.tool||'unknown';
      if(job.model) {
        const label=tool+' / '+job.model;
        stats.models[label]=(stats.models[label]||0)+1;
      }
      stats.tools[tool]=(stats.tools[tool]||0)+1;
      const kind=inferredTaskKind(row.title);
      if(kind && e.outcome==='fail') taskHistory(stats,kind,tool,job.model).failed++;
      if(e.outcome==='done') { stats.done++; }
      if(e.outcome==='fail') {
        stats.failed++;
        const issue=typeof e.detail==='string' && e.detail.slice(0,160)||'Unspecified failure';
        stats.issues[issue]=(stats.issues[issue]||0)+1;
      }
    }
  }
  for (const [id,{row,stats,files,tool,model}] of jobs) {
    const verdict=feedback.get(id);
    const kind=inferredTaskKind(row.title);
    if (row.outcome==='done' && kind && verdict?.review!=='reverted')
      taskHistory(stats,kind,tool||'unknown',model).done++;
    if (verdict?.review==='accepted' || verdict?.review==='reverted') {
      stats[verdict.review]++;
      row.feedback=verdict.review+(verdict.detail?' — '+verdict.detail:'');
      if (verdict.detail) stats.issues[verdict.detail]=(stats.issues[verdict.detail]||0)+1;
    }
    for (const [path,at] of files) rows.push({at,kind:'File',title:path,source:row.source+' / '+row.title,href:row.href,projects:row.projects,agent:row.agent,by:stats.name});
  }
  const windows=new Set(sessions.map(s=>s.id));
  for (const [notes,kind,route] of [[chats,'Chat','chats'],[projects,'Project','projects']] as const) {
    for (const n of notes) if(n.id && !windows.has(n.id) && n.updatedAt && Number.isFinite(Date.parse(n.updatedAt)))
      rows.push({at:n.updatedAt,kind,title:n.name||n.title||n.id,source:kind,projects:kind==='Project'?[n.id]:undefined,href:'#/'+route+'/'+encodeURIComponent(n.id)});
  }
  for(const s of sessions) {
    const href='#/chats/'+encodeURIComponent(s.id), source=basename(s.cwd);
    const ref={projects:source?[source]:undefined,session:s.id};
    rows.push({...ref,kind:'Chat',title:s.title,at:s.updatedAt,source,href});
    for(const file of s.changes) rows.push({...ref,kind:'File',title:file.path,at:file.at,source:source+' / '+s.title,href});
  }
  for(const m of missions) {
    const base={source:m.title,href:'#/command/missions?mission='+encodeURIComponent(m.id),mission:m.id,projects:m.links?.filter(l=>l.type==='project').map(l=>l.ref)};
    for(const h of m.history) if(!/^(Recorded|Revised) a (recorded )?decision\.$/.test(h.text)) rows.push({...base,kind:'Mission',title:h.text,at:h.at});
    for(const c of m.decisions) rows.push({...base,kind:'Decision',title:`${c.text} — ${c.reason}`,at:c.at,...(m.decisions.some(x=>x.supersedes===c.id)?{outcome:'replaced later'}:{})});
  }
  rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return {rows,agents:[...agents.values()]};
}

/** What a stretch of history came to: counted from the records, so no model reads them. Each list is the top few, with its full size. */
export function activitySummary(rows:ActivityRow[], top=5) {
  const files=new Map<string,{title:string;times:number;href:string}>(), agents=new Map<string,{name:string;done:number;failed:number;files:Set<string>}>();
  const decisions:ActivityRow[]=[], failures=new Map<string,ActivityRow>();
  let done=0, failed=0;
  for(const row of rows) {
    const agent=row.by ? agents.get(row.by)??{name:row.by,done:0,failed:0,files:new Set<string>()} : undefined;
    if(agent) agents.set(agent.name,agent);
    if(row.kind==='Decision' && !row.outcome) decisions.push(row);
    if(row.kind==='File') {
      const file=files.get(row.title)??{title:row.title,times:0,href:row.href};   // rows are newest first, so this is the latest change
      file.times++; files.set(row.title,file); agent?.files.add(row.title);
    }
    if(row.kind==='Job' && row.outcome==='done') { done++; agent!.done++; }
    if(row.kind==='Job' && row.outcome==='fail') { failed++; agent!.failed++; if(!failures.has(row.title)) failures.set(row.title,row); }
  }
  const few=({title,source,href,at}:ActivityRow)=>({title,source,href,at});
  return {done,failed,
    decisions:{total:decisions.length,top:decisions.slice(0,top).map(few)},
    failures:{total:failures.size,top:[...failures.values()].slice(0,top).map(few)},
    files:{total:files.size,top:[...files.values()].sort((a,b)=>b.times-a.times).slice(0,top)},
    agents:{total:agents.size,top:[...agents.values()].map(a=>({...a,files:a.files.size})).sort((a,b)=>b.done+b.failed-a.done-a.failed||b.files-a.files).slice(0,top)}};
}

export function recommendAgents(stats:Agent[], task:string, available:{id:string;paused:boolean;tool:string;model?:string}[]) {
  const kind=inferredTaskKind(task);
  if (!kind || /^what (?:has )?changed\b/i.test(task)) return [];
  return stats.flatMap(a=>{
    const candidate=available.find(agent=>agent.id===a.agent&&!agent.paused);
    if(!candidate) return [];
    const history=a.byTask[taskKey(kind,candidate.tool,candidate.model)];
    if(!history?.done) return [];
    return [{agent:a.agent,name:a.name,tool:candidate.tool,model:candidate.model,kind,...history,
      score:(history.done+1)/(history.done+history.failed+2)}];
  }).sort((a,b)=>b.score-a.score||b.done-a.done).slice(0,3);
}
