import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRecords } from '../src/map-records.ts';

test('owner Map joins saved links without copying text, arbitrary file references or missing chats', () => {
  const graph = connectRecords({nodes:[
    {kind:'project',id:'p',title:'App',path:'Projects/App.md'},
    {kind:'note',title:'Planning',path:'Calendar/e.md'},
  ],links:[],hidden:[]}, {
    missions:[{id:'m',title:'Launch',links:[{type:'project',ref:'p'},{type:'chat',ref:'absent'},{type:'file',ref:'private.txt'}]}],
    decisions:[{id:'d',text:'Go ahead',links:[{type:'mission',ref:'m'},{type:'evidence',ref:'private.txt'}]}],
    meetings:[{id:'meeting-1',title:'Planning',event:'e'}],
    events:[{id:'e',provenance:{ref:'Calendar/e.md'}}]
  }, {added:[['System/Decisions/d.md','Calendar/e.md']],hidden:[]});
  assert.deepEqual(graph.links,[[2,0,'linked'],[3,2,'linked'],[4,1,'linked'],[3,1,'added']]);
  assert.doesNotMatch(JSON.stringify(graph),/absent|private.txt/);
  assert.equal(graph.nodes.length,5);
});
