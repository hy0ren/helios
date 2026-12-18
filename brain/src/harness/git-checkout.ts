import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve as absolutePath } from 'node:path';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { deniedByPolicy } from './protected.ts';
import { canonical, inside, protection, protectedRoots, resolve, type ScopeContext } from './scope.ts';
import { developerDir, profile, runtimePaths } from './tools/sandbox.ts';
import { pullPackLimit } from './pull-fetch.ts';
import { pushPackLimit } from './github-push.ts';
import type { GitFile, GitIndexAction, GitIndexHunk, GitGraphWorktree } from './git-review.ts';

const exec = promisify(execFile);
export const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];
export const textPatchArgs = [...diffArgs, '--patch', '--full-index', '--no-relative', '--src-prefix=a/', '--dst-prefix=b/',
  '--unified=3', '--inter-hunk-context=0', '--output-indicator-old=-', '--output-indicator-new=+', '--output-indicator-context= '];
export const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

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

export function indexDiffArgs(path: string, kind: IndexDiffKind, ignoreWhitespace = false) {
  return [...textPatchArgs, ...(ignoreWhitespace ? ['--ignore-all-space'] : []), ...(kind==='staged' ? ['--cached'] : []), '--', path];
}

export function indexDiff(raw: Buffer, cwd: string, path: string, kind: IndexDiffKind): {patch:string;hunks?:IndexHunks;revision?:string} {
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

export const invalidWorktree = () => Error('Unable to verify linked worktree metadata');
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

export async function listValidatedWorktrees(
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

export async function worktreeChoices(list: string, cwd: string, common: string, protectedPaths: string[], policy: Awaited<ReturnType<typeof protection>>) {
  const rows = await listValidatedWorktrees(list, cwd, common, protectedPaths, policy, false);
  return {
    worktrees: rows.map(({ path, branch, locked }) => ({ path, ...(branch ? { branch } : {}), ...(locked ? { locked: true as const } : {}) }))
  };
}

export async function openCheckout(scope: ScopeContext, linkedOnly = false) {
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

export type Checkout = NonNullable<Awaited<ReturnType<typeof openCheckout>>>;

const operationMarkers = ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','REBASE_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock'];
export async function gitOperationInProgress(gitDir: string, allowMerge = false) {
  const markers = allowMerge ? operationMarkers.filter(name=>name!=='MERGE_HEAD') : operationMarkers;
  const operations = await Promise.all(markers.map(name=>lstat(join(gitDir,name)).then(()=>true,error=>{
    if (error.code!=='ENOENT') throw error;
    return false;
  })));
  return operations.some(Boolean);
}
