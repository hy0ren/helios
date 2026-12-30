import { DAY, localDay } from './dates.ts';
import type { MissionRecord, MissionTask } from './missions.ts';

export function addDays(day:string, days:number) {
  const [y,m,d]=day.split('-').map(Number);
  return localDay(new Date(y,m-1,d+days,12));
}
const daysBetween = (from:string, to:string) => Math.round((Date.parse(to)-Date.parse(from))/DAY);

const quantities:Record<string,number> = {
  one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, eleven:11, twelve:12,
};
export function understandGoal(prompt:string, today:string) {
  const request = prompt.trim().replace(/^(?:please\s+)?(?:help me|i (?:want|need) to|make a plan to|plan to)\s+/i,'');
  const relative = /(?:\s+(?:(?:over|within|in|during)\s+(?:(?:the\s+)?next\s+)?)(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(days?|weeks?|months?)|\s+(?:by )?(tomorrow|next week|next month))(?=[.!?]?$)/i.exec(request);
  const absolute = /\s+by\s+(\d{4}-\d{2}-\d{2})(?=[.!?]?$)/i.exec(request);
  let deadline = absolute?.[1] ?? '';
  if (relative) {
    const unit = relative[2]?.toLowerCase() ?? relative[3].toLowerCase();
    const quantity = relative[1] ? (quantities[relative[1].toLowerCase()] ?? Number(relative[1])) : 1;
    if (unit.includes('month')) {
      const [year,month,day]=today.split('-').map(Number);
      const last = new Date(year,month-1+quantity+1,0,12).getDate();
      deadline=localDay(new Date(year,month-1+quantity,Math.min(day,last),12));
    } else {
      deadline=addDays(today,quantity*(unit.includes('week')?7:1));
    }
  }
  const goal = request.slice(0,(relative??absolute)?.index ?? request.length).trim().replace(/[.!?]+$/,'');
  return { deadline, title:goal.charAt(0).toUpperCase()+goal.slice(1) };
}

type TaskSeed = {title:string; kind?:'milestone'; parent?:string; depends?:string[]; due?:string};
export function initialPlan(mission:MissionRecord, today:string, add:(seed:TaskSeed)=>string) {
  const span = mission.deadline ? Math.max(0,daysBetween(today,mission.deadline)) : 14;
  const due = (fraction:number) => addDays(today,Math.ceil(span*fraction));
  const first = add({title:'Define scope', kind:'milestone', due:due(.25)});
  const outline = add({title:`Outline how to ${mission.title.charAt(0).toLowerCase()+mission.title.slice(1)}`.slice(0,240),parent:first,due:due(.15)});
  add({title:'Confirm the success criteria and resources',parent:first,depends:[outline],due:due(.25)});
  const second = add({title:'Carry out the plan', kind:'milestone', depends:[first], due:due(.75)});
  const execute = add({title:'Deliver the first usable result',parent:second,due:due(.6)});
  add({title:'Resolve issues from review',parent:second,depends:[execute],due:due(.75)});
  const final = add({title:'Verify results',kind:'milestone',depends:[second],due:due(1)});
  add({title:'Check the result and record evidence',parent:final,due:due(1)});
}

export function taskPlan(tasks:MissionTask[]) {
  const byId = new Map(tasks.map(task=>[task.id,task]));
  if (byId.size!==tasks.length) throw Error('Task IDs must be unique');
  const children = new Map<string,MissionTask[]>();
  for (const task of tasks) {
    if (task.parent) {
      if (byId.get(task.parent)?.kind!=='milestone') throw Error('Choose an existing milestone as the parent');
      const siblings=children.get(task.parent)??[];
      siblings.push(task);
      children.set(task.parent,siblings);
    }
    if (task.depends.some(id=>!byId.has(id))) throw Error('Choose existing tasks as dependencies');
  }
  const ancestors = (task:MissionTask) => {
    const chain:MissionTask[] = [];
    let parent = task.parent;
    const seen = new Set([task.id]);
    while (parent) {
      if (seen.has(parent)) throw Error('Milestones cannot form a cycle');
      seen.add(parent);
      const entry = byId.get(parent)!;
      chain.push(entry);
      parent=entry.parent;
    }
    return chain;
  };
  const waiting = new Map<string,string[]>();
  for (const task of tasks) {
    waiting.set(task.id,[...new Set([task,...ancestors(task)].flatMap(item=>item.depends))]);
  }
  const done = new Map<string,boolean>(), visiting = new Set<string>();
  const resolve = (id:string):boolean => {
    if (done.has(id)) return done.get(id)!;
    if (visiting.has(id)) throw Error('Task dependencies cannot form a cycle');
    visiting.add(id);
    const inputs=[...waiting.get(id)!,...(children.get(id)??[]).map(task=>task.id)];
    const ready=inputs.map(resolve).every(Boolean);
    const complete=ready && (children.has(id)||byId.get(id)!.state==='done');
    visiting.delete(id);
    done.set(id,complete);
    return complete;
  };
  tasks.forEach(task=>resolve(task.id));
  return { byId, children, waiting, done };
}

export function proposeDates(mission:MissionRecord, today:string, plan:ReturnType<typeof taskPlan>) {
  if (mission.status!=='active') return [];
  const outdated = mission.tasks.filter(task=>!plan.done.get(task.id)&&task.due&&task.due<today);
  if (!outdated.length) return [];
  const first=outdated.map(task=>task.due).sort()[0];
  const shift=daysBetween(first,today)+1;
  return mission.tasks.flatMap(task=>{
    if (plan.done.get(task.id)||!task.due) return [];
    const due=addDays(task.due,shift);
    return [{id:task.id,due}];
  });
}
