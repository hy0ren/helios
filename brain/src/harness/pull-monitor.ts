import { pullRevision, type PullSnapshot } from './pull-review.ts';

export type PullWatch = { enabled:boolean; snapshot:PullSnapshot; at:string; changes:string[] };
export const terminalPull = (state:PullSnapshot['state'])=>state==='Closed'||state==='Merged';

export function validPullWatch(input:unknown):input is PullWatch {
  const w=input as PullWatch|undefined, p=w?.snapshot;
  return !!p&&typeof w?.enabled==='boolean'&&typeof w.at==='string'&&Number.isFinite(Date.parse(w.at))
    && Array.isArray(w.changes)&&w.changes.length<=6&&w.changes.every(text=>typeof text==='string'&&text.length<=100)
    && typeof p.revision==='string'&&pullRevision.test(p.revision)
    && ['Open','Draft','Closed','Merged'].includes(p.state)&&(p.conflict===null||typeof p.conflict==='boolean')
    && Number.isSafeInteger(p.comments)&&p.comments>=0
    && (p.runs===undefined||typeof p.runs==='string'&&/^[0-9a-f]{64}$/.test(p.runs))
    && (p.runFailures===undefined||Number.isInteger(p.runFailures)&&p.runFailures>=0&&p.runFailures<=100)
    && (p.reviews===undefined||typeof p.reviews==='string'&&/^[0-9a-f]{64}$/.test(p.reviews))
    && (p.status===undefined||typeof p.status==='string'&&/^(pending|success|failure|error):\d{1,16}$/.test(p.status));
}

export function pullWatchUpdate(watch:PullWatch,snapshot:PullSnapshot,at:string):PullWatch {
  const before=watch.snapshot, sameRevision=before.revision===snapshot.revision;
  const next=sameRevision&&!terminalPull(snapshot.state)?{
    ...before,...snapshot,conflict:snapshot.conflict??before.conflict,
  }:!terminalPull(snapshot.state)&&snapshot.reviews===undefined&&before.reviews?{...snapshot,reviews:before.reviews}:snapshot;
  const changes=[];
  if(!sameRevision)changes.push('Pull request revision changed');
  if(before.state!==next.state)changes.push('Pull request '+next.state.toLowerCase());
  if(next.comments>before.comments)changes.push('New pull request comments');
  if(before.reviews&&next.reviews&&before.reviews!==next.reviews)changes.push('Pull request review updated');
  if(next.conflict===true&&before.conflict!==true)changes.push('Merge conflicts detected');
  if(next.conflict===false&&before.conflict===true)changes.push('Merge conflicts resolved');
  if(sameRevision&&((before.runs&&before.runs!==next.runs)||(before.status&&before.status!==next.status))&&!terminalPull(next.state)) {
    changes.push((next.runFailures??0)>(before.runFailures??0)||next.status?.startsWith('failure:')||next.status?.startsWith('error:')?'Checks failed':'Checks changed');
  }
  if(!changes.length&&JSON.stringify(next)===JSON.stringify(before))return watch;
  return {enabled:!terminalPull(next.state),snapshot:next,at:changes.length?at:watch.at,changes:changes.length?changes:watch.changes};
}
