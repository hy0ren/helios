import type { ChatService } from './chat.ts';
import type { Mission } from './missions.ts';
import type { Memory } from './memory.ts';

type Context = { history: { role:'user'|'assistant'; text:string }[]; scope?:string; thread?:string; previousOwnerText?:string };

// Comms owns the transcript. Use a stateless local inference turn to avoid a second copy in Chats.
type CheckSummary = {verified:boolean; attempts:{state:string}[]; stopReason?:string};
export function createHeliosReply(chat: Pick<ChatService,'stream'>, memory: Pick<Memory,'command'|'recall'>, validScope?:(scope:string)=>boolean, plans?:()=>Promise<Mission[]>, checks?:(id:string)=>Promise<CheckSummary[]>) {
  return async (text:string, channel:string, _local:boolean, context:Context = {history:[]}) => {
    if (channel !== 'dm-helios') throw Error('Helios requires a direct conversation');
    if (context.scope && validScope && !validScope(context.scope)) throw Error('Select an existing project');
    const command = await memory.command(text, context.scope, context.previousOwnerText);
    if (command !== null) return command;
    if (plans && /^(?:continue yesterday['’]s work|morning digest|mission status|what(?:'s| is) next)[.?!]?$/i.test(text.trim())) {
      const linked = (await plans()).filter(m => {
        if (m.origin?.channel !== channel || m.origin.thread !== context.thread || m.status === 'archived') return false;
        const projects = m.links.filter(l => l.type === 'project');
        return context.scope ? projects.some(l => 'project:' + l.ref === context.scope) : !projects.length;
      });
      if (!linked.length) return 'No missions in this thread and scope. Open Missions to create a plan.';
      return (await Promise.all(linked.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0,8).map(async m => {
        const progress = m.summary.done + ' of ' + m.summary.total + ' complete';
        const activity = m.tasks.flatMap(t => t.assignments).map(a => a.agent + ' ' + a.state).slice(-3);
        const sessions = await Promise.all(m.links.filter(l=>l.type==='session').slice(0,4).map(async l=>{
          if (!checks) return 'Project checks unavailable.';
          try {
            const rows=await checks(l.ref);
            return rows.length ? rows.slice(0,4).map(row=>{
              const count=row.attempts.length, state=row.attempts.at(-1)?.state ?? 'pending';
              return 'Project check: '+(row.verified?'Repair verified':state)+' · '+count+' '+(count===1?'attempt':'attempts')+
                (row.stopReason && !row.verified?' · '+row.stopReason:'');
            }).join('\n') : 'No project checks recorded.';
          } catch { return 'Project checks unavailable.'; }
        }));
        return [m.title + ' (' + m.status + ')', progress, m.summary.reason, m.summary.next, ...activity, ...sessions].filter(Boolean).join('\n');
      }))).join('\n\n');
    }
    const references = await memory.recall(text, true, false, context.scope);
    const inlineContext = references.map(m => ({
      section:'Memory (reference only)', sensitivity:'local' as const,
      text:JSON.stringify({topic:m.topic, text:m.text}),
    }));
    let reply = '';
    for await (const event of chat.stream({
      text, choice:'Local general', effort:'Medium', context:[], forceLocal:true,
      invisible:true, level:'local', history:context.history.slice(-12), inlineContext,
    }, AbortSignal.timeout(5 * 60_000))) {
      if (event.event === 'error') throw Error('Local Helios reply interrupted');
      if (event.event === 'text' && typeof event.data.t === 'string') reply += event.data.t;
    }
    if (!reply.trim()) throw Error('No reply from the local model');
    if (references.length) reply += '\n\nMemory supplied · ' + references.map(m =>
      m.topic + (m.pinned ? ' (pinned)' : ' (topic match)')).join(', ');
    return reply;
  };
}
