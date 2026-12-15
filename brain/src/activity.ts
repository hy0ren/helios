import { basename } from 'node:path';
import { isAgentJob } from './jobs/store.ts';
import { taskKind } from './harness/propose.ts';
import type { HeliosEvent } from './log.ts';

type Row = { at:string; kind:string; title:string; source:string; href:string; jobId?:string; outcome?:string; feedback?:string };
type Note = { id?:string; name?:string; title?:string; updatedAt?:string; messages?:unknown[] };
type Session = { id:string; title:string; cwd:string; updatedAt:string; changes:{path:string;at:string}[] };
type Agent = { agent:string; name:string; done:number; failed:number; retries:number; seconds:number; accepted:number; reverted:number;
  tools:Record<string,number>; issues:Record<string,number>; byTask:Record<string,{done:number;failed:number}> };

export function searchActivity(rows:Row[], query:string) {
  const terms = query.toLowerCase().replace(/^what (?:has )?changed (?:in |on |for )?/,'').replace(/\s+while i was away\??$/,'')
    .split(/\s+/).filter(Boolean);
  return rows.filter(row=>{
    const text=[row.kind,row.title,row.source,row.outcome,row.feedback].join(' ').toLowerCase();
    return terms.every(t=>text.includes(t));
  });
}

export function activityReport(events:HeliosEvent[], chats:Note[], projects:Note[], sessions:Session[]) {
  const rows:Row[]=[], agents=new Map<string,Agent>();
  const jobs=new Map<string,{row:Row; start:number; finished:boolean; stats:Agent; files:Set<string>}>();
  const feedback=new Map<string,HeliosEvent>();
  for (const e of events) {
    if (e.type==='job.review' && e.jobId) { feedback.set(e.jobId,e); continue; }
    if (!isAgentJob(e)) {
      const kind=({approval:'Approval',action:'Action',system:'System',warn:'System',notify:'Notification',run:'Run','team-run':'Team'} as Record<string,string>)[e.type];
      if (!kind) continue;
      const link=e.link, href=link && link.every(s=>typeof s==='string'&&/^[a-z\d_-]+$/i.test(s)) ?
        '#/'+(link[0]==='Chat'?'chats':link[0])+'/'+link[1] : e.type==='approval'?'#/briefing/jobs':e.type==='notify'?'#/command/inbox':'#/command/log';
      rows.push({kind,at:e.at,title:e.title,source:e.by||e.agent||e.team||'Helios',href,outcome:e.outcome});
      continue;
    }
    const id=e.jobId!, agent=e.agent||'unknown';
    let job=jobs.get(id);
    if (!job) {
      const stats:Agent=agents.get(agent)??{agent,name:e.by||agent,done:0,failed:0,retries:0,seconds:0,accepted:0,reverted:0,
        tools:Object.create(null),issues:Object.create(null),byTask:Object.create(null)};
      agents.set(agent,stats);
      const row={at:e.at,kind:'Job',title:e.title,source:[stats.name,e.proj].filter(Boolean).join(' / '),href:'#/briefing/jobs',jobId:id};
      job={row,start:Date.parse(e.at),finished:false,stats,files:new Set()};
      jobs.set(id,job);
      rows.push(row);
    }
    const {stats,row}=job;
    if (job.finished && e.outcome==='run') { stats.retries++; job.start=Date.parse(e.at); job.finished=false; }
    if (Array.isArray(e.touched)) for(const f of e.touched) if(typeof f==='string') job.files.add(f);
    if (!e.outcome) continue;
    row.outcome=e.outcome;
    row.at=e.at;
    if (!job.finished && ['done','fail','cancel'].includes(e.outcome)) {
      job.finished=true;
      stats.seconds+=Math.max(0,Math.round((Date.parse(e.at)-job.start)/1000));
      const tool=e.tool||'unknown';
      stats.tools[tool]=(stats.tools[tool]||0)+1;
      const kind=taskKind(row.title), history=stats.byTask[kind]??={done:0,failed:0};
      if(e.outcome==='done') { stats.done++; history.done++; }
      if(e.outcome==='fail') {
        stats.failed++; history.failed++;
        const issue=e.detail?.slice(0,160)||'Unspecified failure';
        stats.issues[issue]=(stats.issues[issue]||0)+1;
      }
    }
  }
  for (const [id,{row,stats,files}] of jobs) {
    const verdict=feedback.get(id);
    if (verdict?.review) {
      stats[verdict.review]++;
      row.feedback=verdict.review+(verdict.detail?' — '+verdict.detail:'');
      if (verdict.detail) stats.issues[verdict.detail]=(stats.issues[verdict.detail]||0)+1;
    }
    for (const path of files) rows.push({at:row.at,kind:'File',title:path,source:row.title,href:row.href});
  }
  const windows=new Set(sessions.map(s=>s.id));
  for (const [notes,kind,route] of [[chats,'Chat','chats'],[projects,'Project','projects']] as const) {
    for (const n of notes) if(n.id && !windows.has(n.id) && n.updatedAt && Number.isFinite(Date.parse(n.updatedAt)))
      rows.push({at:n.updatedAt,kind,title:n.name||n.title||n.id,source:kind,href:'#/'+route+'/'+encodeURIComponent(n.id)});
  }
  for(const s of sessions) {
    const href='#/chats/'+encodeURIComponent(s.id), source=basename(s.cwd);
    rows.push({kind:'Chat',title:s.title,at:s.updatedAt,source,href});
    for(const file of s.changes) rows.push({kind:'File',title:file.path,at:file.at,source:source+' / '+s.title,href});
  }
  rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return {rows,agents:[...agents.values()]};
}

export function recommendAgents(stats:Agent[], task:string, available:{id:string;paused:boolean;tool:string}[]) {
  if (!task) return [];
  const kind=taskKind(task);
  return stats.flatMap(a=>{
    const candidate=available.find(agent=>agent.id===a.agent&&!agent.paused);
    const history=a.byTask[kind];
    if(!candidate || !history?.done) return [];
    return [{agent:a.agent,name:a.name,tool:candidate.tool,kind,...history,
      score:(history.done+1)/(history.done+history.failed+2)}];
  }).sort((a,b)=>b.score-a.score||b.done-a.done).slice(0,3);
}
