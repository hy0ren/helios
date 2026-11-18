import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { deflateSync } from 'node:zlib';

// Populate a disposable test repository with two branches that have diverged.
export async function writeGitHistory(cwd, branch) {
  const git = join(cwd, '.git');
  async function object(kind, payload) {
    const bytes = Buffer.concat([Buffer.from(`${kind} ${payload.length}\0`), payload]);
    const id = createHash('sha1').update(bytes).digest('hex');
    const prefix = join(git, 'objects', id.slice(0, 2));
    await mkdir(prefix, { recursive: true });
    await writeFile(join(prefix, id.slice(2)), deflateSync(bytes));
    return id;
  }
  async function snapshot(contents, ...parents) {
    const blob = await object('blob', Buffer.from(contents));
    const tree = await object('tree', Buffer.concat([Buffer.from('100644 readme.txt\0'), Buffer.from(blob, 'hex')]));
    const actor = 'Fixture <fixture@example.test> 1760000000 +0000';
    const text = `tree ${tree}\n${parents.map(parent => `parent ${parent}\n`).join('')}author ${actor}\ncommitter ${actor}\n\n${contents}`;
    return object('commit', Buffer.from(text));
  }
  const ancestor = await snapshot('shared version\n');
  const base = await snapshot('base-only version\n', ancestor);
  const head = await snapshot('branch-only version\n', ancestor);
  const merged = await snapshot('merged version\n', head, base);
  await mkdir(join(git, 'refs', 'remotes', 'origin'), { recursive: true });
  await writeFile(join(git, 'refs', 'remotes', 'origin', 'main'), base + '\n');
  await writeFile(join(git, 'refs', 'heads', branch), head + '\n');
  return { ancestor, base, head, merged };
}

export async function writeGitWorktree(repo, worktree, branch) {
  const gitDir = join(repo, '.git', 'worktrees', basename(worktree));
  await mkdir(gitDir, { recursive: true });
  await mkdir(worktree, { recursive: true });
  await writeFile(join(worktree, '.git'), `gitdir: ${relative(worktree, gitDir)}\n`);
  await writeFile(join(gitDir, 'commondir'), '../..\n');
  await writeFile(join(gitDir, 'gitdir'), join(worktree, '.git') + '\n');
  await writeFile(join(gitDir, 'HEAD'), `ref: refs/heads/${branch}\n`);
  return gitDir;
}
