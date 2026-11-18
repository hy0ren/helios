import { execFile, spawn } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, normalize, resolve as absolutePath } from 'node:path';
import { promisify } from 'node:util';
import { deniedByPolicy } from './protected.ts';
import { canonical, inside, protection, protectedRoots, resolve, type ScopeContext } from './scope.ts';
import { developerDir, profile } from './tools/sandbox.ts';

export type GitFile = { path: string; kind: 'staged' | 'working' | 'untracked' };
type GitBase = { base: string };
type GitComparisonFile = GitBase & { path: string; revision: string };
type GitWorktreeQuery = { worktrees: true };
type GitHistoryQuery = { commits: true; base?: string };
type GitCommitQuery = { commit: string; base?: string };
type GitCommitFile = GitCommitQuery & { path: string };
export type GitQuery = GitFile | GitBase | GitComparisonFile | GitWorktreeQuery | GitHistoryQuery | GitCommitQuery | GitCommitFile;
type GitStatus = { branch: string; bases: string[]; files: { path: string; staged: string; working: string }[] };
type GitChangedFiles = { files: { path: string; status: string }[] };
type GitComparison = GitChangedFiles & { revision: string };
type GitHistory = { commits: { id: string; date: string; subject: string }[] };
type GitPatch = { patch: string };
type GitWorktrees = { worktrees: { path: string; branch?: string }[] };
export type WorktreeRequest = { name: string; start: string; base?: string; branch?: string; attach?: true };
type GitReviewResult = GitStatus | GitComparison | GitPatch | GitWorktrees | GitHistory | GitChangedFiles | null;
const exec = promisify(execFile);
const creating = new Set<string>();
const statusArgs = ['status', '--porcelain=v1', '-z', '--ignore-submodules=all', '--untracked-files=all', '--no-renames'];
const diffArgs = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all'];
const branchRef = /^refs\/(?:heads|remotes)\/[^\s\0]+$/;
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const validPath = (p: string) => !!p && p !== '.' && !isAbsolute(p) && !p.includes('\0') && normalize(p) === p
  && !p.split('/').some(part => part === '..' || part.toLowerCase() === '.git');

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
      worktrees.push({ path, ...(branch ? { branch } : {}) });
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
  const run = async (args: string[], difference = false, write?: { destination: string; paths?: string[] }) => {
    const sandbox = write
      ? (await profile([...readScopes, write.destination], null, protectedPaths, undefined, policy, git, { roots: [write.destination, join(common, 'worktrees')], paths: write.paths })).source
      : source;
    const command = [
      '-p', sandbox, git, '--no-pager', '--no-optional-locks', '--git-dir=' + gitDir, '--work-tree=.',
      '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args,
    ];
    const env = { PATH: dirname(git) + ':/usr/bin:/bin', HOME: '/dev/null', LC_ALL: 'C', GIT_COMMON_DIR: common, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_LITERAL_PATHSPECS: '1', GIT_NO_REPLACE_OBJECTS: '1' };
    if (write) { await addWorktree(command, cwd, env, write.destination); return ''; }
    try {
      const { stdout } = await exec('/usr/bin/sandbox-exec', command, { cwd, timeout: 8000, maxBuffer: 1_000_000, env });
      return stdout;
    } catch (error) {
      const result = error as { code?: string | number; stdout?: string; killed?: boolean };
      if (difference && result.code === 1) return result.stdout ?? '';
      if (result.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw Error('Git output exceeds the review limit');
      if (result.killed) throw Error('Git review timed out');
      throw Error('Unable to read this Git checkout');
    }
  };
  return { cwd, common, protectedPaths, policy, run };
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

export async function createGitWorktree(scope: ScopeContext, { name, start, base, branch, attach }: WorktreeRequest) {
  if (typeof name !== 'string' || !name || name.length > 100 || name.trim() !== name || basename(name) !== name
    || name === '.' || name === '..' || name.toLowerCase() === '.git' || /[\\\r\n\0]/.test(name)) throw Error('Invalid worktree folder name');
  const fromCommit = typeof start === 'string' && commitId.test(start);
  if (typeof start !== 'string' || start !== 'HEAD' && !branchRef.test(start) && !fromCommit) throw Error('Choose a commit or branch to start the worktree');
  if (base !== undefined && (!fromCommit || typeof base !== 'string' || !branchRef.test(base))) throw Error('Invalid worktree commit range');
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
    if (fromCommit) await requireRecentCommit(run, await commitRange(run, base), start);
    const startId = start === 'HEAD' || fromCommit ? start : await branchId(run, start);
    const commit = fromCommit ? start : (await run(['rev-parse', '--verify', '--end-of-options', startId + '^{commit}'])).trim();
    if (!commitId.test(commit)) throw Error('Invalid starting commit');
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
    return { path, ...(branchName ? { branch: branchName } : {}) };
  } finally {
    creating.delete(key);
    if (branchKey) creating.delete(branchKey);
  }
}

export function gitReview(scope: ScopeContext): Promise<GitStatus | null>;
export function gitReview(scope: ScopeContext, query: GitFile | GitComparisonFile | GitCommitFile): Promise<GitPatch | null>;
export function gitReview(scope: ScopeContext, query: GitCommitQuery): Promise<GitChangedFiles | null>;
export function gitReview(scope: ScopeContext, query: GitHistoryQuery): Promise<GitHistory | null>;
export function gitReview(scope: ScopeContext, query: GitBase): Promise<GitComparison | null>;
export function gitReview(scope: ScopeContext, query: GitWorktreeQuery): Promise<GitWorktrees | null>;
export function gitReview(scope: ScopeContext, query?: GitQuery): Promise<GitReviewResult>;
export async function gitReview(scope: ScopeContext, query?: GitQuery): Promise<GitReviewResult> {
  const checkout = await openCheckout(scope);
  if (!checkout) return null;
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
  if (query && 'worktrees' in query) {
    return worktreeChoices(await run(['worktree', 'list', '--porcelain', '-z']), cwd, common, protectedPaths, policy);
  }
  if (query && 'path' in query) {
    if (!visible(query.path)) throw Error('Invalid or outside Git path');
    await resolve(query.path, scope);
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
    const [, parent] = (await run(['rev-list', '--parents', '-n', '1', query.commit, '--'])).trim().split(' ');
    const args = parent ? diffArgs : ['diff-tree', ...diffArgs.slice(1), '--root', '--no-commit-id', '-r'];
    const revisions = parent ? [parent, query.commit] : [query.commit];
    const paths = 'path' in query ? [query.path] : [];
    const files = changedFiles(await run([...args, '--name-status', '-z', ...revisions, '--', ...paths]));
    if (!('path' in query)) return { files };
    if (!files.some(file => file.path === query.path)) throw Error('This file was not changed in this commit');
    return { patch: await run([...args, '-p', ...revisions, '--', query.path]) };
  }
  if (query && 'base' in query) {
    const [base, head] = (await Promise.all([
      branchId(run, query.base),
      run(['rev-parse', '--verify', 'HEAD^{commit}'])
    ])).map(value => value.trim());
    const ancestor = (await run(['merge-base', base, head], true)).trim();
    if (!ancestor) throw Error('These branches have no common ancestor');
    const revision = `${ancestor}.${head}`;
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
