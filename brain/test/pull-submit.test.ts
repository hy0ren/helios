import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { reviewAttempts, reviewInput } from '../src/harness/pull-submit.ts';

test('pull review attempts are exclusive, and a restart preserves unknown or posted results',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-pr-submissions-'));
  try {
    const key='a'.repeat(64), first=reviewAttempts(dir), second=reviewAttempts(dir);
    const concurrent=await Promise.allSettled([first.reserve(key),second.reserve(key)]);
    assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);
    await assert.rejects(reviewAttempts(dir).reserve(key),/may have been sent/);
    await first.posted(key,45);
    assert.equal(await reviewAttempts(dir).reserve(key),45);
    const refused='b'.repeat(64);
    assert.equal(await second.reserve(refused),null);
    await second.rejected(refused);
    assert.equal(await reviewAttempts(dir).reserve(refused),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('review submission validates scope and normalizes the exact requested payload',()=>{
  const input={link:'https://github.com/fixture/example/pull/5',revision:'a'.repeat(40)+'.'+'b'.repeat(40),
    body:' Comment ',event:'COMMENT',notes:['d'.repeat(64),'c'.repeat(64)]};
  assert.deepEqual(reviewInput(input),{...input,body:'Comment',notes:input.notes.toSorted()});
  assert.throws(()=>reviewInput({...input,event:'MERGE'}),/Invalid/);
  assert.throws(()=>reviewInput({...input,notes:['unscoped']}),/Invalid/);
  assert.throws(()=>reviewInput({...input,body:'   '}),/Enter a review summary/);
});
