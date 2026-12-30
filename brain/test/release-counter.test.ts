import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promote, history } from '../../tools/release/ledger.mjs';

async function fixture(t: import('node:test').TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'release-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  return {dir, archive:join(dir,'archive'), catalog:join(dir,'catalog')};
}
function candidate(i:number) {
  return {version:'1.0.'+i,revision:i.toString(16).padStart(40,'0'),source:i.toString(16).padStart(64,'0'),
    notes:{improvements:['Change '+i],fixes:[],known:[]}};
}
test('promotions are persistent, sequential and idempotent, including old builds after rollback',async t=>{
  const paths=await fixture(t);
  assert.deepEqual(await history(paths.catalog),[]);
  assert.equal((await promote(paths,candidate(1))).number,1);
  assert.equal((await promote(paths,candidate(2))).number,2);
  assert.equal((await promote(paths,candidate(1))).number,1);
  await assert.rejects(promote(paths,{...candidate(3),version:'1.0.2'}),/version/i);
  assert.equal((await promote(paths,candidate(3))).number,3);
  assert.deepEqual((await history(paths.catalog)).map(r=>r.number),[1,2,3]);
});
test('concurrent writers cannot consume duplicate numbers or allocate twice for the same source',async t=>{
  const paths=await fixture(t);
  const results=await Promise.all(Array.from({length:12},()=>promote(paths,candidate(1))));
  assert.deepEqual([...new Set(results.map(r=>r.number))],[1]);
  const both=await Promise.allSettled([promote(paths,candidate(2)),promote(paths,candidate(3))]);
  const rows=await history(paths.archive);
  assert.equal(rows.length,1+both.filter(x=>x.status==='fulfilled').length);
  assert.deepEqual(rows.map(r=>r.number), rows.map((_,i)=>i+1));
  assert.equal(rows.at(-1)?.version,'1.0.3');
});
test('recover interrupted publication, missing checkout records and reinstall without reusing a number',async t=>{
  const paths=await fixture(t);
  await promote(paths,candidate(1));
  await promote(paths,candidate(2));
  await unlink(join(paths.catalog,'2.json'));
  await writeFile(join(paths.archive,'.interrupted.tmp'),'half');
  await promote(paths,candidate(3));
  assert.deepEqual(await history(paths.catalog),await history(paths.archive));
  await rm(paths.archive,{recursive:true});
  assert.equal((await promote(paths,candidate(4))).number,4);
  assert.equal((await history(paths.archive)).length,4);
});
test('stop on missing or conflicting records, malformed versions and notes',async t=>{
  const paths=await fixture(t);
  await assert.rejects(promote(paths,{...candidate(1),version:'not semver'}));
  await assert.rejects(promote(paths,{...candidate(1),notes:{fixes:[{}]}}));
  await promote(paths,candidate(1));
  const file=join(paths.catalog,'1.json');
  const text=await readFile(file,'utf8');
  await writeFile(file,text.replace('Change 1','Change 2'));
  await assert.rejects(promote(paths,candidate(2)),/conflict|corrupt/i);
  await mkdir(join(paths.dir,'bad'));
  await writeFile(join(paths.dir,'bad','2.json'),text);
  await assert.rejects(history(join(paths.dir,'bad')),/gap|corrupt/i);
});
