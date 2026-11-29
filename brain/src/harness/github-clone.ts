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
export type GithubClone = (repository:string, checkout:string)=>Promise<void>;

function repositoryOf(input: string) {
  let value=input.trim();
  const url=URL.parse(value);
  if (url) {
    if (url.protocol!=='https:' || url.host!=='github.com' || url.username || url.password || url.search || url.hash) throw Error('Enter a GitHub repository URL');
    value=url.pathname.slice(1).replace(/\/$/,'').replace(/\.git$/i,'');
  }
  const [owner,name,...extra]=value.split('/');
  if (!ownerName.test(owner) || !name || !repoName.test(name) || /^(?:\.|\.\.|\.git)$/i.test(name) || extra.length) {
    throw Error('Enter a GitHub repository URL or owner/repository');
  }
  return {repository:owner+'/'+name,name};
}

export async function planGithubClone(allowed: Pick<ScopeContext,'protectedPaths'>, input: string, directory: string) {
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

export async function downloadGithubClone(plan: Awaited<ReturnType<typeof planGithubClone>>, clone: GithubClone) {
  const developer=await developerDir();
  if (!developer) throw Error('Cloning a repository requires Apple developer tools');
  const {parent,path,repository}=plan.preview;
  await installGitDirectory({developer,parent,identity:plan.identity,name:plan.name,entry:'checkout',async build(checkout) {
    await clone(repository,checkout);
    if (!(await lstat(join(checkout,'.git')).catch(()=>null))?.isDirectory()) throw Error('GitHub did not return a usable checkout');
  }});
  return {path};
}

export function createGithubClone(token: ()=>Promise<string|null>): GithubClone {
  return async (repository,checkout)=>{
    if (repositoryOf(repository).repository!==repository) throw Error('Invalid GitHub repository');
    const developer=await developerDir();
    if (!developer) throw Error('Cloning a repository requires Apple developer tools');
    const git=await realpath(join(developer,'usr/bin/git')), key=await token();
    const env={PATH:dirname(git)+':/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',
      GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'https'};
    const auth=key ? {GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'http.https://github.com/.extraHeader',
      GIT_CONFIG_VALUE_0:'Authorization: Basic '+Buffer.from('x-access-token:'+key).toString('base64')} : {};
    const settings=['-c','core.hooksPath=/dev/null','-c','core.protectHFS=true','-c','core.protectNTFS=true'];
    await fetchGitPack(git,[...settings,
      '-c','http.followRedirects=false','-c','credential.helper=',
      'clone','--quiet','--template=','--no-checkout','--no-recurse-submodules','--','https://github.com/'+repository+'.git',checkout],dirname(checkout),{...env,...auth},
      'Could not clone the GitHub repository. Check access and the download limit (256 MiB per file).');
    // Git can materialize tracked fixtures such as .env.example. The fresh checkout is its only writable folder.
    const policy=protectionPolicy();
    const checkoutPolicy={...policy,readPatterns:policy.readPatterns.filter(pattern=>pattern!==credentialPattern)};
    const {source}=await profile([checkout],null,[],undefined,checkoutPolicy,git,{roots:[checkout]});
    const sandbox='/usr/bin/sandbox-exec', command=['-p',source,git,...settings];
    const head=await exec(sandbox,[...command,'rev-parse','--verify','--quiet','HEAD^{commit}'],
      {cwd:checkout,env,timeout:8000,maxBuffer:8192}).catch(error=>{
      if(error.code===1)return null; // An empty GitHub repository has no HEAD commit.
      throw Error('Could not verify the cloned repository');
    });
    if (head) await fetchGitPack(sandbox,[...command,'read-tree','--reset','-u','HEAD'],checkout,env,'Could not check out the cloned repository.');
  };
}
