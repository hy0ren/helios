import type { ActivityRow } from './activity.ts';
import type { DecisionRecord } from './decision-history.ts';

export function extendTimeMachine(rows:ActivityRow[],decisions:DecisionRecord[]) {
  for(const d of decisions) {
    const missions=d.links.filter(l=>l.type==='mission').map(l=>l.ref);
    rows.push({kind:'Decision',title:d.text,source:'Decision history',reason:d.reason,at:d.at,
      href:'#/command/timeline?decision='+encodeURIComponent(d.id),
      outcome:d.supersededBy?'Superseded':d.status==='confirmed'?'Confirmed':'Inferred preference',
      projects:d.links.filter(l=>l.type==='project').map(l=>l.ref),mission:missions[0],missions});
  }
  rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}

export function filterTimeMachine(rows:ActivityRow[], input:Record<string,unknown> | null) {
  const {mission,project,agent}=input??{};
  return rows.filter(row=>(typeof mission!=='string'||!mission||row.mission===mission||row.missions?.includes(mission))
    &&(typeof project!=='string'||!project||row.projects?.includes(project))
    &&(typeof agent!=='string'||!agent||row.agent===agent));
}

export function timeMachineFacets(rows:ActivityRow[]) {
  const projects=new Set<string>(), agents=new Set<string>(), sessions=new Map<string,{id:string;title:string;project:string}>();
  for (const row of rows) {
    for(const p of row.projects??[]) projects.add(p);
    if(row.agent) agents.add(row.agent);
    if(row.session&&row.kind==='Chat') sessions.set(row.session,{id:row.session,title:row.title,project:row.projects?.[0]??''});
  }
  return {projects:[...projects].sort(),agents:[...agents].sort(),sessions:[...sessions.values()]};
}

export function summarizeTimeMachine(rows:ActivityRow[]) {
  const projects=new Set<string>(), sessions=new Set<string>();
  let fileChanges=0, decisions=0, jobs=0;
  for (const row of rows) {
    if(row.kind==='File') fileChanges++;
    if(row.kind==='Decision') decisions++;
    if(row.kind==='Job') jobs++;
    if(row.session) sessions.add(row.session);
    for(const p of row.projects??[]) projects.add(p);
  }
  return {fileChanges,decisions,jobs,projectSessions:sessions.size,projects:projects.size};
}
