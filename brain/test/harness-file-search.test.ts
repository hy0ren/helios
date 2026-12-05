import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesystem } from '../src/harness/tools/filesystem.ts';
import { profile } from '../src/harness/tools/sandbox.ts';
import { protection } from '../src/harness/scope.ts';

const helper = fileURLToPath(new URL('../../tools/file-search/bin/helios-file-search', import.meta.url));
const skip = process.platform !== 'darwin' ? 'needs macOS sandbox-exec' : !existsSync(helper) && 'run tools/file-search/build.sh';

test('the Rust searcher answers grep, glob and project search exactly as the Node worker does', { skip }, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-file-search-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files: Record<string, string | Buffer> = {
    'a/b/c/deep.txt': 'top\nneedle at depth\nword needle word\n',
    'a/needle-notes.md': 'Needle in caps\r\nanother needle\r\nno match\r\n',
    'a/numbers.txt': '123 needle\n٧٨٩ arabic digits\nx456\n',
    'a/unicode.txt': 'café NEEDLE é\n😀 needle 😀\nÉCOLE\n',
    'a/long.txt': 'x'.repeat(17000) + 'needle\nshort needle',
    'a/no-newline.txt': 'ends with needle',
    'bin/data.bin': Buffer.from([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0x0a, 0x00, 0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65]),
    'bin/latin1.txt': Buffer.from([0x6e, 0x65, 0x65, 0x64, 0x6c, 0x65, 0x20, 0xe9, 0x0a]),
    '.env': 'SECRET=needle\n',
    'node_modules/pkg/index.js': 'needle()\n',
    'dist/out.js': 'needle()\n',
    'big/huge.txt': ('y'.repeat(99) + '\n').repeat(21_000) + 'needle\n',
    'wide/large.txt': 'needle\n' + 'z'.repeat(140 * 1024),
    'wide/searchable.txt': 'z\n'.repeat(70_000) + 'Large file match\n',
    'wide/too-large.txt': 'Large file match\n' + 'z'.repeat(512 * 1024),
  };
  for (let i = 0; i < 30; i++) files[`many/file-${i}.txt`] = `needle ${i}\n`;
  for (const [path, body] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), body);
  }
  await symlink(join(root, 'a'), join(root, 'link-dir'));
  await symlink(join(root, 'a', 'numbers.txt'), join(root, 'link-file.txt'));
  await link(join(root, 'a', 'numbers.txt'), join(root, 'hard-needle.txt'));
  const ctx = { cwd: root, dirs: [], signal: new AbortController().signal };
  const both = async (name: string, input: any) => {
    const [rust, node] = [await filesystem(name, input, ctx, helper), await filesystem(name, input, ctx, null)];
    assert.deepEqual(rust, node, `${name} ${JSON.stringify(input)}`);
    return rust;
  };

  for (const pattern of ['needle', '^needle$', 'NEEDLE|Needle', '\\d{3}', '\\w+ needle', 'n.edle', '\\bword\\b', 'é', '😀', '[^a-z]needle', 'x{3}needle',
    '(?=needle)', '(n)\\1', '[[:alpha:]]', '\\u{41}', 'needle$'])
    for (const path of ['a', 'many', 'bin', 'a/unicode.txt', '.'])
      await both('grep', { pattern, path });
  assert.match((await both('grep', { pattern: 'needle', path: 'a' })).output, /a\/b\/c\/deep.txt:2: needle at depth/);
  assert.equal((await both('grep', { pattern: 'needle', path: 'big' })).output, 'File exceeds 2000000-byte inspection budget');
  const globs = ['**/*.txt', '*.txt', 'a/*', 'a/**', '**/*.{md,bin}', 'A/*.TXT', 'a/*.TXT', '**/.env', '.*', '**/file-?.txt', 'many/file-1*', '**/b/**/*.txt',
    'link-*/**', 'node_modules/**', '{a,bin}/**/*', '**', '[ab]/*.txt', '!(a)/*', 'a/{b,}/**', '**/**/deep.txt'];
  for (const pattern of globs) {
    await both('glob', { pattern });
    await both('grep', { pattern: 'needle', path: '.', glob: pattern });
  }
  assert.match((await both('glob', { pattern: '**/*.md' })).output, /^a\/needle-notes\.md$/);
  for (const q of ['needle', 'NEEDLE', 'a/b', 'file-1', './a', 'deep.txt', 'zzz'])
    await both('project_files', { kind: 'search', path: '.', q });
  for (const q of ['needle', 'É', 'école', 'arabic', 'zzz'])
    assert.ok((await both('project_files', { kind: 'content', path: '.', q })).view);
  assert.deepEqual((await both('project_files', { kind: 'content', path: '.', q: 'large file match' })).view, {
    matches: [{ path: 'wide/searchable.txt', line: 70_001, text: 'Large file match' }], capped: true,
  });
  const preview = (await filesystem('project_files', { kind: 'file', path: 'wide/searchable.txt' }, ctx)).view;
  assert.ok(preview && 'text' in preview && preview.text?.endsWith('Large file match\n') && !preview.truncated);

  const policy = await protection(ctx), { source } = await profile([root], null, [], undefined, policy, helper);
  const run = spawnSync('/usr/bin/sandbox-exec', ['-p', source, helper], { input: ['kind', 'grep', 'target', root + '/a', 'base', root, 'q', 'needle', ...policy.readPatterns.flatMap(r => ['r', r])].join('\0') });
  assert.equal(run.status, 0, 'the searcher itself answered, inside the read-only sandbox: ' + run.stderr);
  const content = spawnSync('/usr/bin/sandbox-exec', ['-p', source, helper], { input: ['kind', 'content-v2', 'target', root, 'base', root, 'q', 'large file match', ...policy.readPatterns.flatMap(r => ['r', r])].join('\0') });
  assert.equal(content.status, 0, String(content.stderr));
  assert.deepEqual(JSON.parse(String(content.stdout)).matches, [{ path: 'wide/searchable.txt', line: 70_001, text: 'Large file match' }]);
});
