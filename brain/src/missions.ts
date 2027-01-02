import { createHash, randomUUID } from 'node:crypto';
import { DAY, localDay } from './dates.ts';
import type { Overnight } from './jobs/overnight.ts';
import { addDays, initialPlan, proposeDates, taskPlan, understandGoal } from './missions-plan.ts';
import { createQueue } from './queue.ts';
import type { Note, Vault } from './vault.ts';

const folder = 'System/Missions';
const priorities = ['high','normal','low'] as const;
const statuses = ['active','paused','cancelled','archived','completed'] as const;
const states = ['todo','doing','blocked','done'] as const;
const kinds = ['task','milestone'] as const;
const linkTypes = ['project','agent','chat','session','note','file'] as const;
const pathFor = (id:string) => `${folder}/${id}.md`;
const uuid = (v:unknown):v is string => typeof v==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const slug = (v:unknown):v is string => typeof v==='string' && /^[a-z0-9][a-z0-9._-]{0,179}$/i.test(v);
const stamp = (v:unknown):v is string => typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v));
const isDay = (v:unknown):v is string => typeof v==='string' && (!v || /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v);
const member = <T extends string>(values:readonly T[], v:unknown):v is T => values.includes(v as T);
const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const bounded = (v:unknown, max:number):v is string => typeof v==='string' && v.length<=max && !v.includes('\0');
const arrayOf = <T>(v:unknown, max:number, check:(item:unknown)=>item is T):v is T[] =>
  Array.isArray(v)&&v.length<=max&&v.every(check);
const text = (v:unknown, label:string, max:number, required=false) => {
  if (!bounded(v,max)||required&&!v.trim()) throw new MissionError(400,`Enter ${label} (${max} characters maximum).`);
  return v.trim();
};
const choice = <T extends string>(v:unknown, values:readonly T[], label:string) => {
  if (!member(values,v)) throw new MissionError(400,`Choose a valid ${label}.`);
  return v;
};
const date = (v:unknown) => {
  if (!isDay(v)) throw new MissionError(400,'Use a real calendar date.');
  return v;
};

type ProjectHarness = Pick<import('./harness/session.ts').Harness,'get'|'events'|'send'>;
type Assignment = {id:string; agent:string; at:string; session?:string};
type QueueItem = ReturnType<Overnight['linked']>[number];
type AssignmentView = Assignment & Pick<Partial<QueueItem>,'jobId'|'result'|'detail'> & { state:QueueItem['state']|'unscheduled'; };
type Link = {type:typeof linkTypes[number]; ref:string};
type Decision = {id:string; text:string; reason:string; at:string; supersedes?:string};
type Activity = {id:string; text:string; at:string};
type Origin = {channel:string; thread?:string};
type Budget = {maxRuns?:number; deadlineAt?:string; maxCostUsd?:number};
const validOrigin = (v:unknown):v is Origin => record(v) && Object.keys(v).every(k=>['channel','thread'].includes(k)) &&
  typeof v.channel==='string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v.channel) &&
  (v.thread===undefined || typeof v.thread==='string' && v.thread.startsWith('m-') && uuid(v.thread.slice(2)));
const validBudget = (v:unknown):v is Budget => record(v) && Object.keys(v).every(k=>['maxRuns','deadlineAt','maxCostUsd'].includes(k)) &&
  (v.maxRuns===undefined || Number.isSafeInteger(v.maxRuns) && (v.maxRuns as number)>=1 && (v.maxRuns as number)<=12000) &&
  (v.deadlineAt===undefined || stamp(v.deadlineAt)) &&
  (v.maxCostUsd===undefined || typeof v.maxCostUsd==='number' && Number.isFinite(v.maxCostUsd) && v.maxCostUsd>=0);
export type MissionTask = {
  id:string; title:string; description:string; kind:typeof kinds[number]; state:typeof states[number];
  parent:string; depends:string[]; due:string; evidence:string; reason:string; completedAt:string; assignments:Assignment[];
};
export type MissionRecord = {
  id:string; title:string; description:string; objective:string; criteria:string;
  priority:typeof priorities[number]; deadline:string; status:typeof statuses[number];
  createdAt:string; updatedAt:string; progressedAt:string; completionEvidence:string;
  tasks:MissionTask[]; links:Link[]; decisions:Decision[]; history:Activity[]; prerequisites:string[];
  origin?:Origin; budget?:Budget;
};
type TaskView = Omit<MissionTask,'state'|'assignments'> & {
  state:MissionTask['state']|'waiting'; assignments:AssignmentView[];
  waitingFor:string[]; group:boolean; depth:number;
};
type Review = {completed:number; decisions:number; changes:number};
type MissionPrerequisite = {id:string; title:string; status:MissionRecord['status']|'unavailable'};
export type Mission = Omit<MissionRecord,'tasks'> & {
  revision:string; tasks:TaskView[];
  summary:{done:number; total:number; next:string; reason:string; blocked:boolean; stalled:boolean};
  review:{day:Review; week:Review};
  replan:{id:string; due:string}[];
  blockedBy:MissionPrerequisite[];
};

export class MissionError extends Error {
  status:number;
  constructor(status:number,message:string) { super(message); this.status=status; }
}

function validLink(v:unknown):v is Link {
  if (!record(v)||!member(linkTypes,v.type)||!bounded(v.ref,1000)||!v.ref.trim()) return false;
  if (v.type==='chat'||v.type==='session') return v.ref.startsWith('chat-')&&uuid(v.ref.slice(5));
  if (v.type==='project'||v.type==='agent') return slug(v.ref);
  return !v.ref.startsWith('/')&&!/[:\\\r\n\x00-\x1f]/.test(v.ref)&&v.ref.split('/').every(part=>part&&part!=='.'&&part!=='..')&&
    (v.type==='file'||/\.md$/i.test(v.ref));
}
const validAssignment = (x:unknown):x is Assignment => record(x)&&uuid(x.id)&&stamp(x.at)&&(x.session===undefined ? slug(x.agent) :
  validLink({type:'session',ref:x.session})&&bounded(x.agent,120));
const validDecision = (x:unknown):x is Decision => record(x)&&uuid(x.id)&&bounded(x.text,2000)&&bounded(x.reason,2000)&&stamp(x.at)&&
  (x.supersedes===undefined||uuid(x.supersedes));
const validActivity = (x:unknown):x is Activity => record(x)&&uuid(x.id)&&bounded(x.text,1000)&&stamp(x.at);
const validTask = (x:unknown):x is MissionTask => record(x)&&uuid(x.id)&&bounded(x.title,240)&&!!x.title.trim()&&
  bounded(x.description,4000)&&member(kinds,x.kind)&&member(states,x.state)&&(x.parent===''||uuid(x.parent))&&
  arrayOf(x.depends,120,uuid)&&isDay(x.due)&&bounded(x.evidence,4000)&&bounded(x.reason,2000)&&
  (x.state==='done' ? !!x.evidence.trim()&&stamp(x.completedAt) : x.completedAt==='')&&arrayOf(x.assignments,100,validAssignment);

function fromNote(note:Note):MissionRecord {
  const f = note.fm;
  if (f.type!=='mission'||f.version!==1||f.sensitivity!=='local'||!uuid(f.id)||note.path!==pathFor(f.id)||
      !bounded(f.title,240)||!f.title.trim()||!bounded(note.body,32000)||!bounded(f.objective,4000)||!bounded(f.criteria,8000)||
      !member(priorities,f.priority)||!isDay(f.deadline)||!member(statuses,f.status)||!stamp(f.openedAt)||
      !stamp(f.changedAt)||!stamp(f.progressedAt)||!bounded(f.completionEvidence,4000)||
      !arrayOf(f.tasks,120,validTask)||!arrayOf(f.links,150,validLink)||!arrayOf(f.decisions,500,validDecision)||
      !arrayOf(f.history,500,validActivity)||!arrayOf(f.prerequisites??[],25,uuid)||
      (f.origin!==undefined&&!validOrigin(f.origin))||(f.budget!==undefined&&!validBudget(f.budget))) throw Error('Unreadable mission');
  return {
    id:f.id, title:f.title, description:note.body, objective:f.objective, criteria:f.criteria, priority:f.priority,
    deadline:f.deadline, status:f.status, createdAt:f.openedAt, updatedAt:f.changedAt, progressedAt:f.progressedAt,
    completionEvidence:f.completionEvidence, tasks:f.tasks, links:f.links, decisions:f.decisions, history:f.history,
    prerequisites:(f.prerequisites??[]) as string[], ...(f.origin ? {origin:f.origin as Origin} : {}),
    ...(f.budget ? {budget:f.budget as Budget} : {}),
  };
}

const revisionOf = (n:Note) =>
  createHash('sha256').update(JSON.stringify([n.fm,n.body])).digest('hex');
const activeAssignment = (a:AssignmentView) => ['queued','starting','running'].includes(a.state);

function view(m:MissionRecord, revision:string, now:number, queue:Map<string,QueueItem>,
  prerequisites:ReadonlyMap<string,MissionRecord>, harness?:ProjectHarness):Mission {
  const plan=taskPlan(m.tasks), today=localDay(new Date(now));
  const blockedBy=m.prerequisites.flatMap((id):MissionPrerequisite[]=>{
    const dependency=prerequisites.get(id);
    return dependency?.status==='completed' ? [] : [{id,title:dependency?.title??'Unavailable mission',status:dependency?.status??'unavailable'}];
  });
  const tasks=m.tasks.map((task):TaskView=>{
    const waitingFor=plan.waiting.get(task.id)!.filter(id=>!plan.done.get(id));
    const group=plan.children.has(task.id);
    const state=plan.done.get(task.id) ? 'done' : waitingFor.length ? 'waiting' : task.state;
    let depth=0;
    for (let parent=task.parent;parent;parent=plan.byId.get(parent)!.parent) depth++;
    const assignments=task.assignments.map((a):AssignmentView=>{
      if (a.session) {
        try {
          const events=harness?.events(a.session).filter(e=>e.turnId===a.id);
          if (events?.length) {
            const end=events.findLast(e=>e.t==='done'||e.t==='queue_cancelled');
            if (!end) return {...a,state:'running'};
            if (end.t==='queue_cancelled'||end.outcome==='interrupted') return {...a,state:'cancelled'};
            return {...a,state:end.outcome==='success'?'done':'failed', detail:'Review the project transcript and independent checks.'};
          }
        } catch { /* A missing session must never cause a second launch. */ }
        return {...a,state:'unscheduled',detail:'Delivery uncertain. Inspect the original project session.'};
      }
      const run=queue.get(a.id);
      if (!run) return {...a,state:'unscheduled' as const};
      const { state, jobId, result, detail } = run;
      return {...a,state,jobId,result:result&&result.length>2400?`${result.slice(0,2400)}…`:result,detail};
    });
    return {...task,state,waitingFor,group,depth,assignments};
  });
  const leaves=tasks.filter(task=>!task.group);
  const finished=leaves.filter(task=>task.state==='done');
  const unfinished=leaves.filter(task=>task.state!=='done');
  const nextUp=unfinished.filter(task=>['todo','doing'].includes(task.state))
    .sort((a,b)=>Number(b.state==='doing')-Number(a.state==='doing')||(a.due||'9999').localeCompare(b.due||'9999'));
  const obstacle=unfinished.find(task=>task.state==='blocked');
  const late=unfinished.find(task=>task.due&&task.due<today);
  const active=m.status==='active';
  const stalled=active&&unfinished.length>0&&(!!late||!!(m.deadline&&m.deadline<today)||now-Date.parse(m.progressedAt)>=7*DAY);
  const blocked=active&&(!!blockedBy.length||!!unfinished.length&&!nextUp.length);
  const next=active&&!blockedBy.length ? nextUp[0]?.title??(!tasks.length?'Add a task':!unfinished.length?'Review the evidence and complete the mission':'') : '';
  const reason=!active ? `Mission is ${m.status}.` :
    blockedBy.length ? `Waiting for ${blockedBy.map(dep=>dep.title).join(', ')}.` :
    obstacle ? `${obstacle.title} is blocked${obstacle.reason?' · '+obstacle.reason:''}` :
    late ? `${late.title} is overdue.` :
    m.deadline&&m.deadline<today ? 'The mission deadline has passed.' :
    stalled ? 'No recorded progress in seven days.' :
    blocked ? 'Remaining work is waiting on prerequisites.' : '';
  const since = (day:string):Review => {
    const within=(stamp:string)=>{ const d=localDay(new Date(stamp)); return d>=day&&d<=today; };
    return { completed:finished.filter(t=>within(t.completedAt)).length,
      decisions:m.decisions.filter(d=>within(d.at)).length, changes:m.history.filter(e=>within(e.at)).length };
  };
  return {...m,revision,tasks,summary:{done:finished.length,total:leaves.length,next,reason,blocked,stalled},
    review:{day:since(today),week:since(addDays(today,-6))},replan:proposeDates(m,today,plan),blockedBy};
}

function newTask(seed:Partial<MissionTask>):MissionTask {
  return {id:randomUUID(),title:'',description:'',kind:'task',state:'todo',parent:'',depends:[],due:'',
    evidence:'',reason:'',completedAt:'',assignments:[],...seed};
}

function addActivity(m:MissionRecord, at:string, message:string, progress=false) {
  m.updatedAt=at;
  if (progress) m.progressedAt=at;
  m.history=[...m.history.slice(-499),{id:randomUUID(),at,text:message}];
}
function editFields(m:MissionRecord, v:Record<string,unknown>) {
  if (v.title!==undefined) m.title=text(v.title,'a title',240,true);
  if (v.description!==undefined) m.description=text(v.description,'a description',32000);
  if (v.objective!==undefined) m.objective=text(v.objective,'an objective',4000);
  if (v.criteria!==undefined) m.criteria=text(v.criteria,'success criteria',8000);
  if (v.priority!==undefined) m.priority=choice(v.priority,priorities,'priority');
  if (v.deadline!==undefined) m.deadline=date(v.deadline);
}
function checkPlan(tasks:MissionTask[]) {
  let plan:ReturnType<typeof taskPlan>;
  try { plan=taskPlan(tasks); } catch (error) { throw new MissionError(400,(error as Error).message); }
  if (tasks.some(t=>t.state!=='todo'&&t.state!=='blocked'&&plan.waiting.get(t.id)!.some(id=>!plan.done.get(id))))
    throw new MissionError(409,'Reopen or reset dependent work before changing its prerequisites.');
}

export function createMissions(vault:Vault, overnight?:Overnight, now:()=>number=Date.now, harness?:ProjectHarness) {
  const serial=createQueue();
  const items=()=>new Map((overnight?.linked()??[]).map(item=>[item.id,item]));
  const save=async (m:MissionRecord) => {
    const {id,description,createdAt:openedAt,updatedAt:changedAt,...fields}=m;
    return vault.write(pathFor(id),{...fields,id,openedAt,changedAt,type:'mission',version:1,sensitivity:'local',source:{kind:'user',ref:id}},description);
  };
  const find=async (id:unknown) => {
    if (!uuid(id)) throw new MissionError(400,'Invalid mission.');
    try { const note=await vault.read(pathFor(id)); return { note,mission:fromNote(note) }; }
    catch(error) {
      if ((error as NodeJS.ErrnoException).code==='ENOENT') throw new MissionError(404,'Mission could not be found.');
      throw new MissionError(422,'Mission data could not be read.');
    }
  };
  const linked=async (ids:string[])=>{
    const records=new Map<string,MissionRecord>();
    for (const id of ids) {
      const found=await find(id).catch(error=>{
        if (error instanceof MissionError && [404,422].includes(error.status)) return null;
        throw error;
      });
      if (found) records.set(id,found.mission);
    }
    return records;
  };
  async function editPrerequisites(m:MissionRecord, values:unknown) {
    if (!arrayOf(values,25,uuid)) throw new MissionError(400,'Choose up to 25 prerequisite missions.');
    const ids=[...new Set(values)];
    const known=await linked(ids);
    if (known.size!==ids.length) throw new MissionError(400,'Choose existing missions as prerequisites.');
    const checked=new Set<string>();
    const review=async (id:string)=>{
      if (id===m.id) throw new MissionError(400,'Mission dependencies cannot form a cycle.');
      if (checked.has(id)) return;
      checked.add(id);
      const record=known.get(id)??(await linked([id])).get(id);
      for (const next of record?.prerequisites??[]) await review(next);
    };
    for (const id of ids) await review(id);
    m.prerequisites=ids;
    return known;
  }
  const list=async () => {
    let unreadable=0;
    const missions:Mission[]=[];
    const current=now(), today=localDay(new Date(current)), queue=items();
    const records=new Map<string,MissionRecord>(), revisions=new Map<string,string>();
    for (const note of await vault.list(folder,()=>{ unreadable++; })) {
      try { const m=fromNote(note); records.set(m.id,m); revisions.set(m.id,revisionOf(note)); }
      catch { unreadable++; }
    }
    for (const m of records.values()) {
      try { missions.push(view(m,revisions.get(m.id)!,current,queue,records,harness)); }
      catch { unreadable++; }
    }
    missions.sort((a,b)=>Number(b.status==='active')-Number(a.status==='active')||
      priorities.indexOf(a.priority)-priorities.indexOf(b.priority)||
      (a.deadline||'9999').localeCompare(b.deadline||'9999')||b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
    return {missions,unreadable,today};
  };

  const apply=(v:unknown)=>serial(async()=>{
    if (!record(v)) throw new MissionError(400,'Invalid mission change.');
    const current=now(), at=new Date(current).toISOString(), today=localDay(new Date(current));
    if (v.action==='create') {
      const title=text(v.title,'an objective',v.plan===true?4000:240,true);
      const goal=v.plan===true?understandGoal(title,today):{title,deadline:''};
      const m:MissionRecord={id:randomUUID(),title:goal.title.slice(0,240),objective:title,description:'',criteria:'',
        priority:'normal',deadline:date(goal.deadline),status:'active',createdAt:at,updatedAt:at,progressedAt:at,completionEvidence:'',
        tasks:[],links:[],decisions:[],history:[],prerequisites:[]};
      if (v.project!==undefined) {
        if (!slug(v.project)) throw new MissionError(400,'Choose a valid project.');
        m.links.push({type:'project',ref:v.project});
      }
      if (v.origin!==undefined) { if (!validOrigin(v.origin)) throw new MissionError(400,'Choose a valid conversation.'); m.origin=v.origin; }
      if (v.budget!==undefined) { if (!validBudget(v.budget)) throw new MissionError(400,'Choose a valid mission budget.'); m.budget=v.budget; }
      editFields(m,{...v,title:undefined,deadline:v.deadline||undefined});
      const prerequisites=v.prerequisites===undefined ? new Map() : await editPrerequisites(m,v.prerequisites);
      if (!m.title) throw new MissionError(400,'Enter the result you want to achieve.');
      if (v.plan===true) initialPlan(m,today,seed=>{ const task=newTask(seed); m.tasks.push(task); return task.id; });
      addActivity(m,at,v.plan===true?'Created mission and drafted a plan.':'Created mission.');
      const note=await save(m);
      return {mission:view(m,revisionOf(note),current,items(),prerequisites,harness)};
    }

    const {note,mission:m}=await find(v.id);
    const oldRevision=revisionOf(note);
    if (v.revision!==oldRevision) throw new MissionError(409,'This mission has changed. Refresh and try again.');
    let prerequisites=await linked(m.prerequisites);
    const before=view(m,oldRevision,current,items(),prerequisites,harness);
    const findTask=(id:unknown)=> {
      const entry=m.tasks.find(t=>t.id===id);
      if (!entry) throw new MissionError(404,'Task could not be found.');
      return entry;
    };
    const working=()=>{ if (m.status!=='active') throw new MissionError(409,'Resume the mission before changing work.'); };
    const unblocked=()=>{ if (before.blockedBy.length) throw new MissionError(409,'Finish the prerequisite missions before proceeding.'); };
    switch (v.action) {
      case 'edit':
        if (v.budget!==undefined) {
          if (!validBudget(v.budget)) throw new MissionError(400,'Choose a valid mission budget.');
          if (before.tasks.some(t=>t.assignments.some(activeAssignment))) throw new MissionError(409,'Finish or cancel active assignments before changing the budget.');
          m.budget=v.budget;
        }
        editFields(m,v);
        if (v.prerequisites!==undefined) {
          const proposed=await editPrerequisites(m,v.prerequisites);
          if (m.status==='completed' && [...proposed.values()].some(dep=>dep.status!=='completed'))
            throw new MissionError(409,'Resume this mission before adding incomplete prerequisites.');
          prerequisites=proposed;
        }
        addActivity(m,at,'Updated mission details.');
        break;
      case 'status': {
        const status=choice(v.status,statuses,'mission status');
        if (status===m.status) break;
        if (status!=='active'&&before.tasks.some(t=>t.assignments.some(activeAssignment)))
          throw new MissionError(409,'Cancel or finish active assignments in Overnight first.');
        if (status==='completed') {
          unblocked();
          if (before.summary.done!==before.summary.total) throw new MissionError(409,'Resolve unfinished tasks before completing the mission.');
          m.completionEvidence=text(v.evidence,'mission completion evidence',4000,true);
        }
        m.status=status;
        addActivity(m,at,`Mission marked ${status}.`,status==='active'||status==='completed');
        break;
      }
      case 'task': {
        working();
        if (v.task===undefined&&m.tasks.length>=120) throw new MissionError(409,'This mission has 120 tasks and milestones.');
        const task=v.task===undefined?newTask({}):findTask(v.task);
        if (v.title!==undefined||!task.title) task.title=text(v.title,'a task title',240,true);
        if (v.description!==undefined) task.description=text(v.description,'task details',4000);
        if (v.kind!==undefined) task.kind=choice(v.kind,kinds,'task type');
        if (v.parent!==undefined) task.parent=v.parent===''?'':findTask(v.parent).id;
        if (v.due!==undefined) task.due=date(v.due);
        if (v.depends!==undefined) {
          if (!arrayOf(v.depends,120,uuid)) throw new MissionError(400,'Choose valid task dependencies.');
          task.depends=[...new Set(v.depends)];
        }
        if (v.task===undefined) {
          if (task.parent&&before.tasks.some(t=>t.id===task.parent&&t.state==='done'))
            throw new MissionError(409,'Reopen the completed milestone or add a new one.');
          m.tasks.push(task);
        }
        checkPlan(m.tasks);
        addActivity(m,at,`${v.task===undefined?'Added':'Edited'} ${task.kind} “${task.title}”.`);
        break;
      }
      case 'move': {
        working();
        const task=findTask(v.task), selected=before.tasks.find(t=>t.id===task.id)!;
        if (selected.group) throw new MissionError(409,'Update the tasks inside this milestone.');
        const state=choice(v.state,states,'task status');
        if (state==='doing'||state==='done') unblocked();
        if (selected.state==='waiting'&&state!=='todo') throw new MissionError(409,'This task is waiting for prerequisites.');
        if (state==='done'&&selected.assignments.some(activeAssignment))
          throw new MissionError(409,'Cancel or finish the assignment in Overnight first.');
        task.state=state;
        task.evidence=state==='done'?text(v.evidence,'completion evidence',4000,true):'';
        task.reason=state==='blocked'?text(v.reason,'a blocker reason',2000,true):'';
        task.completedAt=state==='done'?at:'';
        checkPlan(m.tasks);
        addActivity(m,at,`Updated “${task.title}” to ${state}.`,state==='doing'||state==='done');
        break;
      }
      case 'decision': {
        const detail=text(v.text,'the decision',2000,true), reason=text(v.reason,'the decision rationale',2000,true);
        if (m.decisions.length>=500) throw new MissionError(409,'This mission has 500 decisions.');
        const supersedes=m.decisions.find(d=>d.id===v.supersedes);
        if (v.supersedes!==undefined&&(!supersedes||m.decisions.some(d=>d.supersedes===supersedes.id)))
          throw new MissionError(409,'Choose a current decision to supersede.');
        m.decisions.push({id:randomUUID(),text:detail,reason,at,...(supersedes?{supersedes:supersedes.id}:{})});
        addActivity(m,at,supersedes?'Revised a recorded decision.':'Recorded a decision.');
        break;
      }
      case 'link':
      case 'unlink': {
        const link={type:v.type,ref:typeof v.ref==='string'?v.ref.trim():v.ref};
        if (!validLink(link)) throw new MissionError(400,'Enter a valid reference for that link type.');
        const existing=m.links.some(x=>x.type===link.type&&x.ref===link.ref);
        if (v.action==='unlink') m.links=m.links.filter(x=>x.type!==link.type||x.ref!==link.ref);
        if (v.action==='link'&&!existing) {
          if (m.links.length>=150) throw new MissionError(409,'This mission has 150 links.');
          if (link.type==='session'&&!(await vault.list('Chats',()=>{})).some(n=>n.fm.id===link.ref&&n.fm.type==='harness'))
            throw new MissionError(400,'Choose a saved project session.');
          if (link.type==='chat'&&!(await vault.list('Chats',()=>{})).some(n=>n.fm.id===link.ref&&n.fm.type==='chat'))
            throw new MissionError(400,'Choose a reference to a saved chat.');
          m.links.push(link);
        }
        addActivity(m,at,v.action==='link'?'Added a context link.':'Removed a context link.');
        break;
      }
      case 'replan': {
        working();
        const changes:unknown = v.changes;
        if (!before.replan.length||!Array.isArray(changes)||changes.length!==before.replan.length||
            before.replan.some((change,index)=>{
              const submitted:unknown = changes[index];
              return !record(submitted)||submitted.id!==change.id||submitted.due!==change.due;
            }))
          throw new MissionError(409,'Review the current date proposal before applying it.');
        for (const change of before.replan) findTask(change.id).due=change.due;
        addActivity(m,at,`Accepted a date proposal for ${before.replan.length} items.`);
        break;
      }
      case 'project':
      case 'assign': {
        working();
        unblocked();
        if (v.action==='assign'&&!overnight) throw new MissionError(503,'Overnight is unavailable.');
        if (m.budget?.maxRuns!==undefined && m.tasks.reduce((n,t)=>n+t.assignments.length,0)>=m.budget.maxRuns)
          throw new MissionError(409,'The mission run budget is exhausted.');
        if (m.budget?.deadlineAt && Date.parse(m.budget.deadlineAt)<=current)
          throw new MissionError(409,'The mission time budget is exhausted.');
        if (m.budget?.maxCostUsd!==undefined)
          throw new MissionError(409,'The provider cannot enforce a cost budget; this assignment cannot start.');
        if (v.confirm!==true) throw new MissionError(400,'Confirm the brief is safe to share with the selected agent.');
        const task=findTask(v.task), selected=before.tasks.find(t=>t.id===task.id)!;
        if (selected.group||!['todo','doing'].includes(selected.state))
          throw new MissionError(409,'Choose a ready task before assigning it.');
        if (selected.assignments.some(activeAssignment)) throw new MissionError(409,'This task already has an active assignment.');
        if (task.assignments.length>=100) throw new MissionError(409,'This task has 100 assignments.');
        if (v.action==='project') {
          if (!harness || typeof v.session!=='string' || !m.links.some(l=>l.type==='session'&&l.ref===v.session))
            throw new MissionError(400,'Choose a linked project session.');
          if (m.budget?.deadlineAt) throw new MissionError(409,'Use Overnight for a timed assignment.');
          const session=harness.get(v.session);
          if (session.backend!==v.backend || session.updatedAt!==v.updatedAt || session.state!=='idle'||session.archived||session.openedBy)
            throw new MissionError(409,'Review the current project session before sending.');
          const brief=text(v.brief,'a project brief',4000,true), turnId=randomUUID();
          task.assignments.push({id:turnId,agent:session.backend,at,session:v.session});
          addActivity(m,at,`Requested a project turn for “${task.title}”.`);
          const saved=await save(m);
          try { await harness.send(v.session,brief,undefined,false,undefined,{turnId,updatedAt:session.updatedAt,backend:session.backend}); }
          catch { throw new MissionError(409,'Delivery uncertain. Check the project session before starting another turn.'); }
          return {mission:view(m,revisionOf(saved),current,items(),prerequisites,harness)};
        }
        if (!slug(v.agent)) throw new MissionError(400,'Choose an agent.');
        const brief=text(v.brief,'an agent brief',4000,true);
        if (typeof v.at!=='string'||!Number.isFinite(Date.parse(v.at))||Date.parse(v.at)<=current||Date.parse(v.at)>current+31*DAY)
          throw new MissionError(400,'Choose a time within the next 31 days.');
        if (m.budget?.deadlineAt && Date.parse(v.at)>=Date.parse(m.budget.deadlineAt))
          throw new MissionError(409,'The assignment must start before the mission time budget expires.');
        const assignment={id:randomUUID(),agent:v.agent,at:new Date(v.at).toISOString()};
        task.assignments.push(assignment);
        addActivity(m,at,`Requested an Overnight assignment for “${task.title}”.`);
        const saved=await save(m);
        try { await overnight!.add({agent:assignment.agent,at:assignment.at,task:brief},{id:assignment.id,...(m.budget?.deadlineAt ? {deadlineAt:m.budget.deadlineAt} : {}),...(m.budget?.maxCostUsd!==undefined ? {maxCostUsd:m.budget.maxCostUsd} : {})}); }
        catch(error) { throw new MissionError(409,(error as NodeJS.ErrnoException).code?'Could not schedule the assignment.':(error as Error).message); }
        return {mission:view(m,revisionOf(saved),current,items(),prerequisites,harness)};
      }
      default: throw new MissionError(400,'Unknown mission change.');
    }
    const saved=await save(m);
    return {mission:view(m,revisionOf(saved),current,items(),prerequisites,harness)};
  });
  return {list,apply};
}
