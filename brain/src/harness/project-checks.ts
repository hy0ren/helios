import { createHash, randomUUID } from 'node:crypto';
import type { RecordLine } from './session-model.ts';

export type ProjectCheck = {id:string;command:string;timeoutSeconds:number;maxAttempts:number;guardPaths:string[]};
export type CheckRevision = {index?:string;source?:string;definitions?:string};
export type CheckResult = {output:string;revision?:CheckRevision}
  & ({state:'passed';exitCode:0}|{state:'failed';exitCode:number}|{state:'blocked';exitCode?:never});
type Attempt = {turnId:string;at:string} & (CheckResult | {state:'pending'|'running'|'interrupted'});
type Check = ProjectCheck & {attempts:Attempt[];verified:boolean;stopReason?:string};
const checkId = (id:unknown):id is string => typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id);
export const checkDigest = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validRange = (n:unknown,min:number,max:number) => typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const validPath = (path:unknown):path is string => typeof path==='string'&&path.length>0&&path.length<=512
  &&!/[\x00-\x1f\x7f\\]/.test(path)&&path.split('/').every(part=>part!==''&&part!=='.'&&part!=='..');

export function validProjectCheck(input:unknown):input is ProjectCheck {
  const check=input as ProjectCheck;
  return !!check&&typeof check==='object'&&checkId(check.id)&&typeof check.command==='string'&&check.command.trim().length>0
    &&check.command.length<=2000&&!/[\x00-\x1f\x7f]/.test(check.command)&&validRange(check.timeoutSeconds,1,300)
    &&validRange(check.maxAttempts,1,5)&&Array.isArray(check.guardPaths)&&check.guardPaths.length<=8&&check.guardPaths.every(validPath);
}

export function validCheckResult(input:unknown):input is CheckResult {
  const result=input as CheckResult;
  if(!result||typeof result.output!=='string'||result.output.length>8000)return false;
  if(result.revision!==undefined&&(!result.revision||typeof result.revision!=='object'||Object.entries(result.revision)
    .some(([key,hash])=>!['index','source','definitions'].includes(key)||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))))return false;
  if(result.state==='passed')return result.exitCode===0;
  if(result.state==='failed')return validRange(result.exitCode,1,125);
  return result.state==='blocked'&&result.exitCode===undefined;
}

export function nextProjectCheck(input:unknown, checks:Check[]):ProjectCheck {
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid project check');
  const request=input as Partial<ProjectCheck> & {checkId?:string};
  if(Object.hasOwn(request,'checkId')){
    if(Object.keys(request).length!==1||!checkId(request.checkId))throw Error('Invalid project check retry');
    const check=checks.find(row=>row.id===request.checkId);
    if(!check)throw Error('Project check not found');
    if(check.stopReason)throw Error(check.stopReason);
    const {attempts,verified,stopReason,...config}=check;
    if(attempts.some(attempt=>attempt.state==='pending'||attempt.state==='running'))throw Error('A project check attempt is already pending');
    return config;
  }
  if(Object.keys(request).some(key=>!['command','timeoutSeconds','maxAttempts','guardPaths'].includes(key)))throw Error('Invalid project check');
  const config={id:randomUUID(),command:typeof request.command==='string'?request.command.trim():request.command,
    timeoutSeconds:request.timeoutSeconds===undefined?60:request.timeoutSeconds,
    maxAttempts:request.maxAttempts===undefined?3:request.maxAttempts,guardPaths:request.guardPaths===undefined?[]:request.guardPaths};
  if(!validProjectCheck(config))throw Error('Enter one check command, 1–300 seconds and 1–5 attempts');
  if(checks.length>=50)throw Error('This session has 50 checks. Open a new session for a separate baseline.');
  return config;
}

function comparableOutput(output:string) {
  return output.replace(/^[\t ]*(?:#|ℹ)?[\t ]*duration_ms[:\t ]+[\d.]+[\t ]*$/gmu,'')
    .replace(/[\t ]+\([\d.]+m?s\)[\t ]*$/gmu,'').trim();
}

export function projectCheckRecords(records:readonly RecordLine[]):Check[] {
  const checks=new Map<string,Check>(), attempts=new Map<string,Attempt>();
  for(const record of records){
    if(record.kind==='message'&&record.message.projectCheck){
      const {projectCheck,at,id:turnId}=record.message;
      const check=checks.get(projectCheck.id)??{...projectCheck,attempts:[],verified:false};
      const attempt:Attempt={turnId,at,state:'pending'};
      check.attempts.push(attempt);
      checks.set(check.id,check);
      attempts.set(turnId,attempt);
    }
    if(record.kind!=='event')continue;
    const {event}=record, attempt=attempts.get(event.turnId);
    if(!attempt)continue;
    if(event.t==='project_check')Object.assign(attempt,event.result);
    if(event.t==='status'&&event.state==='running'&&attempt.state==='pending')Object.assign(attempt,{state:'running'});
    if((event.t==='done'||event.t==='queue_cancelled')&&(attempt.state==='pending'||attempt.state==='running'))Object.assign(attempt,{state:'interrupted'});
  }
  for(const check of checks.values()){
    const last=check.attempts.at(-1)!, failures=check.attempts.filter(a=>a.state==='failed');
    check.verified=last.state==='passed'&&failures.length>0;
    if(last.state==='passed')check.stopReason=check.verified?'Repair verified.':'Baseline passed.';
    else if(last.state==='blocked')check.stopReason='Check blocked. Review the output before starting another baseline.';
    else if(last.state==='failed'&&failures.slice(0,-1).some(a=>a.exitCode===last.exitCode&&comparableOutput(a.output)===comparableOutput(last.output)))
      check.stopReason='The check repeated an earlier failure.';
    else if(check.attempts.length>=check.maxAttempts&&last.state!=='pending'&&last.state!=='running')check.stopReason='Check attempt limit reached.';
  }
  return [...checks.values()].reverse();
}
