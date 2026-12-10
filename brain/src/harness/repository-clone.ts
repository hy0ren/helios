import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { credentialPattern, deniedByPolicy, protectionPolicy } from './protected.ts';
import { inside, protection, protectedRoots, resolve, type ScopeContext } from './scope.ts';
import { developerDir, profile } from './tools/sandbox.ts';
import { fetchGitPack } from './pull-fetch.ts';
import { installGitDirectory } from './git-directory.ts';

const exec = promisify(execFile);
const repoName = /^[\w.-]{1,100}$/;
const ownerName = /^[a-z0-9][a-z0-9-]{0,38}$/i;
const hosts = {
  'github.com': {provider:'github', username:'x-access-token', label:'GitHub'},
  'gitlab.com': {provider:'gitlab', username:'oauth2', label:'GitLab'},
  'bitbucket.org': {provider:'bitbucket', username:'x-token-auth', label:'Bitbucket'},
} as const;
type CloneHost = keyof typeof hosts;
type CloneProvider = typeof hosts[CloneHost]['provider'];
export type RepositoryClone = (repository:string, checkout:string, signal?:AbortSignal)=>Promise<void>;

function repositoryOf(input: string) {
  const value=input.trim(), invalid=()=>Error('Enter a GitHub, GitLab.com, or Bitbucket Cloud repository URL, or a GitHub owner/repository');
  if(!value||value.length>2048||/[\\\x00-\x1f\x7f]/.test(value))throw invalid();
  const url=/^https:\/\/([^/]+)\/([^?#]+)([?#].*)?$/i.exec(value);
  const host=(url?.[1].toLowerCase()??'github.com') as CloneHost;
  if(!Object.hasOwn(hosts,host))throw invalid();
  const parts=(url?url[2].replace(/\/$/,''):value).split('/');
  if(parts.some(part=>/^(?:\.|%2e){1,2}$/i.test(part)))throw invalid();
  let end=parts.length;
  if(url){
    const gitlabRoute=host==='gitlab.com'?parts.indexOf('-'):-1;
    if(gitlabRoute!==-1){
      if(gitlabRoute<2||!['blob','tree'].includes(parts[gitlabRoute+1])||!parts[gitlabRoute+2])throw invalid();
      end=gitlabRoute;
    }
    if(host==='github.com'&&['blob','tree'].includes(parts[2])&&parts[3])end=2;
    if(host==='bitbucket.org'&&parts[2]==='src'&&parts[3])end=2;
    if(url[3]&&end===parts.length)throw invalid();
    parts.length=end;
    parts[end-1]=parts[end-1].replace(/\.git$/i,'');
  }
  const name=parts.at(-1), slug=parts.join('/');
  const validPart=(part:string)=>repoName.test(part)&&!/^(?:\.|\.\.|\.git)$/i.test(part);
  if(!name||parts.length<2||parts.length>(host==='gitlab.com'?13:2)||!parts.every(validPart)
    ||host==='github.com'&&!ownerName.test(parts[0]))throw invalid();
  const path=host==='bitbucket.org'?slug.toLowerCase():slug;
  const origin='https://'+host, address=origin+'/'+path;
  return {repository:host==='github.com'?path:address+'.git',name:host==='bitbucket.org'?name.toLowerCase():name,origin,address,...hosts[host]};
}

export async function planRepositoryClone(allowed: Pick<ScopeContext,'protectedPaths'>, input: string, directory: string) {
  const {repository,name}=repositoryOf(input);
  if (!isAbsolute(directory) || directory.length>4096 || /[\0\r\n]/.test(directory)) throw Error('Choose an absolute parent folder');
  const parent=await realpath(directory).catch(()=>{throw Error('The parent folder is unavailable');});
  const scope={...allowed,cwd:parent,dirs:[]};
  const policy=await protection(scope), roots=await protectedRoots(scope), path=join(parent,name);
  if (roots.some(root=>inside(parent,root)) || deniedByPolicy(path,policy,true) || parent.split(sep).some(part=>part.toLowerCase()==='.git')) {
    throw Error('Choose a parent folder outside protected Helios data and Git metadata');
  }
  await resolve('.',scope);
  if (await lstat(path).catch(error=>{ if(error.code!=='ENOENT')throw error; })) throw Error('A file or folder already exists at this destination');
  const info=await lstat(parent,{bigint:true});
  if (!info.isDirectory() || await realpath(parent)!==parent) throw Error('The parent folder changed. Review it again.');
  const identity=[String(info.dev),String(info.ino)] as const;
  const revision=createHash('sha256').update(JSON.stringify([repository,path,...identity])).digest('hex');
  return {preview:{repository,parent,path,revision},identity,name};
}

export async function downloadRepositoryClone(plan: Awaited<ReturnType<typeof planRepositoryClone>>, clone: RepositoryClone,
  signal?:AbortSignal, beforePublish?:()=>void) {
  signal?.throwIfAborted();
  const developer=await developerDir();
  if (!developer) throw Error('Cloning a repository requires Apple developer tools');
  const {parent,path,repository}=plan.preview;
  await installGitDirectory({developer,parent,identity:plan.identity,name:plan.name,entry:'checkout',beforePublish(){
    signal?.throwIfAborted();
    beforePublish?.();
  },async build(checkout) {
    signal?.throwIfAborted();
    await clone(repository,checkout,signal);
    if (!(await lstat(join(checkout,'.git')).catch(()=>null))?.isDirectory()) throw Error('The clone did not return a usable checkout');
  }});
  return {path};
}

export function createRepositoryClone(token: (provider:CloneProvider)=>Promise<string|null>): RepositoryClone {
  return async (repository,checkout,signal)=>{
    const source=repositoryOf(repository);
    if (source.repository!==repository) throw Error('Invalid repository');
    const developer=await developerDir();
    if (!developer) throw Error('Cloning a repository requires Apple developer tools');
    const git=await realpath(join(developer,'usr/bin/git')), key=await token(source.provider);
    const env={PATH:dirname(git)+':/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',
      GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'https'};
    const auth=key ? {GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'http.'+source.origin+'/.extraHeader',
      GIT_CONFIG_VALUE_0:'Authorization: Basic '+Buffer.from(source.username+':'+key).toString('base64')} : {};
    const settings=['-c','core.hooksPath=/dev/null','-c','core.protectHFS=true','-c','core.protectNTFS=true'];
    await fetchGitPack(git,[...settings,
      '-c','http.followRedirects=false','-c','credential.helper=',
      'clone','--quiet','--template=','--no-checkout','--no-recurse-submodules','--',source.address+'.git',checkout],dirname(checkout),{...env,...auth},
      'Could not clone the '+source.label+' repository. Check access and the download limit (256 MiB per file).',signal);
    // Git can materialize tracked fixtures such as .env.example. The fresh checkout is its only writable folder.
    const policy=protectionPolicy();
    const checkoutPolicy={...policy,readPatterns:policy.readPatterns.filter(pattern=>pattern!==credentialPattern)};
    const {source:sandboxProfile}=await profile([checkout],null,[],undefined,checkoutPolicy,git,{roots:[checkout]});
    const sandbox='/usr/bin/sandbox-exec', command=['-p',sandboxProfile,git,...settings];
    const head=await exec(sandbox,[...command,'rev-parse','--verify','--quiet','HEAD^{commit}'],
      {cwd:checkout,env,timeout:8000,maxBuffer:8192,signal}).catch(error=>{
      signal?.throwIfAborted();
      if(error.code===1)return null; // An empty repository has no HEAD commit.
      throw Error('Could not verify the cloned repository');
    });
    if (head) await fetchGitPack(sandbox,[...command,'read-tree','--reset','-u','HEAD'],checkout,env,'Could not check out the cloned repository.',signal);
  };
}
