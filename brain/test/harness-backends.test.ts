import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';
import { cloudTurn, parseProposal } from '../src/harness/backends/cloud.ts';
import { localHistory } from '../src/harness/backends/local.ts';
import type { HarnessContext } from '../src/harness/session.ts';
import { createContext } from '../src/harness/backends/context.ts';
import { writeFile } from 'node:fs/promises';
import { createTools, type Tool } from '../src/harness/tools/index.ts';

const sse = (events: unknown[]) => events.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
const delta = (d: object) => ({ choices: [{ delta: d }] });

async function fakeModel(t: any, replies: (string | Buffer)[][], seen: any[] = [], headers: Record<string, string> = {}) {
  let i = 0;
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c; seen.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'text/event-stream', ...headers });
    for (const chunk of replies[Math.min(i, replies.length - 1)]) res.write(chunk);
    i++; res.end();
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as any).port}`;
}
const fakeTool = (name: string, risk: Tool['risk'], result: { output: string; sensitivity?: 'cloud' | 'local' } = { output: 'file contents' }, calls: unknown[] = []): Tool => ({
  name, description: name, risk, schema: { type: 'object', properties: { path: { type: 'string' } } },
  preflight: async () => {}, run: async input => { calls.push(input); return { ok: true, ...result }; },
});
const permissions = { check: async (tool: Tool) => tool.risk === 'read' ? 'allow' as const : 'ask' as const };

const fakeFree = (base: string, signal = new AbortController().signal) => ({ stream: <T, R>(attempt: (e: any) => AsyncGenerator<T, R>, picked?: (n: string) => void | Promise<void>) => (async function* () { const it = attempt({ name: 'Groq', base, model: 'm', account: 'a', key: 'k', signal }), first = await it.next(); await picked?.('Groq'); if (first.done) return first.value; yield first.value; return yield* it; })() });

async function fixture(t: any, o: { url?: string; omlx?: string; tools: Tool[]; claude?: any; codex?: any; capped?: boolean; context?: boolean; free?: string; freeSignal?: AbortSignal; coderOnly?: boolean; capabilities?: any }) {
  const dir = await mkdtemp(join(tmpdir(), 'harness-backends-'));
  const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
  const hits: string[] = [];
  const caps = { capped: () => !!o.capped, hit: (target: string) => { hits.push(target); } };
  const harness = await createHarness({ vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: dir,
    runTool: createDispatcher({ tools: o.tools, permissions }),
    backendFactory: createBackendFactory({ models: { url: (role: string) => o.coderOnly && role !== 'coder' ? null : o.url ?? null,
      ...(o.omlx ? { endpoint: (_role: string, _id?: string, opts?: { llamaOnly?: boolean }) => opts?.llamaOnly ? o.url ?? null : { runtime: 'omlx' as const, baseUrl: o.omlx!, modelId: 'studio/deepseek', key: async () => null } } : {}) },
      ...(o.free ? { free: fakeFree(o.free, o.freeSignal) } : {}), caps, tools: o.tools, internet: async () => true, claude: o.claude, codex: o.codex, ...(o.capabilities ? { capabilities: o.capabilities } : {}), ...(o.context ? { context: createContext({ vault }) } : {}) }) });
  t.after(async () => { await harness.close(); await rm(dir, { recursive: true, force: true }); });
  return { dir, harness, hits, vault };
}
async function settle(h: any, id: string) {
  for (const end = Date.now() + 15_000; Date.now() < end;) { if (h.events(id).some((e: any) => e.t === 'done') && h.get(id).state === 'idle') return h.events(id); await new Promise(r => setTimeout(r, 5)); }
  throw Error('timeout');
}
async function settleTurn(h: any, id: string, turnId: string) {
  for (const end = Date.now() + 15_000; Date.now() < end;) { if (h.events(id).some((e: any) => e.turnId === turnId && e.t === 'status' && e.state === 'idle')) return h.events(id); await new Promise(r => setTimeout(r, 5)); }
  throw Error('timeout');
}
const provider = (replies: string[], prompts: string[] = []) => async function* (opts: { prompt: string }) {
  prompts.push(opts.prompt); const reply = replies[Math.min(prompts.length - 1, replies.length - 1)];
  yield { kind: 'text' as const, text: reply }; yield { kind: 'done' as const };
};

test('fresh model requests carry bounded project history and the full new prompt', async () => {
  const current = 'New request: ' + '¿'.repeat(45_000);
  const history: HarnessContext['history'] = [
    { role: 'user', text: 'Original goal: preserve the public API' },
    { role: 'assistant', text: 'Old output: ' + '🚀'.repeat(30_000) },
    { role: 'user', text: 'Recent request: test the existing endpoint' },
    { role: 'assistant', text: '', toolCall: { id: 'old-call', name: 'test', input: { raw: 'old-private-tool-arguments' } } },
    { role: 'tool', text: 'Three tests passed', toolCallId: 'old-call', name: 'test' },
    { role: 'assistant', text: 'This is the partial reply before interruption' },
  ];
  const ctx = { history, signal: new AbortController().signal, getSensitivity: () => 'cloud' } as HarnessContext;
  const prompts: string[] = [];
  for await (const _ of cloudTurn(provider(['{"final":"done"}'], prompts), [], 'Project instructions', ctx, current)) {}
  assert.ok(prompts[0].endsWith('Daniel: ' + current));
  assert.ok(Buffer.byteLength(prompts[0].slice(0,-current.length)) < 65_000);
  assert.match(prompts[0], /Original goal:[\s\S]*Recent request:[\s\S]*Three tests passed[\s\S]*partial reply/);
  assert.match(prompts[0], /history was shortened/i);
  assert.doesNotMatch(prompts[0], /old-private-tool-arguments|\uFFFD/);

  const local = localHistory(ctx, 'Project instructions', current);
  assert.deepEqual(local.at(-1), { role: 'user', content: current });
  const retained = JSON.stringify(local.slice(0,-1));
  assert.ok(Buffer.byteLength(retained) < 25_000);
  assert.match(retained, /Original goal:[\s\S]*Recent request:[\s\S]*Three tests passed[\s\S]*partial reply/);
  assert.doesNotMatch(retained, /old-private-tool-arguments|tool_calls|\uFFFD/);
});

test('switching project providers uses the saved conversation and keeps the new request intact', async t => {
  const prompts: string[] = [];
  const reported = 'Earlier partial work ' + '🛰️'.repeat(19_000);
  const f = await fixture(t, { tools: [],
    claude: provider([JSON.stringify({ final: reported })]),
    codex: provider(['{"final":"Finished on Codex"}'], prompts),
  });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'plan' });
  const original = 'Keep the public API compatible';
  await f.harness.send(id, original);
  await settle(f.harness,id);
  await f.harness.update(id,{ backend: 'Codex' });
  const input = 'Continue on Codex with this complete request ' + 'ä'.repeat(40_000);
  const { turnId } = await f.harness.send(id,input);
  for (let i=0; i<200 && !f.harness.events(id).some(e=>e.t==='status' && e.state==='idle' && e.turnId===turnId); i++) {
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(prompts.length,1);
  assert.match(prompts[0], /Keep the public API compatible[\s\S]*Earlier partial work/);
  assert.ok(prompts[0].includes(reported), 'under the window’s limit nothing is shortened');
  assert.ok(prompts[0].endsWith('Daniel: ' + input));
  assert.ok(f.harness.events(id).some(e=>e.t==='text' && e.v===reported), 'the source conversation is retained in full');
});

test('a model can find an omitted detail in its own project chat through the dispatcher', async t => {
  const tools = createTools().filter(tool => tool.name === 'read_project_history');
  assert.equal(tools.length,1,'the history tool is registered with the production harness tools');
  const phrase = 'lost detail: API names are case sensitive';
  const prompts: string[] = [];
  const codex = provider(['',   // its summary fails, so the history is shortened to fit
    '{"tool":{"name":"read_project_history","input":{"query":"lost detail"}}}',
    '{"final":"Used earlier context"}',
  ],prompts);
  const f = await fixture(t, { tools, codex,
    claude: provider([JSON.stringify({ final: 'Old reply ' + 'x'.repeat(150_000) + phrase })]),
  });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'plan' });
  await f.harness.send(id,'Preserve compatibility');
  await settle(f.harness,id);
  await f.harness.update(id,{ backend:'Codex', autoCompact:32_000 });
  const { turnId } = await f.harness.send(id,'Check the old API detail before implementing');
  for (let i=0; i<300 && !f.harness.events(id).some(e=>e.t==='status' && e.state==='idle' && e.turnId===turnId); i++) {
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(prompts.length,3);
  prompts.shift();
  assert.match(prompts[0], /history was shortened[\s\S]*read_project_history/i);
  assert.ok(!prompts[0].includes(phrase));
  assert.ok(prompts[1].includes(phrase));
  const result = f.harness.events(id).find(e=>e.turnId===turnId && e.t==='tool_result');
  assert.deepEqual(result?.t==='tool_result' && [result.ok,result.summary],[true,'Project history results']);
});

test('a project reference offers on-demand lookup through the managed cloud dispatcher', async t => {
  const phrase = 'Linked launch date is March 19';
  const prompts: string[] = [];
  let chat = '';
  const codex = async function* ({prompt}: {prompt:string}) {
    prompts.push(prompt);
    yield {kind:'text',text:prompts.length===1
      ? JSON.stringify({tool:{name:'read_linked_project_history',input:{chat,query:'launch date'}}})
      : '{"final":"Confirmed launch date"}'};
    yield {kind:'done'};
  };
  const tools = createTools().filter(tool=>tool.name==='read_linked_project_history');
  const f = await fixture(t,{tools,codex,claude:provider([JSON.stringify({final:phrase})])});
  chat = (await f.harness.create({cwd:f.dir,backend:'Claude',mode:'plan'})).id;
  await f.harness.send(chat,'Record the decision');
  await settle(f.harness,chat);
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  const {turnId} = await f.harness.send(id,'Check @chat:'+chat,undefined,false,[chat]);
  const events = await settle(f.harness,id);
  assert.equal(prompts.length,2);
  assert.match(prompts[0],/read_linked_project_history/);
  assert.ok(!prompts[0].includes(phrase));
  assert.ok(prompts[1].includes(phrase));
  const result = events.find(e=>e.t==='tool_result'&&e.turnId===turnId);
  assert.deepEqual(result?.t==='tool_result'&&[result.ok,result.summary],[true,'Linked project history results']);
});

test('history made local during a lookup reaches only the local fallback', async t => {
  const requests: unknown[] = [], prompts: string[] = [];
  const url = await fakeModel(t, [[sse([delta({content:'Used the detail locally'})])]], requests);
  const phrase = 'private detail: retain the original type signature';
  const codex = async function* ({prompt}: {prompt:string}) {
    if (prompt.includes('You write the summary')) { yield {kind:'error',message:'offline'}; return; }
    prompts.push(prompt);
    await f.vault.write('System/Sensitivity.md', {
      id:'sensitivity', type:'settings', sensitivity:'local', source:{kind:'user',ref:'fixture'}, folders:{Chats:'local'},
    }, '');
    yield {kind:'text',text:'{"tool":{"name":"read_project_history","input":{"query":"private detail"}}}'};
    yield {kind:'done'};
  };
  const f = await fixture(t, { url, codex, tools:createTools().filter(tool => tool.name==='read_project_history'),
    claude: provider([JSON.stringify({final:'Old reply '+ 'x'.repeat(150_000) + phrase})]),
  });
  const {id} = await f.harness.create({cwd:f.dir,backend:'Claude',mode:'plan'});
  await f.harness.send(id,'Preserve compatibility');
  await settle(f.harness,id);
  await f.harness.update(id,{backend:'Codex',autoCompact:32_000});
  const {turnId} = await f.harness.send(id,'Check the old type signature');
  const events = await settle(f.harness,id);
  assert.equal(prompts.length,1);
  assert.ok(!prompts[0].includes(phrase));
  assert.equal(requests.length,1);
  assert.ok(JSON.stringify(requests[0]).includes(phrase));
  assert.equal(f.harness.get(id)?.sensitivity,'local');
  assert.ok(events.some(e=>e.turnId===turnId && e.t==='text' && e.v==='Used the detail locally'));
});

test('steering refreshes a managed turn before acting on the model’s stale proposal', async t => {
  const prompts: string[] = [], calls: unknown[] = [];
  const first = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const codex = async function* ({prompt}: {prompt:string}) {
    prompts.push(prompt);
    if (prompts.length===1) {first.resolve();await release.promise;}
    yield {kind:'text',text:prompts.length===1 ? '{"tool":{"name":"read_file","input":{"path":"old.txt"}}}' : '{"final":"Followed the new direction"}'};
    yield {kind:'done'};
  };
  const f = await fixture(t, {tools:[fakeTool('read_file','read',undefined,calls)],codex});
  const {id} = await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  const {turnId} = await f.harness.send(id,'Review old.txt');
  await first.promise;
  try {
    assert.equal(await f.harness.steer(id,'00000000-0000-0000-0000-000000000000','Wrong turn',false),false);
    assert.equal(await f.harness.steer(id,turnId,'Local-only text',true),false);
    const steering = f.harness.steer(id,turnId,'Ignore that file and summarize',false);
    await f.harness.cancelQueued(id,turnId);
    release.resolve();
    assert.equal(await steering,true);
  } finally {release.resolve();}
  const events = await settle(f.harness,id);
  assert.deepEqual(calls,[]);
  assert.equal(prompts.length,2);
  assert.match(prompts[1],/Ignore that file and summarize/);
  assert.deepEqual(events.filter(e=>e.t==='steer').map(e=>[e.turnId,e.v]),[[turnId,'Ignore that file and summarize']]);
  assert.equal(await f.harness.steer(id,turnId,'Too late',false),false);
});

test('a queued message can steer the active turn exactly once', {timeout:10_000}, async t => {
  const started=Promise.withResolvers<void>(), release=Promise.withResolvers<void>(), prompts:string[]=[];
  const codex = async function* ({prompt}: {prompt:string}) {
    prompts.push(prompt);
    if (prompts.length===1) {started.resolve();await release.promise;}
    yield {kind:'text',text:'{"final":"Finished"}'};
    yield {kind:'done'};
  };
  const f=await fixture(t,{tools:[],codex});
  const {id}=await f.harness.create({cwd:f.dir,backend:'Codex',mode:'plan'});
  const {turnId}=await f.harness.send(id,'Initial request');
  await started.promise;
  try {
    const queued=await f.harness.send(id,'Queued direction');
    const steering=f.harness.steerQueued(id,turnId,queued.turnId);
    await f.harness.cancelQueued(id,turnId);
    release.resolve();
    assert.equal(await steering,true);
    const events=await settle(f.harness,id);
    assert.equal(prompts.length,2);
    assert.match(prompts[1],/Queued direction/);
    assert.ok(events.some(e=>e.t==='steer'&&e.turnId===turnId&&e.queuedTurnId===queued.turnId));
    assert.ok(!events.some(e=>e.turnId===queued.turnId&&e.t==='done'));
    assert.equal(await f.harness.cancelQueued(id,queued.turnId),false);
    await f.harness.close();
    const recovered=await createHarness({vault:f.vault,index:new Index(':memory:'),log:new EventLog(f.vault),dataDir:f.dir});
    try {assert.deepEqual(recovered.events(id),events);}
    finally {await recovered.close();}
  } finally {release.resolve();}
});

test('local steering stays local and carries the stricter sensitivity forward', {timeout:10_000}, async t => {
  const first = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const prompts: any[] = [];
  const server = createServer(async (req,res)=>{
    let body = '';
    for await (const part of req) body+=part;
    prompts.push(JSON.parse(body));
    if(prompts.length===1){first.resolve();await release.promise;}
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end(sse([delta({content:prompts.length===1?'Initial response':'Updated response'})]));
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{release.resolve();server.close();});
  const url=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  const f=await fixture(t,{url,tools:[]});
  const {id}=await f.harness.create({cwd:f.dir,backend:'Local coder',mode:'plan'});
  const {turnId}=await f.harness.send(id,'Review the fixture');
  await first.promise;
  try {
    const steering=f.harness.steer(id,turnId,'Use the private note',true);
    // A second mutation waits behind the steering registration without waiting for delivery.
    await f.harness.cancelQueued(id,turnId);
    release.resolve();
    assert.equal(await steering,true);
  } finally { release.resolve(); }
  const events=await settle(f.harness,id);
  assert.deepEqual(prompts[1].messages.at(-1),{role:'user',content:'Use the private note'});
  assert.equal(f.harness.get(id).sensitivity,'local');
  await assert.rejects(f.harness.update(id,{backend:'Codex'}),/local session/i);
  assert.equal(events.filter(e=>e.t==='steer').length,1);
});

test('Claude sign-in guidance reaches headless harness sessions', async t => {
  const message = 'Claude is not signed in. Run claude auth login in Terminal on the Mac, then retry.';
  const f = await fixture(t, { tools: [], claude: async function*() { yield { kind: 'error', message }; } });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' });
  await f.harness.send(id, 'hello');
  const events = await settle(f.harness, id);
  assert.ok(events.some((e: any) => e.t === 'error' && e.message === message), JSON.stringify(events));
});

test('local tool round trip: fragmented arguments and split UTF-8 become call, result and final text', async t => {
  const calls: unknown[] = [], seen: any[] = [];
  const first = sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'read_file', arguments: '{"pa' } }] }), delta({ tool_calls: [{ index: 0, function: { arguments: 'th":"a.txt"}' } }] })]);
  const final = Buffer.from(sse([delta({ content: 'Read it — café' })]));
  const split = final.indexOf(Buffer.from('é')) + 1;
  const url = await fakeModel(t, [[first], [final.subarray(0, split), final.subarray(split)]], seen);
  const f = await fixture(t, { url, tools: [fakeTool('read_file', 'read', undefined, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default' });
  const { turnId } = await f.harness.send(id, 'read a.txt');
  const events = (await settle(f.harness, id)).filter((e: any) => e.turnId === turnId);
  assert.deepEqual(events.filter((e: any) => ['tool_call', 'tool_result', 'text'].includes(e.t)).map((e: any) => e.t), ['tool_call', 'tool_result', 'text']);
  assert.deepEqual(calls, [{ path: 'a.txt' }]); assert.equal(events.find((e: any) => e.t === 'text').v, 'Read it — café');
  assert.equal(events.find((e: any) => e.t === 'done').outcome, 'success');
  assert.equal(seen[1].messages.at(-1).role, 'tool'); assert.equal(seen[1].messages.at(-1).content, 'file contents');
  assert.ok(seen[0].tools.some((x: any) => x.function.name === 'read_file'));
});

test('oMLX project turns keep the model ID, thinking and tool history, and switch to llama for private results', async t => {
  const seen: any[] = [], llama: any[] = [], calls: unknown[] = [];
  const step = (id: string, name: string, reasoning: string) => sse([delta({ reasoning_content: reasoning,
    tool_calls: [{ index: 0, id, function: { name, arguments: '{}' } }] }), { choices: [], usage: { prompt_tokens: 3, completion_tokens: 2 } }]);
  const omlx = await fakeModel(t, [[step('one', 'public_read', 'check first')], [step('two', 'private_read', 'check again')]], seen);
  const url = await fakeModel(t, [[sse([delta({ content: 'Completed locally' })])]], llama);
  const f = await fixture(t, { url, omlx, tools: [fakeTool('public_read', 'read', { output: 'PUBLIC_FIXTURE' }, calls), fakeTool('private_read', 'read', { output: 'PRIVATE_FIXTURE', sensitivity: 'local' }, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default', thinking: false });
  await f.harness.send(id, 'Read the details');
  const events = await settle(f.harness, id);
  assert.equal(events.find((e: any) => e.t === 'done').outcome, 'success');
  assert.equal(seen.length, 2);
  assert.ok(seen.every(r => r.model === 'studio/deepseek' && r.chat_template_kwargs.enable_thinking === false));
  assert.equal(seen[1].messages.at(-2).reasoning_content, 'check first');
  assert.equal(seen[1].messages.at(-1).tool_call_id, 'one');
  assert.doesNotMatch(JSON.stringify(seen), /PRIVATE_FIXTURE/);
  assert.equal(llama.length, 1);
  assert.match(JSON.stringify(llama[0]), /PRIVATE_FIXTURE/);
  assert.equal(llama[0].model, undefined);
  assert.equal(llama[0].messages.at(-2).reasoning_content, undefined);
  assert.equal(f.harness.get(id)?.sensitivity, 'local');
});

test('a saved project chat classified local cannot send to oMLX', async t => {
  const seen: unknown[] = [], omlx = await fakeModel(t, [[sse([delta({ content: 'unexpected' })])]], seen);
  const f = await fixture(t, { omlx, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default' });
  await f.vault.write('System/Sensitivity.md', { id: 'sensitivity', type: 'settings', sensitivity: 'local', source: { kind: 'user', ref: 'fixture' }, folders: { Chats: 'local' } }, '');
  await f.harness.send(id, 'PRIVATE_HISTORY');
  const events = await settle(f.harness, id);
  assert.equal(seen.length, 0);
  assert.ok(events.some(e => e.t === 'error' && /needs a running llama\.cpp/.test(e.message)));
});

test('40 executed steps stop the turn with Step limit reached', async t => {
  const url = await fakeModel(t, [[sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'read_file', arguments: '{}' } }] })])]]);
  const calls: unknown[] = []; const f = await fixture(t, { url, tools: [fakeTool('read_file', 'read', undefined, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local general', mode: 'default' }); await f.harness.send(id, 'loop');
  const events = await settle(f.harness, id);
  assert.equal(calls.length, 40); assert.ok(events.some((e: any) => e.t === 'error' && e.message === 'Step limit reached'));
  assert.equal(events.find((e: any) => e.t === 'done').outcome, 'error');
});

test('malformed oMLX tool proposals count against the turn limit without running a tool', async t => {
  const seen: unknown[] = [], calls: unknown[] = [];
  const invalid = sse([delta({ tool_calls: [{ index: 0, id: 'invalid', function: { name: 'read_file', arguments: '{' } }] })]);
  const omlx = await fakeModel(t, [...Array.from({ length: 41 }, () => [invalid]), [sse([delta({ content: 'unexpected' })])]], seen);
  const f = await fixture(t, { omlx, tools: [fakeTool('read_file', 'read', undefined, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local general', mode: 'default' });
  await f.harness.send(id, 'Read the file');
  const events = await settle(f.harness, id);
  assert.equal(calls.length, 0);
  assert.equal(seen.length, 41);
  assert.ok(events.some(e => e.t === 'error' && e.message === 'Step limit reached'));
});

test('cloud proposals run through Helios: tool calls map to events and a write waits for Daniel', async t => {
  const prompts: string[] = [], calls: unknown[] = [];
  const claude = provider(['{"tool":{"name":"write_file","input":{"path":"b.txt"}}}', '{"final":"Wrote b.txt"}'], prompts);
  const f = await fixture(t, { tools: [fakeTool('write_file', 'write', { output: 'ok' }, calls)], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'write b');
  for (let i = 0; i < 200 && f.harness.get(id).state !== 'waiting'; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(calls.length, 0); const pending = f.harness.events(id).find((e: any) => e.t === 'permission');
  assert.equal(pending.name, 'write_file'); await f.harness.permission(id, pending.id, 'allow');
  const events = await settle(f.harness, id);
  assert.deepEqual(calls, [{ path: 'b.txt' }]); assert.equal(events.find((e: any) => e.t === 'text').v, 'Wrote b.txt');
  assert.ok(prompts[1].includes('Tool result (ok): ok')); assert.ok(!prompts[0].includes('Tool result'));
});

test('a private tool result switches to local before the next cloud call, and later turns never spawn Claude', async t => {
  const prompts: string[] = [];
  const claude = provider(['{"tool":{"name":"read_file","input":{"path":"Financial/x.md"}}}'], prompts);
  const url = await fakeModel(t, [[sse([delta({ content: 'Handled locally' })])]]);
  const f = await fixture(t, { url, tools: [fakeTool('read_file', 'read', { output: 'PRIVATE BALANCE', sensitivity: 'local' })], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'check');
  let events = await settle(f.harness, id);
  assert.equal(prompts.length, 1); assert.ok(!prompts.join('').includes('PRIVATE BALANCE'));
  assert.deepEqual(events.filter((e: any) => e.t === 'backend').map((e: any) => e.target), ['claude', 'local-general']);
  assert.equal(events.find((e: any) => e.t === 'text').v, 'Handled locally'); assert.equal(f.harness.get(id).sensitivity, 'local');
  await f.harness.send(id, 'again'); events = await settle(f.harness, id);
  await new Promise(r => setTimeout(r, 50));
  assert.equal(prompts.length, 1);
});

test('print mode refuses asked operations without a prompt, and plan mode keeps the denial after final text', async t => {
  const calls: unknown[] = [];
  const codex = provider(['{"tool":{"name":"write_file","input":{"path":"c.txt"}}}', '{"final":"Could not write"}']);
  const f = await fixture(t, { tools: [fakeTool('write_file', 'write', { output: 'ok' }, calls)], codex });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Codex', mode: 'default', noninteractive: true } as any); await f.harness.send(id, 'write c');
  const events = await settle(f.harness, id);
  assert.equal(calls.length, 0); assert.ok(!events.some((e: any) => e.t === 'permission'));
  const done = events.find((e: any) => e.t === 'done'); assert.equal(done.outcome, 'permission_denied'); assert.deepEqual(done.deniedTools, ['write_file']);
});

test('Auto at its cloud limit falls back locally with the reason; explicit choice waits on limit', async t => {
  const capped = async function* () { yield { kind: 'error' as const, message: 'usage limit', cap: { resetsAt: '2030-01-01T00:00:00Z' } }; };
  const url = await fakeModel(t, [[sse([delta({ content: 'local answer' })])]]);
  const f = await fixture(t, { url, tools: [], codex: capped, claude: capped });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' }); await f.harness.send(id, 'hi');
  const events = await settle(f.harness, id);
  assert.deepEqual(f.hits, ['codex']); assert.equal(events.filter((e: any) => e.t === 'backend').at(-1).reason, 'Codex is at its limit');
  assert.equal(events.find((e: any) => e.t === 'text').v, 'local answer');
  const explicit = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(explicit.id, 'hi');
  assert.ok((await settle(f.harness, explicit.id)).some((e: any) => e.t === 'error' && e.message === 'Waiting on limit'));
});

test('only a complete, known JSON proposal can execute', () => {
  const tools = [{ name: 'bash' }];
  assert.deepEqual(parseProposal('{"tool":{"name":"bash","input":{"command":"ls"}}}', tools), { tools: [{ name: 'bash', input: { command: 'ls' } }] });
  assert.deepEqual(parseProposal('I will run it now.\n{"tool":{"name":"bash","input":{"command":"ls"}}}', tools), { tools: [{ name: 'bash', input: { command: 'ls' } }] });
  assert.deepEqual(parseProposal('Checking.\n```json\n{"tool":{"name":"bash","input":{"command":"ls"}}}\n```', tools), { tools: [{ name: 'bash', input: { command: 'ls' } }] });
  assert.deepEqual(parseProposal('{"tool":{"name":"bash","input":{"command":"ls"}', tools), { tools: [{ name: 'bash', input: { command: 'ls' } }] });
  assert.deepEqual(parseProposal('Running it.\n\n{"tool":{"name":"bash","input":{"command":"ls","timeout_s":60}}', tools), { tools: [{ name: 'bash', input: { command: 'ls', timeout_s: 60 } }] });
  const read = { name: 'read_file' }, both = [...tools, read];
  assert.deepEqual(parseProposal('{"say":"Reading both files.","tools":[{"name":"read_file","input":{"path":"a"}},{"name":"bash","input":{"command":"ls"}}]}', both),
    { say: 'Reading both files.', tools: [{ name: 'read_file', input: { path: 'a' } }, { name: 'bash', input: { command: 'ls' } }] });
  // One bad call in a batch means none run; batches are capped.
  assert.ok('final' in parseProposal('{"tools":[{"name":"read_file","input":{"path":"a"}},{"name":"rm","input":{}}]}', both));
  assert.ok('final' in parseProposal(JSON.stringify({ tools: Array.from({ length: 9 }, () => ({ name: 'bash', input: { command: 'ls' } })) }), both));
  assert.ok('final' in parseProposal('{"tool":{"name":"bash","input":{}},"tools":[{"name":"bash","input":{}}]}', both));
  for (const text of ['{"tool":{"name":"rm","input":{}}}', '{"tool":{"name":"bash","input":{"command":"ls"', '{"tool":{"name":"bash","input":{"command":"ls"}}}}', 'Example:\n{"tool":{"name":"bash","input":{"command":"ls"}}}\nThat is how it looks.', 'Sure, running {"tool":{"name":"bash","input":{}}}', '{"tool":{"name":"bash","input":{},"risk":"read"}}'])
    assert.ok('final' in parseProposal(text, tools), text);
});

test('HELIOS.md and AGENTS.md in the folder reach the system prompt', async t => {
  const seen: any[] = []; const url = await fakeModel(t, [[sse([delta({ content: 'ok' })])]], seen);
  const f = await fixture(t, { url, tools: [], context: true });
  await writeFile(join(f.dir, 'HELIOS.md'), 'Run tests with npm test.'); await writeFile(join(f.dir, 'AGENTS.md'), 'Never commit.');
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default' }); await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.match(seen[0].messages[0].content, /Run tests with npm test\./); assert.match(seen[0].messages[0].content, /Never commit\./);
});

test('@note: on a Financial note flips the session to local before any cloud call', async t => {
  const prompts: string[] = []; const claude = provider(['{"final":"cloud"}'], prompts);
  const seen: any[] = []; const url = await fakeModel(t, [[sse([delta({ content: 'local' })])]], seen);
  const f = await fixture(t, { url, tools: [], claude, context: true });
  await f.vault.write('Pillars/Financial/budget.md', { id: 'budget', type: 'note', sensitivity: 'local', source: { kind: 'user', ref: 'budget' } }, 'BALANCE 1234');
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'summarize @note:budget');
  const events = await settle(f.harness, id);
  assert.equal(prompts.length, 0); assert.equal(events.find((e: any) => e.t === 'backend').target, 'local-coder'); assert.match(events.find((e: any) => e.t === 'backend').reason, /stays on the Studio/);
  assert.match(seen[0].messages[0].content, /BALANCE 1234/); assert.equal(f.harness.get(id).sensitivity, 'local');
});

test('@note: on a note with no level flips the session to local before any cloud call', async t => {
  const prompts: string[] = []; const claude = provider(['{"final":"cloud"}'], prompts);
  const url = await fakeModel(t, [[sse([delta({ content: 'local' })])]], []);
  const f = await fixture(t, { url, tools: [], claude, context: true });
  await mkdir(join(f.vault.root, 'Projects'), { recursive: true });
  await writeFile(join(f.vault.root, 'Projects/bare.md'), '---\nid: bare\ntype: note\n---\nUNMARKED');
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'summarize @note:bare');
  await settle(f.harness, id);
  assert.equal(prompts.length, 0); assert.equal(f.harness.get(id).sensitivity, 'local');
});

test('a batched reply runs every call in one model round; older tool output is trimmed in later prompts', async t => {
  const prompts: string[] = [], calls: unknown[] = [];
  const big = 'x'.repeat(5000);
  const replies = ['{"say":"Reading three files.","tools":[{"name":"read_file","input":{"path":"a"}},{"name":"read_file","input":{"path":"b"}},{"name":"read_file","input":{"path":"c"}}]}',
    ...Array.from({ length: 6 }, (_, i) => `{"tool":{"name":"read_file","input":{"path":"n${i}"}}}`), '{"final":"Done."}'];
  const claude = provider(replies, prompts);
  const f = await fixture(t, { tools: [fakeTool('read_file', 'read', { output: big }, calls)], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'read them');
  const events = await settle(f.harness, id);
  assert.equal(calls.length, 9); assert.equal(prompts.length, 8, 'three reads cost one model call');
  assert.match(events.filter((e: any) => e.t === 'text').map((e: any) => e.v).join(''), /^Reading three files\.\nDone\.$/);
  const last = prompts.at(-1)!;
  assert.match(last, /more characters trimmed/); assert.ok(last.length < 9 * 5000, 'the prompt stays bounded');
});

test('the brief tells the model its mode; plan mode asks for a plan, not changes', async t => {
  const prompts: string[] = []; const claude = provider(['{"final":"Plan: ..."}'], prompts);
  const f = await fixture(t, { tools: [], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'plan' }); await f.harness.send(id, 'refactor'); await settle(f.harness, id);
  assert.match(prompts[0], /Read-only/); assert.match(prompts[0], /concrete plan/); assert.match(prompts[0], new RegExp(f.dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('switching models mid-turn applies from the next turn; mode changes still wait', async t => {
  let release!: () => void; const gate = new Promise<void>(r => { release = r; });
  const seen: string[] = [];
  const claude = async function* (opts: { prompt: string }) { seen.push('claude'); await gate; yield { kind: 'text' as const, text: '{"final":"from claude"}' }; yield { kind: 'done' as const }; };
  const codex = async function* () { seen.push('codex'); yield { kind: 'text' as const, text: '{"final":"from codex"}' }; yield { kind: 'done' as const }; };
  const f = await fixture(t, { tools: [], claude, codex });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'one');
  for (let i = 0; i < 200 && !seen.length; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal((await f.harness.update(id, { backend: 'Codex' })).backend, 'Codex');
  await assert.rejects(f.harness.update(id, { mode: 'plan' }), /mode or folders/);
  release(); await settle(f.harness, id);
  await f.harness.send(id, 'two');
  for (let i = 0; i < 400 && f.harness.events(id).filter((e: any) => e.t === 'done').length < 2; i++) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(seen, ['claude', 'codex']);
  assert.deepEqual(f.harness.events(id).filter((e: any) => e.t === 'text').map((e: any) => e.v), ['from claude', 'from codex']);
});

test('project memory is not read through a working folder swapped for a link', async () => {
  const { mkdir, rename, symlink, writeFile, realpath } = await import('node:fs/promises');
  const root = await realpath(await mkdtemp(join(tmpdir(), 'helios-mem-'))), cwd = join(root, 'project'), outside = join(root, 'outside');
  await mkdir(cwd); await mkdir(outside); await writeFile(join(outside, 'CLAUDE.md'), 'OUTSIDE MEMORY');
  await rename(cwd, join(root, 'old')); await symlink(outside, cwd);
  const ctx = createContext({ vault: { list: async () => [], read: async () => { throw new Error('none'); }, sensitivityFor: async () => 'cloud' } as never });
  assert.ok(!(await ctx({ cwd, dirs: [] } as never, { updateSensitivity: async () => {} } as never, 'hi')).includes('OUTSIDE MEMORY'));
});

test('project file references with mention-like names stay literal', async () => {
  const listed: string[] = [];
  const context = createContext({vault:{list:async folder=>{listed.push(folder);return [];},
    read:async ()=>{throw Error('Unexpected note');},sensitivityFor:async ()=>'cloud'}});
  const result = await context({cwd:'/never-a-project'} as never,{} as never,
    'Read `./one @note:private.md`, then `` ./two ` @project:private.md ``. Also @briefing');
  assert.deepEqual(listed,['Briefings/Daily']);
  assert.equal(result,'(@briefing was not found in the vault.)');
});

test('a refused tool call still shows in the transcript as a failed call', async () => {
  const emitted: any[] = [];
  const ctx = { session: { cwd: '/x', dirs: [], mode: 'default' }, emit: async (e: any) => { emitted.push(e); }, denied: () => {}, updateSensitivity: async () => {}, waitPermission: async () => 'deny' } as never;
  const outside = createDispatcher({ tools: [fakeTool('read_file', 'read')], permissions: { check: async () => { throw new Error('Outside the working folder'); } } });
  assert.deepEqual(await outside('read_file', { path: '/etc/passwd' }, ctx), { ok: false, output: 'Outside the working folder' });
  const denied = createDispatcher({ tools: [fakeTool('bash', 'exec')], permissions });
  assert.equal((await denied('bash', { command: 'rm -rf x' }, ctx)).ok, false);
  assert.deepEqual(emitted.map(e => [e.t, e.name ?? e.summary, e.ok]), [
    ['tool_call', 'read_file', undefined], ['tool_result', 'Outside the working folder', false],
    ['tool_call', 'bash', undefined], ['tool_result', 'Permission denied: bash', false]]);
});

test('falling back to local mid-turn keeps the tool calls and results already done in that turn', async t => {
  const seen: any[] = [];
  const claude = provider(['{"tool":{"name":"read_file","input":{"path":"Financial/x.md"}}}']);
  const url = await fakeModel(t, [[sse([delta({ content: 'Handled locally' })])]], seen);
  const f = await fixture(t, { url, tools: [fakeTool('read_file', 'read', { output: 'PRIVATE BALANCE', sensitivity: 'local' })], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default' }); await f.harness.send(id, 'check');
  await settle(f.harness, id);
  const msgs = seen[0].messages;
  assert.ok(msgs.some((m: any) => m.role === 'assistant' && m.tool_calls?.[0]?.function.name === 'read_file'), 'the call');
  assert.ok(msgs.some((m: any) => m.role === 'tool' && m.content === 'PRIVATE BALANCE'), 'its result');
  assert.equal(msgs.at(-1).role, 'user');
});

test('Free runs Helios tools', async t => {
  const calls: unknown[] = [];
  const first = sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] })]);
  const free = await fakeModel(t, [[first], [sse([delta({ content: 'free answer' })])]]);
  const f = await fixture(t, { free, tools: [fakeTool('read_file', 'read', undefined, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' }); await f.harness.send(id, 'read');
  const events = await settle(f.harness, id);
  assert.deepEqual(calls, [{ path: 'a.txt' }]); assert.equal(events.find((e: any) => e.t === 'text').v, 'free answer');
  const b = events.find((e: any) => e.t === 'backend' && e.reason === 'Free · Groq'); assert.equal(b.target, 'free');
  assert.equal(events.filter((e: any) => e.t === 'backend' && e.reason?.startsWith('Free · ')).length, 1);
});

test('a Free window names the model its router used', async t => {
  const free = await fakeModel(t, [[sse([delta({ content: 'routed answer' })])]], [], { 'x-routed-via': 'ovh/gpt-oss-120b' });
  const f = await fixture(t, { free, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' }); await f.harness.send(id, 'hi');
  const events = await settle(f.harness, id);
  assert.ok(events.some((e: any) => e.t === 'backend' && e.reason === 'Free · Groq · ovh/gpt-oss-120b'), JSON.stringify(events.filter((e: any) => e.t === 'backend')));
});

test('a turn on Free cannot open or ask windows', async t => {
  const calls: unknown[] = [], seen: any[] = [];
  const first = sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'open_session', arguments: '{"task":"go"}' } }] })]);
  const free = await fakeModel(t, [[first], [sse([delta({ content: 'ok' })])]], seen);
  const f = await fixture(t, { free, tools: [fakeTool('open_session', 'read', undefined, calls), fakeTool('read_file', 'read')] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' }); await f.harness.send(id, 'open one');
  const events = await settle(f.harness, id);
  assert.equal(calls.length, 0); assert.equal(events.find((e: any) => e.t === 'done').outcome, 'success');
  assert.ok(!seen[0].tools.some((x: any) => x.function.name === 'open_session')); assert.ok(seen[0].tools.some((x: any) => x.function.name === 'read_file'));
  assert.equal(seen[1].messages.at(-1).content, "A turn on Free can't open or ask windows.");
});

test('a loaded local coder counts as local in project windows', async t => {
  const url = await fakeModel(t, [[sse([delta({ content: 'coder answer' })])]]);
  const f = await fixture(t, { url, coderOnly: true, capped: true, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' }); await f.harness.send(id, 'hi');
  let events = await settle(f.harness, id);
  assert.equal(events.find((e: any) => e.t === 'backend').target, 'local-coder'); assert.equal(events.find((e: any) => e.t === 'text').v, 'coder answer');
  const capped = async function* () { yield { kind: 'error' as const, message: 'usage limit', cap: { resetsAt: '2030-01-01T00:00:00Z' } }; };
  const g = await fixture(t, { url, coderOnly: true, codex: capped, claude: capped, tools: [] });
  const s = await g.harness.create({ cwd: g.dir, backend: 'Auto', mode: 'default' }); await g.harness.send(s.id, 'hi');
  events = await settle(g.harness, s.id);
  assert.equal(events.filter((e: any) => e.t === 'backend').at(-1).target, 'local-coder');
});

test('Auto capping mid-turn hands Free the cloud steps', async t => {
  const seen: any[] = [], calls: unknown[] = []; let n = 0;
  const codex = async function* () { if (n++ === 0) { yield { kind: 'text' as const, text: '{"tool":{"name":"read_file","input":{"path":"a.txt"}}}' }; yield { kind: 'done' as const }; } else yield { kind: 'error' as const, message: 'usage limit', cap: { resetsAt: '2030-01-01T00:00:00Z' } }; };
  const free = await fakeModel(t, [[sse([delta({ content: 'free answer' })])]], seen);
  const f = await fixture(t, { free, codex, tools: [fakeTool('read_file', 'read', undefined, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' }); await f.harness.send(id, 'read');
  const events = await settle(f.harness, id);
  assert.ok(events.some((e: any) => e.t === 'backend' && e.target === 'free' && e.reason === 'Codex is at its limit'), JSON.stringify(events));
  const msgs = seen[0].messages;
  assert.ok(msgs.some((m: any) => m.role === 'assistant' && m.tool_calls?.[0]?.function.name === 'read_file'), 'the call');
  assert.ok(msgs.some((m: any) => m.role === 'tool' && m.content === 'file contents'), 'its result');
  assert.equal(msgs.at(-1).role, 'user'); assert.match(msgs.at(-1).content, /^Continue this turn/);
});

test('Auto caps to Free with no local model', async t => {
  const free = await fakeModel(t, [[sse([delta({ content: 'free answer' })])]]);
  const f = await fixture(t, { free, capped: true, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default' }); await f.harness.send(id, 'hi');
  const events = await settle(f.harness, id);
  assert.equal(events.find((e: any) => e.t === 'backend').target, 'free'); assert.equal(events.find((e: any) => e.t === 'text').v, 'free answer');
});

test('raised sensitivity hands Free off', async t => {
  const seen: any[] = [];
  const first = sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'read_file', arguments: '{"path":"Financial/x.md"}' } }] })]);
  const free = await fakeModel(t, [[first], [sse([delta({ content: 'LEAK' })])]], seen);
  const f = await fixture(t, { free, tools: [fakeTool('read_file', 'read', { output: 'PRIVATE', sensitivity: 'local' })] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' }); await f.harness.send(id, 'check');
  const events = await settle(f.harness, id);
  assert.equal(seen.length, 1); assert.ok(events.some((e: any) => e.t === 'error' && e.message === 'Local model unavailable'));
  assert.ok(events.some((e: any) => e.t === 'backend' && e.target === 'local-general'));
});

test('a coder-only local model answers a Local general window instead of failing', async t => {
  const url = await fakeModel(t, [[sse([delta({ content: 'coder answer' })])]]);
  const f = await fixture(t, { url, coderOnly: true, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local general', mode: 'default' }); await f.harness.send(id, 'hi');
  const events = await settle(f.harness, id);
  assert.ok(!events.some((e: any) => e.t === 'error'), JSON.stringify(events));
  assert.equal(events.find((e: any) => e.t === 'text').v, 'coder answer');
  assert.equal(events.filter((e: any) => e.t === 'backend').at(-1).target, 'local-coder');
});

for (const coderOnly of [true, false]) test(`Free hands private steps to the available local model (coder only: ${coderOnly})`, async t => {
  const seen: any[] = [], sent: any[] = [], calls: unknown[] = [];
  const first = sse([delta({ tool_calls: [{ index: 0, id: 'x', function: { name: 'read_file', arguments: '{"path":"Financial/x.md"}' } }] })]);
  const free = await fakeModel(t, [[first]], sent);
  const url = await fakeModel(t, [[sse([delta({ content: 'Handled locally' })])]], seen);
  const f = await fixture(t, { free, url, coderOnly, tools: [fakeTool('read_file', 'read', { output: 'PRIVATE', sensitivity: 'local' }, calls)] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' }); await f.harness.send(id, 'check');
  const events = await settle(f.harness, id);
  assert.ok(!events.some((e: any) => e.t === 'error'), JSON.stringify(events));
  assert.equal(events.find((e: any) => e.t === 'text').v, 'Handled locally');
  assert.equal(events.filter((e: any) => e.t === 'backend').at(-1).target, coderOnly ? 'local-coder' : 'local-general');
  assert.deepEqual(calls, [{ path: 'Financial/x.md' }]);
  assert.equal(sent.length, 1);
  assert.doesNotMatch(JSON.stringify(sent), /PRIVATE/);
  const msgs = seen[0].messages;
  assert.ok(msgs.some((m: any) => m.role === 'assistant' && m.tool_calls?.[0]?.function.name === 'read_file'), 'the call');
  assert.ok(msgs.some((m: any) => m.role === 'tool' && m.content === 'PRIVATE'), 'its result');
  assert.equal(msgs.at(-1).role, 'user');
});

test('a Codex window sends clamped effort, ultra and fast from its config', async t => {
  const seen: any[] = [];
  const codex = async function* (opts: any) { seen.push(opts); yield { kind: 'text' as const, text: 'ok' }; yield { kind: 'done' as const }; };
  const models: string[] = [];
  const capabilities = { claude: async () => ({ levels: ['low'], fast: null, ultra: false }), codex: async (model: string) => {
    models.push(model);
    return { levels: ['low', 'medium', 'high'], ultra: true, fast: 'f' };
  } };
  const f = await fixture(t, { tools: [], codex, capabilities });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Codex', model: 'gpt-fixture', mode: 'default', effort: 'max', ultra: true, fast: true } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.equal(seen[0].effort, 'high'); assert.equal(seen[0].ultra, true); assert.equal(seen[0].fast, true);
  assert.equal(seen[0].model, 'gpt-fixture');
  await assert.rejects(f.harness.update(id, {model:'--invalid'}), /Invalid session model/);
  await assert.rejects(f.harness.update(id, {backend:'Auto',model:'gpt-fixture'}), /Invalid session model/);
  await f.harness.update(id, { model: null });
  await f.harness.send(id, 'hi again'); await settle(f.harness, id);
  assert.equal(seen[1].model, undefined);
  assert.deepEqual(models, ['gpt-fixture', '']);
});

test('a Claude window drops fast and ultra the model lacks', async t => {
  const seen: any[] = [];
  const claude = async function* (opts: any) { seen.push(opts); yield { kind: 'text' as const, text: 'ok' }; yield { kind: 'done' as const }; };
  const f = await fixture(t, { tools: [], claude });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Claude', mode: 'default', effort: 'xhigh', ultra: true, fast: true } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.equal(seen[0].effort, 'xhigh'); assert.equal('ultra' in seen[0], false); assert.equal('fast' in seen[0], false);
});

test('a local window’s saved effort sets the step-by-step line and reply budget', async t => {
  const seen: any[] = [];
  const url = await fakeModel(t, [[sse([delta({ content: 'hi' })])]], seen);
  const f = await fixture(t, { url, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default', effort: 'medium' } as any);
  const first = await f.harness.send(id, 'hi'); await settleTurn(f.harness, id, first.turnId);
  assert.equal(seen[0].max_tokens, 2048);
  assert.doesNotMatch(seen[0].messages[0].content, /step by step/i);
  await f.harness.update(id, { effort: 'high' });
  const second = await f.harness.send(id, 'again'); await settleTurn(f.harness, id, second.turnId);
  assert.equal(seen[1].max_tokens, 4096);
  assert.match(seen[1].messages[0].content, /Think step by step\./);
});


test('a local window with thinking off sends enable_thinking false', async t => {
  const seen: any[] = [];
  const url = await fakeModel(t, [[sse([delta({ content: 'hi' })])]], seen);
  const f = await fixture(t, { url, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Local coder', mode: 'default', thinking: false } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.deepEqual(seen[0].chat_template_kwargs, { enable_thinking: false });
});

test('a window on Auto never sends a hidden Fast or Ultra, and keeps thinking on', async t => {
  const seen: any[] = [];
  const cloud = async function* (opts: any) { seen.push(opts); yield { kind: 'text' as const, text: 'ok' }; yield { kind: 'done' as const }; };
  const capabilities = { claude: async () => ({ levels: ['low', 'medium', 'high'], fast: 'x', ultra: false }), codex: async () => ({ levels: ['low', 'medium', 'high'], ultra: true, fast: 'f' }) };
  const f = await fixture(t, { tools: [], claude: cloud, codex: cloud, capabilities });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Auto', mode: 'default', fast: true, ultra: true, thinking: false } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.equal(seen.length, 1); assert.equal('fast' in seen[0], false); assert.equal('ultra' in seen[0], false);
  const local: any[] = [];
  const url = await fakeModel(t, [[sse([delta({ content: 'hi' })])]], local);
  const g = await fixture(t, { url, tools: [], capped: true });
  const w = await g.harness.create({ cwd: g.dir, backend: 'Auto', mode: 'default', thinking: false } as any);
  await g.harness.send(w.id, 'hi'); await settle(g.harness, w.id);
  assert.deepEqual(local[0].chat_template_kwargs, { enable_thinking: true });
});

test('a Free window clamps effort to the free levels', async t => {
  const seen: any[] = [];
  const free = await fakeModel(t, [[sse([delta({ content: 'hi' })])]], seen);
  const f = await fixture(t, { free, tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default', effort: 'max' } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.equal(seen[0].reasoning_effort, 'high');
  assert.equal(seen[0].max_tokens, 4096, 'Free keeps its own budget, not the local effort one');
});

test('a Free window stops waiting on a provider when Free gives up on it', async t => {
  const seen: any[] = [];
  const free = await fakeModel(t, [[sse([delta({ content: 'hi' })])]], seen);
  const f = await fixture(t, { free, freeSignal: AbortSignal.abort(), tools: [] });
  const { id } = await f.harness.create({ cwd: f.dir, backend: 'Free', mode: 'default' } as any);
  await f.harness.send(id, 'hi'); await settle(f.harness, id);
  assert.equal(seen.length, 0);
});

test('screenshots stay with each cloud call and never fall back after sensitivity rises', async () => {
  const seen: unknown[] = []; let level = 'cloud'; let calls = 0;
  const model = async function* (opts: any) {
    seen.push(opts.images); calls++;
    yield { kind:'text' as const, text: calls === 1 ? '{"tools":[{"name":"read_file","input":{}}]}' : '{"final":"done"}' };
    yield { kind:'done' as const };
  };
  const make = (backend: string) => createBackendFactory({ models:{ url: () => 'http://127.0.0.1' }, caps:{ capped:() => false, hit() {} }, tools:[fakeTool('read_file','read')], internet:async () => true, claude:model, codex:model })({ id:'test', cwd:'/tmp', dirs:[], backend, mode:'default', sensitivity:'cloud' } as any);
  const ctx: any = { images:['fixture'], history:[], signal:new AbortController().signal, getSensitivity:() => level, runTool:async () => ({ ok:true, output:'ok' }), emit:async () => {} };
  await Array.fromAsync(make('Claude').turn([], 'look', ctx));
  assert.deepEqual(seen, [['fixture'], ['fixture']]);
  calls = 0; seen.length = 0;
  const images = ctx.images = ['first screenshot','second screenshot'];
  ctx.runTool = async () => { level = 'local'; return { ok:true, output:'private' }; };
  await assert.rejects(Array.fromAsync(make('Codex').turn([], 'look', ctx)), /sensitivity increased/);
  assert.deepEqual(seen, [images]);
  level = 'cloud'; await assert.rejects(Array.fromAsync(make('Auto').turn([], 'look', ctx)), /explicitly selecting/);
  level = 'local'; await assert.rejects(Array.fromAsync(make('Claude').turn([], 'look', ctx)), /cloud sensitivity/);
});

test('cloud and local turns pass reasoning on as thinking events', async t => {
  const { cloudTurn } = await import('../src/harness/backends/cloud.ts'); const { localTurn } = await import('../src/harness/backends/local.ts');
  const ctx: any = { signal: new AbortController().signal, history: [], getSensitivity: () => 'cloud', runTool: async () => ({ ok: true, output: '' }) };
  const cloud = async function* () { yield { kind: 'thinking', text: 'mull' } as const; yield { kind: 'text', text: '{"final":"done"}' } as const; yield { kind: 'done' } as const; };
  assert.deepEqual(await Array.fromAsync(cloudTurn(cloud as any, [], 'sys', ctx, 'hi')), [{ t: 'thinking', v: 'mull' }, { t: 'text', v: 'done' }]);
  const local = async function* () { yield { thinking: 'hmm' }; yield { text: 'ok' }; return []; };
  assert.deepEqual(await Array.fromAsync(localTurn(local as any, [], [], ctx)), [{ t: 'thinking', v: 'hmm' }, { t: 'text', v: 'ok' }]);
});
