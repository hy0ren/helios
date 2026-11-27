import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve as absolutePath } from 'node:path';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { deniedByPolicy } from './protected.ts';
import { canonical, inside, protection, protectedRoots, resolve, type ScopeContext } from './scope.ts';
import { developerDir, profile } from './tools/sandbox.ts';
import { pullPackLimit } from './pull-fetch.ts';

export type GitFile = { path: string; kind: 'staged' | 'working' | 'untracked' };
export type GitIndexAction = 'stage' | 'unstage';
type GitBase = { base: string };
type GitComparisonFile = GitBase & { path: string; revision: string };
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
type GitCommitFile = GitCommitQuery & { path: string };
type GitLink = { link: string; path?: string; revision?: string };
type GitExport = { exportPatch: true } & (GitCommitQuery | (GitBase & { revision: string }) | { link: string; revision: string });
export type GitQuery = GitFile | GitBase | GitComparisonFile | GitWorktreeQuery | GitWorktreeStatusQuery | GitWorktreeCleanupQuery | GitWorktreeReviewQuery | GitHistoryQuery | GitCommitQuery | GitCommitFile | GitLink | GitExport;
type GitStatus = { branch: string; bases: string[]; files: { path: string; staged: string; working: string }[] };
type GitChangedFiles = { files: { path: string; status: string }[] };
type GitComparison = GitChangedFiles & { revision: string };
type GitHistory = { commits: { id: string; date: string; subject: string }[] };
type GitLinkedCommit = GitChangedFiles & { commit: string };
type GitPatch = { patch: string; omitted?: true };
type GitWorktrees = { worktrees: { path: string; branch?: string; locked?: true }[] };
export type WorktreeRequest = { name: string; start: string; base?: string; branch?: string; attach?: true; carryEdits?: true };
export type GitCheckpoint = { common: string; repository: string; commit: string; staged: string; working: string; newFiles?: string };
type WorktreeOrigin = { checkpoint: GitCheckpoint } | { pullRepository: string; withPack?: (use:(pack:string)=>Promise<void>)=>Promise<void> };
type GitWorktreeStatus = { changed: boolean };
type GitWorktreeCleanup = { blockers: string[] };
type GitReviewResult = GitStatus | GitComparison | GitPatch | GitWorktrees | GitWorktreeStatus | GitWorktreeCleanup | GitHistory | GitChangedFiles | GitLinkedCommit | null;
const exec = promisify(execFile);
const creating = new Set<string>();
const statusArgs = ['status', '--porcelain=v1', '-z', '--ignore-submodules=all', '--untracked-files=all', '--no-renames'];
const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];
const binaryPatchArgs = ['--binary', '--src-prefix=a/', '--dst-prefix=b/'];
const branchRef = /^refs\/(?:heads|remotes)\/[^\s\0]+$/;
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

async function worktreeChoices(list: string, cwd: string, common: string, protectedPaths: string[], policy: Awaited<ReturnType<typeof protection>>) {
  const worktrees: GitWorktrees['worktrees'] = [];
  const seen = new Set([cwd]);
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
      const branch = fields.find(f => f.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
      seen.add(path);
      const locked = fields.some(field => field === 'locked' || field.startsWith('locked '));
      worktrees.push({ path, ...(branch ? { branch } : {}), ...(locked ? {locked:true} : {}) });
    } catch { /* A removed or unverifiable checkout can't be opened here. */ }
  }
  return { worktrees };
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
  const read = async (args: string[], { difference = false, magic = false, sandbox = source, input, timeout = 8000, environment }: {
    difference?: boolean; magic?: boolean; sandbox?: string; input?: Buffer | string; timeout?:number; environment?: NodeJS.ProcessEnv;
  } = {}) => {
    try {
      const child = exec('/usr/bin/sandbox-exec', command(sandbox, args), { cwd, timeout, maxBuffer: 1_000_000,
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
  const updateIndex = async (args: string[], writeObjects: boolean) => {
    const paths = [join(gitDir,'index'),join(gitDir,'index.lock')];
    const objects = join(common,'objects');
    const roots = writeObjects ? [objects] : [];
    for (const location of [...paths,...roots]) {
      if (await canonical(location)!==location || deniedByPolicy(location,policy,true) ||
        protectedPaths.some(root=>inside(root,location)||inside(location,root))) throw Error('Git index or object store is protected');
    }
    if (writeObjects && !(await stat(objects)).isDirectory()) throw Error('Unable to verify the Git object store');
    const sandbox = (await profile(readScopes,null,protectedPaths,undefined,policy,git,{roots,paths})).source;
    try {
      await read(['-c','core.splitIndex=false','-c','core.untrackedCache=false','update-index',...args],{sandbox});
    } catch {
      throw Error('Unable to update this Git index. Check for an active Git operation or a required file filter, then refresh.');
    }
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
      const home = scope.homeForTests ?? homedir();
      const xdg = (!scope.homeForTests && process.env.XDG_CONFIG_HOME) || join(home,'.config');
      const global = scope.homeForTests ? undefined : process.env.GIT_CONFIG_GLOBAL;
      const system = scope.homeForTests ? undefined : process.env.GIT_CONFIG_SYSTEM;
      const configPaths = [join(home,'.gitconfig'),join(xdg,'git/config'),'/private/etc/gitconfig',global,system]
        .filter((path): path is string=>typeof path==='string' && isAbsolute(path));
      const locations = [...readScopes,copy,...configPaths];
      const environment = {HOME:home,XDG_CONFIG_HOME:xdg,GIT_CONFIG_GLOBAL:global,GIT_CONFIG_SYSTEM:system,
        GIT_CONFIG_NOSYSTEM:scope.homeForTests || process.env.GIT_CONFIG_NOSYSTEM ? '1' : undefined,GIT_INDEX_FILE:copy};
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
  return { cwd, gitDir, common, protectedPaths, policy, run, read, removeWorktree, updateIndex, commitSnapshot, restoreEdits, checkpointRef, importPack };
}

type Checkout = NonNullable<Awaited<ReturnType<typeof openCheckout>>>;

const operationMarkers = ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','REBASE_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock'];
async function gitOperationInProgress(gitDir: string) {
  const operations = await Promise.all(operationMarkers.map(name=>lstat(join(gitDir,name)).then(()=>true,error=>{
    if (error.code!=='ENOENT') throw error;
    return false;
  })));
  return operations.some(Boolean);
}

type CommitPreview = {path:string;branch:string;message:string;author:string;revision:string;files:string[]};
type CommitAuthorization = {revision:string;approve:()=>Promise<void>};
export async function stagedGitCommit(scope: ScopeContext, message: string): Promise<CommitPreview>;
export async function stagedGitCommit(scope: ScopeContext, message: string, authorization: CommitAuthorization): Promise<{commit:string}>;
export async function stagedGitCommit(scope: ScopeContext, message: string, authorization?: CommitAuthorization) {
  message = message.trim();
  if (!message || message.length>4000 || message.includes('\0')) throw Error('Enter a Git commit message of up to 4,000 characters');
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
      const hooks = ['pre-commit','prepare-commit-msg','commit-msg','post-commit','reference-transaction'];
      for (const name of hooks) {
        const entry = await lstat(join(common,'hooks',name)).catch(error=>{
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

export async function updateGitIndex(scope: ScopeContext, path: string, action: GitIndexAction) {
  if (!validPath(path) || !['stage','unstage'].includes(action)) throw Error('Invalid Git index request');
  const target = await openCheckout(scope);
  if (!target) throw Error('Open a Git checkout to stage files');
  const absolute = join(target.cwd,path);
  if (deniedByPolicy(absolute,target.policy,true) || await canonical(dirname(absolute))!==dirname(absolute)) {
    throw Error('Git path is outside the checkout or protected');
  }
  await resolve('./'+path,scope);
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

export async function captureGitCheckpoint(scope: ScopeContext): Promise<GitCheckpoint> {
  const checkout = await openCheckout(scope);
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

export async function githubRepositories(scope: ScopeContext) {
  const checkout = await openCheckout(scope);
  if (!checkout) return [];
  return [...new Set((await hostedRemotes(checkout.run)).flatMap(remote => {
    const match = /^github\.com\/([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100})$/.exec(remote);
    return match && !match[1].endsWith('/.') && !match[1].endsWith('/..') ? [match[1]] : [];
  }))];
}

export async function githubPullCheckout(scope: ScopeContext, repository: string) {
  const checkout = await openCheckout(scope);
  if (!checkout || !await matchesRemote(checkout.run, 'github.com/' + repository)) throw Error('This pull request belongs to a different repository');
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

export async function createGitWorktree(scope: ScopeContext, { name, start, base, branch, attach, carryEdits }: WorktreeRequest, origin?: WorktreeOrigin) {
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
  const path = join(dirname(cwd), name), registry = join(common, 'worktrees');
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

export function gitReview(scope: ScopeContext): Promise<GitStatus | null>;
export function gitReview(scope: ScopeContext, query: GitFile | GitComparisonFile | GitCommitFile | GitExport): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitCommitQuery): Promise<GitChangedFiles | null>;
export function gitReview(scope: ScopeContext, query: { link: string; path: string; revision: string }): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitLink): Promise<GitLinkedCommit | null>;
export function gitReview(scope: ScopeContext, query: GitHistoryQuery): Promise<GitHistory | null>;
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

async function readGitReview(scope: ScopeContext, checkout: NonNullable<Awaited<ReturnType<typeof openCheckout>>>, query?: GitQuery): Promise<GitReviewResult> {
  const { cwd, common, protectedPaths, policy, run } = checkout;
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
  async function commitDiff(commit: string, path?: string, exportAll = false) {
    const [, parent] = (await run(['rev-list', '--parents', '-n', '1', commit, '--'])).trim().split(' ');
    const args = parent ? diffArgs : ['diff-tree', ...diffArgs.slice(1), '--root', '--no-commit-id', '-r'];
    const revisions = parent ? [parent, commit] : [commit];
    if (exportAll) return exportPatch(args, revisions);
    const files = changedFiles(await run([...args, '--name-status', '-z', ...revisions, '--', ...(path ? [path] : [])]));
    if (path === undefined) return { files };
    if (!files.some(file => file.path === path)) throw Error('This file was not changed in this commit');
    return { patch: await run([...args, '-p', ...revisions, '--', path]) };
  }
  if (query && 'worktrees' in query) {
    if (!('checkout' in query)) return worktreeChoices(await run(['worktree','list','--porcelain','-z']),cwd,common,protectedPaths,policy);
    const {target,selected} = await otherWorktree(checkout,query.checkout);
    if ('review' in query) return readGitReview({...scope,cwd:target.cwd,dirs:[],protectedPaths},target,query.selection);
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
      return { patch: await run([...diffArgs, ancestor, head, '--', query.path]) };
    }
    return { revision, files: changedFiles(await run([...diffArgs, '--name-status', '-z', ancestor, head, '--'])) };
  }
  if (query) {
    if (query.kind === 'untracked') {
      const status = await run([...statusArgs, '--', query.path]);
      if (status !== `?? ${query.path}\0`) throw Error('This file is not untracked');
      return { patch: await run([...diffArgs, '--no-index', '--', '/dev/null', query.path], true) };
    }
    return { patch: await run([...diffArgs, ...(query.kind === 'staged' ? ['--cached'] : []), '--', query.path]) };
  }
  const [status, refs] = await Promise.all([
    run([...statusArgs, '--branch']),
    run(['for-each-ref', '--format=%(refname)%09%(symref)', 'refs/heads', 'refs/remotes'])
  ]);
  const bases = refs.trimEnd().split('\n').filter(Boolean).flatMap(line => {
    const [ref, target] = line.split('\t');
    return target ? [] : [ref];
  });
  const [header, ...rows] = status.split('\0');
  const branch = header.slice(3).replace(/^(?:No commits yet on |Initial commit on )/, '').split('...')[0];
  const files = rows.flatMap(row => {
    const path = row.slice(3);
    if (!visible(path)) return [];
    return [{ path, staged: row[0], working: row[1] }];
  });
  return { branch, bases, files };
}
