import { execFile, spawn } from 'node:child_process';
import { lstat, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { developerDir } from './tools/sandbox.ts';

const exec = promisify(execFile);
export const pullPackLimit = 256 * 1024 * 1024;
export type GithubPullPack = (
  target: {repository:string;number:number}, head: string, use: (pack:string)=>Promise<void>
)=>Promise<void>;

export function fetchGitPack(git: string, args: string[], cwd: string, env: NodeJS.ProcessEnv,
  failure = 'Could not download the pull request from GitHub. Check access and the download limit (256 MiB).', signal?:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    signal?.throwIfAborted();
    // POSIX sh uses 512-byte blocks for the maximum file size.
    const child = spawn('/bin/sh',['-c','ulimit -f 524288 && exec "$@"','helios-git',git,...args],
      {cwd,env,detached:true,stdio:'ignore'});
    const stop = () => {
      if (child.pid) try { process.kill(-child.pid,'SIGKILL'); } catch { /* already stopped */ }
    };
    const timer = setTimeout(stop,75_000);
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);};
    signal?.addEventListener('abort',stop,{once:true});
    child.once('error',()=>{
      cleanup();
      reject(signal?.aborted ? signal.reason : Error('Could not start the Git download'));
    });
    child.once('close',code=>{
      cleanup();
      if (signal?.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else {
        stop();
        reject(Error(failure));
      }
    });
  });
}

// Locked-down Git: no system or global config, no prompts, HTTPS only.
export const gitEnv = (git: string) => ({
  PATH:dirname(git)+':/usr/bin:/bin', HOME:'/dev/null', LC_ALL:'C',
  GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null', GIT_TERMINAL_PROMPT:'0', GIT_ALLOW_PROTOCOL:'https',
});
export const gitAuth = (origin: string, username: string, key: string|null) => key ? {
  GIT_CONFIG_COUNT:'1', GIT_CONFIG_KEY_0:'http.'+origin+'/.extraHeader',
  GIT_CONFIG_VALUE_0:'Authorization: Basic '+Buffer.from(username+':'+key).toString('base64'),
} : {};

export function createGithubPullPack(token: ()=>Promise<string|null>): GithubPullPack {
  return async ({repository,number},head,use)=>{
    if (!/^[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}$/.test(repository)
      || /\/(?:\.|\.\.)$/.test(repository) || !Number.isSafeInteger(number) || number < 1 || number > 9_999_999_999
      || !/^[0-9a-f]{40}$/.test(head)) throw Error('Invalid GitHub pull request');
    const developer = await developerDir();
    if (!developer) throw Error('Downloading a pull request requires Apple developer tools');
    const git = await realpath(join(developer,'usr/bin/git'));
    const dir = await mkdtemp(join(await realpath(tmpdir()),'helios-pr-'));
    const env = gitEnv(git);
    const options = {cwd:dir,env,timeout:8000,maxBuffer:8192};
    const ref = 'refs/helios/pull';
    try {
      try { await exec(git,['init','--bare','--template='],options); }
      catch { throw Error('Could not prepare the GitHub download'); }
      const key = await token();
      await fetchGitPack(git,[
        '-c','core.hooksPath=/dev/null','-c','http.followRedirects=false','-c','credential.helper=',
        '-c','fetch.unpackLimit=1','fetch','--keep','--no-tags','--no-write-fetch-head','--no-recurse-submodules',
        '--no-auto-maintenance','--','https://github.com/'+repository+'.git',`refs/pull/${number}/head:${ref}`,
      ],dir,{...env,...gitAuth('https://github.com','x-access-token',key)});
      const checked = await exec(git,['rev-parse','--verify',ref+'^{commit}'],options).catch(()=>null);
      if (checked?.stdout.trim() !== head) throw Error('The pull request changed. Refresh the review.');
      const packDir = join(dir,'objects','pack');
      const packs = (await readdir(packDir)).filter(name=>/^pack-[0-9a-f]{40}\.pack$/.test(name));
      if (packs.length !== 1) throw Error('GitHub did not return a usable pull request pack');
      const pack = join(packDir,packs[0]), info = await lstat(pack);
      if (!info.isFile() || info.size > pullPackLimit) throw Error('The pull request download exceeds the 256 MiB limit');
      await use(pack);
    } finally {
      await rm(dir,{recursive:true,force:true}).catch(()=>{});
    }
  };
}
