import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeliosReply } from '../src/helios-reply.ts';

test('thread mission digest reports linked project checks without exposing output', async () => {
  let modelCalls=0;
  const chat={async *stream(){ modelCalls++; yield {event:'text',data:{t:'unexpected'}}; }};
  const memory={command:async()=>null,recall:async()=>[]};
  const mission={title:'Repair project',status:'active',updatedAt:'2030-01-01',origin:{channel:'dm-helios',thread:'m-one'},
    links:[{type:'session',ref:'chat-one'}],tasks:[],summary:{done:0,total:2,next:'Review changes'}};
  const checks=async(id:string)=>{ assert.equal(id,'chat-one'); return [{verified:true,attempts:[{state:'failed',output:'PRIVATE OUTPUT'}, {state:'passed',output:'PRIVATE OUTPUT'}],stopReason:'Repair verified.'}]; };
  const reply=(createHeliosReply as any)(chat,memory,undefined,async()=>[mission],checks);
  const result=await reply('mission status','dm-helios',true,{history:[],thread:'m-one'});
  assert.match(result,/Repair verified/i); assert.match(result,/2 attempts/i); assert.doesNotMatch(result,/PRIVATE OUTPUT/);
  assert.equal(modelCalls,0);
  assert.match(await reply('mission status','dm-helios',true,{history:[],thread:'m-other'}),/No missions/);
});
