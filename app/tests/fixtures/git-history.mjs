import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { deflateSync } from 'node:zlib';

// Populate a disposable test repository with two branches that have diverged.
export async function writeGitHistory(cwd, branch, extraFiles = {}) {
  const git = join(cwd, '.git');
  async function object(kind, payload) {
    const bytes = Buffer.concat([Buffer.from(`${kind} ${payload.length}\0`), payload]);
    const id = createHash('sha1').update(bytes).digest('hex');
    const prefix = join(git, 'objects', id.slice(0, 2));
    await mkdir(prefix, { recursive: true });
    await writeFile(join(prefix, id.slice(2)), deflateSync(bytes));
    return id;
  }
  async function snapshot(contents, parents = [], files = {}) {
    const entries = [];
    for (const [name, data] of Object.entries({ ...files, 'readme.txt': contents }).sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
      const blob = await object('blob', Buffer.from(data));
      entries.push(Buffer.from(`100644 ${name}\0`), Buffer.from(blob, 'hex'));
    }
    const tree = await object('tree', Buffer.concat(entries));
    const actor = 'Fixture <fixture@example.test> 1760000000 +0000';
    const text = `tree ${tree}\n${parents.map(parent => `parent ${parent}\n`).join('')}author ${actor}\ncommitter ${actor}\n\n${contents}`;
    return object('commit', Buffer.from(text));
  }
  const ancestor = await snapshot('shared version\n');
  const base = await snapshot('base-only version\n', [ancestor]);
  const head = await snapshot('branch-only version\n', [ancestor], extraFiles);
  const merged = await snapshot('merged version\n', [head, base], extraFiles);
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
