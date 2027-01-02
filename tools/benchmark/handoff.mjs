// Compare the old collection scan with the primary-key lookup. In-memory fixtures only.
import assert from 'node:assert/strict';
import { Index } from '../../brain/src/index-db.ts';

const db = new Index(':memory:');
for (let n=0;n<3000;n++) db.upsert('chats',{id:'chat-'+n, messages:[{text:'sample '.repeat(512)}],provenance:{ref:'Chats/'+n+'.md'}});
const id='chat-2987';
for (const [name,get] of [
  ['list',()=>db.list('chats').find(c=>c.id===id).provenance.ref],
  ['notePath',()=>db.notePath('chats',id)]
]) {
  const times=[];
  for(let i=0;i<20;i++) {
    const start=performance.now();
    assert.equal(get(),'Chats/2987.md');
    if(i) times.push(performance.now()-start);
  }
  console.log(name,'median ms',times.sort((a,b)=>a-b)[9].toFixed(3));
}
