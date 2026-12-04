import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browseFolders, createFolderIndex } from '../src/harness/folders.ts';

test('folder picker lists and searches folders inside home, never Helios data', async t => {
  const outside = await realpath(await mkdtemp(join(tmpdir(), 'helios-folders-out-')));
  const home = await realpath(await mkdtemp(join(tmpdir(), 'helios-folders-')));
  t.after(() => Promise.all([rm(home, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]));
  const vault = join(home, 'Helios'), data = join(home, 'Library', 'Application Support', 'Helios');
  for (const dir of [vault, data, join(home, 'Documents', 'GitHub.nosync', 'helios', '.git'), join(home, 'Documents', 'Notes'),
    join(home, 'Documents', 'Deep', 'a', 'b', 'Helix-app'), join(home, '.ssh'), join(home, 'Documents', 'node_modules', 'helios-x')]) await mkdir(dir, { recursive: true });
  await writeFile(join(home, 'Documents', 'helios-file.txt'), '');
  await symlink(join(home, 'Documents', 'GitHub.nosync'), join(home, 'Documents', 'GitHub'));
  await symlink(outside, join(home, 'Documents', 'escape'));
  await symlink(vault, join(home, 'Documents', 'vault-link'));
  await symlink(join(home, 'Documents', 'GitHub.nosync', 'helios'), join(home, 'Documents', 'alias'));
  const list = (path?: string, q?: string) => browseFolders(home, [vault, data], path, q);

  const top = await list();
  assert.equal(top.path, home);
  assert.equal(top.parent, null);
  assert.deepEqual(top.folders.map(f => f.name), ['Documents'], 'hides the vault, Library and dot folders');

  const docs = await list(join(home, 'Documents'));
  assert.equal(docs.parent, home);
  assert.deepEqual(docs.folders.map(f => f.name), ['alias', 'Deep', 'GitHub', 'GitHub.nosync', 'Notes'], 'skips files, node_modules, escaping and protected links');
  assert.deepEqual(docs.folders.find(f => f.name === 'GitHub'), { name: 'GitHub', path: join(home, 'Documents', 'GitHub'), real: join(home, 'Documents', 'GitHub.nosync'), git: false });

  const repo = await list(join(home, 'Documents', 'GitHub'));
  assert.deepEqual([repo.path, repo.real, repo.name], [join(home, 'Documents', 'GitHub'), join(home, 'Documents', 'GitHub.nosync'), 'GitHub'], 'a link keeps its own name');
  assert.deepEqual(repo.folders, [{ name: 'helios', path: join(home, 'Documents', 'GitHub', 'helios'), real: join(home, 'Documents', 'GitHub.nosync', 'helios'), git: true }]);

  const found = await list(undefined, 'HEL');
  assert.deepEqual(found.folders.map(f => f.path), [join(home, 'Documents', 'GitHub', 'helios'), join(home, 'Documents', 'Deep', 'a', 'b', 'Helix-app')], 'search names a folder once, even after reaching it through another link first');

  for (const bad of [outside, vault, data, join(vault, '..', 'Helios'), 'relative/path', join(home, 'missing')])
    await assert.rejects(list(bad));
});

const indexer = fileURLToPath(new URL('../../tools/folder-index/bin/helios-folder-index', import.meta.url));
test('folder search reads the Rust index when it is built, with the same rules and names', { skip: !existsSync(indexer) && 'run tools/folder-index/build.sh' }, async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'helios-folders-index-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const vault = join(home, 'Helios'), data = join(home, 'Library', 'Application Support', 'Helios');
  for (const dir of [join(vault, 'helios-notes'), data, join(home, 'Documents', 'GitHub.nosync', 'helios', '.git'), join(home, '.hidden', 'helios-dot'),
    join(home, 'Documents', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'helios-deep')]) await mkdir(dir, { recursive: true });
  await symlink(join(home, 'Documents', 'GitHub.nosync'), join(home, 'Documents', 'GitHub'));
  await symlink(vault, join(home, 'Documents', 'vault-link'));
  const index = createFolderIndex(home, [vault, data], indexer);
  const search = (path: string | undefined, q: string) => browseFolders(home, [vault, data], path, q, index);

  const found = await search(undefined, 'helios');
  assert.deepEqual(found.folders.map(f => f.path.slice(home.length + 1)), ['Documents/GitHub/helios', 'Documents/a/b/c/d/e/f/g/helios-deep'],
    'no depth limit, link names kept, nothing from the vault, brain data or dot folders');
  assert.equal(found.folders[0].real, join(home, 'Documents', 'GitHub.nosync', 'helios'));
  assert.equal(found.folders[0].git, true);
  assert.equal(found.truncated, false);

  const inLink = await search(join(home, 'Documents', 'GitHub.nosync'), 'hel');
  assert.deepEqual(inLink.folders.map(f => f.path), [join(home, 'Documents', 'GitHub.nosync', 'helios')], 'named from the folder in view');
  assert.deepEqual((await search(join(home, 'Documents', 'a', 'b'), 'helios')).folders.map(f => f.name), ['helios-deep'], 'only below the folder in view');
  const fallback = await browseFolders(home, [vault, data], undefined, 'helios', createFolderIndex(home, [vault, data], join(home, 'missing')));
  assert.deepEqual(fallback.folders.map(f => f.name), ['helios'], 'without the helper, the bounded walk still answers');
});
