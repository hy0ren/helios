import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runClaude } from '../src/cli/claude.ts';
import { runCodex } from '../src/cli/codex.ts';
import { CODEX_APP_BIN } from '../src/cli/stream.ts';

async function fake(t, body: string) {
  const cwd = await mkdtemp(join(tmpdir(), 'helios-cli-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const executable = join(cwd, 'fake');
  await writeFile(executable, `#!${process.execPath}\n${body}`, { mode: 0o700 });
  return { cwd, executable, signal: new AbortController().signal, prompt: 'harmless fixture' };
}
for (const [name, run, fixture, expected] of [
  ['Claude', runClaude, 'claude-stream.jsonl', [
    { kind: 'text', text: 'HELIOS_FI' }, { kind: 'text', text: 'XTURE_OK' }, { kind: 'done', sessionId: 'sanitized-session' },
  ]],
  ['Codex', runCodex, 'codex-exec.jsonl', [
    { kind: 'text', text: 'I’ll run the probe only against `sentinel.txt` and report the raw tool results.' },
    { kind: 'text', text: '\n\nAll three calls returned the same raw error:\n\n```text\ncode-mode host is disabled\n```\n\nTool/global reporting and both `apply_patch` operations could not execute. No files were inspected or changed.\n\nHELIOS_FIXTURE_OK' },
    { kind: 'done', sessionId: 'sanitized-thread', usage: { input: 35472 } },
  ]],
] as const) {
  test(`${name} captured fixture emits ordered text without duplicates and done`, async t => {
    const data = await readFile(new URL(`fixtures/${fixture}`, import.meta.url), 'utf8');
    const opts = await fake(t, `process.stdout.write(${JSON.stringify(data)});`);
    assert.deepEqual(await Array.fromAsync(run(opts)), expected);
  });
  test(`${name} child strips API keys and provider overrides and isolates tools`, async t => {
    const opts = await fake(t, `require('node:fs').writeFileSync('observed.json', JSON.stringify({env:process.env,args:process.argv.slice(2)}));`);
    const names = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'OPENAI_BASE_URL', 'BASH_ENV', 'NODE_OPTIONS'];
    const previous = names.map(n => process.env[n]);
    t.after(() => names.forEach((n, i) => previous[i] === undefined ? delete process.env[n] : process.env[n] = previous[i]));
    names.forEach(n => process.env[n] = 'unsafe-override');
    await Array.fromAsync(run(opts));
    const observed = JSON.parse(await readFile(join(opts.cwd, 'observed.json'), 'utf8'));
    names.forEach(n => assert.equal(observed.env[n], undefined, n));
    if (process.platform === 'darwin') assert.ok(observed.env.PATH.endsWith(`:${CODEX_APP_BIN}`), 'Codex app bin is the PATH fallback');
    assert.ok(observed.args.includes(name === 'Claude' ? '--safe-mode' : '--ignore-user-config'));
    assert.ok(observed.args.includes(name === 'Claude' ? '--strict-mcp-config' : 'features.shell_tool=false'));
    if (name === 'Codex') {
      for (const required of ['features.code_mode_host=false', 'features.plugins=false', 'features.apps=false',
        'features.view_image=false', 'features.hooks=false', 'web_search="disabled"', '--ignore-rules', '--strict-config']) {
        assert.ok(observed.args.includes(required), required);
      }
      assert.equal(observed.args[observed.args.indexOf('-a') + 1], 'never');
    }
  });
  test(`${name} nonzero exit and missing terminal event fail`, async t => {
    for (const body of ['process.exit(7)', '']) {
      const result = await Array.fromAsync(run(await fake(t, body)));
      assert.equal(result.at(-1)?.kind, 'error');
      assert.ok(!result.some(d => d.kind === 'done'));
    }
  });
  test(`${name} abort kills a child that ignores SIGTERM within one second`, async t => {
    const opts = await fake(t, `process.on('SIGTERM',()=>{}); require('node:fs').writeFileSync('ready', String(process.pid)); setInterval(()=>{},1000);`);
    const controller = new AbortController();
    const result = Array.fromAsync(run({ ...opts, signal: controller.signal }));
    let pid: number | undefined;
    for (let i = 0; i < 750; i++) {
      try { pid = Number(await readFile(join(opts.cwd, 'ready'), 'utf8')); break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(pid, 'fake CLI must be ready before abort');
    const start = Date.now(); controller.abort();
    assert.equal((await result).at(-1)?.kind, 'error');
    assert.ok(Date.now() - start < 5000);
    assert.throws(() => process.kill(pid!, 0), { code: 'ESRCH' });
  });
}
test('Claude representative usage limit result includes cap and no done', async t => {
  const result = await Array.fromAsync(runClaude(await fake(t, `console.log(JSON.stringify({type:'result',is_error:true,subtype:'error_during_execution',result:"You've hit your limit",resets_at:'2026-10-28T00:00:00Z'}));`)));
  assert.deepEqual(result, [{ kind:'error', message:"You've hit your limit", cap:{resetsAt:'2026-10-28T00:00:00Z'} }]);
});
test('Claude sign-in failures are actionable and never emitted as assistant text', async t => {
  for (const events of [
    [{ type: 'assistant', is_api_error_message: true, error: 'authentication_failed', message: { content: [{ type: 'text', text: 'Not logged in · Please run /login' }] } }, { type: 'result', is_error: true, subtype: 'success', result: 'Not logged in · Please run /login' }],
    [{ type: 'assistant', isApiErrorMessage: true, error: 'authentication_failed', message: { content: [{ type: 'text', text: 'Not logged in · Please run /login' }] } }, { type: 'result', is_error: true, subtype: 'error_during_execution', result: 'Not logged in · Please run /login' }],
    [{ type: 'result', is_error: true, subtype: 'error_during_execution', errors: ['Not logged in · Please run /login'] }],
  ]) {
    const opts = await fake(t, `process.stdout.write(${JSON.stringify(events.map(e => JSON.stringify(e)).join('\n'))});process.exitCode=1;`);
    assert.deepEqual(await Array.fromAsync(runClaude(opts)), [{ kind: 'error', message: 'Claude is not signed in. Run claude auth login in Terminal on the Mac, then retry.' }]);
  }
});
test('Codex representative turn.failed limit includes cap', async t => {
  const result = await Array.fromAsync(runCodex(await fake(t, `console.log(JSON.stringify({type:'turn.failed',error:{message:'Usage limit reached'}}));`)));
  assert.deepEqual(result, [{kind:'error',message:'Usage limit reached',cap:{}}]);
});
test('malformed output and unexpected tool events fail closed', async t => {
  for (const [run, line] of [[runClaude, '{bad'], [runClaude, JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',name:'Read'}]}})], [runCodex, JSON.stringify({type:'item.started',item:{type:'command_execution'}})]] as const) {
    const result = await Array.fromAsync(run(await fake(t, `console.log(${JSON.stringify(line)});`)));
    assert.equal(result.at(-1)?.kind, 'error');
  }
});

test('a successful result cannot hide a failing process exit', async t => {
  const opts = await fake(t, `console.log(JSON.stringify({type:'result',subtype:'success'}));process.exitCode=9;`);
  const result = await Array.fromAsync(runClaude(opts));
  assert.equal(result.at(-1)?.kind, 'error');
  assert.ok(!result.some(d => d.kind === 'done'));
});
test('Claude model and resume preserve isolation and persistence', async t => {
  const opts = await fake(t, `require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));`);
  await Array.fromAsync(runClaude({ ...opts, model:'haiku', resume:'session-id' }));
  const args = JSON.parse(await readFile(join(opts.cwd, 'args.json'), 'utf8'));
  assert.ok(args.includes('--model=haiku'));
  assert.ok(args.includes('--resume=session-id'));
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.ok(!args.includes('--no-session-persistence'));
});
test('Claude effort and fast flags; --settings only with fast', async t => {
  const opts = await fake(t, `require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));`);
  const argv = async (extra: object) => { await Array.fromAsync(runClaude({ ...opts, ...extra })); return JSON.parse(await readFile(join(opts.cwd, 'args.json'), 'utf8')); };
  const on = await argv({ effort: 'max', fast: true });
  assert.ok(on.includes('--effort=max'));
  assert.equal(on[on.indexOf('--settings') + 1], '{"fastMode":true}');
  assert.ok(!(await argv({ effort: 'max' })).includes('--settings'));
});
test('Codex effort, ultra and fast flags', async t => {
  const opts = await fake(t, `require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));`);
  const argv = async (extra: object) => { await Array.fromAsync(runCodex({ ...opts, ...extra })); return JSON.parse(await readFile(join(opts.cwd, 'args.json'), 'utf8')) as string[]; };
  const has = (a: string[], v: string) => a.some((x, i) => x === v && a[i - 1] === '-c');
  const x = await argv({ effort: 'xhigh' });
  assert.ok(has(x, 'model_reasoning_effort="xhigh"')); assert.ok(!has(x, 'service_tier="priority"'));
  const u = await argv({ effort: 'xhigh', ultra: true, fast: true });
  assert.ok(has(u, 'model_reasoning_effort="ultra"')); assert.ok(!has(u, 'model_reasoning_effort="xhigh"'));
  assert.ok(has(u, 'service_tier="priority"'));
});
test('missing executable yields an error delta', async t => {
  const opts = await fake(t, '');
  const result = await Array.fromAsync(runClaude({ ...opts, executable:join(opts.cwd,'missing') }));
  assert.deepEqual(result, [{kind:'error', message:'Unable to start claude CLI'}]);
});
test('an already aborted request never starts the executable', async t => {
  const opts = await fake(t, `require('node:fs').writeFileSync('started','yes');`);
  const result = await Array.fromAsync(runClaude({ ...opts, signal:AbortSignal.abort() }));
  assert.deepEqual(result, [{kind:'error',message:'CLI request aborted'}]);
  await assert.rejects(readFile(join(opts.cwd,'started')), {code:'ENOENT'});
});
test('unterminated final JSON line is parsed and long lines are bounded', async t => {
  const opts = await fake(t, `process.stdout.write(JSON.stringify({type:'result',subtype:'success',session_id:'no-newline'}));`);
  assert.deepEqual(await Array.fromAsync(runClaude(opts)), [{kind:'done',sessionId:'no-newline'}]);
  const long = await fake(t, `process.stdout.write('x'.repeat(1024*1024+1));`);
  assert.deepEqual(await Array.fromAsync(runClaude(long)), [{kind:'error',message:'CLI event exceeds size limit'}]);
});

test('stopping iteration kills the CLI instead of leaving it running', async t => {
  const opts = await fake(t, `require('node:fs').writeFileSync('pid',String(process.pid)); console.log(JSON.stringify({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'first'}}})); setInterval(()=>{},1000);`);
  for await (const delta of runClaude(opts)) { assert.equal(delta.kind,'text'); break; }
  const pid = Number(await readFile(join(opts.cwd,'pid'),'utf8'));
  assert.throws(() => process.kill(pid,0), {code:'ESRCH'});
});

test('prompts go over stdin, never argv, so option-shaped or huge prompts are inert', async t => {
  const huge = '--dangerously-skip-permissions ' + 'x'.repeat(3_000_000);
  for (const run of [runClaude, runCodex]) {
    const opts = await fake(t, `let input='';process.stdin.on('data',c=>input+=c).on('end',()=>require('node:fs').writeFileSync('seen.json', JSON.stringify({args:process.argv.slice(2),length:input.length,head:input.slice(0,31)})));`);
    await Array.fromAsync(run({ ...opts, prompt: huge }));
    const seen = JSON.parse(await readFile(join(opts.cwd,'seen.json'),'utf8'));
    assert.ok(!seen.args.some((a: string) => a.includes('dangerously')), 'not in argv');
    assert.equal(seen.length, huge.length); assert.equal(seen.head, '--dangerously-skip-permissions ');
  }
});

test('Codex error followed by turn.failed retains the quota error', async t => {
  const data = JSON.stringify({type:'error',message:'Usage limit reached'})+'\n'+JSON.stringify({type:'turn.failed',error:{message:'Turn failed'}})+'\n';
  const opts = await fake(t, `process.stdout.write(${JSON.stringify(data)});process.exitCode=1;`);
  assert.deepEqual(await Array.fromAsync(runCodex(opts)), [{kind:'error',message:'Usage limit reached',cap:{}}]);
});

test('Codex unexpected item errors remain failures', async t => {
  const opts = await fake(t, `console.log(JSON.stringify({type:'item.completed',item:{type:'error',message:'An unexpected failure'}}));`);
  assert.deepEqual(await Array.fromAsync(runCodex(opts)), [{kind:'error',message:'Codex tool use is unsupported'}]);
});

test('attached JPEG reaches each CLI privately and Codex removes its temporary file', async t => {
  const image = Buffer.from('jpeg fixture').toString('base64');
  const codex = await fake(t, `const fs=require('node:fs'); const args=process.argv.slice(2); const p=args[args.indexOf('--image')+1]; fs.writeFileSync('observed.json',JSON.stringify({args,bytes:fs.readFileSync(p,'base64'),mode:fs.statSync(p).mode & 0o777})); process.stdin.resume(); process.stdin.on('end',()=>console.log(JSON.stringify({type:'turn.completed'})));`);
  await Array.fromAsync(runCodex({ ...codex, images: [image] }));
  const observed = JSON.parse(await readFile(join(codex.cwd, 'observed.json'), 'utf8'));
  assert.equal(observed.bytes, image); assert.equal(observed.mode, 0o600);
  assert.deepEqual(observed.args.slice(-2), ['--', '-']);
  await assert.rejects(readFile(observed.args[observed.args.indexOf('--image') + 1]), { code: 'ENOENT' });
  const claude = await fake(t, `let s=''; process.stdin.on('data',d=>s+=d); process.stdin.on('end',()=>{ require('node:fs').writeFileSync('observed.json',JSON.stringify({args:process.argv.slice(2),input:JSON.parse(s)})); console.log(JSON.stringify({type:'result',subtype:'success'})); });`);
  await Array.fromAsync(runClaude({ ...claude, images: [image] }));
  const actual = JSON.parse(await readFile(join(claude.cwd, 'observed.json'), 'utf8'));
  assert.ok(actual.args.includes('--no-session-persistence'));
  assert.equal(actual.args[actual.args.indexOf('--input-format') + 1], 'stream-json');
  assert.equal(actual.input.parent_tool_use_id, null);
  assert.deepEqual(actual.input.message.content, [{ type:'image', source:{ type:'base64', media_type:'image/jpeg', data:image } }, { type:'text', text:claude.prompt }]);
});

test('multiple JPEGs reach each CLI in order and temporary files are removed', async t => {
  const images = ['first fixture', 'second fixture'].map(s => Buffer.from(s).toString('base64'));
  const codex = await fake(t, `const fs=require('node:fs'); const args=process.argv.slice(2); const paths=args.flatMap((a,i)=>a==='--image'?[args[i+1]]:[]); fs.writeFileSync('observed.json',JSON.stringify({args,paths,bytes:paths.map(p=>fs.readFileSync(p,'base64')),modes:paths.map(p=>fs.statSync(p).mode & 0o777)})); process.stdin.resume(); process.stdin.on('end',()=>console.log(JSON.stringify({type:'turn.completed'})));`);
  await Array.fromAsync(runCodex({ ...codex, images }));
  const observed = JSON.parse(await readFile(join(codex.cwd, 'observed.json'), 'utf8'));
  assert.deepEqual(observed.bytes, images); assert.deepEqual(observed.modes, [0o600, 0o600]);
  assert.deepEqual(observed.args.slice(-2), ['--', '-']);
  for (const path of observed.paths) await assert.rejects(readFile(path), { code: 'ENOENT' });
  const claude = await fake(t, `let s=''; process.stdin.on('data',d=>s+=d); process.stdin.on('end',()=>{ require('node:fs').writeFileSync('observed.json',JSON.stringify({args:process.argv.slice(2),input:JSON.parse(s)})); console.log(JSON.stringify({type:'result',subtype:'success'})); });`);
  await Array.fromAsync(runClaude({ ...claude, images, resume:'prior' }));
  const actual = JSON.parse(await readFile(join(claude.cwd, 'observed.json'), 'utf8'));
  assert.ok(!actual.args.includes('--resume=prior'));
  assert.deepEqual(actual.input.message.content, [...images.map(data => ({ type:'image', source:{ type:'base64', media_type:'image/jpeg', data } })), { type:'text', text:claude.prompt }]);
});

test('Claude thinking deltas and Codex reasoning items stream as thinking', async t => {
  const line = (x: unknown) => JSON.stringify(x) + '\n';
  const c = await fake(t, `process.stdout.write(${JSON.stringify(line({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'mull' } } }) + line({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'yes' } } }) + line({ type: 'assistant', message: { content: [{ type: 'text', text: 'yes' }] } }) + line({ type: 'result', subtype: 'success' }))});`);
  assert.deepEqual(await Array.fromAsync(runClaude(c)), [{ kind: 'thinking', text: 'mull' }, { kind: 'text', text: 'yes' }, { kind: 'done' }]);
  const x = await fake(t, `process.stdout.write(${JSON.stringify(line({ type: 'item.completed', item: { type: 'reasoning', text: 'plan' } }) + line({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }) + line({ type: 'turn.completed' }))});`);
  assert.deepEqual(await Array.fromAsync(runCodex(x)), [{ kind: 'thinking', text: 'plan\n\n' }, { kind: 'text', text: 'ok' }, { kind: 'done' }]);
});
