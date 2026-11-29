import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { githubPullTarget, pullRevision } from './pull-review.ts';

const fingerprint=/^[0-9a-f]{64}$/;
const events=['COMMENT','APPROVE','REQUEST_CHANGES'] as const;
export type PullCreation = {repository:string;headRepository:string;base:string;title:string;body:string;draft:boolean};
const mergeMethods=['merge','squash','rebase'] as const;
export type PullMergeMethod=typeof mergeMethods[number];
export function pullMergeInput(value:unknown) {
  const input=value as {link:string;revision:string;method:PullMergeMethod;confirmation?:string}|undefined;
  if(!input||Array.isArray(input)||Object.keys(input).some(key=>!['link','revision','method','confirmation'].includes(key))||
    typeof input.link!=='string'||input.link.length>2048||!githubPullTarget(input.link)||
    typeof input.revision!=='string'||!pullRevision.test(input.revision)||!mergeMethods.includes(input.method)||
    Object.hasOwn(input,'confirmation')&&(typeof input.confirmation!=='string'||!fingerprint.test(input.confirmation))){
    throw Error('Invalid GitHub merge request');
  }
  return input;
}
const repositoryName = (value:unknown):value is string => typeof value==='string'
  && /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(value) && !/\/\.{1,2}$/.test(value);
export function pullCreationInput(value:unknown) {
  const input=value as (PullCreation & {revision?:string})|undefined;
  if(!input||Array.isArray(input)||Object.keys(input).some(key=>!['repository','headRepository','base','title','body','draft','revision'].includes(key))
    ||!repositoryName(input.repository)||!repositoryName(input.headRepository)
    ||typeof input.base!=='string'||input.base.length>250||typeof input.title!=='string'||!input.title.trim()||input.title.length>256
    ||/[\r\n\0]/.test(input.title)||typeof input.body!=='string'||input.body.length>4000||input.body.includes('\0')
    ||typeof input.draft!=='boolean'||Object.hasOwn(input,'revision')&&(typeof input.revision!=='string'||!fingerprint.test(input.revision))) {
    throw Error('Enter a repository, valid pull request title, and description of up to 4,000 characters');
  }
  return {repository:input.repository.toLowerCase(),headRepository:input.headRepository.toLowerCase(),
    base:input.base.trim(),title:input.title.trim(),body:input.body.trim(),draft:input.draft,revision:input.revision};
}
export type ReviewEvent=typeof events[number];
export type ReviewInput={link:string;revision:string;event:ReviewEvent;body:string;notes:string[]};

export function reviewInput(value:unknown):ReviewInput {
  const input=value as ReviewInput|undefined;
  if(!input||Object.keys(input).length!==5||typeof input.link!=='string'||input.link.length>2048||!githubPullTarget(input.link)
    ||typeof input.revision!=='string'||!pullRevision.test(input.revision)||!events.includes(input.event)
    ||typeof input.body!=='string'||input.body.length>4000||!Array.isArray(input.notes)||input.notes.length>100
    ||input.notes.some(note=>typeof note!=='string'||!fingerprint.test(note)))throw Error('Invalid pull request review');
  const body=input.body.trim();
  if(input.event!=='APPROVE'&&!body)throw Error('Enter a review summary');
  return {...input,body,notes:[...input.notes].sort()};
}

export function reviewerInput(value:unknown) {
  const input=value as {link:string;revision:string;reviewers:string[];teams:string[]}|undefined;
  if(!input||Object.keys(input).length!==4||typeof input.link!=='string'||input.link.length>2048||!githubPullTarget(input.link)
    ||typeof input.revision!=='string'||!pullRevision.test(input.revision)||!Array.isArray(input.reviewers)||!Array.isArray(input.teams)
    ||input.reviewers.length+input.teams.length>20
    ||input.reviewers.some(name=>typeof name!=='string'||!/^[a-z0-9][a-z0-9_-]{0,38}$/i.test(name))
    ||input.teams.some(name=>typeof name!=='string'||!/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(name))){
    throw Error('Enter GitHub usernames and team slugs without spaces.');
  }
  const unique=(names:string[])=>[...new Set(names.map(name=>name.toLowerCase()))].sort();
  const reviewers=unique(input.reviewers), teams=unique(input.teams);
  if(!reviewers.length&&!teams.length)throw Error('Enter at least one reviewer or team.');
  return {...input,reviewers,teams};
}

export function reviewReplyInput(value:unknown) {
  const input=value as {link:string;revision:string;comment:number;body:string}|undefined;
  if(!input||Object.keys(input).length!==4||typeof input.link!=='string'||input.link.length>2048||!githubPullTarget(input.link)
    ||typeof input.revision!=='string'||!pullRevision.test(input.revision)||!Number.isSafeInteger(input.comment)||input.comment<1
    ||typeof input.body!=='string'||input.body.length>4000||!input.body.trim())throw Error('Invalid review reply');
  return {...input,body:input.body.trim()};
}

export function reviewAttempts(dir:string) {
  const path=(key:string)=>join(dir,'pull-submission-'+key);
  return {
    async reserve(key:string, uncertain='This review may have been sent. Check GitHub before submitting again.') {
      try{await writeFile(path(key),'pending',{flag:'wx',mode:0o600,flush:true});return null;}
      catch(error){
        if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
      }
      const file=await open(path(key),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      try{
        if(!(await file.stat()).isFile())throw Error(uncertain);
        const buffer=Buffer.alloc(17);
        const {bytesRead}=await file.read(buffer);
        const result=buffer.toString('utf8',0,bytesRead);
        if(!/^[1-9]\d{0,15}$/.test(result)||!Number.isSafeInteger(Number(result)))throw Error(uncertain);
        return Number(result);
      }finally{await file.close();}
    },
    rejected:(key:string)=>unlink(path(key)),
    async posted(key:string,id:number){
      const target=path(key), temp=target+'.'+randomUUID()+'.tmp';
      try{
        await writeFile(temp,String(id),{flag:'wx',mode:0o600,flush:true});
        await rename(temp,target);
      }catch(error){
        await unlink(temp).catch(()=>{});
        throw error;
      }
    },
  };
}
