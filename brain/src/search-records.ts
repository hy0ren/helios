import { localDay } from './dates.ts';
import type { activityReport } from './activity.ts';
import type { createMemory } from './memory.ts';
import type { Meetings } from './meetings.ts';
import type { Mission } from './missions.ts';
import type { SearchFilter } from './search-notes.ts';
import type { Sensitivity } from './vault.ts';
import type { DecisionRecord } from './decision-history.ts';

export interface Found { id: string; type: 'Mission' | 'Task' | 'Decision' | 'Meeting' | 'Memory' | 'Agent work' | 'File' | 'Approval'; title: string; detail: string; why: string; at: string; href: string; level: Sensitivity }
const WORK: Record<string, Found['type']> = { Job: 'Agent work', Team: 'Agent work', Run: 'Agent work', File: 'File', Approval: 'Approval' };

const FILLER = new Set('why did do we have had was were is are the to for on in of with choose chose chosen pick picked decide decided go use used instead'.split(' '));

const SOURCES:Record<string,Found['type']> = {
  task:'Task', mission:'Mission', decision:'Decision', job:'Agent work', meeting:'Meeting', file:'File',
  approval:'Approval', memory:'Memory', memories:'Memory'
};
const STATES:Partial<Record<Found['type'],readonly string[]>> = {
  Task:['overdue','blocked','open','completed'], Mission:['overdue','blocked','active','completed'],
  'Agent work':['failed','completed'], Decision:['confirmed','inferred','superseded']
};
const CONCEPTS=new Map<string,RegExp>([
  ['database',/\b(?:postgres(?:ql)?|sqlite|mysql|sql server|mariadb)\b/],
  ['accessibility',/\b(?:a11y|screen readers?|keyboard navigation|wcag|voiceover)\b/],
  ['testing',/\b(?:test suites?|unit tests?|integration tests?|playwright|regression tests?|fixtures?)\b/],
  ['authentication',/\b(?:passkeys?|webauthn|sign[- ]in|2fa|mfa|oauth)\b/],
  ['performance',/\b(?:latency|throughput|memory usage|startup time|rendering time)\b/]
]);

const sourcePattern=Object.keys(SOURCES).map(type=>type==='memories'?type:type+'s?').join('|');
const statePattern=[...new Set(Object.values(STATES).flat())].join('|');
const scopedPattern=new RegExp(`^(?:(${statePattern}) )?(${sourcePattern})(?: (?:(?:that )?(?:are|have) )?(${statePattern}))?(?: (?:about|for|in|on) (.+))?$`);

function interpret(query:string) {
  const low=query.toLowerCase().trim().replace(/[?.!]+$/,'');
  const question=low.replace(/^(?:show(?: me)?|find|list|which|what(?: is| are)?|do i have)\s+/,'').replace(/^my\s+/,'');
  if(question==='overdue') return {type:'Task' as const,state:'overdue',text:''};
  const scoped=scopedPattern.exec(question);
  if(scoped) {
    const filter=scoped[1]||scoped[3], type=SOURCES[scoped[2]]??SOURCES[scoped[2].slice(0,-1)];
    if(!filter||STATES[type]?.includes(filter)) return {type,state:filter,text:scoped[4]??''};
  }
  return {text:low};
}

export function searchRecords(query: string, d: { missions: Mission[]; memories: Awaited<ReturnType<ReturnType<typeof createMemory>['list']>>; activity: ReturnType<typeof activityReport>['rows'];
  meetings?: Awaited<ReturnType<Meetings['all']>>; decisionHistory?: DecisionRecord[]; today?: string; logLevel?: Sensitivity }, limit = 40, f: SearchFilter = {}): Found[] {
  const {text,type,state}=interpret(query);
  const why=/^why\b/.test(text);
  const words=text.match(/[\p{L}\p{N}]+/gu)?.filter(w=>w.length>1&&!(why&&FILLER.has(w)))??[];
  const terms=words.map(word=>{
    const stem=word.replace(/s$/,'');
    const token=CONCEPTS.has(stem)?stem:word;
    return {token,concept:CONCEPTS.get(token)};
  });
  const about=f.about;
  if(!type&&!terms.length && !(about && !query.trim())) return [];
  const named = about && new RegExp(`(?<![\\p{L}\\p{N}])${about.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, /\s/.test(about.name.trim()) ? 'iu' : 'u');
  const tied = (m:Mission) => !!about && m.links.some(l => about.kind === 'project' && l.type === 'project' ? l.ref === about.id : l.type === 'note' && l.ref === about.path);
  const today=d.today??localDay(new Date()), out:(Found & {score:number})[]=[];
  const add=(found:Omit<Found,'why'>,fields:[string,string][],stateLabels:Record<string,string>={},linked=false)=>{
    if (f.level && found.level!==f.level || f.since!==undefined && !(Date.parse(found.at)>=f.since)) return;
    if (named && !linked && !fields.some(([,value])=>named.test(value))) return;
    if(type&&found.type!==type||state&&!stateLabels[state]) return;
    const parts=fields.map(([name,value])=>[name,value.toLowerCase()] as const);
    const matches=terms.map(({token,concept})=>{
      const exact=parts.flatMap(([name,value],index)=>value.includes(token)?[{name,index}]:[]);
      if(exact.length) return {fields:exact,exact:true};
      return {fields:concept?parts.flatMap(([name,value],index)=>concept.test(value)?[{name,index}]:[]):[],exact:false};
    });
    if(matches.some(match=>!match.fields.length)) return;
    const names=[...new Set(matches.flatMap(match=>match.fields).sort((a,b)=>a.index-b.index).map(field=>field.name))];
    const exact=matches.every(match=>match.exact);
    const lead=matches.filter(match=>match.fields.some(field=>field.index===0)).length;
    const matchReason=names.length?(exact?'Matched ':'Related concept in ')+names.join(' and '):'Matches requested record type';
    out.push({...found,detail:found.detail.replace(/\s+/g,' ').trim().slice(0,320),
      why:state?(names.length?stateLabels[state]+'. '+matchReason:stateLabels[state]):matchReason,
      score:(exact?3:0)+(lead===words.length?2:lead>0?1:0)});
  };
  for (const m of d.missions) {
    const href = '#/command/missions?mission=' + encodeURIComponent(m.id), linked=tied(m);
    const active=m.status==='active';
    add({ id: m.id, type: 'Mission', title: m.title, detail: `${m.status}. ${m.objective || m.description}`, at: m.updatedAt, href, level:'local' },
      [['title', m.title], ['goal', [m.objective, m.description, m.criteria].join(' ')]], {
        ...(active?{active:'Active mission'}:{}),
        ...(active&&m.deadline&&m.deadline<today?{overdue:'Overdue since '+m.deadline}:{}),
        ...(m.summary?.blocked?{blocked:m.summary.reason||'Mission is blocked'}:{}),
        ...(m.status==='completed'?{completed:'Completed mission'}:{})
      },linked);
    for (const t of m.tasks) {
      const open=active&&!t.group&&t.state!=='done';
      add({ id: m.id + t.id, type: 'Task', title: t.title, detail: `${t.state} in ${m.title}${t.due ? ', due ' + t.due : ''}`, at: t.completedAt || m.updatedAt, href, level:'local' },
        [['title', t.title], ['details', [t.description, t.evidence, t.reason].join(' ')], ...(type==='Task'?[['mission',m.title] as [string,string]]:[])], {
          ...(open?{open:'Open task'}:{}),
          ...(open&&t.due&&t.due<today?{overdue:'Overdue since '+t.due}:{}),
          ...(open&&(t.state==='blocked'||t.state==='waiting')?{blocked:t.reason||'Blocked by a dependency'}:{}),
          ...(t.state==='done'?{completed:'Task complete'}:{})
        },linked);
    }
    for (const c of m.decisions) {
      const superseded=m.decisions.some(x=>x.supersedes===c.id);
      add({ id: c.id, type: 'Decision', title: c.text, detail: `${superseded ? 'Replaced later. ' : ''}${c.reason || 'No reason recorded'} (${m.title})`, at: c.at, href, level:'local' },
        [['decision', c.text], ['reason', c.reason], ['mission', m.title]],
        superseded?{superseded:'Superseded decision'}:{confirmed:'Confirmed decision'},linked);
    }
  }
  for (const c of d.decisionHistory ?? []) {
    if (c.mission) continue;
    const href = '#/command/timeline?decision=' + encodeURIComponent(c.id);
    const status = c.supersededBy ? 'Superseded' : c.status === 'confirmed' ? 'Confirmed' : 'Inferred preference';
    const sources=c.links.flatMap(link=>link.type==='mission'?[link.ref,d.missions.find(m=>m.id===link.ref)?.title??'']:[link.ref]);
    add({ id: c.id, type: 'Decision', title: c.text, detail: status + '. ' + c.reason, at: c.at, href, level:'local' },
      [['decision', c.text], ['reason', c.reason], ['sources', sources.join(' ')]],
      c.supersededBy?{superseded:'Superseded decision'}:{[c.status]:status});
  }
  for (const m of d.meetings ?? []) add({ id: m.id, type: 'Meeting', title: m.title, detail: `${m.date}. ${m.summary || m.notes || 'No notes'}`, at: m.date + 'T12:00:00', href: '#/briefing/meetings?meeting=' + m.id, level: 'local' },
    [['title', m.title], ['notes', [m.summary, m.notes, m.agenda].join(' ')]]);
  for (const m of d.memories) add({ id: m.id, type: 'Memory', title: m.topic, detail: m.text, at: String(m.updated), href: '#/settings/memory', level:m.sensitivity==='cloud'?'cloud':'local' }, [['topic', m.topic], ['text', m.text]]);
  d.activity.forEach((row,i)=>{
    const type=WORK[row.kind];
    if(!type) return;
    const outcome=row.outcome??'';
    add({id:`${row.jobId??row.at}-${i}`,type,title:row.title,detail:[row.source,outcome,row.feedback].filter(Boolean).join(', '),at:row.at,href:row.href,level:d.logLevel??'local'},
      [['title',row.title],['source',row.source],['review',row.feedback??'']],{
        ...(['fail','error','permission_denied'].includes(outcome)?{failed:'Run failed'}:{}),
        ...(['done','success'].includes(outcome)?{completed:'Run completed'}:{})
      });
  });
  return out.sort((a, b) => b.score - a.score || b.at.localeCompare(a.at)).slice(0, limit).map(({ score, ...found }) => found);
}
