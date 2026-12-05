import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { discoverProjectRepositories } from '../src/harness/local-checkouts.ts';

test('discovers nearby physical repositories while skipping other worktrees and protected paths', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-nested-repositories-')));
  t.after(() => rm(root, {recursive:true,force:true}));
  const project = join(root, 'project');
  const repo = async (name:string) => mkdir(join(project,name,'.git'), {recursive:true});
  await Promise.all([
    repo('api'), repo('packages/web'), repo('api/internal'), repo('source/deep/tool'),
    repo('.hidden'), repo('node_modules/sample'), repo('credentials/sample'), repo('private/data/repo'),
  ]);
  await mkdir(join(project,'worktree'));
  await writeFile(join(project,'worktree','.git'), 'gitdir: ../api/.git/worktrees/worktree\n');
  await symlink(join(project,'api'),join(project,'shortcut'));
  const protectedPaths = [join(project,'private/data')];
  const alias = join(root, 'alias');
  await symlink(project, alias);
  assert.deepEqual(await discoverProjectRepositories(alias, protectedPaths), {
    repositories:[join(project,'api'), join(project,'packages/web')], truncated:false,
  });
  await assert.rejects(discoverProjectRepositories(protectedPaths[0], protectedPaths), /available/);
  await assert.rejects(discoverProjectRepositories('relative', protectedPaths), /absolute/);
});
