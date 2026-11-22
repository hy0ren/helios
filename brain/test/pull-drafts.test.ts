import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedLines, pullDraftStore } from '../src/harness/pull-drafts.ts';

test('review anchors follow hunk coordinates and reject incomplete patches',()=>{
  const patch=['@@ -12,3 +20,3 @@ edit',' context','---looks like a header','+++also a change',' end',
    '@@ -30,0 +39 @@','+new','\\ No newline at end of file',''].join('\n');
  assert.deepEqual(changedLines(patch),[
    {side:'left',line:13,row:2},{side:'right',line:21,row:3},{side:'right',line:39,row:6}
  ]);
  assert.deepEqual(changedLines('@@ -1 +1,2 @@\n-old\n+new'),[]);
  assert.deepEqual(changedLines('@@ -0,0 +0,1 @@\n+invalid'),[]);
  assert.deepEqual(changedLines('@@ -1 +1 @@\n-old\n+new\n+extra'),[]);
});

test('drafts survive reopening the store, with independent chats and revisions',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'helios-review-draft-'));
  try{
    const link='https://github.com/helios/example/pull/1';
    const draft={revision:'a'.repeat(40)+'.'+'b'.repeat(40),path:'new.txt',previous:'old.txt',
      side:'right' as const,line:2,text:'Review this'};
    const newer={...draft,revision:'a'.repeat(40)+'.'+'c'.repeat(40)};
    await pullDraftStore(dir).save('chat-one',link,draft);
    const reopened=pullDraftStore(dir);
    assert.deepEqual(await reopened.list('chat-one',link),[draft]);
    assert.deepEqual(await reopened.list('chat-two',link),[]);
    await reopened.save('chat-one',link,newer);
    await reopened.save('chat-one',link,{...draft,text:'Edited draft'});
    assert.deepEqual(await reopened.list('chat-one',link),[newer,{...draft,text:'Edited draft'}]);
    await reopened.save('chat-one',link,{...draft,text:''});
    assert.deepEqual(await reopened.list('chat-one',link),[newer]);
  }finally{await rm(dir,{recursive:true,force:true});}
});
