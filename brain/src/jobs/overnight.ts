import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readFile, rename, rm, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { createQueue } from '../queue.ts';
import type { JobEnd, Runner } from './runner.ts';
import type { Agents } from '../agents.ts';
import type { Teams } from '../harness/teams.ts';
import { selectedModel } from './launch.ts';
import type { TeamRuns } from './team-run.ts';

type Choice = { agent?:string; team?:string; label:string; tool:string; model?:string; fingerprint:string };
type Review = {agent:string;kind:string;accepted:number;reviewed:number;rank:number};
type Recommend = (choices:Pick<Choice,'agent'|'tool'|'model'>[]) => Promise<Review[]>;
type Item = Choice & {
  id:string; task:string; deadlineAt?:string; project?:string; at:string; updatedAt:string;
  state:'queued'|'running'|'starting'|'done'|'failed'|'cancelled';
  jobId?:string; result?:string; detail?:string; reviewed?:boolean; linked?:true; hidden?:true;
};
const active = (i:Item) => ['queued','starting','running'].includes(i.state);
const publicChoice = <T extends Choice>({fingerprint, ...fields}:T) => fields;
const publicItem = ({linked, hidden, ...item}:Item) => publicChoice(item);
const fingerprint = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function overnightQueue(d:{
  dataDir:string; now:()=>number; choices:()=>Promise<Choice[]>;
  recommend?:Recommend;
  start:(item:Item)=>Promise<string>; cancel:(jobId:string)=>Promise<boolean>;
}) {
  const path = join(d.dataDir,'overnight.json');
  let items:Item[] = await readFile(path,'utf8').then(raw=>JSON.parse(raw), e=>{
    if (e.code==='ENOENT') return [];
    throw e;
  });
  if (!Array.isArray(items)) throw Error('Unreadable overnight queue');
  const stamp = () => new Date(d.now()).toISOString();
  const serial = createQueue();
  async function save(next:Item[]) {
    const tmp = path+'.'+randomUUID();
    const file = await open(tmp,'wx',0o600);
    try {
      try { await file.writeFile(JSON.stringify(next)); await file.sync(); }
      finally { await file.close(); }
      await rename(tmp,path);
      items = next;
    } finally { await rm(tmp,{force:true}); }
  }
  const update = (id:string, patch:Partial<Item>) => save(items.map(i=>i.id===id?{...i,...patch,updatedAt:stamp()}:i));
  // Claim before launching. A crash between those operations requires a human decision, never a second launch.
  if (items.some(i=>i.state==='starting'||i.state==='running')) {
    await save(items.map(i=>i.state==='starting'||i.state==='running'
      ? {...i,state:'failed',updatedAt:stamp(),detail:'Brain restarted. Check Jobs before trying again.'} : i));
  }
  const list = () => items.filter(i=>!i.hidden).map(publicItem);
  return {
    list,
    linked:()=>items.filter(i=>i.linked).map(publicItem),
    choices:async()=> {
      const choices = (await d.choices()).map(publicChoice);
      const recommendations = await d.recommend?.(choices).catch(()=>[]) ?? [];
      return choices.map(choice => ({...choice,...(choice.agent && recommendations.length ? {
        recommendations: recommendations.filter(row=>row.agent===choice.agent).map(({agent:_,...review})=>review)
      } : {})}));
    },
    add:(input:unknown, link?:{id:string;deadlineAt?:string;maxCostUsd?:number})=>serial(async()=>{
      if (!input || typeof input!=='object' || Array.isArray(input) ||
          Object.keys(input).some(k=>!['at','task','agent','team','project'].includes(k))) throw Error('Invalid overnight task');
      const { at, task, agent, team, project } = input as Record<string,unknown>;
      if (typeof task!=='string'||!task.trim()||task.length>4000||typeof at!=='string'||!Number.isFinite(Date.parse(at))||
          Date.parse(at)<=d.now()||Date.parse(at)>d.now()+31*86400000) throw Error('Give a task and a future time within 31 days');
      if (team!==undefined ? typeof project!=='string'||!project.startsWith('/')||project.length>4096||/[\r\n\0]/.test(project) : project!==undefined)
        throw Error('A team needs an absolute project folder');
      if (link?.maxCostUsd!==undefined) throw Error('Cannot enforce a cost limit for this provider');
      if (link?.deadlineAt!==undefined && (!Number.isFinite(Date.parse(link.deadlineAt)) || Date.parse(link.deadlineAt)<=Date.parse(at)))
        throw Error('Schedule the task before its deadline');
      const choice = (await d.choices()).find(c=>c.agent===agent&&c.team===team);
      if (!choice) throw Error('Choose an available agent or team');
      if (link && (!/^[0-9a-f-]{36}$/.test(link.id)||items.some(i=>i.id===link.id))) throw Error('Assignment already exists');
      if (items.filter(active).length>=12) throw Error('Twelve tasks are already scheduled or running');
      const item:Item = { ...choice, id:link?.id??randomUUID(), ...(link ? {linked:true,deadlineAt:link.deadlineAt} : {}), task:task.trim(), at:new Date(at).toISOString(), updatedAt:stamp(),
        ...(typeof project==='string'?{project}:{}),state:'queued' };
      await save([item,...items]);
      return publicItem(item);
    }),
    act:(id:string,action:string)=>serial(async()=>{
      const item=items.find(i=>i.id===id&&!i.hidden);
      if (!item) throw Error('Unknown task');
      if (action==='cancel'&&active(item)) {
        if (item.jobId&&!await d.cancel(item.jobId)) throw Error('The job has already ended');
        await update(id,{state:'cancelled'});
      } else if (action==='review'&&!active(item)) await update(id,{reviewed:true});
      else if (action==='remove'&&item.reviewed) {
        if (item.linked) await update(id,{hidden:true});
        else await save(items.filter(i=>i!==item));
      }
      else throw Error('This task has changed. Refresh to continue.');
    }),
    tick:()=>serial(async()=>{
      for (const item of items) {
        if (!active(item) || !item.deadlineAt || Date.parse(item.deadlineAt)>d.now()) continue;
        if (item.jobId && !await d.cancel(item.jobId)) continue;
        await update(item.id,{state:'cancelled',detail:'Mission deadline reached.'});
      }
      const due=items.filter(i=>i.state==='queued'&&Date.parse(i.at)<=d.now()).sort((a,b)=>a.at.localeCompare(b.at));
      for (const item of due) {
        if (items.filter(i=>i.state==='running').length>=2) break;
        if (d.now()-Date.parse(item.at)>6*3600000) {
          await update(item.id,{state:'failed',detail:'Missed the scheduled time by more than six hours.'}); continue;
        }
        await update(item.id,{state:'starting'});
        let jobId:string;
        try {
          const same=(await d.choices()).some(c=>c.agent===item.agent&&c.team===item.team&&c.fingerprint===item.fingerprint);
          if (!same) { await update(item.id,{state:'failed',detail:'Assignment changed or paused. Review before scheduling again.'}); continue; }
          if (item.deadlineAt && Date.parse(item.deadlineAt)<=d.now()) {
            await update(item.id,{state:'cancelled',detail:'Mission deadline reached.'}); continue;
          }
          jobId=await d.start(item);
        } catch {
          await update(item.id,{state:'failed',detail:'Could not start. Check the assignment, folder and Jobs.'}); continue;
        }
        await update(item.id,{state:'running',jobId});
      }
    }),
    finish:(jobId:string,end:JobEnd)=>serial(async()=>{
      const item=items.find(i=>i.jobId===jobId&&i.state==='running');
      if (item) await update(item.id,{state:end.outcome==='fail'?'failed':end.outcome==='cancel'?'cancelled':'done',
        result:end.text?.slice(0,100000),detail:end.detail?.slice(0,2000)});
    }),
    patch:async(id:string)=>{
      const row=items.find(i=>i.id===id&&!i.hidden&&i.team&&!active(i));
      if (!row?.jobId||!/^job-[a-f0-9-]{36}$/.test(row.jobId)) throw Error('No patch available');
      const dir=join(d.dataDir,'team-runs'), parent=await lstat(dir);
      if (!parent.isDirectory() || parent.uid!==process.getuid!() || (parent.mode & 0o022)) throw Error('Unsafe patch folder');
      const file=await open(join(dir,row.jobId+'.patch'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      try {
        const info=await file.stat();
        if (!info.isFile() || info.uid!==process.getuid!() || info.nlink!==1 || (info.mode & 0o077)) throw Error('Unsafe patch file');
        if (info.size>2_000_000) throw Error('Review this large patch on the Mac');
        return {patch:await file.readFile('utf8')};
      } finally { await file.close(); }
    },
  };
}
export type Overnight = Awaited<ReturnType<typeof overnightQueue>>;

export async function createOvernight(dataDir:string, runner:Runner, agents:Agents, teams:Teams, teamRuns?:TeamRuns, control?:{recommend:Recommend}) {
  const queue = await overnightQueue({ dataDir, now:Date.now, cancel:runner.cancelJob, recommend:control?.recommend,
    async choices() {
      await agents.load();
      const choices:Choice[] = agents.list().filter(a=>!a.paused).map(a=>{
        const tool = a.grp==='always' && a.tool!=='local-coder' ? 'local-general' : a.tool;
        return {agent:a.id,label:a.n,tool,model:selectedModel(a,tool),fingerprint:fingerprint(a)};
      });
      if (teamRuns) for (const t of await teams.list()) if (!('error' in t)) choices.push({
        team:t.name,label:t.name+' team',tool:t.orchestrator.model,fingerprint:fingerprint(t),
      });
      return choices;
    },
    async start(i) {
      const task=i.task+'\n\nFor morning review, report results, evidence, proposed changes, tests run and open questions. Leave approvals to Daniel.';
      if (i.team && teamRuns) return (await teamRuns.start({team:i.team,cwd:i.project!,task}, {matches:t=>fingerprint(t)===i.fingerprint})).jobId;
      return (await runner.createJob({agent:i.agent!,task}, {matches:a=>fingerprint(a)===i.fingerprint})).id;
    },
  });
  runner.onEnd((id,end)=>{ void queue.finish(id,end).catch(()=>console.error('helios: could not save overnight result')); });
  return queue;
}
