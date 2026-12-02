import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { projectActionOutput } from '../../../desktop/terminal/action-output.mjs';
import { projectActions } from '../../../desktop/terminal/actions.mjs';
import { projectActionReceipts } from '../../../desktop/terminal/action-receipts.mjs';
import type { EventLog } from '../log.ts';
import type { Harness } from './session.ts';
import { runWorktreeAction } from './worktree-action-exec.ts';

type WorktreeChat = ReturnType<Harness['get']>;
type ActionEvent = {
  trigger: 'runOnWorktreeCreate' | 'runOnSettle';
  key: string;
  at: number;
  attempt?: string;
};

function actionEvent(chat: WorktreeChat): ActionEvent | undefined {
  const {id,settlement,settled,worktreeSetup,worktreeSetupAttempt,worktreeSetupAt,worktreeCreatedAt}=chat;
  if (settled && settlement) return {
    trigger:'runOnSettle',key:JSON.stringify([id,'runOnSettle',settlement.id]),at:settlement.at
  };
  if (settled || worktreeSetup==='failed' || worktreeCreatedAt===undefined) return;
  if (worktreeSetup==='pending' && worktreeSetupAttempt && worktreeSetupAt!==undefined) return {
    trigger:'runOnWorktreeCreate',key:JSON.stringify([id,'required-setup',worktreeSetupAttempt]),at:worktreeSetupAt,attempt:worktreeSetupAttempt
  };
  if (chat.worktreeSetupManaged) return;
  return {trigger:'runOnWorktreeCreate',key:JSON.stringify([id,'runOnWorktreeCreate',worktreeCreatedAt]),at:worktreeCreatedAt};
}

export async function worktreeActionRunning(chat: WorktreeChat, dataDir: string) {
  const {id,settlement,worktreeSetupAttempt,worktreeCreatedAt}=chat;
  const keys=[
    ...(settlement?[JSON.stringify([id,'runOnSettle',settlement.id])]:[]),
    ...(worktreeSetupAttempt?[JSON.stringify([id,'required-setup',worktreeSetupAttempt])]:[]),
    ...(worktreeCreatedAt!==undefined?[JSON.stringify([id,'runOnWorktreeCreate',worktreeCreatedAt])]:[])
  ];
  if(!keys.length)return false;
  try { await lstat(join(dataDir,'action-receipts')); }
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}
  const receipts=projectActionReceipts(dataDir);
  return keys.some(key=>receipts.read(key)==='started'&&receipts.running(key));
}

export function startWorktreeActions({harness,dataDir,protectedPaths,log}: {
  harness: Pick<Harness,'get'|'list'|'projectFolder'|'resolveWorktreeSetup'>;
  dataDir: string;
  protectedPaths: string[];
  log: Pick<EventLog,'append'>;
}) {
  if (process.platform!=='darwin') return async()=>{};
  const actions=projectActions(dataDir), controller=new AbortController();
  const output=projectActionOutput(dataDir);
  let receipts:ReturnType<typeof projectActionReceipts>|undefined;
  const active=new Map<string,Promise<void>>();
  const observed=new Map<string,string>();
  const {signal}=controller;
  const enabled=(project:string,at:number)=> {
    const mode=actions.background(project);
    return !!mode && mode.enabledAt<at;
  };

  async function run(chat: WorktreeChat, event: ActionEvent) {
    const {id,cwd}=chat;
    const location=await harness.projectFolder(id);
    if (signal.aborted || location.path!==cwd || location.project!==chat.projectRoot || !enabled(location.project,event.at) ||
        !await current(id,location,event)) return;
    receipts??=projectActionReceipts(dataDir);
    const prior=receipts.read(event.key);
    if (prior) {
      if (prior==='started' && receipts.running(event.key)) return;
      if (event.attempt) await harness.resolveWorktreeSetup(id,prior==='succeeded'?'ready':'failed',event.attempt);
      observed.set(id,event.key);
      return;
    }
    if (event.at<receipts.epoch) {
      if (event.attempt) await harness.resolveWorktreeSetup(id,'failed',event.attempt);
      observed.set(id,event.key);
      return;
    }
    const since=event.trigger+'Since';
    const eligible=actions.read(location.project).filter(action=>action[event.trigger] && action[since]<=event.at);
    if (!eligible.length && !event.attempt) { observed.set(id,event.key); return; }
    if (!receipts.claim(event.key,{pid:process.pid})) return;
    let ok=true;
    try {
      for (const action of eligible) {
        if (signal.aborted || !await current(id,location,event)) {ok=false;break;}
        const audit={type:'action' as const,agent:'owner',action:'local.write' as const,tool:'Worktree action'};
        await log.append({...audit,outcome:'run',title:'Started a worktree action in the Brain'});
        const saved=actions.read(location.project).find(item=>item.id===action.id);
        if (signal.aborted || !enabled(location.project,event.at) ||
            !saved?.[event.trigger] || saved[since]!==action[since] || saved.command!==action.command) {
          ok=false;
          await log.append({...audit,outcome:'cancel',title:'Worktree action authorization changed'});
          break;
        }
        const result=await runWorktreeAction({cwd,project:location.project,command:saved.command,protectedPaths,signal});
        ok &&= result.ok;
        const key=createHash('sha256').update(JSON.stringify([event.key,saved.id])).digest('hex');
        try { output.write({id,path:cwd,project:location.project},{key,name:saved.name,...result}); }
        catch { console.warn('Could not save background worktree action output'); }
        await log.append({...audit,outcome:result.ok?'done':'fail',title:result.ok?'Finished a worktree action in the Brain':'Worktree action failed in the Brain'});
      }
    } catch {
      ok=false;
    }
    receipts.finish(event.key,ok?'succeeded':'failed');
    if (!signal.aborted && event.attempt) await harness.resolveWorktreeSetup(id,ok?'ready':'failed',event.attempt);
    observed.set(id,event.key);
  }

  async function current(id:string, location:Awaited<ReturnType<Harness['projectFolder']>>, event:ActionEvent) {
    const latest=await harness.projectFolder(id);
    if (signal.aborted || latest.path!==location.path || latest.project!==location.project || !enabled(latest.project,event.at)) return false;
    if (actionEvent(harness.get(id))?.key!==event.key) return false;
    if (event.trigger==='runOnSettle') return !!latest.settlement;
    return event.attempt ? latest.worktreeSetupAttempt===event.attempt : !latest.worktreeSetupManaged && latest.worktreeCreatedAt!==undefined;
  }

  function scan() {
    if (signal.aborted) return;
    const modes=new Map<string, ReturnType<typeof actions.background>>();
    for (const chat of harness.list()) {
      const {id,cwd,projectRoot}=chat;
      if (active.size>=4) break;
      if (chat.archived || !projectRoot || cwd===projectRoot || active.has(cwd)) continue;
      const event=actionEvent(chat);
      if (!event || observed.get(id)===event.key) continue;
      if (!modes.has(projectRoot)) {
        try { modes.set(projectRoot,actions.background(projectRoot)); }
        catch { modes.set(projectRoot,null); }
      }
      const mode=modes.get(projectRoot);
      if (!mode || mode.enabledAt>=event.at) continue;
      const task=run(chat,event).catch(()=>{}).finally(()=>active.delete(cwd));
      active.set(cwd,task);
    }
  }
  const timer=setInterval(scan,2000);
  timer.unref();
  scan();
  return async()=>{
    clearInterval(timer);
    controller.abort();
    await Promise.all(active.values());
  };
}
