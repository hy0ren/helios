import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pdfPage } from '../src/harness/upload-preview.ts';
import { uploadPdfFixture } from '../../app/tests/fixtures/upload-pdf.mjs';

test('PDF thumbnail renders synthetic first page in the sandbox', { skip: process.platform !== 'darwin' }, async () => {
  const {png,pages} = await pdfPage('fixture.PDF', Readable.from([uploadPdfFixture()]),{helperPath:'/nonexistent/helios-pdf-preview'});
  assert.equal(pages,undefined);
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  assert.ok(png.readUInt32BE(16)>png.readUInt32BE(20),'renders the landscape first page instead of the portrait second page');
  assert.ok(png.length > 100);
});

test('PDF thumbnail rejects invalid inputs and cancellation', { skip: process.platform !== 'darwin' }, async () => {
  await assert.rejects(pdfPage('fixture.txt', Readable.from([uploadPdfFixture()])), /Not a PDF/);
  await assert.rejects(pdfPage('fixture.pdf', Readable.from([Buffer.from('not pdf')])), /Invalid PDF/);
  await assert.rejects(pdfPage('fixture.pdf', Readable.from([Buffer.alloc(10 * 1024 * 1024 + 1)])), /size limit/);
  await assert.rejects(pdfPage('fixture.pdf', Readable.from([uploadPdfFixture()]), {signal:AbortSignal.abort()}), { name: 'AbortError' });
});

const hasCompiler = process.platform==='darwin' && spawnSync('/usr/bin/xcode-select',['-p'],{stdio:'ignore'}).status===0;
test('native PDF renderer returns different pages and a page count', {skip:!hasCompiler},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-pdf-helper-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const built=spawnSync('/bin/bash',['tools/pdf-preview/build.sh',dir],{encoding:'utf8',timeout:30_000});
  assert.equal(built.status,0,built.stderr);
  const helperPath=join(dir,'helios-pdf-preview');
  const show=page=>pdfPage('fixture.pdf',Readable.from([uploadPdfFixture()]),{helperPath,page});
  const first=await show(1), second=await show(2);
  assert.equal(first.pages,2);
  assert.equal(second.pages,2);
  assert.ok(first.png.readUInt32BE(16)>first.png.readUInt32BE(20));
  assert.ok(second.png.readUInt32BE(16)<second.png.readUInt32BE(20));
  await assert.rejects(show(3),/does not exist/);
});
