import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGitWorktree, gitReview, linkedProjectRoot } from '../src/harness/git-review.ts';
import { writeGitHistory, writeGitWorktree } from '../../app/tests/fixtures/git-history.mjs';

test('Git review reads staged, working and untracked changes inside the project', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-review-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo');
  await mkdir(cwd);
  await mkdir(join(root, 'outside'));
  const scope = { cwd, dirs: [], protectedPaths: [join(cwd, 'private')] };
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(await gitReview(scope), null);
  git('init', '-q', '-b', 'review-fixture');
  await writeFile(join(cwd, 'file name.txt'), 'staged fixture\n');
  await writeFile(join(cwd, '.env'), 'PROTECTED_SENTINEL\n');
  await mkdir(join(cwd, 'private'));
  await writeFile(join(cwd, 'private', 'note.txt'), 'PROTECTED_SENTINEL\n');
  git('add', '--', 'file name.txt', '.env', 'private/note.txt');
  await writeFile(join(cwd, 'file name.txt'), 'working fixture\n');
  await writeFile(join(cwd, ':literal.txt'), 'new fixture\n');
  await writeFile(join(cwd, '.gitignore'), 'ignored.txt\n');
  await writeFile(join(cwd, 'ignored.txt'), 'IGNORED_SENTINEL\n');
  const hook = join(cwd, '.git', 'fsmonitor');
  await writeFile(hook, '#!/bin/sh\ntouch ran-helper\n', { mode: 0o700 });
  git('config', 'core.fsmonitor', hook);
  git('config', 'diff.external', hook);
  await writeFile(join(root, 'outside', 'file.txt'), 'OUTSIDE_SENTINEL');
  await symlink(join(root, 'outside'), join(cwd, 'escape'));
  const before = await readFile(join(cwd, '.git/index'));
  const status = await gitReview(scope);
  assert.equal(status?.branch, 'review-fixture');
  assert.deepEqual(status?.files.find(f => f.path === 'file name.txt'), { path: 'file name.txt', staged: 'A', working: 'M' });
  assert.deepEqual(status?.files.find(f => f.path === ':literal.txt'), { path: ':literal.txt', staged: '?', working: '?' });
  for (const path of ['.env', 'private/note.txt', 'ignored.txt']) assert.ok(!status?.files.some(f => f.path === path));
  assert.match((await gitReview(scope, { path: 'file name.txt', kind: 'staged' }))!.patch!, /^\+staged fixture$/m);
  assert.match((await gitReview(scope, { path: 'file name.txt', kind: 'working' }))!.patch!, /^\+working fixture$/m);
  assert.match((await gitReview(scope, { path: ':literal.txt', kind: 'untracked' }))!.patch!, /^\+new fixture$/m);
  for (const path of ['../outside/file.txt', 'escape/file.txt', '.env', 'private/note.txt', '.git/config']) {
    await assert.rejects(gitReview(scope, { path, kind: 'staged' }), /outside|invalid/i);
  }
  await assert.rejects(gitReview(scope, { path: 'ignored.txt', kind: 'untracked' }), /not untracked/i);
  await assert.rejects(readFile(join(cwd, 'ran-helper')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(join(cwd, '.git/index')), before);
});

test('branch comparison uses the merge base, pins the patch list and refuses protected paths', { skip: process.platform !== 'darwin' }, async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-compare-')));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const scope = { cwd, dirs: [], protectedPaths: [join(cwd, 'private')] };
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } });
  const { ancestor, base: baseCommit, head } = await writeGitHistory(cwd, 'feature', {
    '.env': 'PROTECTED_SENTINEL\n',
    'blocked[1].txt': 'OUTSIDE_SENTINEL\n',
    'blocked1.txt': 'visible neighbor\n',
    ':asset.bin': Buffer.from([0, 1, 2, 255]),
  });
  await symlink('/dev/null', join(cwd, 'blocked[1].txt'));
  await writeFile(join(cwd, 'readme.txt'), 'working version\n');
  const base = 'refs/remotes/origin/main';
  assert.deepEqual((await gitReview(scope))?.bases, ['refs/heads/feature', base]);
  const result = await gitReview(scope, { base });
  assert.deepEqual(result?.files, [
    { path: ':asset.bin', status: 'A' }, { path: 'blocked1.txt', status: 'A' },
    { path: 'blocked[1].txt', status: 'A' }, { path: 'readme.txt', status: 'M' }
  ]);
  assert.equal(result?.revision, `${ancestor}.${head}`);
  const request = { base, revision: result!.revision, path: 'readme.txt' };
  const patch = (await gitReview(scope, request))?.patch;
  assert.match(patch!, /^-shared version$/m);
  assert.match(patch!, /^\+branch-only version$/m);
  assert.doesNotMatch(patch!, /base-only|working version/);
  const exportQuery = { base, revision: result!.revision, exportPatch: true } as const;
  const exported = await gitReview(scope, exportQuery);
  assert.equal(exported?.omitted, true);
  assert.match(exported!.patch, /GIT binary patch/);
  assert.match(exported!.patch, /^\+visible neighbor$/m);
  assert.match(exported!.patch, /^\+branch-only version$/m);
  assert.doesNotMatch(exported!.patch, /\.env|blocked\[1\]|SENTINEL|base-only|working version/);
  assert.deepEqual(await gitReview(scope, { commit: head, base, exportPatch: true }), exported);
  await writeFile(join(cwd, 'readme.txt'), 'shared version\n');
  execFileSync('/usr/bin/git', ['-C', cwd, 'apply', '--check', '-'], { input: exported!.patch });
  await assert.rejects(gitReview(scope, { base: '--output=elsewhere' }), /invalid/i);
  await assert.rejects(gitReview(scope, { ...request, path: 'private/note.txt' }), /outside/i);
  await writeFile(join(cwd, '.git', 'refs', 'heads', 'feature'), baseCommit + '\n');
  await assert.rejects(gitReview(scope, request), /refresh/i);
  await assert.rejects(gitReview(scope, exportQuery), /refresh/i);
});

test('commit review lists branch history and shows individual first-parent patches', { skip: process.platform !== 'darwin' }, async t => {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'helios-git-commits-')));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const scope = { cwd, dirs: [] };
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' } });
  assert.deepEqual(await gitReview(scope, { commits: true }), { commits: [] });
  const { ancestor, base: baseCommit, head, merged } = await writeGitHistory(cwd, 'feature');
  execFileSync('/usr/bin/git', ['-C', cwd, 'remote', 'add', 'origin', 'git@github.com:Owner/Fixture.git']);
  const link = 'https://github.com/owner/fixture/commit/' + baseCommit;
  assert.deepEqual(await gitReview(scope, { link }), { commit: baseCommit, files: [{ path: 'readme.txt', status: 'M' }] });
  assert.match((await gitReview(scope, { link, path: 'readme.txt', revision: baseCommit }))!.patch, /^\+base-only version$/m);
  assert.match((await gitReview(scope, { link, revision: baseCommit, exportPatch: true }))!.patch, /^\+base-only version$/m);
  await assert.rejects(gitReview(scope, { link, revision: head, exportPatch: true }), /refresh/i);
  await assert.rejects(gitReview(scope, { link, path: 'readme.txt', revision: head }), /refresh/i);
  assert.equal(await gitReview(scope, { link: link.replace('/fixture/', '/other/') }), null);
  assert.equal(await gitReview(scope, { link: 'https://github.com/owner/fixture/commit/' + 'a'.repeat(40) }), null);
  await assert.rejects(gitReview(scope, { link, path: '.env', revision: baseCommit }), /outside/i);
  for (const [remote, prefix] of [
    ['ssh://git@gitlab.com/owner/group/fixture.git', 'https://gitlab.com/owner/group/fixture/-/commit/'],
    ['https://bitbucket.org/owner/fixture.git', 'https://bitbucket.org/owner/fixture/commits/'],
  ]) {
    execFileSync('/usr/bin/git', ['-C', cwd, 'remote', 'set-url', 'origin', remote]);
    assert.equal((await gitReview(scope, { link: prefix + baseCommit.slice(0,12) }))?.commit, baseCommit);
  }
  const base = 'refs/remotes/origin/main';
  await writeFile(join(cwd, 'readme.txt'), 'working version\n');
  assert.deepEqual((await gitReview(scope, { commits: true, base }))?.commits.map(c => c.id), [head]);
  assert.deepEqual((await gitReview(scope, { commits: true }))?.commits.map(c => c.id), [head, ancestor]);
  assert.deepEqual(await gitReview(scope, { commit: ancestor }), { files: [{ path: 'readme.txt', status: 'A' }] });
  assert.match((await gitReview(scope, { commit: ancestor, path: 'readme.txt' }))!.patch, /^\+shared version$/m);
  assert.match((await gitReview(scope, { commit: ancestor, exportPatch: true }))!.patch, /^\+shared version$/m);
  const patch = (await gitReview(scope, { commit: head, path: 'readme.txt', base }))!.patch;
  assert.match(patch, /^\+branch-only version$/m);
  assert.doesNotMatch(patch, /working version/);
  await assert.rejects(gitReview(scope, { commit: baseCommit }), /recent commits/i);
  await assert.rejects(gitReview(scope, { commit: 'HEAD~1' }), /invalid/i);
  await assert.rejects(gitReview(scope, { commit: head, path: '.env' }), /outside/i);
  await assert.rejects(gitReview(scope, { commit: head, path: 'missing.txt' }), /changed in this commit/i);
  await writeFile(join(cwd, '.git', 'refs', 'heads', 'feature'), merged + '\n');
  const mergePatch = (await gitReview(scope, { commit: merged, path: 'readme.txt' }))!.patch;
  assert.match(mergePatch, /^-branch-only version$/m);
  assert.match(mergePatch, /^\+merged version$/m);
  assert.doesNotMatch(mergePatch, /base-only version/);
});

test('Git review follows reciprocal worktree metadata and uses the linked checkout’s own index', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-linked-review-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repo = join(root, 'repo'), cwd = join(root, 'linked');
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  await mkdir(repo);
  git(repo, 'init', '-q', '-b', 'primary');
  await writeGitHistory(repo, 'linked-branch');
  const gitDir = await writeGitWorktree(repo, cwd, 'linked-branch');
  await writeFile(join(repo, 'primary-only.txt'), 'PRIMARY_SENTINEL\n');
  await writeFile(join(cwd, 'readme.txt'), 'staged in linked checkout\n');
  git(cwd, 'add', '--', 'readme.txt');
  await writeFile(join(cwd, 'readme.txt'), 'working in linked checkout\n');
  const index = await readFile(join(gitDir, 'index'));
  const scope = { cwd, dirs: [] };
  assert.equal(await linkedProjectRoot(scope), repo);
  assert.equal(await linkedProjectRoot({ ...scope, protectedPaths: [repo] }), undefined);
  const result = await gitReview(scope);
  assert.equal(result?.branch, 'linked-branch');
  assert.deepEqual(result?.files, [{ path: 'readme.txt', staged: 'M', working: 'M' }]);
  assert.match((await gitReview(scope, { path: 'readme.txt', kind: 'staged' }))!.patch, /^\+staged in linked checkout$/m);
  assert.match((await gitReview(scope, { path: 'readme.txt', kind: 'working' }))!.patch, /^\+working in linked checkout$/m);
  const comparison = await gitReview(scope, { base: 'refs/remotes/origin/main' });
  assert.deepEqual(comparison?.files, [{ path: 'readme.txt', status: 'M' }]);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [] }, { worktrees: true }), {
    worktrees: [{ path: cwd, branch: 'linked-branch' }]
  });
  assert.equal((await gitReview(scope, { worktrees: true }))?.worktrees[0]?.path, repo);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [], protectedPaths: [cwd] }, { worktrees: true }), { worktrees: [] });
  await assert.rejects(gitReview({ ...scope, protectedPaths: [repo] }), /outside|protected/i);
  await assert.rejects(gitReview(scope, { path: '../repo/primary-only.txt', kind: 'untracked' }), /outside|invalid/i);
  assert.deepEqual(await readFile(join(gitDir, 'index')), index);
  await writeFile(join(gitDir, 'gitdir'), join(repo, '.git') + '\n');
  assert.equal(await linkedProjectRoot(scope), undefined);
  await assert.rejects(gitReview(scope), /metadata/i);
  assert.deepEqual(await gitReview({ cwd: repo, dirs: [] }, { worktrees: true }), { worktrees: [] });
});

test('a new worktree checks out the chosen commit without changing the source index or files', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-create-worktree-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [], protectedPaths: [join(root, 'private')] };
  await mkdir(cwd);
  const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  git('init', '-q', '-b', 'feature');
  const { ancestor, base } = await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'pending source edit\n');
  git('add', '--', 'readme.txt');
  await writeFile(join(cwd, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch hook-ran\n', { mode: 0o700 });
  const before = await readFile(join(cwd, '.git', 'index'));
  await assert.rejects(createGitWorktree(scope, { name: '../bad', start: 'HEAD' }), /invalid/i);
  await assert.rejects(createGitWorktree(scope, { name: 'private', start: 'HEAD' }), /protected/i);
  await assert.rejects(createGitWorktree(scope, { name: 'existing', start: 'HEAD~1' }), /branch/i);
  const created = await createGitWorktree(scope, { name: 'review copy', start: 'refs/remotes/origin/main' });
  assert.equal(created.path, join(root, 'review copy'));
  assert.equal(await readFile(join(created.path, 'readme.txt'), 'utf8'), 'base-only version\n');
  assert.equal(execFileSync('/usr/bin/git', ['-C', created.path, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), base);
  assert.equal((await gitReview({ cwd: created.path, dirs: [] }))?.files.length, 0);
  await assert.rejects(readFile(join(created.path, 'hook-ran')), { code: 'ENOENT' });
  assert.equal(await readFile(join(cwd, 'readme.txt'), 'utf8'), 'pending source edit\n');
  assert.deepEqual(await readFile(join(cwd, '.git', 'index')), before);
  await assert.rejects(createGitWorktree(scope, { name: 'outside-history', start: base }), /outside the recent commits/i);
  await assert.rejects(createGitWorktree(scope, { name: 'outside-range', start: ancestor, base: 'refs/remotes/origin/main' }), /outside the recent commits/i);
  const earlier = await createGitWorktree(scope, { name: 'earlier', start: ancestor, branch: 'revisit' });
  assert.equal(await readFile(join(earlier.path, 'readme.txt'), 'utf8'), 'shared version\n');
  assert.equal((await gitReview({ cwd: earlier.path, dirs: [] }))?.branch, 'revisit');
  assert.deepEqual(await readFile(join(cwd, '.git', 'index')), before);
  await assert.rejects(createGitWorktree(scope, { name: 'review copy', start: 'HEAD' }), /already exists/i);
});

test('a new worktree can own a named branch or attach an existing local branch', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-worktree-branch-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  await mkdir(cwd);
  execFileSync('/usr/bin/git', ['-C', cwd, 'init', '-q', '-b', 'feature'], { env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } });
  const { base, head } = await writeGitHistory(cwd, 'feature');
  const start = 'refs/remotes/origin/main', branch = 'helios/review';
  await assert.rejects(createGitWorktree(scope, { name: 'invalid', start, branch: '../escape' }), /invalid branch/i);
  const named = await createGitWorktree(scope, { name: 'named', start, branch });
  assert.equal(await readFile(join(cwd, '.git/refs/heads', branch), 'utf8'), base + '\n');
  assert.equal((await gitReview({ cwd: named.path, dirs: [] }))?.branch, branch);
  await assert.rejects(createGitWorktree(scope, { name: 'duplicate', start, branch }), /already exists/i);
  await assert.rejects(createGitWorktree(scope, { name: 'duplicate', start: 'refs/heads/' + branch, attach: true }), /already checked out/i);
  await assert.rejects(createGitWorktree(scope, { name: 'remote', start, attach: true }), /local branch/i);
  await assert.rejects(createGitWorktree(scope, { name: 'unsafe', start: 'refs/heads/../../escape', attach: true }), /invalid branch/i);
  await writeFile(join(cwd, '.git/refs/heads/unopened'), base + '\n');
  await writeFile(join(cwd, '.git/refs/tags/unopened'), head + '\n');
  const attached = await createGitWorktree(scope, { name: 'attached', start: 'refs/heads/unopened', attach: true });
  assert.equal((await gitReview({ cwd: attached.path, dirs: [] }))?.branch, 'unopened');
  assert.equal(await readFile(join(attached.path, 'readme.txt'), 'utf8'), 'base-only version\n');
  assert.equal(await readFile(join(cwd, '.git/refs/heads/unopened'), 'utf8'), base + '\n');
  assert.equal((await gitReview(scope))?.branch, 'feature');
  const raced = await Promise.allSettled(['first', 'second'].map(name => createGitWorktree(scope, { name, start, branch: 'one-owner' })));
  assert.equal(raced.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal((await gitReview(scope, { worktrees: true }))?.worktrees.filter(w => w.branch === 'one-owner').length, 1);
});

test('a worktree can carry staged, unstaged and new files without touching the source', { skip: process.platform !== 'darwin' }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-worktree-carry-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, 'repo'), scope = { cwd, dirs: [] };
  await mkdir(cwd);
  const git = (at: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', at, ...args]);
  git(cwd, 'init', '-q', '-b', 'feature');
  await writeGitHistory(cwd, 'feature');
  await writeFile(join(cwd, 'readme.txt'), 'staged\n');
  await writeFile(join(cwd, ':asset.bin'), Buffer.from([0, 1, 254]));
  await mkdir(join(cwd, 'swap'));
  await writeFile(join(cwd, 'swap', 'child.txt'), 'staged child\n');
  git(cwd, 'add', '--', 'readme.txt', './:asset.bin', 'swap/child.txt');
  await writeFile(join(cwd, 'readme.txt'), 'working\n');
  await writeFile(join(cwd, ':asset.bin'), Buffer.from([0, 9, 255]));
  await rm(join(cwd, 'swap'), { recursive: true });
  await writeFile(join(cwd, 'swap'), 'untracked replacement\n');
  await writeFile(join(cwd, 'scratch.txt'), 'untracked\n');
  await writeFile(join(cwd, '.git/info/exclude'), 'ignored.txt\n');
  await writeFile(join(cwd, 'ignored.txt'), 'ignored\n');
  await writeFile(join(cwd, '.env'), 'protected\n');
  const index = await readFile(join(cwd, '.git/index'));
  const {path} = await createGitWorktree(scope, { name: 'copy', start: 'HEAD', carryEdits: true });
  assert.equal(await readFile(join(path, 'readme.txt'), 'utf8'), 'working\n');
  assert.deepEqual(await readFile(join(path, ':asset.bin')), Buffer.from([0, 9, 255]));
  assert.equal(git(path, 'show', ':readme.txt').toString(), 'staged\n');
  assert.deepEqual(git(path, 'show', '::asset.bin'), Buffer.from([0, 1, 254]));
  assert.equal(git(path, 'show', ':swap/child.txt').toString(), 'staged child\n');
  assert.equal(await readFile(join(path, 'swap'), 'utf8'), 'untracked replacement\n');
  assert.equal(await readFile(join(path, 'scratch.txt'), 'utf8'), 'untracked\n');
  assert.equal(git(path, 'ls-files', '--', 'scratch.txt', 'swap').toString(), 'swap/child.txt\n');
  await assert.rejects(readFile(join(path, 'ignored.txt')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(path, '.env')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(join(cwd, '.git/index')), index);
  assert.equal(await readFile(join(cwd, 'readme.txt'), 'utf8'), 'working\n');
  await assert.rejects(createGitWorktree(scope, { name: 'old', start: 'refs/remotes/origin/main', carryEdits: true }), /current commit/i);
  await writeFile(join(cwd, 'oversize.bin'), Buffer.alloc(1_000_001));
  await assert.rejects(createGitWorktree(scope, { name: 'oversize', start: 'HEAD', carryEdits: true }), /too large/i);
  await assert.rejects(readFile(join(root, 'oversize', '.git')), { code: 'ENOENT' });
  await rm(join(cwd, 'oversize.bin'));
  git(cwd, 'add', '--', '.env');
  await assert.rejects(createGitWorktree(scope, { name: 'protected', start: 'HEAD', carryEdits: true }), /protected/i);
  await assert.rejects(readFile(join(root, 'protected', '.git')), { code: 'ENOENT' });
});
