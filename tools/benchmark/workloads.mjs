#!/usr/bin/env node
// Synthetic fixtures only; no paths from the user's vault or projects are read.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { commitId } from '../../brain/src/harness/git-checkout.ts';
import { Index } from '../../brain/src/index-db.ts';
import { buildMap } from '../../brain/src/map.ts';
import { filteredRows } from '../../brain/src/activity-filter.ts';
import { browseFolders, createFolderIndex } from '../../brain/src/harness/folders.ts';
import { filesystem } from '../../brain/src/harness/tools/filesystem.ts';

const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-benchmark-')));
const helper = name => resolve('tools', name, 'bin', `helios-${name}`);
const result = [];
async function measure(name, run, check = () => {}) {
  await run();
  const times = [];
  for (let i = 0; i < 3; i++) { const start = performance.now(); const value = await run(); times.push(performance.now() - start); check(value); }
  times.sort((a,b)=>a-b); result.push({workload:name, median_ms:+times[1].toFixed(2), samples_ms:times.map(n=>+n.toFixed(2))});
}
try {
  const index = new Index(':memory:');
  const notes = Array.from({length:3000}, (_,i)=>({path:`Knowledge/Note-${i}.md`, fm:{id:`n${i}`,title:`Note ${i}`,type:'note',sensitivity:'cloud',source:{kind:'user',ref:'fixture'}}, body:`fixture topic${i%50} common text [[Note-${(i+1)%3000}]]`}));
  await measure('document indexing, 3000 notes', () => { for (const n of notes) index.upsertNote(n); });
  await measure('document retrieval, one FTS query', () => index.search('topic17'), rows => assert(rows.length));
  await measure('search ranking, 200 candidates', () => index.matches(['topic17','common'],200), rows => assert.equal(rows.length,200));
  await measure('knowledge graph, 3000 nodes and links', () => buildMap(index), graph => assert.equal(graph.nodes.length,3000));
  const log=join(root,'events.jsonl'), marker=JSON.stringify({type:'run',agent:'Helios',title:'Harness tool step',outcome:'done'})+'\n';
  const keep=JSON.stringify({type:'approval',title:'Fixture',outcome:'need',at:'2026-01-01T00:00:00Z',id:'fixture'})+'\n';
  await writeFile(log, marker.repeat(30000)+keep.repeat(100));
  const fallback=await filteredRows([log],'activity',join(root,'missing'));
  if(existsSync(helper('activity-filter'))) {
    assert.deepEqual(await filteredRows([log],'activity',helper('activity-filter')),fallback);
    await measure('activity filter, Rust plus Node validation',()=>filteredRows([log],'activity',helper('activity-filter')),r=>assert.equal(r.length,100));
  }
  await measure('activity filter, Node fallback',()=>filteredRows([log],'activity',join(root,'missing')),r=>assert.equal(r.length,100));
  const bytes=Buffer.from(marker.repeat(30000)+keep.repeat(100));
  await measure('log gzip, synthetic buffer',()=>gzipSync(bytes),r=>assert(r.length));
  const a=join(root,'before.txt'),b=join(root,'after.txt');
  await writeFile(a,Array.from({length:100000},(_,i)=>`line ${i} baseline`).join('\n'));
  await writeFile(b,Array.from({length:100000},(_,i)=>`line ${i} ${i%1000?'baseline':'modified'}`).join('\n'));
  await measure('git diff --no-index, 100000 lines',()=>spawnSync('/usr/bin/git',['diff','--no-index','--',a,b],{encoding:'utf8',maxBuffer:8*1024*1024}),r=>assert.equal(r.status,1));
  // Same NUL-separated format and validation as gitReview. No checkout or Git history writes.
  const history=Array.from({length:10000},(_,i)=>i.toString(16).padStart(40,'0')+'\0'+'2026-10-01\0Fixture '+i+'\0').join('');
  await measure('history parsing proxy, 10000 git log records',()=>{
    const fields=history.split('\0'), commits=[];
    for(let i=0;i+2<fields.length;i+=3) {
      if(commitId.test(fields[i])) commits.push({id:fields[i],date:fields[i+1],subject:fields[i+2]});
    }
    return commits;
  },r=>{assert.equal(r.length,10000);assert.equal(r.at(-1).subject,'Fixture 9999');});
  const files=[];
  for(let i=0;i<400;i++){const dir=join(root,'tree',`group-${Math.floor(i/20)}`,`folder-${i}`);await mkdir(dir,{recursive:true});const file=join(dir,`file-${i}.txt`);await writeFile(file,`fixture search needle ${i}\n`.repeat(20));files.push(file);}
  const tree=join(root,'tree');
  await measure('duplicate detection proxy, SHA-256 of 400 files',async()=>{const {readFile}=await import('node:fs/promises');return Promise.all(files.map(async f=>createHash('sha256').update(await readFile(f)).digest('hex')));},r=>assert.equal(r.length,400));
  // The dependency graph is synthetic; Helios has no repository dependency analyzer yet.
  const edges=Array.from({length:10000},(_,i)=>[i,(i+1)%10000]);
  await measure('dependency graph proxy, build adjacency for 10000 edges',()=>{const m=new Map();for(const [a,b] of edges){const v=m.get(a)||[];v.push(b);m.set(a,v);}return m;},r=>assert.equal(r.size,10000));
  await measure('folder picker, Node bounded walk',()=>browseFolders(tree,[],undefined,'folder-3'),r=>assert(r.folders.length));
  if(existsSync(helper('folder-index'))) {
    const fi=createFolderIndex(tree,[],helper('folder-index'));
    await measure('folder index, fresh Rust process',()=>createFolderIndex(tree,[],helper('folder-index')).folders(),r=>assert(r?.length));
    await fi.folders();await measure('folder picker, warm Rust index',()=>browseFolders(tree,[],undefined,'folder-3',fi),r=>assert(r.folders.length));
  }
  if(process.platform==='darwin' && existsSync(helper('file-search'))) {
    const ctx={cwd:tree,dirs:[],signal:new AbortController().signal}, input={kind:'content',path:'.',q:'needle'};
    const rust=await filesystem('project_files',input,ctx,helper('file-search')), node=await filesystem('project_files',input,ctx,null);
    assert.deepEqual(rust,node);
    await measure('file search, Rust helper',()=>filesystem('project_files',input,ctx,helper('file-search')));
    await measure('file search, Node worker',()=>filesystem('project_files',input,ctx,null));
  }
  console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,fixture:'synthetic; warm cache; one warmup and three measured runs',results:result},null,2));
} finally { await rm(root,{recursive:true,force:true}); }
