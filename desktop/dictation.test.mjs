import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transcribe } from './dictation.mjs';
const wav = () => { const a = new Uint8Array(46), v = new DataView(a.buffer); for (const [s,o] of [['RIFF',0],['WAVE',8],['fmt ',12],['data',36]]) for(let i=0;i<s.length;i++)a[o+i]=s.charCodeAt(i); v.setUint32(4,38,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,2,true);return a; };
test('dictation uses only fixed loopback Whisper and returns bounded editable text', async()=>{
 let called=0;
 assert.equal(await transcribe(wav(), async(url, options)=>{ called++;assert.equal(url,'http://127.0.0.1:4120/inference');assert.equal(options.redirect,'error');assert.equal(options.body.get('file').type,'audio/wav');return Response.json({text:'  Continue my project  '}); }), 'Continue my project');
 assert.equal(called,1);
});
test('dictation falls back to local Voicebox when whisper-server is down', async()=>{
 const urls=[];
 assert.equal(await transcribe(wav(), async(url)=>{ urls.push(url); if(url.includes(':4120/'))throw Error('refused'); return Response.json({text:' hi ',duration:1}); }), 'hi');
 assert.deepEqual(urls,['http://127.0.0.1:4120/inference','http://127.0.0.1:17493/transcribe']);
});
test('reject malformed or oversized audio before any connection', async()=>{
 const deny=()=>{throw Error('must not connect')};
 for (const audio of [null,new Uint8Array(50),new Uint8Array(2_000_001)])await assert.rejects(transcribe(audio,deny), /audio/i);
});
test('unavailable local service and malformed/oversized transcripts fail clearly',async()=>{
 await assert.rejects(transcribe(wav(),async()=>{throw Error('refused')}),/whisper-server/);
 await assert.rejects(transcribe(wav(),async()=>Response.json({text:'x'.repeat(200001)})),/transcript/i);
 await assert.rejects(transcribe(wav(),async()=>new Response('bad',{status:500})),/transcription/i);
});
