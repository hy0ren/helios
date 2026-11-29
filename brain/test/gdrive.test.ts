import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { createGdrive } from '../src/connectors/gdrive.ts';

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-gdrive-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  t.after(() => rm(dir, { recursive: true, force: true }));
  return vault;
}
function fakeDrive(files: any[]) {
  const calls: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input)); calls.push(u.pathname + u.search);
    assert.equal(u.origin, 'https://www.googleapis.com'); assert.equal(init?.redirect, 'error');
    assert.equal((init?.headers as any).authorization, 'Bearer tok');
    const exp = /\/files\/([\w-]+)\/export$/.exec(u.pathname);
    if (exp) return new Response(`﻿${files.find(f => f.id === exp[1]).text}\r\n`);
    assert.match(u.searchParams.get('q')!, /mimeType='application\/vnd.google-apps.document' and trashed=false/);
    const start = Number(u.searchParams.get('pageToken') ?? 0), slice = files.slice(start, start + 1);
    return Response.json({ files: slice.map(({ text, ...f }) => f), ...(start + 1 < files.length ? { nextPageToken: String(start + 1) } : {}) });
  };
  return { calls, fetcher };
}

test('Google Docs sync as local-only text, across pages; only changed Docs are exported again; removed Docs go', async t => {
  const vault = await fixture(t);
  const files = [{ id: 'd1', name: 'Race plan', modifiedTime: '2026-11-01T00:00:00Z', text: 'Week 1\r\nEasy miles' }, { id: 'd2', name: 'Solace/brief', modifiedTime: '2026-11-02T00:00:00Z', text: 'Brand' }];
  const g = fakeDrive(files), drive = createGdrive({ token: async () => 'tok', fetch: g.fetcher });
  await drive.definition.sync({ vault } as any);
  const plan = await vault.read('Google Drive/Race plan.md');
  assert.equal(plan.body, 'Week 1\nEasy miles\n'); assert.equal(plan.fm.sensitivity, 'local'); assert.equal(plan.fm.link, 'https://docs.google.com/document/d/d1');
  assert.ok(await vault.read('Google Drive/Solace-brief.md'));

  files[1] = { ...files[1], modifiedTime: '2026-11-03T00:00:00Z', text: 'Brand v2' }; g.calls.length = 0;
  await drive.definition.sync({ vault } as any);
  assert.deepEqual(g.calls.filter(c => c.includes('/export')), ['/drive/v3/files/d2/export?mimeType=text%2Fplain']);
  assert.equal((await vault.read('Google Drive/Solace-brief.md')).body, 'Brand v2\n');

  files.splice(0, 1); await drive.definition.sync({ vault } as any);
  assert.deepEqual((await vault.list('Google Drive')).map(n => n.path), ['Google Drive/Solace-brief.md']);
});

test('no Drive permission asks for a Google reconnect; other errors stay generic', async t => {
  const vault = await fixture(t);
  await assert.rejects(createGdrive({ token: async () => 'tok', fetch: async () => Response.json({}, { status: 403 }) }).definition.sync({ vault } as any),
    e => e instanceof NeedsSignIn && /Reconnect Google/.test(e.need ?? ''));
  await assert.rejects(createGdrive({ token: async () => 'tok', fetch: async () => Response.json({}, { status: 500 }) }).definition.sync({ vault } as any), /Drive answered 500/);
  await createGdrive({ token: async () => 'tok', fetch: async () => Response.json({ files: [{ id: '../x', name: 'bad', modifiedTime: 'x' }] }) }).definition.sync({ vault } as any);
  assert.deepEqual(await vault.list('Google Drive'), [], 'an id that is not a Drive id is never fetched or written');
});
