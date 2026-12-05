import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { readWorkspaceFolders } from './workspace-import.mjs';

test('loads local workspace folders relative to the manifest and ignores launch settings', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-workspace-import-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const file = join(dir, 'example.code-workspace');
  const shared = join(dir, 'shared repo');
  await writeFile(file, '\uFEFF' + `{
    // VS Code allows comments and trailing commas.
    "folders": [
      {"path":"main"},
      {"name":"Shared","uri":${JSON.stringify(pathToFileURL(shared).href)},},
      /* Keep only the first occurrence. */ {"path":"./main"},
    ],
    "settings": {"example":"https://example.test/,}"},
    "tasks": {"tasks":[{"command":"echo example"}]},
  }`);
  assert.deepEqual(await readWorkspaceFolders(file), [join(dir, 'main'), shared]);

  const alias = join(dir, 'alias.code-workspace');
  await symlink(file, alias);
  await assert.rejects(readWorkspaceFolders(alias), /regular file/);
  await assert.rejects(readWorkspaceFolders(join(dir, 'example.json')), /\.code-workspace/);

  for (const [source, message] of [
    ['{"folders":[{"uri":"vscode-remote://ssh-remote+host/project"}]}', /invalid or remote/],
    ['{"folders":[{"path":" " }]}', /invalid or remote/],
    ['{"folders":[]}', /no folders/],
    ['{"folders":', /invalid JSON/],
    [JSON.stringify({folders:Array.from({length:34}, (_,i) => ({path:'repo'+i}))}), /up to 33/],
    [' '.repeat(256 * 1024 + 1), /no larger than 256 KiB/],
  ]) {
    await writeFile(file, source);
    await assert.rejects(readWorkspaceFolders(file), message);
  }
});
