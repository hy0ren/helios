import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPrivateJson, writePrivateJson } from '../src/harness/private-json.ts';

test('private JSON files are read whole or refused, and written privately in one step', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-private-json-')), path = join(dir, 'store.json');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const read = (file = path, max = 100, check = (value: any) => value) => readPrivateJson(file, max, 'Could not read', check);
  assert.equal(await read(), undefined);

  await writePrivateJson(path, '["é"]', 'Could not save');
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await read(), ['é']);
  const size = Buffer.byteLength(await readFile(path));
  assert.deepEqual(await read(path, size), ['é']);
  await assert.rejects(read(path, size - 1), { message: 'Could not read' });
  await assert.rejects(read(path, 100, () => { throw Error('private detail'); }), { message: 'Could not read' });

  await symlink(path, join(dir, 'link.json'));
  await assert.rejects(read(join(dir, 'link.json')), { message: 'Could not read' });
  await assert.rejects(read(dir), { message: 'Could not read' });
  await writeFile(join(dir, 'bad.json'), '{');
  await assert.rejects(read(join(dir, 'bad.json')), { message: 'Could not read' });

  await mkdir(join(dir, 'taken.json', 'full'), { recursive: true });
  await assert.rejects(writePrivateJson(join(dir, 'taken.json'), '[]', 'Could not save'), { message: 'Could not save' });
  assert.deepEqual((await readdir(dir)).filter(name => name.includes('.tmp')), []);
});
