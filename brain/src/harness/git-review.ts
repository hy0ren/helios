import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve as absolutePath } from 'node:path';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { deniedByPolicy } from './protected.ts';
import { canonical, inside, protection, protectedRoots, resolve, type ScopeContext } from './scope.ts';
import { developerDir, profile, runtimePaths } from './tools/sandbox.ts';
import { readShellFile, shellPatch } from './tools/shell-changes.ts';
import type { ToolContext, ToolFileChange } from './tools/types.ts';
import { pullPackLimit } from './pull-fetch.ts';
import { pushPackLimit, pushRepository } from './github-push.ts';
import { installGitDirectory } from './git-directory.ts';

type GitPatchView = { ignoreWhitespace?: true };
export type GitFile = GitPatchView & { path: string; kind: 'staged' | 'working' | 'untracked' };
export type GitIndexAction = 'stage' | 'unstage';
export type GitIndexHunk = { revision: string; index: number };
type GitBase = { base: string };
type GitHistoricalFile = GitPatchView & { path: string; snapshot?: true };
type GitComparisonFile = GitBase & GitHistoricalFile & { revision: string };
type GitWorktreeQuery = { worktrees: true };
type GitWorktreeStatusQuery = GitWorktreeQuery & { checkout: string };
type GitWorktreeCleanupQuery = GitWorktreeStatusQuery & { cleanup: true };
type GitComparisonExport = GitBase & { revision: string; exportPatch: true };
type GitWorktreeReviewQuery = GitWorktreeStatusQuery & {
  review: true;
  selection?: GitFile | GitBase | GitComparisonFile | GitComparisonExport;
};
type GitHistoryQuery = { commits: true; base?: string };
type GitCommitQuery = { commit: string; base?: string };
type GitCommitFile = GitCommitQuery & GitHistoricalFile;
type GitLink = GitPatchView & { link: string; path?: string; revision?: string; snapshot?: true };
type GitExport = { exportPatch: true } & (GitCommitQuery | (GitBase & { revision: string }) | { link: string; revision: string });
type GitGraphQuery = { graph: true; limit?: number; commit?: string };
export type GitQuery = GitFile | GitBase | GitComparisonFile | GitWorktreeQuery | GitWorktreeStatusQuery | GitWorktreeCleanupQuery | GitWorktreeReviewQuery | GitHistoryQuery | GitCommitQuery | GitCommitFile | GitLink | GitExport | GitGraphQuery;
type GitStatus = { branch: string; bases: string[]; files: { path: string; staged: string; working: string }[]; canPublish?: true };
type GitChangedFiles = { files: { path: string; status: string }[] };
type GitComparison = GitChangedFiles & { revision: string };
type GitHistory = { commits: { id: string; date: string; subject: string }[] };
type GitLinkedCommit = GitChangedFiles & { commit: string };
type GitPatch = { patch: string; omitted?: true; hunkRevision?: string };
type GitFileSnapshot = { commit: string; text: string };
type GitWorktrees = { worktrees: { path: string; branch?: string; locked?: true }[] };
export type GitGraphBranch = { ref: string; name: string; kind: 'local' | 'remote'; commit: string; current?: true; upstream?: string; ahead?: number; behind?: number; worktreePath?: string };
export type GitGraphWorktree = { path: string; name: string; commit: string; branch?: string; detached?: true; locked?: true; current?: true; primary?: true };
export type GitGraphCommit = { id: string; short: string; parents: string[]; time: number; date: string; author: string; subject: string };
export type GitGraph = { cwd: string; head: string; branch: string; branches: GitGraphBranch[]; worktrees: GitGraphWorktree[]; commits: GitGraphCommit[]; truncated?: true };
export type WorktreeRequest = { name: string; start: string; base?: string; branch?: string; attach?: true; carryEdits?: true };
export type GitCheckpoint = { common: string; repository: string; commit: string; staged: string; working: string; newFiles?: string };
type WorktreeOrigin = { checkpoint: GitCheckpoint } | { pullRepository: string; withPack?: (use:(pack:string)=>Promise<void>)=>Promise<void> };
type GitWorktreeStatus = { changed: boolean };
type GitWorktreeCleanup = { blockers: string[] };
type GitReviewResult = GitStatus | GitComparison | GitPatch | GitFileSnapshot | GitWorktrees | GitWorktreeStatus | GitWorktreeCleanup | GitHistory | GitChangedFiles | GitLinkedCommit | GitGraph | null;
const exec = promisify(execFile);
const creating = new Set<string>();
const statusArgs = ['status', '--porcelain=v1', '-z', '--ignore-submodules=all', '--untracked-files=all', '--no-renames'];
const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];
const textPatchArgs = [...diffArgs, '--patch', '--full-index', '--no-relative', '--src-prefix=a/', '--dst-prefix=b/',
  '--unified=3', '--inter-hunk-context=0', '--output-indicator-old=-', '--output-indicator-new=+', '--output-indicator-context= '];
const binaryPatchArgs = ['--binary', '--src-prefix=a/', '--dst-prefix=b/'];
const branchRef = /^refs\/(?:heads|remotes)\/[^\s\0]+$/;
export const isGitBranchRef = (value: unknown): value is string => typeof value==='string' && branchRef.test(value);
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const validPath = (p: string) => !!p && p !== '.' && !isAbsolute(p) && !p.includes('\0') && normalize(p) === p
  && !p.split('/').some(part => part === '..' || part.toLowerCase() === '.git');
const hostedCommits = new Map([
  ['github.com', /^\/([\w.-]+\/[\w.-]+)\/commit\/([a-f0-9]{7,64})\/?$/i],
  ['gitlab.com', /^\/((?:[\w.-]+\/)+[\w.-]+)\/-\/commit\/([a-f0-9]{7,64})\/?$/i],
  ['bitbucket.org', /^\/([\w.-]+\/[\w.-]+)\/commits\/([a-f0-9]{7,64})\/?$/i]
]);
function hostedRepository(host: string, path: string) {
  const repo = path.replace(/^\//, '').replace(/\/$/, '').replace(/\.git$/i, '');
  return host + '/' + (host === 'gitlab.com' ? repo : repo.toLowerCase());
}
function remoteRepository(value: string) {
  const scp = /^(?:[^@/:\s]+@)?([\w.-]+):([^\s]+)$/.exec(value);
  if (scp && !value.includes('://')) return hostedRepository(scp[1].toLowerCase(), scp[2]);
  try {
    const url = new URL(value);
    if (['http:', 'https:', 'ssh:', 'git:'].includes(url.protocol) && !url.port) return hostedRepository(url.hostname, url.pathname);
  } catch { /* Local paths and malformed remotes cannot match hosted commit links. */ }
}

const invalidWorktree = () => Error('Unable to verify linked worktree metadata');
async function addWorktree(args: string[], cwd: string, env: NodeJS.ProcessEnv, destination: string) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('/usr/bin/sandbox-exec', args, { cwd, env, detached: true, stdio: 'ignore' });
    let timedOut = false, escalation: ReturnType<typeof setTimeout> | undefined;
    const signal = (name: NodeJS.Signals) => {
      if (child.pid) try { process.kill(-child.pid, name); } catch { /* already exited */ }
    };
    const deadline = setTimeout(() => {
      timedOut = true;
      signal('SIGTERM'); // Git can clean up its own checkout on termination.
      escalation = setTimeout(() => signal('SIGKILL'), 2000);
    }, 120_000);
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(deadline);
      clearTimeout(escalation);
      if (timedOut) signal('SIGKILL');
      if (code === 0 && !timedOut) resolve();
      else reject(Error(timedOut ? `Git timed out creating ${destination}.` : `Git could not create ${destination}.`));
    });
  });
}
async function readPointer(path: string, protectedPaths: string[], policy: Awaited<ReturnType<typeof protection>>): Promise<string> {
  try {
    if (!(await lstat(path)).isFile()) throw invalidWorktree();
    // Confinement also covers an ancestor changed to a symlink between inspection and read.
    const { source } = await profile([dirname(path)], null, protectedPaths, undefined, policy, '/bin/cat');
    const { stdout } = await exec('/usr/bin/sandbox-exec', ['-p', source, '/bin/cat', path], {
      timeout: 2000, maxBuffer: 8192, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }
    });
    const value = stdout.replace(/\r?\n$/, '');
    if (!value || /[\r\n\0]/.test(value)) throw invalidWorktree();
    return value;
  } catch { throw invalidWorktree(); }
}

async function linkedDirectories(cwd: string, protectedPaths: string[], policy: Awaited<ReturnType<typeof protection>>) {
  const dotGit = join(cwd, '.git');
  const pointer = await readPointer(dotGit, protectedPaths, policy);
  if (!pointer.startsWith('gitdir: ') || !pointer.slice(8)) throw invalidWorktree();
  const gitDir = absolutePath(cwd, pointer.slice(8));
  const worktrees = dirname(gitDir), common = dirname(worktrees);
  if (basename(worktrees) !== 'worktrees' || basename(common) !== '.git') throw invalidWorktree();
  const safeMetadata = (path: string) => !deniedByPolicy(path, policy)
    && !protectedPaths.some(root => inside(root, path) || inside(path, root));
  if (!safeMetadata(common) || !safeMetadata(gitDir)) throw Error('Git metadata is inside a protected path');
  if (await realpath(gitDir).catch(() => '') !== gitDir) throw invalidWorktree();
  if (absolutePath(gitDir, await readPointer(join(gitDir, 'commondir'), protectedPaths, policy)) !== common) throw invalidWorktree();
  const backlink = absolutePath(gitDir, await readPointer(join(gitDir, 'gitdir'), protectedPaths, policy));
  if (backlink !== dotGit && await realpath(backlink).catch(() => '') !== dotGit) throw invalidWorktree();
  return { gitDir, common };
}

async function listValidatedWorktrees(
  list: string,
  cwd: string,
  common: string,
  protectedPaths: string[],
  policy: Awaited<ReturnType<typeof protection>>,
  includeCurrent: boolean
): Promise<GitGraphWorktree[]> {
  const worktrees: GitGraphWorktree[] = [];
  const seen = new Set(includeCurrent ? [] : [cwd]);
  for (const record of list.split('\0\0')) {
    const [entry, ...fields] = record.split('\0');
    if (!entry.startsWith('worktree ') || fields.includes('bare')) continue;
    const raw = entry.slice('worktree '.length);
    if (!isAbsolute(raw) || deniedByPolicy(raw, policy)) continue;
    try {
      const path = await realpath(raw);
      if (seen.has(path) || protectedPaths.some(root => inside(root, path) || inside(path, root))) continue;
      await resolve('.', { cwd: path, dirs: [], protectedPaths });
      const dotGit = join(path, '.git'), info = await lstat(dotGit);
      const repo = info.isDirectory() ? dotGit : info.isFile() ? (await linkedDirectories(path, protectedPaths, policy)).common : null;
      if (repo !== common) continue;
      const headRaw = fields.find(f => f.startsWith('HEAD '))?.slice('HEAD '.length) ?? '';
      const commit = commitId.test(headRaw) ? headRaw : '';
      const branch = fields.find(f => f.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
      seen.add(path);
      const locked = fields.some(field => field === 'locked' || field.startsWith('locked '));
      const detached = !branch && fields.includes('detached');
      worktrees.push({
        path,
        name: basename(path) || path,
        commit,
        ...(branch ? { branch } : {}),
        ...(detached ? { detached: true } : {}),
        ...(locked ? { locked: true } : {}),
        ...(path === cwd ? { current: true } : {}),
        ...(info.isDirectory() ? { primary: true } : {}),
      });
    } catch { /* A removed or unverifiable checkout can't be opened here. */ }
  }
  return worktrees;
}

async function worktreeChoices(list: string, cwd: string, common: string, protectedPaths: string[], policy: Awaited<ReturnType<typeof protection>>) {
  const rows = await listValidatedWorktrees(list, cwd, common, protectedPaths, policy, false);
  return {
    worktrees: rows.map(({ path, branch, locked }) => ({ path, ...(branch ? { branch } : {}), ...(locked ? { locked: true as const } : {}) }))
  };
}

export async function prepareGitInit(scope: ScopeContext) {
  const path = await resolve('.', scope), protectedPaths = await protectedRoots(scope), policy = await protection(scope);
  if (protectedPaths.some(root => inside(path, root)) || deniedByPolicy(path, policy, true)) {
    throw Error('Choose a folder outside protected Helios data');
  }
  const exists = (file: string) => lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  async function checkRepository() {
    for (let folder = path; ; folder = dirname(folder)) {
      if (await exists(join(folder,'.git'))) throw Error('This folder is already a Git repository or inside one');
      if (folder === dirname(folder)) break;
    }
    if ((await exists(join(path,'HEAD')))?.isFile() && (await exists(join(path,'objects')))?.isDirectory()
        && (await exists(join(path,'refs')))?.isDirectory()) throw Error('This folder is already a bare Git repository');
  }
  await checkRepository();
  const folder = await lstat(path,{bigint:true});
  if (!folder.isDirectory() || await realpath(path) !== path) throw Error('The project folder changed. Review it again.');
  const identity = [String(folder.dev),String(folder.ino)] as const;
  const branch = 'main', revision = createHash('sha256').update(JSON.stringify([path,branch,...identity])).digest('hex');
  return {path,branch,revision,async initialize(confirmed:string, approve:()=>Promise<void>) {
    if (confirmed !== revision) throw Error('The project folder changed. Review it again.');
    if (process.platform !== 'darwin') throw Error('Git initialization requires the macOS sandbox');
    const developer = await developerDir();
    if (!developer) throw Error('Git initialization requires Apple developer tools');
    const git = await realpath(join(developer,'usr/bin/git'));
    await checkRepository();
    await approve();
    await installGitDirectory({developer,parent:path,identity,name:'.git',entry:'checkout/.git',async build(checkout) {
      const scratch = dirname(checkout);
      const { source } = await profile([scratch],null,protectedPaths,undefined,policy,git,{roots:[checkout]});
      await exec('/usr/bin/sandbox-exec',['-p',source,git,'init','--quiet','--template=','--initial-branch='+branch,checkout],{
        cwd:scratch,timeout:8000,maxBuffer:8192,
        env:{PATH:dirname(git)+':/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
      }).catch(()=>{ throw Error('Git could not initialize this folder'); });
      await checkRepository();
    }});
    return {path,branch};
  }};
}

async function openCheckout(scope: ScopeContext, linkedOnly = false) {
  if (process.platform !== 'darwin') throw Error('Git review requires the macOS sandbox');
  const cwd = await resolve('.', scope);
  const dotGit = join(cwd, '.git');
  const entry = await lstat(dotGit).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!entry?.isDirectory() && !entry?.isFile()) return null;
  if (linkedOnly && !entry.isFile()) return null;
  const protectedPaths = await protectedRoots(scope), policy = await protection(scope);
  const { gitDir, common } = entry.isFile() ? await linkedDirectories(cwd, protectedPaths, policy) : { gitDir: dotGit, common: dotGit };
  const developer = await developerDir();
  if (!developer) throw Error('Git review requires Apple developer tools');
  const git = await realpath(join(developer, 'usr/bin/git'));
  // The linked checkout shares Git metadata with the primary checkout. Its files stay out of scope.
  const readScopes = entry.isFile() ? [cwd, common] : [cwd];
  const { source } = await profile(readScopes, null, protectedPaths, undefined, policy, git);
  const command = (sandbox: string, args: string[]) => [
      '-p', sandbox, git, '--no-pager', '--no-optional-locks', '--git-dir=' + gitDir, '--work-tree=.',
      '-c', 'core.fsmonitor=false', ...(args[0]==='config' ? [] : ['-c','core.hooksPath=/dev/null']), ...args,
  ];
  const env = { PATH: dirname(git) + ':/usr/bin:/bin', HOME: '/dev/null', LC_ALL: 'C', GIT_COMMON_DIR: common, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LITERAL_PATHSPECS: '1', GIT_NO_REPLACE_OBJECTS: '1' };
  const read = async (args: string[], { difference = false, magic = false, sandbox = source, input, timeout = 8000, environment, at=cwd }: {
    difference?: boolean; magic?: boolean; sandbox?: string; input?: Buffer | string; timeout?:number; environment?: NodeJS.ProcessEnv; at?:string;
  } = {}) => {
    try {
      const child = exec('/usr/bin/sandbox-exec', command(sandbox, args), { cwd:at, timeout, maxBuffer: 1_000_000,
        env: { ...env, ...environment, ...(magic ? {GIT_LITERAL_PATHSPECS:'0'} : {}) }, encoding: 'buffer' });
      if (typeof input === 'string') {
        const [result] = await Promise.all([child,pipeline(createReadStream(input),child.child.stdin!)]);
        return result.stdout;
      }
      child.child.stdin?.on('error', () => {}).end(input);
      return (await child).stdout;
    } catch (error) {
      const result = error as { code?: string | number; stdout?: Buffer; killed?: boolean };
      if (difference && result.code === 1) return result.stdout ?? Buffer.alloc(0);
      if (result.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw Error('Git output exceeds the review limit');
      if (result.killed) throw Error('Git review timed out');
      throw Error('Unable to read this Git checkout');
    }
  };
  const ownerConfig = () => {
    const home = scope.homeForTests ?? homedir();
    const xdg = (!scope.homeForTests && process.env.XDG_CONFIG_HOME) || join(home,'.config');
    const global = scope.homeForTests ? undefined : process.env.GIT_CONFIG_GLOBAL;
    // Apple's Git opens /etc/gitconfig through a symlink. Use the sandboxed path directly.
    const system = scope.homeForTests ? undefined : process.env.GIT_CONFIG_SYSTEM ?? '/private/etc/gitconfig';
    const paths = [join(home,'.gitconfig'),join(xdg,'git/config'),global,system]
      .filter((path): path is string=>typeof path==='string' && isAbsolute(path));
    return {paths,environment:{HOME:home,XDG_CONFIG_HOME:xdg,GIT_CONFIG_GLOBAL:global,GIT_CONFIG_SYSTEM:system,
      GIT_CONFIG_NOSYSTEM:scope.homeForTests ? '1' : process.env.GIT_CONFIG_NOSYSTEM}};
  };
  const checkPushConfig = async () => {
    const config = ownerConfig();
    const sandbox = (await profile([...readScopes,...config.paths],null,protectedPaths,undefined,policy,git)).source;
    const option = async (name:string) => utf8.decode(await read(['config','--get',name],{
      sandbox,environment:config.environment,difference:true
    }));
    const [hooks,signing] = await Promise.all([option('core.hooksPath'),option('push.gpgsign')]);
    if (signing && !/^(false|no|off|0)$/i.test(signing.trim())) throw Error('Use the terminal to create this signed Git push');
    if (hooks && hooks.trim()!=='/dev/null') throw Error('Use the terminal to push with this repository’s custom Git hooks');
    if (hooks) return;
    const directory=join(common,'hooks');
    if (await canonical(directory)!==directory) throw Error('Use the terminal to push with this repository’s linked Git hooks');
    const hook=await lstat(join(directory,'pre-push')).catch(error=>{
      if(error.code!=='ENOENT')throw error;
    });
    if (hook?.isSymbolicLink() || hook && (hook.mode&0o111)) throw Error('Use the terminal to run this repository’s pre-push hook');
  };
  const makePushPack = async (revisions:string[],path:string) => {
    const args = ['pack-objects','--stdout','--revs','--no-reuse-delta','--threads=2'];
    const child = spawn('/usr/bin/sandbox-exec',command(source,args),{cwd,env:{...env,GIT_NO_LAZY_FETCH:'1'},stdio:['pipe','pipe','ignore']});
    const completed = new Promise<void>((resolve,reject)=>{
      child.once('error',reject);
      child.once('close',code=>code===0?resolve():reject(Error('Unable to pack the commits')));
    });
    child.stdin.on('error',()=>{}).end(revisions.join('\n')+'\n');
    let size=0;
    const limit=new Transform({transform(chunk,_encoding,done){
      size+=chunk.length;
      if(size>pushPackLimit)done(Error('The Git push exceeds the pack limit'));
      else done(null,chunk);
    }});
    const timer=setTimeout(()=>child.kill('SIGKILL'),60_000);
    try { await Promise.all([completed,pipeline(child.stdout,limit,createWriteStream(path,{flags:'wx',mode:0o600}))]); }
    catch { child.kill('SIGKILL'); throw Error('Could not prepare the Git push. Check the repository and the 256 MiB pack limit.'); }
    finally { clearTimeout(timer); }
  };
  const run = async (args: string[], difference = false, write?: { destination: string; paths?: string[] }, patchExport = false) => {
    if (write) {
      const sandbox = (await profile([...readScopes, write.destination], null, protectedPaths, undefined, policy, git,
        { roots: [write.destination, join(common, 'worktrees')], paths: write.paths })).source;
      await addWorktree(command(sandbox, args), cwd, env, write.destination);
      return '';
    }
    const output = await read(args, { difference, magic: patchExport });
    if (!patchExport) return output.toString();
    try { return utf8.decode(output); }
    catch { throw Error('Git patch export requires UTF-8 text or Git binary changes'); }
  };
  const removeWorktree = async (path: string, metadata: string) => {
    const sandbox = (await profile([...readScopes, path, common], null, protectedPaths, undefined, policy, git, {
      roots: [path, metadata], paths: [join(common, 'worktrees')]
    })).source;
    try {
      await read(['-c', 'status.showUntrackedFiles=all', 'worktree', 'remove', '--', path], { sandbox, timeout: 25_000 });
    } catch {
      throw Error('Git could not remove this worktree. Refresh the list and check the folder before retrying.');
    }
  };
  const indexStorage = async (writeObjects: boolean) => {
    const paths = [join(gitDir,'index'),join(gitDir,'index.lock')];
    const objects = join(common,'objects');
    const roots = writeObjects ? [objects] : [];
    for (const location of [...paths,...roots]) {
      if (await canonical(location)!==location || deniedByPolicy(location,policy,true) ||
        protectedPaths.some(root=>inside(root,location)||inside(location,root))) throw Error('Git index or object store is protected');
    }
    if (writeObjects && !(await stat(objects)).isDirectory()) throw Error('Unable to verify the Git object store');
    return {paths,roots};
  };
  const updateIndex = async (args: string[], writeObjects: boolean) => {
    const sandbox = (await profile(readScopes,null,protectedPaths,undefined,policy,git,await indexStorage(writeObjects))).source;
    try {
      await read(['-c','core.splitIndex=false','-c','core.untrackedCache=false','update-index',...args],{sandbox});
    } catch {
      throw Error('Unable to update this Git index. Check for an active Git operation or a required file filter, then refresh.');
    }
  };
  const applyIndexHunk = async (path: string, action: GitIndexAction, selection: GitIndexHunk) => {
    const {paths,roots} = await indexStorage(true), [index] = paths;
    const scratch = await mkdtemp(join(await realpath(tmpdir()),'helios-index-hunk-'));
    try {
      const {node,paths:runtime} = await runtimePaths();
      const indexSandbox = (await profile([index,scratch,...runtime],null,protectedPaths,undefined,policy,node,{roots:[],paths})).source;
      const transaction = async (...files: string[]) => (await exec('/usr/bin/sandbox-exec',
        ['-p',indexSandbox,node,'--input-type=commonjs','-e',replaceIndex,'--',index,...files],
        {encoding:'buffer',maxBuffer:16_000_000,timeout:8000,env:{PATH:'/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C',OPENSSL_CONF:'/dev/null'}})).stdout;
      const snapshot = await transaction().catch(()=>{throw Error('Unable to read this Git index');});
      const before = join(scratch,'before');
      const copy = join(scratch,'index');
      await writeFile(before,snapshot,{flag:'wx',mode:0o600});
      await writeFile(copy,snapshot,{flag:'wx',mode:0o600});
      const environment = {GIT_INDEX_FILE:copy};
      const sandbox = (await profile([...readScopes,scratch],null,protectedPaths,undefined,policy,git,{roots:[scratch,...roots]})).source;
      const gitWithCopy = (args: string[],input?: Buffer) => read(args,{sandbox,environment,input});
      const entry = (await gitWithCopy(['ls-files','--stage','-z','--',path])).toString();
      const tab = entry.indexOf('\t');
      if (!/^100(?:644|755) [a-f0-9]+ 0$/.test(entry.slice(0,tab)) || entry.slice(tab+1)!==path+'\0') {
        throw Error('This file no longer supports hunk staging. Refresh Git changes.');
      }
      const kind = action==='stage' ? 'working' : 'staged';
      const original = indexDiff(await gitWithCopy(indexDiffArgs(path,kind)),cwd,path,kind);
      const patch = original.hunks && original.revision===selection.revision && singleIndexHunk(original.hunks,selection.index,action);
      if (!patch) throw Error('This diff changed or the hunk is unavailable. Refresh Git changes.');
      try {
        await gitWithCopy(['-c','core.splitIndex=false','-c','core.untrackedCache=false','-c','apply.ignoreWhitespace=no',
          'apply','--cached','--whitespace=nowarn', ...(action==='unstage' ? ['--reverse'] : []),'-'],Buffer.from(patch));
      } catch { throw Error('Unable to apply the selected hunk. Refresh Git changes.'); }
      await transaction(before,copy).catch(()=>{throw Error('Git could not replace this index. Refresh Git changes and retry.');});
    } finally { await rm(scratch,{recursive:true,force:true}); }
  };
  const commitSnapshot = async <T>(use: (snapshot: {
    index: Buffer; inspect: (args: string[], difference?: boolean) => Promise<string>;
    writeCommit: (ref: string, parent: string, message: string, check: () => Promise<void>) => Promise<string>;
  }) => Promise<T>) => {
    const indexPath = join(gitDir,'index');
    const info = await lstat(indexPath).catch(error=>{
      if(error.code!=='ENOENT')throw error;
    });
    if (!info) throw Error('Stage at least one file before committing');
    if (!info.isFile() || info.nlink!==1 || info.size>16_000_000 || await canonical(indexPath)!==indexPath) {
      throw Error('Unable to verify this Git index');
    }
    const cat = (await profile([indexPath],null,protectedPaths,undefined,policy,'/bin/cat')).source;
    const {stdout:index} = await exec('/usr/bin/sandbox-exec',['-p',cat,'/bin/cat',indexPath],{
      encoding:'buffer',timeout:8000,maxBuffer:16_000_000,env:{PATH:'/usr/bin:/bin',LC_ALL:'C'}
    }).catch(()=>{throw Error('Unable to copy this Git index');});
    const scratch = await mkdtemp(join(await realpath(tmpdir()),'helios-commit-'));
    try {
      const copy = join(scratch,'index');
      await writeFile(copy,index,{flag:'wx',mode:0o600});
      const config = ownerConfig();
      const locations = [...readScopes,copy,...config.paths];
      const environment = {...config.environment,GIT_INDEX_FILE:copy};
      const configSandbox = (await profile(locations,null,protectedPaths,undefined,policy,git)).source;
      const inspect = async (args: string[],difference=false) =>
        utf8.decode(await read(args,{sandbox:configSandbox,environment,difference}));
      const writeCommit = async (ref: string,parent: string,message: string,check: () => Promise<void>) => {
        const objects = join(common,'objects');
        const refPath = join(common,ref), refLog = join(common,'logs',ref), headLog = join(gitDir,'logs/HEAD');
        const paths = new Set([join(gitDir,'HEAD.lock'),refPath,refPath+'.lock',refLog,headLog]);
        for (const leaf of [refPath,refLog,headLog]) {
          for (let dir=dirname(leaf); dir!==common && dir!==gitDir; dir=dirname(dir)) paths.add(dir);
        }
        for (const location of [...paths,objects]) {
          if (await canonical(location)!==location || deniedByPolicy(location,policy,true) ||
            protectedPaths.some(root=>inside(root,location)||inside(location,root))) throw Error('Git commit metadata is protected');
        }
        const sandbox = (await profile([...locations,scratch],null,protectedPaths,undefined,policy,git,{
          roots:[scratch,objects],paths:[...paths]
        })).source;
        const gitWrite = (args: string[],input?: Buffer) => read(args,{sandbox,environment,input});
        const tree = (await gitWrite(['-c','core.splitIndex=false','write-tree'])).toString().trim();
        if (!commitId.test(tree)) throw Error('Unable to write the staged Git tree');
        const sha = (await gitWrite(['commit-tree',tree,...(parent?['-p',parent]:[]),'-F','-'],Buffer.from(message+'\n'))).toString().trim();
        if (!commitId.test(sha)) throw Error('Unable to create the staged Git commit');
        await check();
        try {
          await gitWrite(['update-ref','--no-deref','-m','commit via Helios',ref,sha,parent || '0'.repeat(sha.length)]);
        } catch {
          if ((await inspect(['rev-parse','--verify','--quiet',ref],true)).trim()!==sha) {
            throw Error('Git did not advance this branch. Refresh Git changes before retrying.');
          }
        }
        return sha;
      };
      return await use({index,inspect,writeCommit});
    } finally { await rm(scratch,{recursive:true,force:true}).catch(()=>{}); }
  };
  const restoreEdits = async ({ staged, index, working, newFiles }: { staged: Buffer; index?: Buffer; working: Buffer; newFiles?: Buffer }) => {
    const objects = join(common, 'objects');
    const recreateBlobs = !index && staged.length > 0;
    if (recreateBlobs && (await realpath(objects) !== objects || !(await stat(objects)).isDirectory()
      || protectedPaths.some(root => inside(objects, root) || inside(root, objects)) || deniedByPolicy(objects, policy, true))) {
      throw Error('Unable to verify this repository’s object store');
    }
    const sandbox = (await profile(readScopes, null, protectedPaths, undefined, policy, git, {
      roots: recreateBlobs ? [cwd, objects] : [cwd],
      paths: [join(gitDir, 'index'), join(gitDir, 'index.lock')]
    })).source;
    const apply = ['-c', 'core.splitIndex=false', '-c', 'core.untrackedCache=false', '-c', 'apply.ignoreWhitespace=no', 'apply', '--whitespace=nowarn'];
    if (staged.length) {
      await read([...apply, ...(recreateBlobs ? ['--index'] : []), '-'], { sandbox, input: staged });
      if (index) await read(['-c', 'core.splitIndex=false', '-c', 'core.untrackedCache=false', 'update-index', '-z', '--index-info'], { sandbox, input: index });
    }
    if (working.length) await read([...apply, '-'], { sandbox, input: working });
    if (newFiles?.length) await read([...apply, '-'], { sandbox, input: newFiles });
  };
  const restoreSeries = async (commit:string, paths:string[], steps:{patch:Buffer;reverse?:true;staged?:true}[], dryRun:boolean) => {
    const objects=join(common,'objects');
    if(await realpath(objects)!==objects||!(await stat(objects)).isDirectory()||deniedByPolicy(objects,policy,true)||
      protectedPaths.some(root=>inside(root,objects)||inside(objects,root)))throw Error('Unable to verify the Git object store');
    const scratch=dryRun ? await mkdtemp(join(await realpath(tmpdir()),'helios-restore-')) : undefined;
    try{
      const at=scratch??cwd, index=join(gitDir,'index');
      const locations=new Set([index,index+'.lock',cwd]);
      for(const path of paths){
        for(let absolute=join(cwd,path);absolute!==cwd;absolute=dirname(absolute))locations.add(absolute);
      }
      if(!scratch && await canonical(index)!==index)throw Error('The Git index is outside this checkout');
      const sandbox=(await profile([...readScopes,...(scratch?[scratch]:[])],null,protectedPaths,undefined,policy,git,{
        roots:scratch?[scratch]:[objects],paths:scratch?[]:[...locations]
      })).source;
      const environment=scratch ? {GIT_INDEX_FILE:join(scratch,'index'),GIT_OBJECT_DIRECTORY:join(scratch,'objects'),
        GIT_ALTERNATE_OBJECT_DIRECTORIES:JSON.stringify(objects)} : {};
      const gitRead=(args:string[],input?:Buffer)=>read(args,{sandbox,at,environment,input});
      if(scratch){
        await mkdir(join(scratch,'objects'));
        await gitRead(['read-tree',commit]);
        const entries=new Set(utf8.decode(await gitRead(['ls-tree','-r','-z','--name-only',commit,'--',...paths])).split('\0'));
        const seed=paths.filter(path=>entries.has(path));
        if(seed.length)await gitRead(['checkout-index','--index','--stdin','-z'],Buffer.from(seed.join('\0')+'\0'));
      }
      const apply=['-c','core.splitIndex=false','-c','core.untrackedCache=false','-c','apply.ignoreWhitespace=no','apply','--whitespace=nowarn'];
      for(const {patch,reverse,staged} of steps){
        const argumentsForPatch=[...apply,...(reverse?['--reverse']:[])];
        if(staged){
          await gitRead([...argumentsForPatch,'--check','-'],patch);
          await gitRead([...argumentsForPatch,'--cached','-'],patch);
        }
        await gitRead([...argumentsForPatch,'-'],patch);
      }
      if(scratch)return utf8.decode(await gitRead([...diffArgs,'--cached','--name-only','-z',commit,'--']))
        .split('\0').filter(Boolean);
      return [];
    }finally{if(scratch)await rm(scratch,{recursive:true,force:true}).catch(()=>{});}
  };
  const checkpointRef = async (id: string, commit: string, remove: boolean) => {
    if (!/^[a-f0-9-]{36}$/.test(id) || !commitId.test(commit)) throw Error('Invalid checkpoint reference');
    const ref = 'refs/helios/checkpoints/' + id, path = join(common, ref);
    const locations = [path, path + '.lock', dirname(path), dirname(dirname(path)), join(common, 'refs')];
    if (remove) locations.push(...['packed-refs', 'packed-refs.lock', 'packed-refs.new'].map(name => join(common, name)));
    for (const location of locations) {
      if (await canonical(location) !== location || deniedByPolicy(location, policy, true)
        || protectedPaths.some(root => inside(root, location) || inside(location, root))) throw Error('Checkpoint reference location is protected');
    }
    const sandbox = (await profile(readScopes, null, protectedPaths, undefined, policy, git, { roots: [], paths: locations })).source;
    // A private ref retains the starting commit through Git housekeeping.
    const update = ['-c', 'core.logAllRefUpdates=false', 'update-ref', '--no-deref'];
    await read(remove ? [...update, '-d', ref, commit] : [...update, ref, commit, '0'.repeat(commit.length)], { sandbox });
  };
  const switchBranch = async (branch:string, paths:string[], start?:string) => {
    const locations = new Set(['HEAD','HEAD.lock','index','index.lock','logs','logs/HEAD'].map(path=>join(gitDir,path)));
    if(start!==undefined){
      for(const base of [join(common,'refs/heads'),join(common,'logs/refs/heads')]){
        const refPath=join(base,branch);
        locations.add(refPath+'.lock');
        for(let path=refPath;path!==common;path=dirname(path))locations.add(path);
      }
    }
    for(const path of paths){
      for(let absolute=join(cwd,path);absolute!==cwd;absolute=dirname(absolute))locations.add(absolute);
    }
    for(const location of locations){
      if(await canonical(location)!==location||deniedByPolicy(location,policy,true)||
        protectedPaths.some(root=>inside(root,location)||inside(location,root)))throw Error('The branch switch touches a protected path');
      const entry=await lstat(location).catch(error=>{
        if(error.code!=='ENOENT')throw error;
      });
      if(entry&&!entry.isDirectory()&&(!entry.isFile()||entry.nlink!==1))throw Error('The branch switch touches an unsupported file');
    }
    const sandbox=(await profile(readScopes,null,protectedPaths,undefined,policy,git,{roots:[],paths:[...locations,cwd]})).source;
    try {
      await read(['-c','core.splitIndex=false','-c','core.untrackedCache=false','switch','--no-guess',
        '--no-recurse-submodules','--no-overwrite-ignore',...(start!==undefined?['--create',branch,'--no-track',start]:['--',branch])],{sandbox});
    }catch{throw Error('Git could not switch branches. Check for local edits or a branch checked out in another worktree.');}
  };
  const importPack = async (input: string) => {
    const objects = join(common,'objects'), pack = join(objects,'pack');
    for (const path of [objects,pack]) {
      if (await realpath(path).catch(()=>null) !== path || !(await stat(path)).isDirectory()
        || deniedByPolicy(path,policy,true) || protectedPaths.some(root=>inside(path,root)||inside(root,path))) {
        throw Error('Unable to verify this repository’s object store');
      }
    }
    const info = await lstat(input);
    if (!info.isFile() || info.size > pullPackLimit) throw Error('Invalid pull request pack');
    const sandbox = (await profile(readScopes,null,protectedPaths,undefined,policy,git,{roots:[pack]})).source;
    try { await read(['index-pack','--stdin'],{sandbox,input,timeout:75_000}); }
    catch { throw Error('Could not import the verified pull request into this checkout'); }
  };
  return { cwd, gitDir, common, protectedPaths, policy, run, read, removeWorktree, updateIndex, applyIndexHunk, commitSnapshot, restoreEdits, restoreSeries, checkpointRef, importPack,
    checkPushConfig,makePushPack,switchBranch };
}

type Checkout = NonNullable<Awaited<ReturnType<typeof openCheckout>>>;

const operationMarkers = ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','REBASE_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock'];
async function gitOperationInProgress(gitDir: string, allowMerge = false) {
  const markers = allowMerge ? operationMarkers.filter(name=>name!=='MERGE_HEAD') : operationMarkers;
  const operations = await Promise.all(markers.map(name=>lstat(join(gitDir,name)).then(()=>true,error=>{
    if (error.code!=='ENOENT') throw error;
    return false;
  })));
  return operations.some(Boolean);
}

type CommitPreview = {path:string;branch:string;message:string;author:string;revision:string;files:string[]};
type CommitAuthorization = {revision:string;approve:()=>Promise<void>};
export async function stagedGitCommit(scope: ScopeContext, message: null): Promise<{revision:string;patch:string}>;
export async function stagedGitCommit(scope: ScopeContext, message: string): Promise<CommitPreview>;
export async function stagedGitCommit(scope: ScopeContext, message: string, authorization: CommitAuthorization): Promise<{commit:string}>;
export async function stagedGitCommit(scope: ScopeContext, input: string | null, authorization?: CommitAuthorization) {
  const message = input?.trim() ?? null;
  if (message!==null && (!message || message.length>4000 || message.includes('\0'))) throw Error('Enter a Git commit message of up to 4,000 characters');
  const checkout = await openCheckout(scope);
  if (!checkout) throw Error('Open a Git checkout to commit staged changes');
  const {cwd,common,gitDir,policy,protectedPaths} = checkout;
  if (await gitOperationInProgress(gitDir)) throw Error('A Git operation is in progress. Finish it in the terminal before committing.');
  return checkout.commitSnapshot(async ({index,inspect,writeCommit})=>{
    const [ref,parent,hooksPath,signing,author,committer] = await Promise.all([
      inspect(['symbolic-ref','--quiet','--no-recurse','HEAD'],true),
      inspect(['rev-parse','--verify','--quiet','HEAD^{commit}'],true),
      inspect(['config','--get','core.hooksPath'],true),
      inspect(['config','--type=bool','--get','commit.gpgsign'],true),
      inspect(['var','GIT_AUTHOR_IDENT']).catch(()=>{throw Error('Configure a Git author name and email before committing');}),
      inspect(['var','GIT_COMMITTER_IDENT']).catch(()=>{throw Error('Configure a Git committer name and email before committing');})
    ]);
    const branchRefName = ref.trim(), head = parent.trim();
    if (!branchRef.test(branchRefName) || !branchRefName.startsWith('refs/heads/') ||
      (await inspect(['symbolic-ref','--quiet','--no-recurse',branchRefName],true)).trim()) throw Error('Check out a local branch before committing');
    if (head && !commitId.test(head)) throw Error('Unable to verify the branch’s current commit');
    if (signing.trim()==='true') throw Error('This repository requires signed commits. Use the terminal to sign and commit.');
    if (hooksPath.trim() && hooksPath.trim()!=='/dev/null') throw Error('This repository uses a custom Git hooks directory. Commit in the terminal to run those hooks.');
    if (!hooksPath.trim()) {
      const hooksDir = join(common,'hooks');
      if (await canonical(hooksDir)!==hooksDir) throw Error('This repository uses a linked Git hooks directory. Commit in the terminal to run those hooks.');
      const hooks = ['pre-commit','prepare-commit-msg','commit-msg','post-commit','reference-transaction'];
      for (const name of hooks) {
        const entry = await lstat(join(hooksDir,name)).catch(error=>{
          if(error.code!=='ENOENT')throw error;
        });
        if (entry?.isSymbolicLink() || entry && (entry.mode & 0o111)) {
          throw Error('This repository uses Git commit hooks. Commit in the terminal to run those hooks.');
        }
      }
    }
    const base = head || (await inspect(['hash-object','-t','tree','--stdin'])).trim();
    const entries = (await inspect([...diffArgs.slice(0,-1),'--ignore-submodules=none','--cached','--name-status','-z',base,'--'])).split('\0');
    const files: string[] = [];
    for (let i=0;i+1<entries.length;i+=2) {
      const status=entries[i], path=entries[i+1];
      if (status==='U') throw Error('Resolve staged Git conflicts before committing');
      if (!validPath(path) || deniedByPolicy(join(cwd,path),policy,true) ||
        protectedPaths.some(root=>inside(root,join(cwd,path))) || !await resolve('./'+path,scope).then(()=>true,()=>false)) {
        throw Error('The staged snapshot contains a protected path. Remove it from the index before committing.');
      }
      files.push(path);
    }
    if (!files.length) throw Error('Stage at least one file before committing');
    const identities = [author,committer].map(value=>value.trim().replace(/ \d+ [+-]\d{4}$/,''));
    const revision = createHash('sha256').update(index).update(JSON.stringify([cwd,gitDir,common,branchRefName,head,identities,message])).digest('hex');
    if (message===null) {
      const patch=await inspect([...diffArgs.slice(0,-1),'--ignore-submodules=none','--submodule=short','--cached','--patch',base,'--'])
        .catch(()=>{throw Error('Unable to read the staged diff for drafting');});
      if (!patch || Buffer.byteLength(patch)>32_000) throw Error('The staged diff is too large to draft a commit message');
      return {revision,patch};
    }
    if (!authorization) return {path:cwd,branch:branchRefName.slice('refs/heads/'.length),message,author:identities[0],revision,files};
    if (authorization.revision!==revision) throw Error('The staged snapshot or branch changed. Review the commit again.');
    await authorization.approve();
    const commit = await writeCommit(branchRefName,head,message,async()=>{
      const latest = await stagedGitCommit(scope,message);
      if (latest.revision!==revision) throw Error('The staged snapshot or branch changed. Review the commit again.');
    });
    return {commit};
  });
}

type IndexDiffKind = Exclude<GitFile['kind'], 'untracked'>;
type IndexHunks = {header:string; bodies:string[]};
// Compare and install under Git's own index lock. Only this helper can write the real index.
const replaceIndex = String.raw`
const fs = require('node:fs');
const [index, before, after] = process.argv.slice(1);
function readIndex() {
  const {O_RDONLY,O_NOFOLLOW,O_NONBLOCK} = fs.constants;
  const fd = fs.openSync(index,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
  try {
    const info = fs.fstatSync(fd);
    if (!info.isFile() || info.nlink!==1 || info.size>16_000_000) throw Error('Invalid index');
    return {bytes:fs.readFileSync(fd),mode:info.mode & 0o777};
  } finally { fs.closeSync(fd); }
}
if (!before) {
  process.stdout.write(readIndex().bytes);
} else {
  const lock = index + '.lock';
  const fd = fs.openSync(lock,'wx',0o600);
  let installed = false;
  try {
    try {
      const {bytes,mode} = readIndex();
      if (!bytes.equals(fs.readFileSync(before))) throw Error('Index changed');
      fs.writeFileSync(fd,fs.readFileSync(after));
      fs.fchmodSync(fd,mode);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(lock,index);
    installed = true;
  } finally { if (!installed) fs.unlinkSync(lock); }
}
`;

function indexDiffArgs(path: string, kind: IndexDiffKind, ignoreWhitespace = false) {
  return [...textPatchArgs, ...(ignoreWhitespace ? ['--ignore-all-space'] : []), ...(kind==='staged' ? ['--cached'] : []), '--', path];
}

function indexDiff(raw: Buffer, cwd: string, path: string, kind: IndexDiffKind): {patch:string;hunks?:IndexHunks;revision?:string} {
  const patch = raw.toString();
  if (!Buffer.from(patch).equals(raw)) return {patch};
  const [header, ...bodies] = patch.split(/(?=^@@ )/m);
  if (!bodies.length || !/^diff --git [^\n]+\nindex [\da-f]+\.\.[\da-f]+ 100(?:644|755)\n--- [^\n]+\n\+\+\+ [^\n]+\n$/.test(header)
    || bodies.some(body=>/^diff --/m.test(body))) return {patch};
  const revision = createHash('sha256').update(JSON.stringify([cwd,path,kind])).update(raw).digest('hex');
  return {patch,hunks:{header,bodies},revision};
}

function singleIndexHunk({header,bodies}: IndexHunks, index: number, action: GitIndexAction) {
  const hunk = bodies[index];
  const match = hunk?.match(/^@@ -(\d+)(,\d+)? \+(\d+)(,\d+)? @@/);
  if (!match) return null;
  const [,oldStart,oldCount='',newStart,newCount=''] = match;
  // Earlier hunks can shift the destination. With one hunk, both ranges start at the same offset.
  const shift = Number(oldCount===',0') - Number(newCount===',0');
  const before = action==='stage' ? oldStart : Number(newStart) - shift;
  const after = action==='stage' ? Number(oldStart) + shift : newStart;
  return header + `@@ -${before}${oldCount} +${after}${newCount} @@` + hunk.slice(match[0].length);
}

export async function updateGitIndex(scope: ScopeContext, path: string, action: GitIndexAction, hunk?: GitIndexHunk) {
  if (!validPath(path) || !['stage','unstage'].includes(action) || hunk &&
    (!/^[a-f0-9]{64}$/.test(hunk.revision) || !Number.isSafeInteger(hunk.index) || hunk.index<0)) throw Error('Invalid Git index request');
  const target = await openCheckout(scope);
  if (!target) throw Error('Open a Git checkout to stage files');
  const absolute = join(target.cwd,path);
  if (deniedByPolicy(absolute,target.policy,true) || await canonical(dirname(absolute))!==dirname(absolute)) {
    throw Error('Git path is outside the checkout or protected');
  }
  await resolve('./'+path,scope);
  if (hunk) {
    if (action==='stage') {
      const entry = await lstat(absolute).catch(()=>null);
      if (!entry?.isFile() || entry.nlink!==1) throw Error('Choose a regular Git file with one hard link to stage by hunk');
    }
    await target.applyIndexHunk(path,action,hunk);
    return {ok:true};
  }
  const status = (await target.run([...statusArgs,'--',path])).split('\0').find(row=>row.slice(3)===path);
  if (action==='stage') {
    const entry = await lstat(absolute).catch(error=>{
      if(error.code!=='ENOENT')throw error;
    });
    if (!status || status[1]===' ') throw Error('Choose an individual Git file with working changes to stage.');
    if (entry?.isDirectory() && status[1]==='D') {
      await target.updateIndex(['--force-remove','--',path],false);
      return {ok:true};
    }
    if (entry && !(entry.isFile() || entry.isSymbolicLink())) throw Error('Choose an individual Git file');
    if (entry?.isFile() && entry.nlink!==1) throw Error('Git will not stage files with multiple hard links');
    // update-index takes one exact file, even if a directory takes its place after inspection.
    await target.updateIndex(['--add','--remove','--',path],Boolean(entry));
  } else {
    if (!status || status[0]===' ' || status[0]==='?') throw Error('This file has no staged changes. Refresh Git changes.');
    const codes = status.slice(0,2);
    if (codes.includes('U') || codes==='AA' || codes==='DD') {
      throw Error('Resolve the Git conflict before unstaging this file');
    }
    const head = (await target.run(['rev-parse','--verify','--quiet','HEAD^{commit}'],true)).trim();
    const row = head && (await target.run(['ls-tree','-z',head,'--',path])).split('\0')
      .find(entry=>entry.slice(entry.indexOf('\t')+1)===path);
    const match = row && /^(100644|100755|120000|160000) \w+ ([a-f0-9]{40}|[a-f0-9]{64})\t/.exec(row);
    await target.updateIndex(match ? ['--add','--cacheinfo',match[1]+','+match[2]+','+path] : ['--force-remove','--',path],false);
  }
  return {ok:true};
}

async function otherWorktree(source: Checkout, path: string) {
  const {cwd,common,protectedPaths,policy,run} = source;
  const choices = await worktreeChoices(await run(['worktree', 'list', '--porcelain', '-z']), cwd, common, protectedPaths, policy);
  const selected = choices.worktrees.find(worktree => worktree.path === path);
  if (!selected) throw Error('This worktree is no longer available');
  const scope = {cwd:selected.path,dirs:[],protectedPaths};
  const target = await openCheckout(scope);
  if (!target || target.cwd !== path || target.common !== common) throw Error('This worktree is no longer available');
  return {selected,target};
}

export async function reviewedWorktreeScope(scope: ScopeContext, path: string): Promise<ScopeContext> {
  const source = await openCheckout(scope);
  if (!source) throw Error('This worktree is no longer available');
  const {target} = await otherWorktree(source,path);
  return {...scope,cwd:target.cwd,dirs:[]};
}

async function worktreeCleanup(target: Checkout, selected: GitWorktrees['worktrees'][number]) {
  if (target.gitDir === target.common) return ['This is the primary checkout.'];
  const [status, ignored, tracked, inProgress] = await Promise.all([
    target.run(statusArgs),
    target.run(['ls-files','--others','--ignored','--exclude-standard','--directory','-z']),
    target.run(['ls-files','-v','--stage','-z']),
    gitOperationInProgress(target.gitDir)
  ]);
  const blockers: string[] = [];
  if (selected.locked) blockers.push('This worktree is locked.');
  if (status.length) blockers.push('This worktree has local changes.');
  if (ignored.length) blockers.push('This worktree contains ignored files.');
  if (inProgress) blockers.push('This worktree has a Git operation in progress.');
  const entries = tracked.split('\0').filter(Boolean);
  if (entries.some(entry => entry.slice(2).startsWith('160000 '))) blockers.push('This worktree contains submodules.');
  if (entries.some(entry => /^[a-zS] /.test(entry))) blockers.push('This worktree has files hidden from Git status.');
  if (entries.some(entry => deniedByPolicy(join(target.cwd, entry.slice(entry.indexOf('\t') + 1)), target.policy, true))) {
    blockers.push('This worktree contains protected files.');
  }
  if (!selected.branch && !(await target.run(['for-each-ref','--count=1','--contains=HEAD','--format=%(refname)','refs/heads','refs/tags'])).trim()) {
    blockers.push('The detached commit is not kept by a local branch or tag.');
  }
  return blockers;
}

export async function prepareWorktreeRemoval(scope: ScopeContext, path: string) {
  const inspect = async () => {
    const source = await openCheckout(scope);
    if (!source) throw Error('Open a Git checkout to remove a worktree');
    const {target,selected} = await otherWorktree(source,path);
    const blockers = await worktreeCleanup(target,selected);
    if (blockers.length) throw Error(blockers.join(' '));
    const identities = await Promise.all([target.cwd,target.gitDir].map(async location => {
      const info = await lstat(location,{bigint:true});
      if (!info.isDirectory()) throw Error('This worktree changed. Check cleanup again.');
      return [location,String(info.dev),String(info.ino),String(info.birthtimeNs)];
    }));
    const head = (await target.run(['rev-parse','--verify','HEAD^{commit}'])).trim();
    const revision = createHash('sha256').update(JSON.stringify([identities,selected.branch,head])).digest('hex');
    return {source,target,revision,branch:selected.branch};
  };
  const {revision,branch} = await inspect();
  return {path,branch,revision,async remove(confirmed: string) {
    const current = await inspect();
    if (confirmed !== current.revision) throw Error('This worktree changed. Check cleanup again.');
    await current.source.removeWorktree(path,current.target.gitDir);
  }};
}

export async function prepareWorktreeGroupRemoval(scope: ScopeContext, allowMissingParent = false) {
  const paths = [scope.cwd, ...scope.dirs].map(path => absolutePath(path));
  if (paths.length < 2 || new Set(paths).size !== paths.length) throw Error('Choose distinct worktrees in one group');
  const parent = dirname(paths[0]);
  if (paths.some(path => dirname(path) !== parent) || await canonical(parent) !== parent) {
    throw Error('Choose worktrees in one canonical group folder');
  }
  const protectedPaths = await protectedRoots(scope), policy = await protection(scope);
  if (deniedByPolicy(parent, policy, true) || protectedPaths.some(root => inside(root, parent) || inside(parent, root))) {
    throw Error('The group contains protected Helios data');
  }
  const readGroup = () => lstat(parent,{bigint:true}).catch(error=>{
    if(allowMissingParent&&error.code==='ENOENT')return null;
    throw error;
  });
  const groupInfo = await readGroup();
  if(!groupInfo){
    const revision=createHash('sha256').update(JSON.stringify([parent,paths,null])).digest('hex');
    return {path:parent,repositories:paths.map(path=>({path,missing:true as const})),revision,async remove(confirmed:string){
      if(confirmed!==revision||await readGroup()||await canonical(parent)!==parent)throw Error('The group changed. Check cleanup again.');
      return {path:parent,removed:[]};
    }};
  }
  if (!groupInfo.isDirectory()) throw Error('The group folder changed. Check cleanup again.');
  const identity = [String(groupInfo.dev), String(groupInfo.ino), String(groupInfo.birthtimeNs)];
  const checkContainer = async () => {
    const info = await lstat(parent, {bigint:true});
    if (!info.isDirectory() || await realpath(parent) !== parent ||
      JSON.stringify([String(info.dev),String(info.ino),String(info.birthtimeNs)]) !== JSON.stringify(identity)) {
      throw Error('The group folder changed. Check cleanup again.');
    }
    const entries = await readdir(parent);
    if (entries.some(name => !paths.includes(join(parent,name)))) throw Error('The group folder contains unrelated files');
    return new Set(entries.map(name=>join(parent,name)));
  };
  const inspect = async () => {
    await checkContainer();
    const members: ({path:string; branch?:string; revision:string; remove:(confirmed:string)=>Promise<void>} | {path:string; revision:null})[] = [];
    for (const path of paths) {
      const entry = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (!entry) { members.push({path,revision:null}); continue; }
      if (!entry.isDirectory() || await realpath(path) !== path || deniedByPolicy(path,policy,true) ||
        protectedPaths.some(root => inside(root,path) || inside(path,root))) throw Error('The worktree folder changed or is protected');
      const memberScope = {...scope,cwd:path,dirs:[],protectedPaths};
      await resolve('.',memberScope);
      const linked = await openCheckout(memberScope,true);
      if (!linked || linked.gitDir === linked.common) throw Error('Every group member must be a linked worktree');
      const original = dirname(linked.common);
      const sourceScope = {...scope,cwd:original,dirs:[],protectedPaths};
      const source = await openCheckout(sourceScope);
      if (!source || source.cwd !== original || source.gitDir !== linked.common || source.common !== linked.common) {
        throw Error('Unable to verify the original repository');
      }
      members.push(await prepareWorktreeRemoval(sourceScope,path));
    }
    const revision = createHash('sha256').update(JSON.stringify([parent,identity,members.map(member => [member.path,member.revision])])).digest('hex');
    return {members,revision};
  };
  const preview = await inspect();
  return {path:parent,repositories:preview.members.map(member => ({path:member.path,...(member.revision===null?{missing:true as const}:
    member.branch?{branch:member.branch}:{})})),
    revision:preview.revision,async remove(confirmed:string) {
      if (confirmed !== preview.revision || (await inspect()).revision !== confirmed) throw Error('The group changed. Check cleanup again.');
      const removed:string[] = [];
      try {
        for (const member of preview.members) {
          if (!('remove' in member)) continue;
          // Each removal repeats its own checks; the group identity and contents must also stay intact.
          const present=await checkContainer();
          if (preview.members.some(item=>present.has(item.path)!==(item.revision!==null&&!removed.includes(item.path)))) {
            throw Error('The group changed. Check cleanup again.');
          }
          await member.remove(member.revision);
          removed.push(member.path);
        }
        if ((await checkContainer()).size) throw Error('The group changed. Check cleanup again.');
        await rmdir(parent);
        return {path:parent,removed};
      } catch (error) {
        throw Error(`${(error as Error).message}${removed.length ? ` Removed: ${removed.join(', ')}.` : ''}`);
      }
    }};
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
async function newFileEdits(checkout: NonNullable<Awaited<ReturnType<typeof openCheckout>>>, scope: ScopeContext) {
  const { cwd, policy, protectedPaths, read } = checkout;
  const args = ['ls-files', '--others', '--exclude-standard', '-z', '--'];
  const listed = await read(args), patches: Buffer[] = [];
  const changed = () => Error('New project files changed while saving edits. Try again when the checkout is idle');
  let bytes = 0, sourceBytes = 0;
  for (const path of utf8.decode(listed).split('\0').filter(Boolean)) {
    const absolute = join(cwd, path);
    if (!validPath(path) || deniedByPolicy(absolute, policy, true)
      || protectedPaths.some(root => inside(root, absolute) || inside(absolute, root))) continue;
    const before = await lstat(absolute, { bigint:true }).catch(() => { throw changed(); });
    // Project links, nested repositories, and special files are not captured.
    if (!before.isFile() || before.nlink !== 1n || await resolve('./' + path, scope, true).catch(() => null) !== absolute) continue;
    if (patches.length >= 128 || before.size > 1_000_000n) throw Error('Too many or too large new project files to save');
    sourceBytes += Number(before.size);
    if (sourceBytes > 4_000_000) throw Error('New project files exceed the snapshot limit');
    const patch = await read([...diffArgs, ...binaryPatchArgs, '--no-index', '--', '/dev/null', path], { difference:true });
    const after = await lstat(absolute, { bigint:true }).catch(() => { throw changed(); });
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || !patch.length) throw changed();
    bytes += patch.length;
    if (bytes > 1_000_000) throw Error('New project files exceed the snapshot limit');
    patches.push(patch);
  }
  if (!listed.equals(await read(args))) throw changed();
  return Buffer.concat(patches, bytes);
}

async function checkoutEdits(checkout: NonNullable<Awaited<ReturnType<typeof openCheckout>>>, scope: ScopeContext, commit: string) {
  const { cwd, policy, protectedPaths, read, run } = checkout;
  const args = [...diffArgs, '--raw', '-z', '--no-abbrev', '--full-index', ...binaryPatchArgs];
  const stagedArgs = [...args, '--cached', commit, '--'];
  async function checkPath(path: string) {
    for (let part = path; ; part = dirname(part)) {
      try { await resolve(part, scope, true); return; }
      catch (error) {
        // A file may have replaced a directory. The old path is still checked lexically.
        if ((error as NodeJS.ErrnoException).code !== 'ENOTDIR' || part === '.') {
          throw Error('This checkout has changes outside the writable project scope');
        }
      }
    }
  }
  async function parse(output: Buffer) {
    if (!output.length) return { patch: output, index: output };
    // Git emits raw status rows and their patch in one read. The empty NUL field ends the status list.
    const end = output.indexOf('\0\0');
    if (end < 0) throw Error('Unable to identify the changed tracked files');
    const rows = utf8.decode(output.subarray(0, end)).split('\0'), removals: string[] = [], entries: string[] = [];
    for (let i = 0; i < rows.length; i += 2) {
      const path = rows[i + 1];
      const entry = /^:[0-7]{6} (000000|100644|100755|120000) [a-f0-9]+ ([a-f0-9]+) [AMDT]$/.exec(rows[i]);
      if (!entry || !commitId.test(entry[2])) throw Error('Resolve unmerged or unsupported changes before copying edits');
      if (!path || !validPath(path) || deniedByPolicy(join(cwd, path), policy, true)
        || protectedPaths.some(root => inside(root, join(cwd, path)) || inside(join(cwd, path), root))) {
        throw Error('This checkout has protected tracked changes');
      }
      await checkPath(path);
      const updates = entry[1] === '000000' ? removals : entries;
      updates.push(`${entry[1]} ${entry[2]}\t${path}\0`);
    }
    return { patch: output.subarray(end + 2), index: Buffer.from(removals.concat(entries).join('')) };
  }
  const staged = await read(stagedArgs);
  const { patch, index } = await parse(staged);
  const workingArgs = [...args, '--'];
  const workingDiff = await read(workingArgs);
  const working = await parse(workingDiff);
  const newFiles = await newFileEdits(checkout, scope);
  if (!staged.equals(await read(stagedArgs)) || !workingDiff.equals(await read(workingArgs))
      || (await run(['rev-parse', '--verify', 'HEAD^{commit}'])).trim() !== commit) {
    throw Error('The source changed while reading its edits. Try again when it is idle');
  }
  return { staged: patch, index, working: working.patch, newFiles };
}

async function repositoryIdentity(common: string) {
  const info = await stat(common, { bigint: true });
  return `${info.dev}:${info.ino}`;
}

function shellGitReaders(signal: AbortSignal) {
  const read = async (checkout: Checkout, args: string[], difference = false) => {
    signal.throwIfAborted();
    return checkout.read(args,{difference,timeout:1500,environment:{GIT_NO_LAZY_FETCH:'1'}});
  };
  const position = async (checkout: Checkout) => {
    const [ref,head,repository,gitDirectory] = await Promise.all([
      read(checkout,['symbolic-ref','--quiet','HEAD'],true),
      read(checkout,['rev-parse','--verify','--quiet','HEAD^{commit}'],true),
      repositoryIdentity(checkout.common),repositoryIdentity(checkout.gitDir),
    ]);
    return {ref:ref.toString().trim(),head:head.toString().trim(),repository,gitDirectory};
  };
  return {read,position};
}

type GitPosition = Awaited<ReturnType<ReturnType<typeof shellGitReaders>['position']>>;
type ReviewRange = {base?:string; head:string};

async function branchLog(read: ReturnType<typeof shellGitReaders>['read'], checkout:Checkout, ref:string, limit:number) {
  if (!ref.startsWith('refs/heads/')) return [];
  const fields = utf8.decode(await read(checkout,['log','-g',`-${limit}`,'-z','--no-notes','--no-show-signature','--date=raw','--format=%H%x00%gD%x00%gs',ref,'--'])).split('\0');
  if (fields.pop()!=='' || fields.length%3) throw Error('Unrecognized Git reflog');
  const log: {head:string;selector:string;action:string}[] = [];
  for (let i=0;i<fields.length;i+=3) {
    if (!commitId.test(fields[i])) throw Error('Unrecognized Git reflog revision');
    log.push({head:fields[i],selector:fields[i+1],action:fields[i+2]});
  }
  return log;
}

async function providerCommitRanges(read: ReturnType<typeof shellGitReaders>['read'], target:Checkout,
  before:GitPosition, after:GitPosition, anchor:Awaited<ReturnType<typeof branchLog>>) {
  const limit = 18;
  if (!after.ref.startsWith('refs/heads/') || !commitId.test(after.head)) return [];
  const log = await branchLog(read,target,after.ref,limit);
  if (log[0]?.head!==after.head) return [];
  const matches = log.flatMap((_,i)=>anchor.length && anchor.every((entry,j)=>{
    const found=log[i+j];
    return found?.head===entry.head && found.selector===entry.selector && found.action===entry.action;
  }) ? [i] : []);
  if (before.head ? anchor[0]?.head!==before.head || matches.length!==1 : log.length>=limit || !/^commit \(initial\): /.test(log.at(-1)?.action ?? '')) return [];
  const additions = log.slice(0,before.head ? matches[0] : undefined).reverse();
  const commits: ReviewRange[] = [];
  const parents = async (head:string) => (await read(target,['rev-list','--parents','-n','1',head,'--'])).toString().trim().split(' ').slice(1);
  let previous = before.head;
  for (const {head,action} of additions) {
    if (head===previous) continue;
    if (/^commit: /.test(action) && previous && (await parents(head)).join(' ')===previous ||
        /^commit \(initial\): /.test(action) && !previous && !(await parents(head)).length) {
      commits.push({base:previous||undefined,head});
    } else if (/^commit \(amend\): /.test(action) && previous &&
               (await parents(head)).join(' ')===(await parents(previous)).join(' ')) {
      const replaced = commits.findLast(commit=>commit.head===previous);
      commits.push({base:replaced ? replaced.base : previous,head});
    }
    previous=head;
  }
  // Coalesce only after filtering. A reset can discard the last commit of an otherwise valid range.
  const surviving = await Promise.all(commits.map(async ({head})=>head===after.head ||
    (await read(target,['merge-base',head,after.head],true)).toString().trim()===head));
  const ranges: ReviewRange[] = [];
  for (const [i,commit] of commits.entries()) {
    if (!surviving[i]) continue;
    const range = ranges.at(-1);
    if (range && range.head===commit.base) range.head=commit.head;
    else ranges.push({...commit});
  }
  return ranges;
}

async function reviewedCommitFiles(target:Checkout, scope:ScopeContext, signal:AbortSignal,
  read:ReturnType<typeof shellGitReaders>['read'], ranges:ReviewRange[]) {
  const deadline = Date.now()+2500;
  const changes: ToolFileChange[] = [];
  let remaining = 64*1024, examined=0;
  for (const {base,head} of ranges) {
    if (signal.aborted || changes.length>=8 || Date.now()>=deadline) break;
    const args = base ? diffArgs : ['diff-tree',...diffArgs.slice(1),'--root','--no-commit-id','-r'];
    const revisions = base ? [base,head] : [head];
    const rows = utf8.decode(await read(target,[...args,'--raw','-z',...revisions,'--'])).split('\0');
    for (let n=0;n+1<rows.length&&examined<64&&changes.length<8&&!signal.aborted&&Date.now()<deadline;n+=2) {
      examined++;
      const path = rows[n+1];
      if (!/^:(?:000000|100644|100755) (?:000000|100644|100755) [a-f0-9]+ [a-f0-9]+ [AMDT]$/.test(rows[n]) ||
        !validPath(path) || path.length>2048 || /[\x00-\x1f\x7f]/.test(path)) continue;
      if (await resolve(path,scope,true).catch(()=>undefined)!==join(target.cwd,path)) continue;
      const bytes = await read(target,[...args,...textPatchArgs.slice(diffArgs.length),...revisions,'--',path]).catch(()=>undefined);
      let diff;
      if (bytes?.length && bytes.length<=remaining && !bytes.includes(0)) {
        try { diff = utf8.decode(bytes); remaining-=bytes.length; } catch { /* Keep the path for a non-text patch. */ }
      }
      const status = rows[n].at(-1);
      changes.push({path,...(diff ? {diff} : {}),...(status==='A' || status==='D' ? {status} : {})});
    }
  }
  return changes;
}

export async function observeWorkspace(scope: ToolContext, includeCommits = false) {
  const {read,position} = shellGitReaders(scope.signal);
  const checkout = await openCheckout(scope);
  if (!checkout) return;
  if (await gitOperationInProgress(checkout.gitDir)) {
    if (includeCommits) return captureShellCommit(scope,scope.signal,'commit');
    return;
  }
  const paths = async (target: Checkout) => new Set(utf8.decode(await read(target,statusArgs)).split('\0')
    .map(row=>row.slice(3)).filter(path=>validPath(path) && path.length<=2048 && !/[\x00-\x1f\x7f]/.test(path)));
  const started = Date.now();
  const [before,dirty] = await Promise.all([position(checkout),paths(checkout)]);
  if (before.head && !commitId.test(before.head)) return;
  const anchor = includeCommits && before.head ? await branchLog(read,checkout,before.ref,2).catch(()=>[]) : [];
  const acquire = (path:string, signal:AbortSignal) => readShellFile(join(scope.cwd,path),{...scope,signal});
  const blobs = async (target:Checkout, head:string, candidates:string[]) => {
    const entries = head && candidates.length ? utf8.decode(await read(target,['ls-tree','-z',head,'--',...candidates])).split('\0').filter(Boolean) : [];
    return new Map(entries.map(row=>[row.slice(row.indexOf('\t')+1),row.slice(0,row.indexOf('\t'))]));
  };
  const initialSignal = AbortSignal.any([scope.signal,AbortSignal.timeout(2500)]);
  const previous = new Map(await Promise.all([...dirty].slice(0,8).map(async path=>[path,await acquire(path,initialSignal)] as const)));
  return async (): Promise<ToolFileChange[]> => {
    const target = await openCheckout(scope);
    if (!target || target.common!==checkout.common || target.gitDir!==checkout.gitDir || await gitOperationInProgress(target.gitDir)) return [];
    const sameReference = (current:GitPosition) => current.ref===before.ref &&
      current.repository===before.repository && current.gitDirectory===before.gitDirectory;
    const after = await position(target);
    if (!sameReference(after)) return [];
    const same = (current:GitPosition) => sameReference(current) && current.head===after.head;
    const headMoved = after.head!==before.head;
    if (headMoved && !includeCommits) return [];
    const ranges = headMoved ? await providerCommitRanges(read,target,before,after,anchor).catch(()=>[]) : [];
    const changes: ToolFileChange[] = await reviewedCommitFiles(target,scope,scope.signal,read,ranges).catch(()=>[]);
    const finish = async () => changes.length && same(await position(target)) ? changes : [];
    const committed = new Set(changes.map(change=>change.path));
    const current = await paths(target).catch(()=>undefined);
    if (!current) return finish();
    const signal = AbortSignal.any([scope.signal,AbortSignal.timeout(2500)]);
    const discovered = [...current].filter(path=>!dirty.has(path)).slice(0,8);
    const modified = [...previous.keys()].filter(path=>previous.get(path)!==undefined && (!headMoved || current.has(path)));
    const entries = await Promise.all([
      blobs(target,after.head,headMoved ? [...discovered,...modified] : discovered),
      headMoved ? blobs(target,before.head,modified) : new Map<string,string>(),
    ]).catch(()=>undefined);
    if (!entries) return finish();
    const [objects,oldObjects] = entries;
    const working = await Promise.all([...modified,...discovered].map(async path=>{
      const now = await acquire(path,signal);
      if (now===undefined) return;
      const object = objects.get(path);
      if (previous.has(path)) {
        if (!headMoved || oldObjects.get(path)===object) return {path,text:previous.get(path),now};
        // A changed Git baseline can conceal old dirty content. Use it only for a reviewed commit path.
        if (!committed.has(path)) return;
      }
      if (!object) {
        // An ignore rule can reveal an existing file without a write to that file.
        const info = await lstat(join(scope.cwd,path)).catch(()=>undefined);
        return now!==null && info && info.birthtimeMs>=started ? {path,text:null,now} : undefined;
      }
      const match=/^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})$/.exec(object);
      if (!match || signal.aborted) return;
      const bytes = await read(target,['cat-file','blob',match[1]]).catch(()=>undefined);
      if (!bytes || bytes.length>32768 || bytes.includes(0)) return;
      try { return {path,text:utf8.decode(bytes).replace(/^\ufeff/,''),now}; } catch { /* Skip non-text blobs. */ }
    }));
    let remaining = 64*1024-changes.reduce((bytes,change)=>bytes+Buffer.byteLength(change.diff ?? ''),0);
    for (const file of working) {
      if (!file || file.text===undefined || file.now===undefined || changes.length>=8) continue;
      const diff = shellPatch(file.path,file.text,file.now);
      if (!diff) continue;
      const size = Buffer.byteLength(diff);
      if (size>remaining) continue;
      remaining-=size;
      const status = file.text===null ? 'A' : file.now===null ? 'D' : undefined;
      changes.push({path:file.path,diff,...(status ? {status} : {}),observed:headMoved ? 'provider-worktree' : true});
    }
    return finish();
  };
}

// Direct commits use their parent as the baseline. Amends compare to the replaced commit.
export async function captureShellCommit(scope: ScopeContext, signal: AbortSignal, operation: 'commit'|'amend') {
  const initial = await openCheckout(scope);
  if (!initial || signal.aborted) return;
  const marker = await lstat(join(initial.gitDir,'MERGE_HEAD')).catch(error=>{
    if (error.code!=='ENOENT') throw error;
  });
  const merging = operation==='commit' && !!marker?.isFile();
  if (marker && !merging || await gitOperationInProgress(initial.gitDir,merging)) return;
  const {read,position} = shellGitReaders(signal);
  const before = await position(initial);
  if (before.head ? !commitId.test(before.head) : operation==='amend' || !before.ref.startsWith('refs/heads/')) return;
  let merge: {parent:string;automaticTree:string} | undefined;
  if (merging) {
    // Git's recorded automatic merge tree already contains the clean incoming changes.
    const [parent,automaticTree] = (await Promise.all([
      read(initial,['rev-parse','--verify','--quiet','MERGE_HEAD^{commit}'],true),
      read(initial,['rev-parse','--verify','--quiet','AUTO_MERGE^{tree}'],true),
    ])).map(bytes=>bytes.toString().trim());
    if (!before.head || !commitId.test(parent) || !commitId.test(automaticTree)) return;
    merge = {parent,automaticTree};
  }
  return async (): Promise<ToolFileChange[]> => {
    const target = await openCheckout(scope);
    if (!target || target.common!==initial.common || target.gitDir!==initial.gitDir || await gitOperationInProgress(target.gitDir)) return [];
    const {head,ref,repository,gitDirectory} = await position(target);
    if (!commitId.test(head) || head===before.head || ref!==before.ref || repository!==before.repository || gitDirectory!==before.gitDirectory) return [];
    const [ancestry,reflog] = await Promise.all([
      read(target,['rev-list','--parents','-n','1',head,'--']),
      read(target,['log','-g','-1','--format=%H%x00%gs','HEAD','--']),
    ]);
    const [logged,action] = reflog.toString().split('\0');
    const expected = merge ? /^commit \(merge\): / : operation==='amend' ? /^commit \(amend\): / : before.head ? /^commit: / : /^commit \(initial\): /;
    if (logged!==head || !expected.test(action ?? '')) return [];
    if (operation==='amend') {
      const oldAncestry = await read(target,['rev-list','--parents','-n','1',before.head,'--']);
      if (ancestry.toString().trim().slice(head.length)!==oldAncestry.toString().trim().slice(before.head.length)) return [];
    } else if (ancestry.toString().trim()!==[head,before.head,merge?.parent].filter(Boolean).join(' ')) return [];

    const base = merge?.automaticTree ?? (operation==='amend' ? before.head : undefined);
    const changes = await reviewedCommitFiles(target,scope,signal,read,[{base,head}]);
    const after = await position(target);
    return after.head===head && after.ref===ref && after.repository===repository && after.gitDirectory===gitDirectory ? changes : [];
  };
}

export async function captureGitCheckpoint(scope: ScopeContext, linkedOnly = false): Promise<GitCheckpoint> {
  const checkout = await openCheckout(scope, linkedOnly);
  if (!checkout) throw Error('Open a Git checkout to save a checkpoint');
  const { common, run } = checkout;
  const repository = await repositoryIdentity(common);
  const commit = (await run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], true)).trim();
  if (!commitId.test(commit)) throw Error('Save a Git commit before taking a checkpoint');
  const { staged, working, newFiles } = await checkoutEdits(checkout, scope, commit);
  if (await repositoryIdentity(common) !== repository) throw Error('The repository changed while saving the checkpoint');
  return { common, repository, commit, staged: staged.toString('base64'), working: working.toString('base64'),
    ...(newFiles.length ? { newFiles:newFiles.toString('base64') } : {}) };
}

export async function comparisonCheckpoint(scope: ScopeContext, start: string, carryEdits: boolean): Promise<GitCheckpoint> {
  if (carryEdits) return captureGitCheckpoint(scope);
  const checkout = await openCheckout(scope);
  if (!checkout) throw Error('Open a Git checkout to create worktrees');
  const { common, run } = checkout;
  const repository = await repositoryIdentity(common);
  const ref = start === 'HEAD' ? start : await branchId(run, start);
  const commit = (await run(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'])).trim();
  if (!commitId.test(commit) || await repositoryIdentity(common) !== repository) throw Error('Unable to verify the starting commit');
  return { common, repository, commit, staged: '', working: '' };
}

type RestoreStep = {patch:Buffer;reverse?:true;staged?:true};
async function checkpointRestorePlan(scope:ScopeContext, saved:GitCheckpoint, linkedOnly = false) {
  const checkout=await openCheckout(scope,linkedOnly);
  if(!checkout||checkout.common!==saved.common||await repositoryIdentity(checkout.common)!==saved.repository){
    throw Error('This checkpoint belongs to a different repository');
  }
  if(!commitId.test(saved.commit)||(await checkout.run(['rev-parse','--verify','--quiet',saved.commit+'^{commit}'],true)).trim()!==saved.commit){
    throw Error('The checkpoint’s starting commit is unavailable in this repository');
  }
  const steps=(snapshot:GitCheckpoint,reverse?:true):RestoreStep[]=>{
    const result:RestoreStep[]=[
      {patch:Buffer.from(snapshot.staged,'base64'),reverse,staged:true},
      {patch:Buffer.from(snapshot.working,'base64'),reverse},
      {patch:Buffer.from(snapshot.newFiles??'','base64'),reverse}
    ];
    return (reverse?result.reverse():result).filter(step=>step.patch.length);
  };
  const pathsIn=async(patch:Buffer)=>{
    if(!patch.length)return [];
    const output=utf8.decode(await checkout.read(['apply','--numstat','-z','-'],{input:patch}));
    return output.split('\0').filter(Boolean).map(row=>{
      const match=/^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
      if(!match||!validPath(match[3]))throw Error('This checkpoint has an unsupported project path');
      const absolute=join(checkout.cwd,match[3]);
      if(deniedByPolicy(absolute,checkout.policy,true)||
        checkout.protectedPaths.some(root=>inside(root,absolute)||inside(absolute,root)))throw Error('This checkpoint contains a protected path');
      return match[3];
    });
  };
  async function patchBetweenCommits(from:string) {
    if(from===saved.commit)return Buffer.alloc(0);
    const patch=await checkout!.read([...diffArgs.slice(0,-1),'--ignore-submodules=none','--raw','-z',
      '--no-abbrev','--full-index',...binaryPatchArgs,from,saved.commit,'--']);
    if(!patch.length)return patch;
    const end=patch.indexOf('\0\0');
    if(end<0)throw Error('Unable to identify the checkpoint’s committed changes');
    const entries=utf8.decode(patch.subarray(0,end)).split('\0');
    for(let i=0;i<entries.length;i+=2){
      if(!/^:(000000|100644|100755|120000) (000000|100644|100755|120000) [a-f0-9]+ [a-f0-9]+ [AMDT]$/.test(entries[i])){
        throw Error('Committed changes include unsupported Git entries. Continue in a new worktree to restore this checkpoint.');
      }
    }
    return patch.subarray(end+2);
  }
  async function inspect() {
    if(await gitOperationInProgress(checkout!.gitDir))throw Error('Finish the current Git operation before restoring a checkpoint');
    const current=await captureGitCheckpoint(scope);
    if(current.common!==saved.common||current.repository!==saved.repository)throw Error('The checkout changed. Review the restore again.');
    const base=await patchBetweenCommits(current.commit);
    const unchanged=!base.length&&current.staged===saved.staged&&current.working===saved.working&&(current.newFiles??'')===(saved.newFiles??'');
    const transition:RestoreStep[]=unchanged?[]:[
      ...steps(current,true),...(base.length?[{patch:base,staged:true as const}]:[]),...steps(saved)
    ];
    const paths=[...new Set((await Promise.all(transition.map(step=>pathsIn(step.patch)))).flat())].sort();
    if(paths.length){
      const captured=new Set(await pathsIn(Buffer.from(current.newFiles??'','base64')));
      const [others,ignored,hidden]=await Promise.all([
        checkout!.run(['ls-files','--others','--exclude-standard','-z','--']),
        checkout!.run(['ls-files','--others','--ignored','--exclude-standard','-z','--']),
        checkout!.run(['ls-files','-v','-z','--'])
      ]);
      const blocked=[...others.split('\0').filter(path=>!captured.has(path)),...ignored.split('\0'),
        ...hidden.split('\0').filter(row=>/^[a-zS] /.test(row)).map(row=>row.slice(2))].filter(Boolean);
      if(blocked.some(path=>paths.some(changed=>changed===path||changed.startsWith(path+'/')||path.startsWith(changed+'/')))){
        throw Error('Ignored or uncaptured files overlap this restore. Move them aside before restoring.');
      }
      for(const path of paths){
        const absolute=join(checkout!.cwd,path);
        let parent=dirname(absolute);
        while(parent!==checkout!.cwd){
          const entry=await lstat(parent).catch(error=>{
            if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')throw error;
          });
          if(entry?.isSymbolicLink())throw Error('This restore would cross a symbolic link');
          parent=dirname(parent);
        }
      }
    }
    const revision=createHash('sha256').update(JSON.stringify([current,saved,paths])).update(base).digest('hex');
    return {current,transition,paths,revision};
  }
  const prepared=await inspect();
  const stagedPaths=prepared.paths.length ? await checkout.restoreSeries(
    prepared.current.commit,prepared.paths,[...steps(prepared.current),...prepared.transition],true).catch(()=>{
      throw Error('This checkpoint cannot be applied safely to this checkout. Continue in a new worktree instead.');
    }) : [];
  return {path:checkout.cwd,commit:saved.commit,currentCommit:prepared.current.commit,
    paths:prepared.paths,stagedPaths,revision:prepared.revision,
    inspect,
    async apply(current:Awaited<ReturnType<typeof inspect>>) {
      await checkout.restoreSeries(current.current.commit,current.paths,current.transition,false);
    },
    async restore(confirmed:string, recover:(snapshot:GitCheckpoint)=>Promise<void>){
      const current=await inspect();
      if(current.revision!==confirmed||confirmed!==prepared.revision)throw Error('The checkout changed. Review the restore again.');
      if(!current.paths.length)throw Error('The checkout already matches this checkpoint');
      await recover(current.current);
      const latest=await inspect();
      if(latest.revision!==confirmed)throw Error('The checkout changed. Review the restore again.');
      await checkout.restoreSeries(latest.current.commit,latest.paths,latest.transition,false);
    }};
}

export async function prepareCheckpointRestore(scope:ScopeContext, saved:GitCheckpoint, linkedOnly = false) {
  const {inspect: _inspect, apply: _apply, ...plan} = await checkpointRestorePlan(scope,saved,linkedOnly);
  return plan;
}

export type GroupedCheckpoint = GitCheckpoint & {companions?: {path:string;snapshot:GitCheckpoint}[]};
export async function prepareGroupedCheckpointRestore(scope:ScopeContext, saved:GroupedCheckpoint, linkedOnly = false) {
  if (!saved.companions?.length) return {...await prepareCheckpointRestore({...scope,dirs:[]},saved,linkedOnly),repositories:undefined};
  const protectedPaths = await protectedRoots(scope), policy = await protection(scope);
  const seen = new Set<string>();
  async function checkedScope(path:string, main = false): Promise<ScopeContext> {
    if ((!main && !scope.dirs.includes(path)) || !isAbsolute(path) || await realpath(path).catch(() => '') !== path ||
        deniedByPolicy(path,policy,true) || protectedPaths.some(root => inside(root,path) || inside(path,root))) {
      throw Error('A checkpoint repository is outside the writable project scope');
    }
    const target = {...scope,cwd:path,dirs:[]};
    if (await resolve('.',target) !== path) throw Error('A checkpoint repository changed. Review the restore again.');
    return target;
  }
  const members = [{path:scope.cwd,snapshot:saved},...saved.companions];
  for (const [index,member] of members.entries()) {
    await checkedScope(member.path,index === 0);
    if ([...seen].some(path=>inside(path,member.path) || inside(member.path,path))) throw Error('Overlapping checkpoint repositories');
    seen.add(member.path);
  }
  async function prepareAll() {
    const plans:Awaited<ReturnType<typeof checkpointRestorePlan>>[] = [];
    for (const [index,member] of members.entries()) {
      const target = await checkedScope(member.path,index === 0);
      plans.push(await checkpointRestorePlan(target,member.snapshot,linkedOnly));
    }
    return plans;
  }
  const plans = await prepareAll();
  const revision = (items:typeof plans) => createHash('sha256').update(JSON.stringify(
    items.map((plan,index)=>[members[index].path,members[index].snapshot,plan.revision])
  )).digest('hex');
  const preparedRevision = revision(plans);
  const repositories = plans.map(plan=>({path:plan.path,commit:plan.commit,currentCommit:plan.currentCommit,
    paths:plan.paths,stagedPaths:plan.stagedPaths}));
  const paths = [...new Set(repositories.flatMap(repo=>repo.paths.map(path=>join(repo.path,path))))].sort();
  const stagedPaths = [...new Set(repositories.flatMap(repo=>repo.stagedPaths.map(path=>join(repo.path,path))))].sort();
  async function checkCurrent() {
    const states=[];
    for(const [index,plan] of plans.entries()){
      await checkedScope(plan.path,index===0);
      const state=await plan.inspect();
      if(state.revision!==plan.revision)throw Error('The checkout changed. Review the restore again.');
      states.push(state);
    }
    return states;
  }
  return {...repositories[0],paths,stagedPaths,revision:preparedRevision,repositories,
    async restore(confirmed:string,recover:(snapshot:GroupedCheckpoint)=>Promise<void>) {
      if (confirmed !== preparedRevision) throw Error('The checkout changed. Review the restore again.');
      if (!paths.length) throw Error('The checkout already matches this checkpoint');
      const states=await checkCurrent();
      await recover({...states[0].current,companions:states.slice(1).map((state,index)=>({path:members[index+1].path,snapshot:state.current}))});
      await checkCurrent();
      const started:string[] = [], applied:string[] = [];
      try {
        for (const [index,plan] of plans.entries()) {
          if (!plan.paths.length) continue;
          await checkedScope(plan.path,index===0);
          const state=await plan.inspect();
          if(state.revision!==plan.revision)throw Error('The checkout changed. Review the restore again.');
          started.push(plan.path);
          await plan.apply(state);
          applied.push(plan.path);
        }
      } catch (error) {
        throw Error(`Checkpoint restore failed. Started: ${started.join(', ') || 'none'}. Applied: ${applied.join(', ') || 'none'}. ${(error as Error).message}`,{cause:error});
      }
    }};
}

export async function updateGitCheckpointRef(scope: ScopeContext, checkpoint: GitCheckpoint, id: string, remove = false) {
  const checkout = await openCheckout(scope).catch(error => {
    if (remove && (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  });
  if (!checkout || checkout.common !== checkpoint.common || await repositoryIdentity(checkout.common) !== checkpoint.repository) {
    if (remove) return;
    throw Error('This checkpoint belongs to a different repository');
  }
  await checkout.checkpointRef(id, checkpoint.commit, remove);
}

export async function linkedProjectRoot(scope: ScopeContext): Promise<string | undefined> {
  try {
    const checkout = await openCheckout(scope, true);
    if (!checkout) return;
    const { cwd, common, protectedPaths, policy, run } = checkout;
    const [primary] = (await run(['worktree', 'list', '--porcelain', '-z'])).split('\0\0', 1);
    const { worktrees } = await worktreeChoices(primary, cwd, common, protectedPaths, policy);
    const root = dirname(common);
    if (worktrees[0]?.path === root) return root;
  } catch { /* Grouping is optional when a checkout or its metadata is unavailable. */ }
}

type GitRead = (args: string[], difference?: boolean) => Promise<string>;
async function hostedRemotes(run: GitRead) {
  const remotes = await run(['config', '--local', '--null', '--get-regexp', '^remote\\..*\\.url$'], true);
  return remotes.split('\0').flatMap(row => {
    const newline = row.indexOf('\n');
    const remote = newline < 0 ? undefined : remoteRepository(row.slice(newline + 1));
    return remote ? [remote] : [];
  });
}
async function matchesRemote(run: GitRead, repository: string) {
  return (await hostedRemotes(run)).includes(repository);
}

export async function hostedReviewRepositories(scope:ScopeContext,host:string) {
  const checkout=await openCheckout(scope);
  if(!checkout)return [];
  const prefix=host+'/';
  return [...new Set((await hostedRemotes(checkout.run)).filter(remote=>remote.startsWith(prefix)).map(remote=>remote.slice(prefix.length)))];
}

export async function githubRepositories(scope: ScopeContext) {
  const checkout = await openCheckout(scope);
  if (!checkout) return [];
  return githubRemoteRepositories(checkout.run);
}

async function githubRemoteRepositories(run: GitRead) {
  return [...new Set((await hostedRemotes(run)).flatMap(remote => {
    const match = /^github\.com\/([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100})$/.exec(remote);
    return match && !match[1].endsWith('/.') && !match[1].endsWith('/..') ? [match[1]] : [];
  }))];
}

export async function githubPullSource(scope: ScopeContext) {
  const checkout = await openCheckout(scope);
  if (!checkout) throw Error('Open a Git checkout with a local branch');
  const [ref,head,repositories] = await Promise.all([
    checkout.run(['symbolic-ref','--quiet','HEAD'],true),
    checkout.run(['rev-parse','--verify','--quiet','HEAD^{commit}'],true),
    githubRemoteRepositories(checkout.run)
  ]);
  const branch = /^refs\/heads\/(.+)$/.exec(ref.trim())?.[1];
  if (!branch || !/^[a-f0-9]{40}$/.test(head.trim())) throw Error('Check out a local branch with a commit first');
  if (!repositories.length) throw Error('Add a GitHub remote to this checkout first');
  return {branch,head:head.trim(),repositories};
}

export async function githubPullDraftPatch(scope:ScopeContext,base:string,head:string) {
  if(!commitId.test(base)||!commitId.test(head))throw Error('Invalid pull request commits');
  const checkout=await openCheckout(scope);
  if(!checkout)throw Error('Open a Git checkout to draft a pull request');
  const {run,cwd,policy,protectedPaths}=checkout;
  const ancestor=(await run(['merge-base',base,head],true).catch(()=>'')).trim();
  if(!commitId.test(ancestor))throw Error('The GitHub base commit or its history is unavailable locally. Fetch the base branch before drafting.');
  const args=[...diffArgs,'--ignore-submodules=none','--submodule=short'];
  const paths=(await run([...args,'--name-only','-z',ancestor,head,'--'],false,undefined,true)).split('\0').filter(Boolean);
  for(const path of paths){
    const absolute=join(cwd,path);
    if(!validPath(path)||deniedByPolicy(absolute,policy)||protectedPaths.some(root=>inside(root,absolute))
      ||!await resolve(path,scope).then(()=>true,()=>false))throw Error('The pull request diff includes a protected path');
  }
  const patch=await run([...args,'--patch',ancestor,head,'--'],false,undefined,true)
    .catch(()=>{throw Error('Unable to read the pull request diff for drafting');});
  if(!patch)throw Error('There are no branch changes to describe');
  if(Buffer.byteLength(patch)>32_000)throw Error('The pull request diff is too large to draft a description');
  return patch;
}

const publishConfigKeys = '^([Rr][Ee][Mm][Oo][Tt][Ee]\\.|include\\.|includeif\\.|extensions\\.worktreeconfig$)';
const publishConfig = ['config','--local','--no-includes','--name-only','--get-regexp',publishConfigKeys];
// Hold Git's own config lock while checking the reviewed snapshot and attaching origin.
const addOriginTransaction = String.raw`
import hashlib, os, stat, sys
common, identity, expected, repository = sys.argv[1:]
root = os.open(common, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
try:
    folder = os.fstat(root)
    if f'{folder.st_dev}:{folder.st_ino}' != identity:
        raise ValueError('Repository changed')
    lock = os.open('config.lock', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=root)
    try:
        with os.fdopen(lock, 'wb') as output:
            config = os.open('config', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=root)
            with os.fdopen(config, 'rb') as source:
                info = os.fstat(config)
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                    raise ValueError('Unsafe config')
                data = source.read(1048577)
            if len(data) > 1048576 or hashlib.sha256(data).hexdigest() != expected:
                raise ValueError('Config changed')
            origin = '\n\n[remote "origin"]\n\turl = https://github.com/' + repository + '.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n'
            os.fchmod(lock, stat.S_IMODE(info.st_mode) & 0o777)
            output.write(data + origin.encode('ascii'))
            output.flush()
            os.fsync(lock)
        os.rename('config.lock', 'config', src_dir_fd=root, dst_dir_fd=root)
    except BaseException:
        os.unlink('config.lock', dir_fd=root)
        raise
finally:
    os.close(root)
`;

export async function prepareGithubPublishSource(scope:ScopeContext) {
  const checkout=await openCheckout(scope);
  if(!checkout)throw Error('Open a Git checkout with a local branch');
  const {cwd,common,protectedPaths,policy,run}=checkout;
  const config=join(common,'config'), lock=config+'.lock';
  const info=await lstat(config);
  if(!info.isFile()||info.nlink!==1||info.size>1048576||await canonical(config)!==config||
    deniedByPolicy(config,policy,true)||protectedPaths.some(root=>inside(root,config)))throw Error('Unable to verify this Git config');
  const readConfig=(await profile([config],null,protectedPaths,undefined,policy,'/bin/cat')).source;
  const fingerprint=async()=>{
    const {stdout}=await exec('/usr/bin/sandbox-exec',['-p',readConfig,'/bin/cat',config],{
      encoding:'buffer',timeout:5000,maxBuffer:1048576,env:{PATH:'/usr/bin:/bin',LC_ALL:'C'}
    });
    return createHash('sha256').update(stdout).digest('hex');
  };
  const identity=await repositoryIdentity(common), configHash=await fingerprint();
  const [ref,commit,keys]=await Promise.all([
    run(['symbolic-ref','--quiet','--no-recurse','HEAD'],true),
    run(['rev-parse','--verify','--quiet','HEAD^{commit}'],true),
    run(publishConfig,true)
  ]);
  const branch=/^refs\/heads\/(.+)$/.exec(ref.trim())?.[1], head=commit.trim();
  if(!branch||!branchRef.test('refs/heads/'+branch)||!/^[a-f0-9]{40}$/.test(head))throw Error('Check out a local branch with a commit first');
  if(keys.trim())throw Error('Publishing requires a repository without existing remotes or included Git config.');
  if(configHash!==await fingerprint()||identity!==await repositoryIdentity(common))throw Error('The Git config changed. Review it again.');
  const developer=await developerDir();
  if(!developer)throw Error('Publishing requires Apple developer tools');
  const python=await realpath(join(developer,'Library/Frameworks/Python3.framework/Versions/Current/Resources/Python.app/Contents/MacOS/Python'))
    .catch(()=>realpath(join(developer,'usr/bin/python3')));
  return {cwd,common,identity,configHash,branch,head,async addOrigin(repository:string) {
    if(!pushRepository(repository))throw Error('Invalid GitHub repository');
    const {source}=await profile([common],null,protectedPaths,undefined,policy,python,{roots:[],paths:[config,lock]});
    await exec('/usr/bin/sandbox-exec',['-p',source,python,'-I','-B','-c',addOriginTransaction,common,identity,configHash,repository],
      {timeout:8000,maxBuffer:8192,env:{PATH:'/usr/bin:/bin',HOME:'/dev/null',LC_ALL:'C'}}).catch(()=>{
        throw Error('Git could not add origin. Check whether the local config changed or is locked.');
      });
  }};
}

export async function prepareGithubBranchPush(scope:ScopeContext,branch:string,head:string,previous:string|null,tips:Iterable<string>) {
  const checkout=await openCheckout(scope);
  const valid=(value:string)=>/^[a-f0-9]{40}$/.test(value);
  if(!checkout||!valid(head)||previous!==null&&!valid(previous)||!branchRef.test('refs/heads/'+branch))throw Error('Invalid Git branch');
  await checkout.checkPushConfig();
  const [at,shallow,grafts]=await Promise.all([
    checkout.run(['rev-parse','--verify','refs/heads/'+branch+'^{commit}']),
    checkout.run(['rev-parse','--is-shallow-repository']),
    lstat(join(checkout.common,'info/grafts')).then(()=>true,error=>{
      if(error.code!=='ENOENT')throw error;
      return false;
    })
  ]);
  if(at.trim()!==head)throw Error('The local branch changed. Review the push again.');
  if(shallow.trim()!=='false'||grafts)throw Error('Use a full checkout without grafts to publish this branch');
  if(previous!==null&&previous!==head){
    const mergeBase=await checkout.run(['merge-base',previous,head],true).catch(()=>'');
    if(mergeBase.trim()!==previous)throw Error('The GitHub branch has changes outside this local history. Fetch and integrate them before pushing.');
  }
  if(previous===head)return null;
  const candidates=[...new Set([...(previous?[previous]:[]),...tips])].filter(valid).slice(0,512);
  const known=candidates.length ? utf8.decode(await checkout.read(['cat-file','--batch-check=%(objectname) %(objecttype)'],{
    input:Buffer.from(candidates.join('\n')+'\n')
  })).split('\n').flatMap(row=>{
    const match=/^([a-f0-9]{40}) commit$/.exec(row);
    return match&&candidates.includes(match[1])?[match[1]]:[];
  }):[];
  const revisions=[head,...known.map(hash=>'^'+hash)];
  const commits=await checkout.run(['rev-list',...revisions,'--']);
  if(commits){
    const changes=utf8.decode(await checkout.read(['diff-tree','--stdin','--no-commit-id','--name-only','-r','-m','--root',
      '-z','--no-renames','--no-ext-diff','--no-textconv','--ignore-submodules=none','--no-relative'],{input:Buffer.from(commits)}));
    for(const path of changes.split('\0').filter(Boolean)){
      const location=join(checkout.cwd,path);
      if(!validPath(path)||deniedByPolicy(location,checkout.policy,true)||checkout.protectedPaths.some(root=>inside(root,location))){
        throw Error('Commits to publish contain a protected path. Remove it from the outgoing history before pushing.');
      }
    }
  }
  return async (send:(pack:string)=>Promise<void>)=>{
    const temp=await mkdtemp(join(await realpath(tmpdir()),'helios-push-'));
    try{
      const path=join(temp,'objects.pack');
      await checkout.makePushPack(revisions,path);
      await send(path);
    }finally{await rm(temp,{recursive:true,force:true}).catch(()=>{});}
  };
}

export function githubPullCheckout(scope: ScopeContext, repository: string) {
  return hostedReviewCheckout(scope,'github.com/'+repository);
}

export async function hostedReviewCheckout(scope: ScopeContext, remote: string) {
  const checkout = await openCheckout(scope);
  if (!checkout || !await matchesRemote(checkout.run, remote)) throw Error('This review belongs to a different repository');
  const { cwd, policy, protectedPaths } = checkout;
  return async (path: string) => {
    const absolute = join(cwd, path);
    return validPath(path) && !deniedByPolicy(absolute, policy) && !protectedPaths.some(root => inside(root, absolute))
      && await resolve(path, scope).then(() => true, () => false);
  };
}
async function branchId(run: GitRead, ref: string) {
  if (!branchRef.test(ref)) throw Error('Invalid Git base branch');
  return (await run(['show-ref', '--verify', '--hash', '--', ref])).trim();
}
async function commitRange(run: GitRead, base?: string) {
  const head = (await run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], true)).trim();
  const exclude = base === undefined ? null : await branchId(run, base);
  return head ? ['-100', head, ...(exclude ? ['^' + exclude] : []), '--'] : null;
}
async function requireRecentCommit(run: GitRead, range: string[] | null, id: string) {
  const ids = range ? (await run(['rev-list', ...range])).split('\n') : [];
  if (!ids.includes(id)) throw Error('This commit is outside the recent commits. Refresh the list.');
}

export async function createGitWorktree(scope: ScopeContext, request: WorktreeRequest, origin?: WorktreeOrigin) {
  return createWorktree(scope, request, origin);
}

async function createWorktree(scope: ScopeContext, { name, start, base, branch, attach, carryEdits }: WorktreeRequest, origin?: WorktreeOrigin, destination?: string) {
  const checkpoint = origin && 'checkpoint' in origin ? origin.checkpoint : undefined;
  const pullRepository = origin && 'pullRepository' in origin ? origin.pullRepository : undefined;
  if (typeof name !== 'string' || !name || name.length > 100 || name.trim() !== name || basename(name) !== name
    || name === '.' || name === '..' || name.toLowerCase() === '.git' || /[\\\r\n\0]/.test(name)) throw Error('Invalid worktree folder name');
  const fromCommit = typeof start === 'string' && commitId.test(start);
  if (typeof start !== 'string' || start !== 'HEAD' && !branchRef.test(start) && !fromCommit) throw Error('Choose a commit or branch to start the worktree');
  if (base !== undefined && (!fromCommit || typeof base !== 'string' || !branchRef.test(base))) throw Error('Invalid worktree commit range');
  if (carryEdits !== undefined && (carryEdits !== true || start !== 'HEAD')) throw Error('Copying edits requires the current commit');
  if (checkpoint && (carryEdits || start !== 'HEAD' || !commitId.test(checkpoint.commit))) throw Error('Invalid worktree checkpoint');
  if (pullRepository && (!fromCommit || base !== undefined)) throw Error('Invalid pull request revision');
  if (attach !== undefined && (attach !== true || branch !== undefined || !start.startsWith('refs/heads/'))) {
    throw Error('Choose an existing local branch to attach');
  }
  const branchName = branch ?? (attach ? start.slice('refs/heads/'.length) : undefined);
  if (branchName !== undefined && (typeof branchName !== 'string' || !branchName || branchName.length > 120 || branchName.startsWith('-')
    || branchName === 'HEAD' || !validPath(branchName) || /[\x00-\x20\x7f\\]/.test(branchName))) throw Error('Invalid branch name');
  const checkout = await openCheckout(scope);
  if (!checkout) throw Error('Open a Git checkout to create a worktree');
  const { cwd, common, protectedPaths, policy, run } = checkout;
  const path = destination ?? join(dirname(cwd), name), registry = join(common, 'worktrees');
  const protectedLocation = (p: string) => deniedByPolicy(p, policy, true) || protectedPaths.some(root => inside(root, p) || inside(p, root));
  if ([path, registry].some(protectedLocation)) {
    throw Error('Worktree destination or registry is protected');
  }
  const key = path.normalize('NFC').toLowerCase();
  const branchKey = branchName && join(common, 'refs/heads', branchName).normalize('NFC').toLowerCase();
  if (creating.has(key)) throw Error('A worktree is already being created there');
  if (branchKey && creating.has(branchKey)) throw Error('A worktree is already being created for that branch');
  creating.add(key);
  if (branchKey) creating.add(branchKey);
  try {
    const kind = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (kind) throw Error('That folder already exists');
    const metadata = await lstat(registry).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (metadata && (!metadata.isDirectory() || await realpath(registry) !== registry)) throw invalidWorktree();
    const branchPaths: string[] = [];
    const ref = branch === undefined ? undefined : 'refs/heads/' + branch;
    const branchExists = async (name: string) => (await run(['for-each-ref', '--format=%(refname)', name])).split('\n').includes(name);
    if (ref) {
      await run(['check-ref-format', ref]).catch(() => { throw Error('Invalid branch name'); });
      if (await branchExists(ref)) throw Error('That branch already exists');
    }
    if (branchName) {
      if (!ref) await run(['check-ref-format', start]).catch(() => { throw Error('Invalid branch name'); });
      // Git initializes the selected branch's ref and reflog while linking HEAD.
      for (const parent of ['refs/heads', 'logs/refs/heads']) {
        const location = join(common, parent, branchName);
        if (await canonical(location) !== location) throw invalidWorktree();
        branchPaths.push(location, location + '.lock');
        for (let dir = dirname(location); dir !== common; dir = dirname(dir)) branchPaths.push(dir);
      }
      if (branchPaths.some(protectedLocation)) throw Error('The branch location is protected');
    }
    if (attach) {
      if ((await run(['worktree', 'list', '--porcelain', '-z'])).split('\0').includes('branch ' + start)) {
        throw Error('That branch is already checked out');
      }
      const refs = await run(['for-each-ref', '--format=%(refname)%09%(symref)', start]);
      if (!refs.split('\n').includes(start + '\t')) throw Error('Choose an existing local branch to attach');
    }
    if (pullRepository) {
      if (!await matchesRemote(run, 'github.com/' + pullRepository)) throw Error('This pull request belongs to a different repository');
      const hasHead = async () => (await run(['rev-parse','--verify','--quiet',start+'^{commit}'],true)).trim() === start;
      if (!await hasHead()) {
        const withPack = origin && 'pullRepository' in origin && origin.withPack;
        if (!withPack) throw Error('The pull request’s head commit is not available in this checkout');
        await withPack(checkout.importPack);
        if (!await hasHead()) throw Error('The downloaded pack does not contain the reviewed pull request head');
      }
    } else if (fromCommit) await requireRecentCommit(run, await commitRange(run, base), start);
    const startId = start === 'HEAD' || fromCommit ? start : await branchId(run, start);
    if (checkpoint) {
      if (checkpoint.common !== common || checkpoint.repository !== await repositoryIdentity(common)) throw Error('This checkpoint belongs to a different repository');
      const baseCommit = (await run(['rev-parse', '--verify', '--quiet', checkpoint.commit + '^{commit}'], true)).trim();
      if (baseCommit !== checkpoint.commit) throw Error('The checkpoint’s starting commit is unavailable in this repository');
    }
    const commit = checkpoint?.commit ?? (fromCommit ? start : (await run(['rev-parse', '--verify', '--end-of-options', startId + '^{commit}'])).trim());
    if (!commitId.test(commit)) throw Error('Invalid starting commit');
    const edits = checkpoint ? { staged: Buffer.from(checkpoint.staged, 'base64'), working: Buffer.from(checkpoint.working, 'base64'),
      newFiles: Buffer.from(checkpoint.newFiles ?? '', 'base64') }
      : carryEdits ? await checkoutEdits(checkout, scope, commit) : undefined;
    try {
      const mode = branch ? ['-b', branch, '--no-track'] : attach ? ['--no-guess-remote'] : ['--detach'];
      await run(['worktree', 'add', ...mode, '--', path, attach ? branchName! : commit], false, { destination: path, paths: branchPaths });
    } catch (error) {
      const remains = [];
      if (await lstat(path).then(() => true, () => false)) remains.push('A folder was left at the destination.');
      if (ref && await branchExists(ref).catch(() => false)) remains.push('The branch now exists. You can attach it when retrying.');
      if (remains.length) throw Error(`${(error as Error).message} ${remains.join(' ')}`);
      throw error;
    }
    if (edits && (edits.staged.length || edits.working.length || edits.newFiles.length)) {
      try {
        const target = await openCheckout({ ...scope, cwd: path, dirs: [] }, true);
        if (!target || target.common !== common || (await target.run(['rev-parse', '--verify', 'HEAD^{commit}'])).trim() !== commit) {
          throw Error('Unable to verify the new checkout');
        }
        await target.restoreEdits(edits);
      } catch (error) {
        throw Error(`Worktree created at ${path}. Edits could not all be copied. ${(error as Error).message}`);
      }
    }
    return { path, ...(branchName ? { branch: branchName } : {}) };
  } finally {
    creating.delete(key);
    if (branchKey) creating.delete(branchKey);
  }
}


export async function createGitWorktreeGroup(scope: ScopeContext, request: WorktreeRequest, repositories: readonly string[], options?: {checkpoint?: GroupedCheckpoint; siblingOfGroup?: true}) {
  // Resolve each selection against the original scope before granting it a checkout scope.
  const main = await openCheckout(scope);
  if (!main) throw Error('Open a Git checkout to create a worktree');
  if (!Array.isArray(repositories) || repositories.length > 32) throw Error('Invalid companion repositories');
  const checkouts = [main];
  for (const repository of repositories) {
    if (typeof repository !== 'string') throw Error('Invalid companion repository');
    const path = await resolve(repository, scope);
    const checkout = await openCheckout({ ...scope, cwd: path, dirs: [], protectedPaths: main.protectedPaths });
    if (!checkout || checkout.cwd !== path) throw Error('Choose a Git checkout for each companion repository');
    if (checkouts.some(existing => existing.common === checkout.common)) throw Error('Choose distinct Git repositories');
    checkouts.push(checkout);
  }
  for (const checkout of checkouts) {
    if (deniedByPolicy(checkout.cwd, checkout.policy, true) || checkout.protectedPaths.some(root => inside(root, checkout.cwd) || inside(checkout.cwd, root))) {
      throw Error('Choose repositories outside protected Helios data');
    }
  }
  const name = request.name;
  if (typeof name !== 'string' || !name || name.length > 100 || name.trim() !== name || basename(name) !== name
    || name === '.' || name === '..' || name.toLowerCase() === '.git' || /[\\\r\n\0]/.test(name)) throw Error('Invalid worktree folder name');
  const projectRoot = options?.siblingOfGroup ? await linkedProjectRoot({...scope, dirs: []}) : main.cwd;
  if (!projectRoot) throw Error('Unable to verify the original project for this worktree group');
  const container = join(dirname(projectRoot), name);
  const forbidden = (path: string) => deniedByPolicy(path, main.policy, true)
    || main.protectedPaths.some(root => inside(root, path) || inside(path, root));
  if (forbidden(container) || await canonical(container) !== container) throw Error('Worktree destination is protected or changed');
  const names = new Set<string>();
  const paths = checkouts.map(checkout => {
    const base = basename(checkout.cwd);
    let child = base, suffix = 2;
    while (names.has(child.normalize('NFC').toLowerCase())) child = `${base}-${suffix++}`;
    names.add(child.normalize('NFC').toLowerCase());
    return join(container, child);
  });
  if (request.branch !== undefined) {
    if (typeof request.branch !== 'string' || !request.branch || request.branch.length > 120 || request.branch.startsWith('-')
      || request.branch === 'HEAD' || !validPath(request.branch) || /[\x00-\x20\x7f\\]/.test(request.branch)) throw Error('Invalid branch name');
    const ref = 'refs/heads/' + request.branch;
    for (const checkout of checkouts) {
      await checkout.run(['check-ref-format', ref]).catch(() => { throw Error('Invalid branch name'); });
      if ((await checkout.run(['for-each-ref', '--format=%(refname)', ref])).split('\n').includes(ref)) throw Error(`Branch ${request.branch} already exists in ${checkout.cwd}.`);
    }
  }
  const checkpoint = options?.checkpoint;
  let snapshots: GitCheckpoint[] | undefined;
  if (checkpoint) {
    if (request.start !== 'HEAD' || request.carryEdits || request.attach || request.base) throw Error('Invalid worktree checkpoint');
    const companions = checkpoint.companions ?? [];
    if (!Array.isArray(companions) || companions.length !== repositories.length) throw Error('Choose every checkpoint repository');
    const byPath = new Map<string, GitCheckpoint>();
    for (const member of companions) {
      if (!member || typeof member.path !== 'string' || byPath.has(member.path) || !member.snapshot) throw Error('Invalid checkpoint repositories');
      byPath.set(member.path, member.snapshot);
    }
    snapshots = [checkpoint];
    for (const checkout of checkouts.slice(1)) {
      const snapshot = byPath.get(checkout.cwd);
      if (!snapshot) throw Error('Choose every checkpoint repository');
      snapshots.push(snapshot);
      byPath.delete(checkout.cwd);
    }
    if (byPath.size) throw Error('Choose every checkpoint repository');
    for (const [index, checkout] of checkouts.entries()) {
      const saved = snapshots[index];
      if (saved.common !== checkout.common || saved.repository !== await repositoryIdentity(checkout.common)) throw Error('This checkpoint belongs to a different repository');
      if (!commitId.test(saved.commit) || (await checkout.run(['rev-parse', '--verify', '--quiet', saved.commit + '^{commit}'], true)).trim() !== saved.commit) {
        throw Error('The checkpoint’s starting commit is unavailable in this repository');
      }
    }
  }
  const starts = await Promise.all(checkouts.slice(1).map(async checkout => {
    if (checkpoint) return 'HEAD';
    const candidate = branchRef.test(request.start) ? request.start : request.base;
    if (candidate && branchRef.test(candidate)) {
      const refs = await checkout.run(['for-each-ref', '--format=%(refname)%09%(symref)', candidate]);
      if (refs.split('\n').includes(candidate + '\t')) return candidate;
    }
    return 'HEAD';
  }));
  for (let i = 0; !checkpoint && i < checkouts.length; i++) {
    const checkout = checkouts[i], start = i ? starts[i - 1] : request.start;
    try {
      const resolved = start === 'HEAD' || commitId.test(start) ? start : await branchId(checkout.run, start);
      const commit = (await checkout.run(['rev-parse', '--verify', '--quiet', resolved + '^{commit}'], true)).trim();
      if (!commitId.test(commit)) throw Error('Starting commit is unavailable');
    } catch { throw Error(`Starting commit is unavailable in ${checkout.cwd}.`); }
  }
  const created: { scope: ScopeContext; path: string; identity: [bigint, bigint]; branch?: string }[] = [];
  let containerCreated = false;
  let containerIdentity: [bigint, bigint] | undefined;
  const cleanup = async () => {
    const leftovers: string[] = [];
    for (const item of [...created].reverse()) {
      try {
        const info = await lstat(item.path, { bigint: true });
        if (!info.isDirectory() || info.dev !== item.identity[0] || info.ino !== item.identity[1]) throw Error('Worktree folder changed');
        const removal = await prepareWorktreeRemoval(item.scope, item.path);
        const current = await lstat(item.path, { bigint: true });
        if (!current.isDirectory() || current.dev !== item.identity[0] || current.ino !== item.identity[1]) throw Error('Worktree folder changed');
        await removal.remove(removal.revision);
      } catch (error) {
        leftovers.push(`${item.path}: ${(error as Error).message}`);
      }
      if (item.branch) leftovers.push(`Branch ${item.branch} remains in ${item.scope.cwd}.`);
    }
    if (containerCreated) {
      try {
        const info = await lstat(container, { bigint: true });
        if (!info.isDirectory() || !containerIdentity || info.dev !== containerIdentity[0] || info.ino !== containerIdentity[1]) throw Error('Folder changed');
        await rmdir(container); containerCreated = false;
      }
      catch { leftovers.push(`Folder remains at ${container}.`); }
    }
    return leftovers;
  };
  try {
    await mkdir(container, { mode: 0o700 });
    containerCreated = true;
    const info = await lstat(container, { bigint: true });
    containerIdentity = [info.dev, info.ino];
    if (await realpath(container) !== container) throw Error('Worktree destination changed');
    for (let i = 0; i < checkouts.length; i++) {
      const current = await lstat(container, { bigint: true });
      if (!current.isDirectory() || current.dev !== containerIdentity![0] || current.ino !== containerIdentity![1] || await realpath(container) !== container) throw Error('Worktree destination changed');
      const checkout = checkouts[i], checkoutScope = { ...scope, cwd: checkout.cwd, dirs: [], protectedPaths: main.protectedPaths };
      const options: WorktreeRequest = i === 0 ? request : {
        name: basename(paths[i]), start: starts[i - 1], ...(request.branch ? { branch: request.branch } : {}),
        ...(request.carryEdits ? { carryEdits: true as const } : {})
      };
      try {
        const result = await createWorktree(checkoutScope, options, snapshots ? {checkpoint: snapshots[i]} : undefined, paths[i]);
        const info = await lstat(result.path, { bigint: true });
        if (!info.isDirectory()) throw Error(`Unable to verify worktree at ${result.path}.`);
        created.push({ scope: checkoutScope, path: result.path, identity: [info.dev, info.ino], ...(result.branch && options.branch ? { branch: result.branch } : {}) });
      } catch (error) {
        const folderRemains = await lstat(paths[i]).then(() => true, () => false);
        let detail = folderRemains ? ` Folder remains at ${paths[i]}.` : '';
        if (options.branch) {
          const ref = 'refs/heads/' + options.branch;
          if ((await checkout.run(['for-each-ref', '--format=%(refname)', ref]).catch(() => '')).split('\n').includes(ref)) {
            detail += ` Branch ${options.branch} remains in ${checkout.cwd}.`;
          }
        }
        throw Error(`${(error as Error).message}${detail}`);
      }
    }
    return { path: paths[0], dirs: paths.slice(1) };
  } catch (error) {
    const leftovers = await cleanup();
    throw Error(`${(error as Error).message}${leftovers.length ? ' Leftovers: ' + leftovers.join(' ') : ''}`);
  }
}

async function branchChoices(run: GitRead) {
  const refs = await run(['for-each-ref', '--format=%(refname)%09%(symref)', 'refs/heads', 'refs/remotes']);
  return refs.trimEnd().split('\n').filter(Boolean).flatMap(line => {
    const [ref, target] = line.split('\t');
    return target ? [] : [ref];
  });
}

export async function worktreeBases(scope: ScopeContext) {
  const checkout = await openCheckout(scope);
  if (!checkout) return null;
  const [branch, bases, head] = await Promise.all([
    checkout.run(['symbolic-ref', '--quiet', 'HEAD'], true),
    branchChoices(checkout.run),
    checkout.run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], true),
  ]);
  return { branch: branch.trim().replace(/^refs\/heads\//,'') || null, bases, hasHead: commitId.test(head.trim()) };
}

export async function prepareGitBranchSwitch(scope:ScopeContext,ref:string,create=false) {
  const invalid=create?'Choose a valid new local Git branch':'Choose an existing local Git branch';
  if(typeof ref!=='string'||!branchRef.test(ref)||!ref.startsWith('refs/heads/')||ref.length>300)throw Error(invalid);
  const checkout=await openCheckout(scope);
  if(!checkout)throw Error('Open a Git checkout to switch branches');
  const {cwd,gitDir,run}=checkout, branch=ref.slice('refs/heads/'.length);
  await run(['check-ref-format',ref]).catch(()=>{throw Error(invalid);});
  if(create)await run(['check-ref-format','--branch',branch]).catch(()=>{throw Error(invalid);});
  async function inspect() {
    if(await gitOperationInProgress(gitDir))throw Error('Finish the current Git operation before switching branches');
    const [selected,head,target,branches,status]=await Promise.all([
      run(['symbolic-ref','--quiet','--no-recurse','HEAD'],true),
      run(['rev-parse','--verify','--quiet','HEAD^{commit}'],true),
      create?run(['for-each-ref','--format=%(refname)','refs/heads']):run(['rev-parse','--verify','--quiet',ref+'^{commit}'],true),
      create?'':run(['worktree','list','--porcelain','-z']),
      run(statusArgs),
    ]);
    const current=selected.trim(), from=head.trim(), to=create?from:target.trim();
    if(create && target.split('\n').some(name=>name===ref||name.startsWith(ref+'/')||ref.startsWith(name+'/')))throw Error('This branch already exists or conflicts with an existing branch');
    if(!create && current===ref)throw Error('This checkout is already on that branch');
    if(!commitId.test(from)||!commitId.test(to)||(!create&&(await run(['symbolic-ref','--quiet','--no-recurse',ref],true)).trim())){
      throw Error('The branch or current commit is unavailable');
    }
    if(!create&&branches.split('\0').includes('branch '+ref))throw Error('This branch is checked out in another worktree');
    const entries=create?[]:(await run([...diffArgs.slice(0,-1),'--ignore-submodules=none','--raw','--no-abbrev','-z',from,to,'--']))
      .split('\0').filter(Boolean);
    const paths:string[]=[];
    for(let i=0;i<entries.length;i+=2){
      const path=entries[i+1];
      if(!/^:(000000|100644|100755|120000) (000000|100644|100755|120000) [a-f0-9]+ [a-f0-9]+ [AMDT]$/.test(entries[i])||
        !path||!validPath(path))throw Error('This branch includes unsupported Git entries');
      await resolve('./'+path,scope,true);
      paths.push(path);
    }
    const revision=createHash('sha256').update(JSON.stringify([cwd,gitDir,current,from,ref,to,paths,status,...(create?[true]:[])])).digest('hex');
    return {current:current.replace(/^refs\/heads\//,'')||null,from,to,paths,revision};
  }
  const preview=await inspect();
  return {path:cwd,branch,...preview,...(create?{creating:true as const}:{}),async switch(confirmed:string,approve:()=>Promise<void>){
    if(confirmed!==preview.revision||(await inspect()).revision!==confirmed)throw Error('The checkout changed. Review the branch switch again');
    await approve();
    if((await inspect()).revision!==confirmed)throw Error('The checkout changed. Review the branch switch again');
    await checkout.switchBranch(branch,preview.paths,create?preview.from:undefined);
    const selected=(await run(['symbolic-ref','--quiet','--no-recurse','HEAD'],true)).trim();
    const head=(await run(['rev-parse','--verify','HEAD^{commit}'])).trim();
    if(selected!==ref||head!==preview.to)throw Error('The checkout changed during the branch switch. Refresh Git changes');
    return {branch,head};
  }};
}

async function readGraphHeads(checkout: Checkout) {
  const { cwd, common, protectedPaths, policy, run } = checkout;
  const [branchOut, headOut, wtListOut] = await Promise.all([
    run(['symbolic-ref', '--quiet', 'HEAD'], true),
    run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], true),
    run(['worktree', 'list', '--porcelain', '-z']),
  ]);
  const branch = branchOut.trim().replace(/^refs\/heads\//, '');
  const headTrim = headOut.trim();
  const head = commitId.test(headTrim) ? headTrim : '';
  const worktrees = await listValidatedWorktrees(wtListOut, cwd, common, protectedPaths, policy, true);
  const extraSet = new Set<string>();
  if (head) extraSet.add(head);
  for (const wt of worktrees) {
    if (wt.detached && wt.commit) extraSet.add(wt.commit);
  }
  return { branch, head, worktrees, extraCommits: [...extraSet] };
}

async function readGitGraph(checkout: Checkout, limit = 80): Promise<GitGraph> {
  const { cwd } = checkout;
  const capped = Math.max(1, Math.min(200, Math.floor(limit || 80)));
  const [{ branch, head, worktrees, extraCommits }, refsOut] = await Promise.all([
    readGraphHeads(checkout),
    checkout.run(['for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(symref)%09%(objectname)%09%(upstream:short)%09%(upstream:track)', 'refs/heads', 'refs/remotes']),
  ]);
  const worktreeByBranch = new Map<string, string>();
  for (const wt of worktrees) {
    if (wt.branch && !worktreeByBranch.has(wt.branch)) worktreeByBranch.set(wt.branch, wt.path);
  }
  const branches: GitGraphBranch[] = [];
  for (const line of refsOut.split('\n')) {
    if (!line) continue;
    const [ref = '', symref = '', oid = '', upstream = '', track = ''] = line.split('\t');
    if (symref || !commitId.test(oid)) continue;
    if (!ref.startsWith('refs/heads/') && !ref.startsWith('refs/remotes/')) continue;
    const kind = ref.startsWith('refs/heads/') ? 'local' : 'remote';
    const name = ref.slice(kind === 'local' ? 'refs/heads/'.length : 'refs/remotes/'.length);
    const aheadMatch = /\bahead (\d+)\b/.exec(track);
    const behindMatch = /\bbehind (\d+)\b/.exec(track);
    const worktreePath = kind === 'local' ? worktreeByBranch.get(name) : undefined;
    branches.push({
      ref,
      name,
      kind,
      commit: oid,
      ...(kind === 'local' && branch && name === branch ? { current: true as const } : {}),
      ...(upstream ? { upstream } : {}),
      ...(aheadMatch ? { ahead: Number(aheadMatch[1]) } : {}),
      ...(behindMatch ? { behind: Number(behindMatch[1]) } : {}),
      ...(worktreePath ? { worktreePath } : {}),
    });
  }
  if (!branches.length && !extraCommits.length) {
    return { cwd, head: '', branch, branches: [], worktrees, commits: [] };
  }
  const logOut = await checkout.run([
    'log', '--topo-order', '-z', '--no-notes', '--no-show-signature', '-n', String(capped + 1),
    '--date=short', '--format=%H%x00%P%x00%ct%x00%ad%x00%an%x00%s',
    '--branches', '--remotes', ...extraCommits,
  ]);
  const fields = logOut.split('\0');
  const commits: GitGraphCommit[] = [];
  for (let i = 0; i + 5 < fields.length; i += 6) {
    const id = fields[i];
    if (!commitId.test(id)) continue;
    const parents = fields[i + 1].split(/\s+/).filter(p => commitId.test(p));
    const time = Number(fields[i + 2]) || 0;
    commits.push({
      id,
      short: id.slice(0, 7),
      parents,
      time,
      date: fields[i + 3],
      author: fields[i + 4],
      subject: fields[i + 5],
    });
  }
  const truncated = commits.length > capped;
  return {
    cwd,
    head,
    branch,
    branches,
    worktrees,
    commits: truncated ? commits.slice(0, capped) : commits,
    ...(truncated ? { truncated: true as const } : {}),
  };
}

export function gitReview(scope: ScopeContext): Promise<GitStatus | null>;
export function gitReview(scope: ScopeContext, query: GitHistoricalFile & { snapshot: true } &
  (GitCommitQuery | (GitBase & {revision:string}) | {link:string;revision:string})): Promise<GitFileSnapshot | null>;
export function gitReview(scope: ScopeContext, query: GitFile | GitComparisonFile | GitCommitFile | GitExport): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitCommitQuery): Promise<GitChangedFiles | null>;
export function gitReview(scope: ScopeContext, query: GitPatchView & { link: string; path: string; revision: string }): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitLink): Promise<GitLinkedCommit | null>;
export function gitReview(scope: ScopeContext, query: GitHistoryQuery): Promise<GitHistory | null>;
export function gitReview(scope: ScopeContext, query: { graph: true; commit: string }): Promise<GitChangedFiles | null>;
export function gitReview(scope: ScopeContext, query: GitGraphQuery): Promise<GitGraph | null>;
export function gitReview(scope: ScopeContext, query: GitBase): Promise<GitComparison | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeReviewQuery & { selection: GitFile | GitComparisonFile | GitComparisonExport }): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeReviewQuery & { selection: GitBase }): Promise<GitComparison | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeReviewQuery & { selection?: undefined }): Promise<GitStatus | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeCleanupQuery): Promise<GitWorktreeCleanup | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeStatusQuery): Promise<GitWorktreeStatus | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeQuery): Promise<GitWorktrees | null>;
export function gitReview(scope: ScopeContext, query?: GitQuery): Promise<GitReviewResult>;
export async function gitReview(scope: ScopeContext, query?: GitQuery): Promise<GitReviewResult> {
  const checkout = await openCheckout(scope);
  if (!checkout) return null;
  return readGitReview(scope,checkout,query);
}

async function readGitReview(scope: ScopeContext, checkout: Checkout, query?: GitQuery, allowIndexHunks = true): Promise<GitReviewResult> {
  const { cwd, common, protectedPaths, policy, run } = checkout;
  const whitespaceArgs = query && 'ignoreWhitespace' in query && query.ignoreWhitespace ? ['--ignore-all-space'] : [];
  const snapshot = query && 'snapshot' in query && query.snapshot;
  const visible = (path: string) => {
    const absolute = join(cwd, path);
    return validPath(path) && !deniedByPolicy(absolute, policy) && !protectedPaths.some(root => inside(root, absolute));
  };
  const changedFiles = (output: string) => {
    const rows = output.split('\0'), files: GitChangedFiles['files'] = [];
    for (let i = 0; i + 1 < rows.length; i += 2) {
      if (visible(rows[i + 1])) files.push({ path: rows[i + 1], status: rows[i] });
    }
    return files;
  };
  async function exportPatch(args: string[], revisions: string[]): Promise<GitPatch> {
    const paths = (await run([...args, '--name-only', '-z', ...revisions, '--'], false, undefined, true)).split('\0').filter(Boolean);
    const excluded: string[] = [];
    for (let i = 0; i < paths.length; i += 16) {
      const batch = paths.slice(i, i + 16);
      const allowed = await Promise.all(batch.map(async path => visible(path) && await resolve(path, scope).then(() => true, () => false)));
      batch.forEach((path, index) => {
        if (!allowed[index]) excluded.push(':(exclude,literal)' + path);
      });
    }
    if (excluded.length >= paths.length) return { patch: '', ...(excluded.length ? { omitted: true } : {}) };
    if (excluded.reduce((bytes, path) => bytes + Buffer.byteLength(path) + 1, 0) > 100_000) throw Error('Too many protected paths to export this patch');
    const patch = await run([...args, ...binaryPatchArgs, ...revisions, '--', ...excluded], false, undefined, true);
    return { patch, ...(excluded.length ? { omitted: true } : {}) };
  }
  async function readSnapshot(commit: string, path: string): Promise<GitFileSnapshot> {
    const entry = (await run(['ls-tree','--full-tree','-z',commit,'--',path])).split('\0')[0];
    const tab = entry.indexOf('\t');
    const object = /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})$/.exec(entry.slice(0,tab));
    if (!object || entry.slice(tab+1)!==path) throw Error('This revision has no regular file at this path');
    const size = Number((await run(['cat-file','-s',object[1]])).trim());
    if (!Number.isSafeInteger(size) || size<0 || size>512*1024) throw Error('This revision is too large to preview');
    const bytes = await checkout.read(['cat-file','blob',object[1]]);
    if (bytes.length!==size || bytes.includes(0)) throw Error('This revision is unavailable as text');
    try { return {commit,text:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}; }
    catch { throw Error('This revision is unavailable as UTF-8 text'); }
  }
  async function commitDiff(commit: string, path?: string, exportAll = false) {
    const [, parent] = (await run(['rev-list', '--parents', '-n', '1', commit, '--'])).trim().split(' ');
    const args = parent ? diffArgs : ['diff-tree', ...diffArgs.slice(1), '--root', '--no-commit-id', '-r'];
    const revisions = parent ? [parent, commit] : [commit];
    if (exportAll) return exportPatch(args, revisions);
    const files = changedFiles(await run([...args, '--name-status', '-z', ...revisions, '--', ...(path ? [path] : [])]));
    if (path === undefined) return { files };
    const changed = files.find(file => file.path === path);
    if (!changed) throw Error('This file was not changed in this commit');
    if (snapshot) return readSnapshot(changed.status==='D' ? parent : commit,path);
    return { patch: await run([...args, '-p', ...whitespaceArgs, ...revisions, '--', path]) };
  }
  if (query && 'graph' in query) {
    if (query.commit !== undefined) {
      if (!commitId.test(query.commit)) throw Error('Invalid Git commit');
      const { extraCommits } = await readGraphHeads(checkout);
      const ids = (await run(['rev-list', '-n', '200', '--branches', '--remotes', ...extraCommits])).split('\n');
      if (!ids.includes(query.commit)) throw Error('This commit is outside the recent graph commits. Refresh the graph.');
      return commitDiff(query.commit);
    }
    return readGitGraph(checkout, query.limit);
  }
  if (query && 'worktrees' in query) {
    if (!('checkout' in query)) return worktreeChoices(await run(['worktree','list','--porcelain','-z']),cwd,common,protectedPaths,policy);
    const {target,selected} = await otherWorktree(checkout,query.checkout);
    if ('review' in query) return readGitReview({...scope,cwd:target.cwd,dirs:[],protectedPaths},target,query.selection,false);
    if ('cleanup' in query) return {blockers:await worktreeCleanup(target,selected)};
    const status = await target.run(['status','--porcelain=v1','-z','--ignore-submodules=all','--untracked-files=normal','--no-renames']);
    return {changed:status.length>0};
  }
  if (query && 'path' in query) {
    if (!query.path || !visible(query.path)) throw Error('Invalid or outside Git path');
    await resolve(query.path, scope);
  }
  if (query && 'link' in query) {
    const path = 'path' in query ? query.path : undefined;
    const exporting = 'exportPatch' in query;
    const url = URL.parse(query.link);
    const match = url && hostedCommits.get(url.hostname)?.exec(url.pathname);
    if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || !match) return null;
    const repository = hostedRepository(url.hostname, match[1]);
    if (!await matchesRemote(run, repository)) return null;
    const ids = (await run(['rev-parse', '--disambiguate=' + match[2].toLowerCase()])).trim().split('\n').filter(Boolean);
    if (ids.length !== 1 || !commitId.test(ids[0]) || (await run(['cat-file', '-t', ids[0]])).trim() !== 'commit') return null;
    if ((path || exporting) && query.revision !== ids[0]) throw Error('The commit link changed. Refresh the review.');
    if (exporting) return commitDiff(ids[0], undefined, true);
    return { commit: ids[0], ...await commitDiff(ids[0], path) };
  }
  if (query && ('commits' in query || 'commit' in query)) {
    if ('commit' in query && !commitId.test(query.commit)) throw Error('Invalid Git commit');
    const range = await commitRange(run, query.base);
    if ('commits' in query) {
      const output = range ? await run(['log', '-z', '--no-notes', '--no-show-signature', '--date=short', '--format=%H%x00%ad%x00%s', ...range]) : '';
      const fields = output.split('\0'), commits: GitHistory['commits'] = [];
      for (let i = 0; i + 2 < fields.length; i += 3) {
        if (commitId.test(fields[i])) commits.push({ id: fields[i], date: fields[i + 1], subject: fields[i + 2] });
      }
      return { commits };
    }
    await requireRecentCommit(run, range, query.commit);
    return commitDiff(query.commit, 'path' in query ? query.path : undefined, 'exportPatch' in query);
  }
  if (query && 'base' in query) {
    const [base, head] = (await Promise.all([
      branchId(run, query.base),
      run(['rev-parse', '--verify', 'HEAD^{commit}'])
    ])).map(value => value.trim());
    const ancestor = (await run(['merge-base', base, head], true)).trim();
    if (!ancestor) throw Error('These branches have no common ancestor');
    const revision = `${ancestor}.${head}`;
    if ('exportPatch' in query) {
      if (query.revision !== revision) throw Error('The branches changed. Refresh the comparison.');
      return exportPatch(diffArgs, [ancestor, head]);
    }
    if ('path' in query) {
      if (query.revision !== revision) throw Error('The branches changed. Refresh the comparison.');
      if (snapshot) {
        const changed = changedFiles(await run([...diffArgs,'--name-status','-z',ancestor,head,'--',query.path]))
          .find(file=>file.path===query.path);
        if (!changed) throw Error('This file was not changed in this comparison');
        return readSnapshot(changed.status==='D' ? ancestor : head,query.path);
      }
      return { patch: await run([...diffArgs, ...whitespaceArgs, ancestor, head, '--', query.path]) };
    }
    return { revision, files: changedFiles(await run([...diffArgs, '--name-status', '-z', ancestor, head, '--'])) };
  }
  if (query) {
    if (query.kind === 'untracked') {
      const status = await run([...statusArgs, '--', query.path]);
      if (status !== `?? ${query.path}\0`) throw Error('This file is not untracked');
      return { patch: await run([...diffArgs, '--no-index', '--', '/dev/null', query.path], true) };
    }
    const raw = await checkout.read(indexDiffArgs(query.path,query.kind,query.ignoreWhitespace));
    if (query.ignoreWhitespace) return {patch:raw.toString()};
    const {patch,revision} = indexDiff(raw,cwd,query.path,query.kind);
    return {patch,...(allowIndexHunks && revision ? {hunkRevision:revision} : {})};
  }
  const [status, bases] = await Promise.all([
    run([...statusArgs, '--branch']),
    branchChoices(run)
  ]);
  const [header, ...rows] = status.split('\0');
  const branch = header.slice(3).replace(/^(?:No commits yet on |Initial commit on )/, '').split('...')[0];
  const files = rows.flatMap(row => {
    const path = row.slice(3);
    if (!visible(path)) return [];
    return [{ path, staged: row[0], working: row[1] }];
  });
  const canPublish = allowIndexHunks && bases.includes('refs/heads/'+branch) &&
    await run(publishConfig,true).then(keys=>!keys.trim(),()=>false);
  return { branch, bases, files, ...(canPublish ? {canPublish:true} : {}) };
}
