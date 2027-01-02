import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, symlink, readdir, writeFile, chmod, lstat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FOLDERS, Vault } from '../src/vault.ts';

const fm = { id: 'a', type: 'note', sensitivity: 'cloud' as const, source: { kind: 'user' as const, ref: 'x' } };
const mk = async () => new Vault(join(await mkdtemp(join(tmpdir(), 'vault-')), 'Helios'));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('write/read round-trips, created kept, updated changes', async () => {
  const v = await mk();
  const a = await v.write('Knowledge/a.md', { ...fm, extra: [1, 2] }, 'hello\n\nworld\n');
  await sleep(5);
  const b = await v.write('Knowledge/a.md', fm, 'again');
  const r = await v.read('Knowledge/a.md');
  assert.equal(r.body, 'again');
  assert.equal(r.fm.created, a.fm.created);
  assert.notEqual(r.fm.updated, a.fm.updated);
  assert.deepEqual(r.fm, b.fm);
  assert.deepEqual((await v.read('Knowledge/a.md')).fm.source, fm.source);
});

test('resolve refuses escapes, absolute paths and symlinks out', async () => {
  const v = await mk();
  await v.ensureLayout();
  await symlink(tmpdir(), join(v.root, 'Knowledge', 'link'));
  await symlink('/tmp/nonexistent-helios-x', join(v.root, 'Knowledge', 'dangling'));
  await writeFile(join(v.root, 'Knowledge', 'f.md'), 'x');
  for (const p of ['../x.md', '/etc/passwd', 'Knowledge/../../x.md', 'Knowledge/link/x.md', 'Knowledge/link', 'Knowledge/dangling'])
    await assert.rejects(v.resolve(p), /Outside Helios folder/, p);
  assert.equal(await v.resolve('Knowledge/new/n.md'), join(v.root, 'Knowledge/new/n.md'));
  await v.resolve('Knowledge/f.md');
});

for (const kind of ['file', 'ancestor']) {
  test(`resolve retries ${kind} appearing after a missing realpath`, async () => {
    const v = await mk();
    await v.ensureLayout();
    const appeared = join(v.root, 'Knowledge', kind);
    let calls = 0;
    v.hooks.afterMissingRealpath = async (abs) => {
      if (abs !== appeared) return;
      calls++;
      if (kind === 'file') await writeFile(abs, 'complete');
      else await mkdir(abs);
    };
    const rel = `Knowledge/${kind}${kind === 'ancestor' ? '/new.md' : ''}`;
    assert.equal(await v.resolve(rel), join(v.root, rel));
    assert.equal(calls, 1);
  });
}

test('resolve still refuses outside and dangling symlinks appearing after a missing realpath', async () => {
  for (const kind of ['outside', 'dangling']) {
    for (const descendant of ['', '/new.md']) {
      const v = await mk();
      await v.ensureLayout();
      const outside = await mkdtemp(join(tmpdir(), 'vault-outside-'));
      const appeared = join(v.root, 'Knowledge', 'link');
      let calls = 0;
      v.hooks.afterMissingRealpath = async (abs) => {
        if (abs !== appeared) return;
        calls++;
        await symlink(kind === 'outside' ? outside : join(outside, 'missing'), abs);
      };
      await assert.rejects(v.resolve(`Knowledge/link${descendant}`), /Outside Helios folder/);
      assert.equal(calls, 1);
    }
  }
});

test('write validates required frontmatter', async () => {
  const v = await mk();
  for (const k of ['id', 'type', 'sensitivity', 'source'])
    await assert.rejects(v.write('Knowledge/b.md', { ...fm, [k]: undefined } as never, ''), new RegExp(`^Error: Invalid frontmatter: ${k}$`));
  await assert.rejects(v.write('Knowledge/b.md', { ...fm, sensitivity: 'x' } as never, ''), /Invalid frontmatter: sensitivity/);
});

test('read of bad YAML throws Invalid frontmatter; list sorts, is flat, md only', async () => {
  const v = await mk();
  await v.write('Projects/b.md', fm, 'b');
  await v.write('Projects/a.md', fm, 'a');
  await v.write('Projects/sub/c.md', fm, 'c');
  await writeFile(join(v.root, 'Projects', 'n.txt'), 'x');
  assert.deepEqual((await v.list('Projects')).map((n) => n.path), ['Projects/a.md', 'Projects/b.md']);
  assert.deepEqual(await v.list('Nope'), []);
  await writeFile(join(v.root, 'Projects', 'bad.md'), '---\n: : [\n---\nx');
  await assert.rejects(v.read('Projects/bad.md'), /^Error: Invalid frontmatter/);
  await assert.rejects(v.list('Projects'), /^Error: Invalid frontmatter/);
});

test('ensureLayout creates all folders and is idempotent', async () => {
  const v = await mk();
  await v.ensureLayout();
  await v.ensureLayout();
  for (const f of Object.keys(FOLDERS)) assert.ok((await readdir(join(v.root, f))) !== undefined);
});

test('concurrent writes leave exactly one complete version', async () => {
  const v = await mk();
  const ins = ['A'.repeat(50000), 'B'.repeat(50000)];
  await Promise.all(ins.map((b) => v.write('Knowledge/c.md', fm, b)));
  assert.ok(ins.includes((await v.read('Knowledge/c.md')).body));
  assert.deepEqual(await readdir(join(v.root, 'Knowledge')), ['c.md']);
  assert.ok((await readFile(join(v.root, 'Knowledge/c.md'), 'utf8')).startsWith('---\n'));
});

test('sensitivityFor: own, override, default, fallback', async () => {
  const v = await mk();
  assert.equal(await v.sensitivityFor('Pillars/Financial/x.md'), 'local');
  assert.equal(await v.sensitivityFor('Calendar/2026/x.md'), 'summary');
  assert.equal(await v.sensitivityFor('Other/x.md'), 'cloud');
  for (const dir of ['Missions','Meetings','Scenarios','Intelligence','Decisions','Monitoring','Continuity']) {
    assert.equal(await v.sensitivityFor('System/'+dir+'/x.md'),'local',dir);
  }
  await mkdir(join(v.root, 'System'), { recursive: true });
  await writeFile(join(v.root, 'System/Sensitivity.md'), `---\nid: s\ntype: s\nfolders:\n  Calendar: local\n  Projects/Secret: local\n---\n`);
  assert.equal(await v.sensitivityFor('Calendar/x.md'), 'local');
  assert.equal(await v.sensitivityFor('Projects/Secret/x.md'), 'local');
  assert.equal(await v.sensitivityFor('Projects/x.md'), 'cloud');
  await v.write('Projects/y.md', { ...fm, sensitivity: 'local' }, '');
  assert.equal(await v.sensitivityFor('Projects/y.md'), 'local');
});

test('sensitivityFor: Pillars/Social is local by default, and an override still wins', async () => {
  const v = await mk(); await v.ensureLayout();
  await v.write('Pillars/Social/open.md', fm, '');
  await mkdir(join(v.root, 'Pillars/Social'), { recursive: true });
  await writeFile(join(v.root, 'Pillars/Social/bare.md'), '---\nid: bare\ntype: note\n---\n');
  const levels = async () => [await v.sensitivityFor('Pillars/Social/open.md'), await v.sensitivityFor('Pillars/Social/bare.md')];
  assert.deepEqual(await levels(), ['local', 'local']);
  await v.write('System/Sensitivity.md', { ...fm, folders: { 'Pillars/Social': 'cloud' } }, '');
  assert.deepEqual(await levels(), ['cloud', 'local'], 'a note with no level stays local');
});

test('sensitivityFor: a note with no level of its own is local, wherever it is', async () => {
  const v = await mk();
  await mkdir(join(v.root, 'Projects'), { recursive: true });
  await writeFile(join(v.root, 'Projects/bare.md'), '---\nid: bare\ntype: note\n---\nhi');
  assert.equal(await v.sensitivityFor('Projects/bare.md'), 'local');
  assert.equal(await v.sensitivityFor('Projects/new.md'), 'cloud', 'a note not written yet takes its folder\'s level');
});

test('sensitivityFor: strictest of own and folder', async () => {
  const v = await mk();
  await v.write('People/p.md', { ...fm, sensitivity: 'cloud' }, '');
  assert.equal(await v.sensitivityFor('People/p.md'), 'local');
  await v.write('Calendar/c.md', { ...fm, sensitivity: 'cloud' }, '');
  assert.equal(await v.sensitivityFor('Calendar/c.md'), 'summary');
  await v.write('Projects/s.md', { ...fm, sensitivity: 'summary' }, '');
  assert.equal(await v.sensitivityFor('Projects/s.md'), 'summary');
});

test('sensitivityFor: errors propagate / bad yaml is local / canonical paths', async () => {
  const v = await mk();
  await assert.rejects(v.sensitivityFor('../x.md'), /Outside Helios folder/);
  for (const p of ['./Pillars/Financial/x.md', 'Pillars//Financial/x.md', 'Knowledge/../People/x.md'])
    assert.equal(await v.sensitivityFor(p), 'local', p);
  for (const p of ['people/x.md', 'PILLARS/financial/x.md']) assert.equal(await v.sensitivityFor(p), 'local', p);
  await mkdir(join(v.root, 'Projects'), { recursive: true });
  await writeFile(join(v.root, 'Projects/bad.md'), '---\n: : [\n---\n');
  assert.equal(await v.sensitivityFor('Projects/bad.md'), 'local');
  await mkdir(join(v.root, 'System'), { recursive: true });
  await writeFile(join(v.root, 'System/Sensitivity.md'), '---\n: : [\n---\n');
  assert.equal(await v.sensitivityFor('Knowledge/x.md'), 'local');
  await chmod(join(v.root, 'System/Sensitivity.md'), 0);
  if (process.getuid?.() !== 0) await assert.rejects(v.sensitivityFor('Knowledge/x.md'), /EACCES/);
});

test('write: broken existing note throws and is untouched; tmp symlink not followed', async () => {
  const v = await mk();
  await mkdir(join(v.root, 'Knowledge'), { recursive: true });
  await writeFile(join(v.root, 'Knowledge/bad.md'), '---\n: : [\n---\nkeep');
  await assert.rejects(v.write('Knowledge/bad.md', fm, 'new'), /^Error: Invalid frontmatter/);
  assert.ok((await readFile(join(v.root, 'Knowledge/bad.md'), 'utf8')).endsWith('keep'));
  assert.deepEqual((await readdir(join(v.root, 'Knowledge'))), ['bad.md']);
});

test('write: tmp symlink not followed; tmp removed when rename fails', async () => {
  const v = await mk();
  await v.ensureLayout();
  const dir = join(v.root, 'Knowledge');
  const target = join(dir, 'victim.txt');
  await writeFile(target, 'orig');
  const tmp = join(dir, 'fixed.tmp');
  await symlink(target, tmp);
  const v2 = new Vault(v.root, { tmpName: () => tmp });
  await assert.rejects(v2.write('Knowledge/n.md', fm, 'x'), /EEXIST/);
  assert.equal(await readFile(target, 'utf8'), 'orig');
  assert.equal((await lstat(tmp)).isSymbolicLink(), true); // not ours: left alone
  await unlink(tmp);
  // real rename failure: target path becomes a directory after the tmp write
  const v3 = new Vault(v.root, { tmpName: () => tmp, beforeRename: (abs) => mkdir(abs) });
  await assert.rejects(v3.write('Knowledge/d.md', fm, 'x'));
  assert.deepEqual((await readdir(dir)).sort(), ['d.md', 'victim.txt']);
});

test('list can step over unreadable notes, naming each one; by default it still refuses', async () => {
  const v = new Vault(join(await mkdtemp(join(tmpdir(), 'vault-')), 'Helios')); await v.ensureLayout();
  await v.write('Chats/good.md', { id: 'good', type: 'chat', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } }, 'ok');
  await writeFile(join(v.root, 'Chats/bad.md'), 'no frontmatter here');
  await assert.rejects(v.list('Chats'), /Invalid frontmatter/);
  const bad: string[] = [];
  assert.deepEqual((await v.list('Chats', p => bad.push(p))).map(n => n.fm.id), ['good']); assert.deepEqual(bad, ['Chats/bad.md']);
});
