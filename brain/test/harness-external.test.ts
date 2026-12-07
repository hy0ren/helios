import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness, type HarnessConfig, type HarnessContext } from '../src/harness/session.ts';
import { createGrants } from '../src/harness/grants.ts';
import { createExternalBackend, externalSpec, turnDir, type External } from '../src/harness/backends/external.ts';
import { createBackendFactory } from '../src/harness/backends/index.ts';

const uid = process.getuid!();
async function folders(t: any) {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), 'external-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const proj = join(dir, 'a', 'proj'), proj2 = join(dir, 'a', 'proj2'), outside = join(dir, 'outside'), file = join(dir, 'grants');
  for (const d of [proj, proj2, outside]) await mkdir(d, { recursive: true });
  await symlink(outside, join(proj, 'escape'));
  await writeFile(file, `${proj}\n`, { mode: 0o644 });
  return { dir, proj, proj2, outside, file, grants: createGrants({ file, uid }) };
}
const refuse = (tool: string, folder: string) => `Helios can't use ${tool} here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant ${folder}`;

test('grants cover the folder and what is under it, nothing that only shares a prefix, nothing through a symlink out', async t => {
  const f = await folders(t);
  assert.equal(await f.grants.covers(f.proj), true);
  await mkdir(join(f.proj, 'src'));
  assert.equal(await f.grants.covers(join(f.proj, 'src')), true);
  assert.equal(await f.grants.covers(f.proj2), false);
  assert.equal(await f.grants.covers(join(f.proj, 'escape')), false);
  assert.equal(await f.grants.covers(join(f.dir, 'missing')), false);
  // Only a file owned by its writer (root in production) and writable by nobody else counts.
  assert.equal(await createGrants({ file: f.file }).covers(f.proj), uid === 0);
  await writeFile(join(f.dir, 'loose'), `${f.proj}\n`, { mode: 0o666 }); await (await import('node:fs/promises')).chmod(join(f.dir, 'loose'), 0o666);
  assert.equal(await createGrants({ file: join(f.dir, 'loose'), uid }).covers(f.proj), false);
  assert.equal(await createGrants({ file: join(f.dir, 'none'), uid }).covers(f.proj), false);
});

async function harness(t: any, f: Awaited<ReturnType<typeof folders>>) {
  const vault = new Vault(join(f.dir, 'vault')); await vault.ensureLayout();
  const log = new EventLog(vault), logged: any[] = []; log.on(e => logged.push(e));
  let built = 0;
  const h = await createHarness({ vault, index: new Index(':memory:'), log, dataDir: f.dir, grants: f.grants,
    backendFactory: () => { built++; return { async *turn() { yield { t: 'text' as const, v: 'did it' }; }, close() {} }; } });
  t.after(() => h.close());
  const idle = async (id: string) => { for (let i = 0; i < 200 && h.get(id).state !== 'idle'; i++) await new Promise(r => setTimeout(r, 5)); };
  return { h, built: () => built, idle, logged };
}

test('the session gate: create, /config and every turn need a granted folder and no added folders', async t => {
  const f = await folders(t), s = await harness(t, f);
  await assert.rejects(() => s.h.create({ cwd: f.proj2, backend: 'Cursor', mode: 'default' }), { message: refuse('Cursor', f.proj2) });
  await assert.rejects(() => s.h.create({ cwd: join(f.proj, 'escape'), backend: 'Hermes', mode: 'default' }), { message: refuse('Hermes', f.outside) });
  await assert.rejects(() => s.h.create({ cwd: f.proj, backend: 'OpenCode', mode: 'default', dirs: [f.outside] }), /one folder only/);
  // Switched through /config: an ungranted folder, or added folders.
  const other = await s.h.create({ cwd: f.proj2, backend: 'Claude', mode: 'default' });
  await assert.rejects(() => s.h.update(other.id, { backend: 'Antigravity' }), { message: refuse('Antigravity', f.proj2) });
  const withDirs = await s.h.create({ cwd: f.proj, backend: 'Claude', mode: 'default', dirs: [f.outside] });
  await assert.rejects(() => s.h.update(withDirs.id, { backend: 'Cursor' }), /one folder only/);
  const { id } = await s.h.create({ cwd: f.proj, backend: 'Cursor', mode: 'default' });
  await assert.rejects(() => s.h.update(id, { dirs: [f.outside] }), /one folder only/);
  await s.h.send(id, 'go'); await s.idle(id);
  assert.ok(s.h.events(id).some(e => e.t === 'text' && e.v === 'did it'));
  assert.ok(s.logged.some(e => e.title === 'Cursor turn' && e.tool === 'Cursor' && e.detail === f.proj && e.outcome === 'done'));
  // Revoked between turns: refused before any backend is built.
  await writeFile(f.file, '');
  const before = s.built();
  await s.h.send(id, 'again'); await s.idle(id);
  assert.equal(s.built(), before);
  assert.ok(s.h.events(id).some(e => e.t === 'error' && e.message === refuse('Cursor', f.proj)));
  // Without a grants object nothing is granted.
  const vault = new Vault(join(f.dir, 'vault2')); await vault.ensureLayout();
  const bare = await createHarness({ vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: f.dir }); t.after(() => bare.close());
  await assert.rejects(() => bare.create({ cwd: f.proj, backend: 'Cursor', mode: 'default' }), /Grant the folder first/);
});

test('each tool runs as helios-agent with Daniel\'s text only: no token, URL or keys, OpenCode providers disabled', () => {
  const o = { cwd: '/p', text: 'SECRET-TEXT', dir: '/jobs/x' };
  const spec = (tool: External, extra = {}) => externalSpec(tool, { ...o, ...extra });
  for (const tool of ['Cursor', 'OpenCode', 'Hermes', 'Antigravity'] as const) {
    const s = spec(tool);
    assert.equal(s.cmd, 'sudo'); assert.deepEqual(s.args.slice(0, 4), ['-n', '-u', 'helios-agent', '-H']); assert.equal(s.cwd, '/p');
    assert.ok(!s.args.join(' ').includes('SECRET-TEXT'), `${tool} prompt kept out of argv`);
    assert.deepEqual(Object.keys(s.env).sort(), tool === 'OpenCode' ? ['LANG', 'OPENCODE_CONFIG_CONTENT', 'OPENCODE_DISABLE_PROJECT_CONFIG', 'PATH'] : ['LANG', 'PATH']);
    assert.ok(!s.args.some(a => /HELIOS_JOB_TOKEN|HELIOS_URL|API_KEY/.test(a)));
  }
  assert.deepEqual(spec('Cursor').args.slice(4, 12), ['cursor-agent', '-p', '--output-format', 'stream-json', '--workspace', '/p', '--sandbox', 'enabled']);
  assert.ok(spec('Cursor', { resume: 'c-1' }).args.join(' ').includes('--resume c-1'));
  assert.match(spec('Cursor').files['task.md'], /SECRET-TEXT/);
  const oc = spec('OpenCode', { resume: 'ses_1' });
  // The config rides inline in the environment (above project config and .opencode dirs), project config is off, argv names only.
  assert.deepEqual(oc.args.slice(4), ['--preserve-env=OPENCODE_CONFIG_CONTENT,OPENCODE_DISABLE_PROJECT_CONFIG', 'opencode', 'run', '--format', 'json', '--session', 'ses_1']);
  assert.equal(oc.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1'); assert.match(oc.input, /SECRET-TEXT/);
  assert.deepEqual(oc.files, {}); assert.ok(!oc.args.some(a => a.includes('disabled_providers')));
  const config = JSON.parse(oc.env.OPENCODE_CONFIG_CONTENT!);
  assert.deepEqual(config.disabled_providers, ['anthropic', 'openai']);
  assert.deepEqual(config.permission, { edit: 'allow', bash: 'allow', webfetch: 'allow', external_directory: 'deny' });
  assert.deepEqual(spec('Hermes').args.slice(4, 7), ['hermes', 'chat', '-q']);
  assert.deepEqual(spec('Antigravity').args.slice(4, 9), ['agy', '-p', '--output-format', 'stream-json', '--dangerously-skip-permissions']);
  assert.deepEqual(spec('Antigravity', { model: 'gemini-4-neon-high', effort: 'high', resume: 'ag-9' }).args.slice(4, 15),
    ['agy', '-p', '--output-format', 'stream-json', '--dangerously-skip-permissions', '--model', 'gemini-4-neon-high', '--effort', 'high', '--resume', 'ag-9']);
  assert.match(spec('Hermes', { transcript: 'Daniel: earlier' }).files['task.md'], /Daniel: earlier[\s\S]*SECRET-TEXT/);
});

const SCRIPTS: Record<string, string> = {
  'provider-commits': `
    const fs=require('node:fs');
    const {execFileSync}=require('node:child_process');
    const git=(...args)=>execFileSync('/usr/bin/git',['-c','user.name=Fixture','-c','user.email=fixture@example.test',...args]);
    git('merge','--ff-only','incoming');
    fs.writeFileSync('managed.txt','provider first version\\n');
    git('add','managed.txt'); git('commit','-qm','provider edit');
    fs.writeFileSync('managed.txt','provider amended version\\n');
    git('add','dirty.txt','managed.txt'); git('commit','-qm','provider edit','--amend');
    fs.writeFileSync('another.txt','second provider commit\\n');
    git('add','another.txt'); git('commit','-qm','another provider edit');
    fs.writeFileSync('discarded.txt','discarded provider commit\\n');
    git('add','discarded.txt'); git('commit','-qm','discarded provider edit');
    git('reset','--hard','HEAD^');
    fs.writeFileSync('managed.txt','working copy after commit\\n');
    fs.appendFileSync('incoming.txt','working copy after fast-forward\\n');
    fs.writeFileSync('dirty.txt','working copy after earlier dirty edit\\n');
    fs.writeFileSync('prior.txt','updated without a commit\\n');
    fs.writeFileSync('leftover.txt','new uncommitted file\\n');
    git('add','leftover.txt');
    console.log('Done');`,
  'provider-fast-forward': `
    require('node:child_process').execFileSync('/usr/bin/git',['merge','--ff-only','incoming']);
    console.log('Done');`,
  'provider-observed-error': `
    const fs=require('node:fs');
    fs.writeFileSync('managed.txt','updated in provider\\n');
    fs.writeFileSync('new-from-provider.txt','created in provider\\n');
    fs.writeFileSync('nested/vault/secret.txt','SYNTHETIC_PROTECTED_CONTENT\\n');
    process.exitCode=1;`,
  'opencode-observed': `
    const fs=require('node:fs');
    const before='before\\n', after='updated in provider\\n';
    fs.writeFileSync('managed.txt',after);
    fs.writeFileSync('new-from-provider.txt','created in provider\\n');
    console.log(JSON.stringify({type:'tool_use',part:{tool:'edit',state:{status:'completed',input:{filePath:'managed.txt'},metadata:{filediff:{file:'managed.txt',before,after}}}}}));`,
  'provider-observed-stop': `
    require('node:fs').writeFileSync('managed.txt','changed before stop\\n');
    console.log('still running');
    setTimeout(()=>{},60000);`,
  'cursor-review': `
    const emit = event => console.log(JSON.stringify(event));
    const write = (subtype, id, path, result) => emit({type:'tool_call',subtype,call_id:id,tool_call:{writeToolCall:{args:{path},result}}});
    emit(null);
    write('started','first','src/good.ts');
    write('started','second','src/denied.ts');
    write('started','third','src/unfinished.ts');
    write('started','fourth','src/requested.ts');
    write('completed','second','src/denied.ts',{failure:{error:'Denied'}});
    write('completed','first','src/good.ts',{success:{path:process.cwd()+'/src/good.ts'}});
    write('completed','fourth','src/requested.ts',{success:{path:'different.ts'}});
    write('completed','first','src/good.ts',{success:{path:process.cwd()+'/src/good.ts'}});
    emit({type:'result',subtype:'success',result:'Done'});`,
  'opencode-review': `
    const use = (tool,status,input,metadata) => console.log(JSON.stringify({type:'tool_use',part:{tool,state:{status,input,metadata}}}));
    const diff = name => 'Index: '+name+'\\n===================================================================\\n--- '+name+'\\n+++ '+name+'\\n@@ -1 +1 @@\\n-old\\n+new\\n';
    const name = process.cwd()+'/a.ts';
    use('edit','completed',{filePath:name},{diff:diff(name),filediff:{file:name,before:'  old\\n',after:'  new\\n'}});
    use('edit','error',{filePath:'failed.ts'},{diff:diff('failed.ts')});
    use('edit','running',{filePath:'pending.ts'},{diff:diff('pending.ts')});
    use('write','completed',{filePath:'new.ts'},{filepath:'new.ts'});
    use('edit','completed',{filePath:'mismatch.ts'},{filediff:{file:'other.ts',before:'secret',after:'different'}});
    use('apply_patch','completed',{}, {files:[
      {filePath:'good.ts',diff:diff('unrelated.ts')},
      {filePath:'.env',before:'SECRET',after:'CHANGED'},
      {filePath:'escape/outside.ts',before:'SECRET',after:'CHANGED'},
      {filePath:'nested/vault/secret.ts',before:'SECRET',after:'CHANGED'},
      {filePath:'source.ts',movePath:'moved.ts',type:'move',before:'old\\n',after:'new\\n'},
      {filePath:'added.ts',type:'add',before:'',after:'added\\n'},
      {filePath:'removed.ts',type:'delete',before:'removed\\n',after:''},
    ]});`,
  cursor: `process.stdout.write(JSON.stringify({type:'system',session_id:'cur-42'})+'\\n'+JSON.stringify({type:'tool_call',subtype:'started',tool_call:{editToolCall:{args:{path:'a.ts'}}}})+'\\n'+JSON.stringify({type:'tool_call',subtype:'started',tool_call:{shellToolCall:{args:{command:'npm test'}}}})+'\\n'+JSON.stringify({type:'result',subtype:'success',result:'All done',session_id:'cur-42'})+'\\n')`,
  antigravity: `process.stdout.write(JSON.stringify({event:'tool_use',name:'Edit',input:{file_path:'b.ts'}})+'\\n'+JSON.stringify({event:'text',text:'Streamed answer'})+'\\n'+JSON.stringify({event:'result',status:'SUCCESS',session_id:'ag-77',response:'Streamed answer'})+'\\n')`,
  plain: `process.stdout.write('Hermes reply\\n')`,
  silent: `setTimeout(()=>{},60000)`,
  slow: `process.stdout.write('{}\\n');setTimeout(()=>{},60000)`,
  missing: `process.stderr.write('sudo: cursor-agent: command not found\\n');process.exit(1)`,
};
async function backend(t: any, scenario: string, o: { startTimeoutMs?: number } = {}) {
  const f = await folders(t), calls: { args: string[]; env: any; cwd: any; files: string[]; taskText?: string }[] = [], children: any[] = [];
  const make = createExternalBackend({ grants: f.grants, dir: turnDir(join(f.dir, 'jobs')), startTimeoutMs: o.startTimeoutMs, protectedPaths:[join(f.proj,'nested/vault')],
    spawn: ((cmd: string, args: string[], opts: any) => {
      const m = args.at(-1)?.match(/in (\S+)\/task\.md/);
      let taskText: string | undefined;
      if (m) { try { taskText = readFileSync(join(m[1], 'task.md'), 'utf8'); } catch {} }
      calls.push({ args, env: opts.env, cwd: opts.cwd, files: [], taskText });
      if (scenario === 'nospawn') return spawn('/nonexistent-helios-tool', [], opts);
      const script = scenario === 'cursor' && args.includes('--resume')
        ? `process.stdout.write(JSON.stringify({type:'result',subtype:'success',result:'Resumed reply'})+'\\n')`
        : SCRIPTS[scenario];
      const child = spawn(process.execPath, ['-e', script], { ...opts, env: { PATH: process.env.PATH } }); children.push(child); return child;
    }) as never });
  const run = async (backend: string, text: string, ctx: Partial<HarnessContext> = {}) => {
    const config: HarnessConfig = { id: 'chat-1', cwd: f.proj, dirs: [], backend: backend as never, mode: 'default', sensitivity: 'cloud' };
    const controller = new AbortController();
    const c = { signal: controller.signal, history: [], getSensitivity: () => 'cloud', ...ctx } as unknown as HarnessContext;
    const events: any[] = []; let error: Error | undefined;
    const b = make(config);
    try { for await (const e of b.turn([], text, c)) events.push(e); } catch (e) { error = e as Error; }
    return { events, error, controller };
  };
  return { f, calls, children, run, make };
}

test('a non-cloud session refuses the turn and never spawns', async t => {
  const b = await backend(t, 'cursor');
  const r = await b.run('Cursor', 'go', { getSensitivity: () => 'local' });
  assert.equal(r.error?.message, 'This project has local-only context. Use a local model.');
  assert.equal(b.calls.length, 0);
  const s = await b.run('Cursor', 'go', { getSensitivity: () => 'summary' });
  assert.match(s.error!.message, /local-only/); assert.equal(b.calls.length, 0);
});

test('Cursor review records only successful, correlated file writes', async t => {
  const b = await backend(t,'cursor-review'), result = await b.run('Cursor','Edit fixtures');
  assert.equal(result.error,undefined);
  const resultEvents = result.events.filter(e=>e.t==='tool_result');
  assert.deepEqual(resultEvents.flatMap(e=>e.changes ?? []),[{path:'src/good.ts'}]);
  const denied = result.events.find(e=>e.t==='tool_call'&&e.name.includes('denied.ts'));
  const pending = result.events.find(e=>e.t==='tool_call'&&e.name.includes('unfinished.ts'));
  for (const call of [denied,pending]) assert.equal(resultEvents.find(e=>e.id===call?.id)?.ok,false);
});

test('OpenCode review keeps completed, in-scope paths and only their own patch hunks', async t => {
  const b = await backend(t,'opencode-review'), result = await b.run('OpenCode','Edit fixtures');
  assert.equal(result.error,undefined);
  const files = result.events.flatMap(e=>e.t==='tool_result' ? e.changes ?? [] : []);
  assert.deepEqual(files.map(file=>file.path),['a.ts','new.ts','mismatch.ts','good.ts','source.ts','moved.ts','added.ts','removed.ts']);
  assert.match(files[0].diff,/^--- a\.ts\n\+\+\+ a\.ts\n@@/m);
  assert.match(files[0].diff,/^-  old\n\+  new$/m);
  assert.equal(files[1].diff,undefined);
  assert.equal(files[2].diff,undefined);
  assert.equal(files[3].diff,undefined);
  for (const file of [files[4],files[7]]) assert.match(file.diff,/^\+\+\+ \/dev\/null$/m);
  for (const file of [files[5],files[6]]) assert.match(file.diff,/^--- \/dev\/null$/m);
  assert.deepEqual(files.slice(4).map(file=>file.status),['D','A','A','D']);
});

async function reviewCheckout(cwd: string) {
  const git = (...args:string[]) => execFileSync('/usr/bin/git',['-C',cwd,...args],{
    env:{PATH:'/usr/bin:/bin',HOME:cwd,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},encoding:'utf8',
  });
  git('init','-q','-b','main');
  await writeFile(join(cwd,'managed.txt'),'before\n');
  git('add','managed.txt');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','base');
  return git;
}

test('provider review includes new commits and amends after a fast-forward without importing its patch', {skip:process.platform!=='darwin'}, async t=>{
  const withImport = async (scenario:string) => {
    const b = await backend(t,scenario), git = await reviewCheckout(b.f.proj);
    await writeFile(join(b.f.proj,'dirty.txt'),'base for a dirty file\n');
    await writeFile(join(b.f.proj,'prior.txt'),'base for a separate dirty file\n');
    git('add','dirty.txt','prior.txt');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','base dirty fixture');
    git('switch','-qc','incoming');
    await writeFile(join(b.f.proj,'incoming.txt'),'imported elsewhere\n');
    git('add','incoming.txt');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','imported edit');
    git('switch','-q','main');
    await writeFile(join(b.f.proj,'dirty.txt'),'already dirty before the turn\n');
    await writeFile(join(b.f.proj,'prior.txt'),'different before the turn\n');
    return b;
  };
  const b = await withImport('provider-commits');
  const result = await b.run('Hermes','Make fixture changes');
  assert.equal(result.error,undefined);
  const changes = result.events.flatMap(e=>e.t==='tool_result' ? e.changes ?? [] : []);
  assert.deepEqual(changes.map(change=>[change.path,change.observed]),[
    ['another.txt','provider'],['dirty.txt','provider'],['managed.txt','provider'],
    ['dirty.txt','provider-worktree'],['prior.txt','provider-worktree'],['incoming.txt','provider-worktree'],
    ['leftover.txt','provider-worktree'],['managed.txt','provider-worktree'],
  ]);
  assert.match(changes[2].diff,/^-before\n\+provider amended version$/m);
  assert.match(changes[3].diff,/^-already dirty before the turn\n\+working copy after earlier dirty edit$/m);
  assert.match(changes[4].diff,/^-different before the turn\n\+updated without a commit$/m);
  assert.match(changes[5].diff,/^ imported elsewhere\n\+working copy after fast-forward$/m);
  assert.match(changes[6].diff,/^\+new uncommitted file$/m);
  assert.match(changes[7].diff,/^-provider amended version\n\+working copy after commit$/m);
  await assert.rejects(readFile(join(b.f.proj,'discarded.txt')), {code:'ENOENT'});
  assert.equal(await readFile(join(b.f.proj,'incoming.txt'),'utf8'),'imported elsewhere\nworking copy after fast-forward\n');
  const only = await withImport('provider-fast-forward');
  const forwarded = await only.run('Hermes','Import fixture history');
  assert.equal(forwarded.error,undefined);
  assert.equal(forwarded.events.some(e=>e.t==='tool_result' && e.changes?.length),false);
});

test('provider workspace review preserves partial writes and keeps protected paths out', {skip:process.platform!=='darwin'}, async t=>{
  const b = await backend(t,'provider-observed-error');
  await reviewCheckout(b.f.proj);
  await mkdir(join(b.f.proj,'nested/vault'),{recursive:true});
  await writeFile(join(b.f.proj,'unrelated.txt'),'already present\n');
  const result = await b.run('Hermes','Make fixture changes');
  assert.ok(result.error);
  const changes = result.events.flatMap(e=>e.t==='tool_result' ? e.changes ?? [] : []);
  assert.deepEqual(changes.map(change=>[change.path,change.observed]),[
    ['managed.txt','provider'],['new-from-provider.txt','provider'],
  ]);
  assert.match(changes[0].diff,/^-before\n\+updated in provider$/m);
  assert.doesNotMatch(JSON.stringify(changes),/SYNTHETIC_PROTECTED_CONTENT/);
});

test('provider workspace review omits a net patch already recorded by a native tool', {skip:process.platform!=='darwin'}, async t=>{
  const b = await backend(t,'opencode-observed');
  await reviewCheckout(b.f.proj);
  const result = await b.run('OpenCode','Make fixture changes');
  assert.equal(result.error,undefined);
  const changes = result.events.flatMap(e=>e.t==='tool_result' ? e.changes ?? [] : []);
  assert.deepEqual(changes.map(change=>[change.path,change.observed]),[
    ['managed.txt',undefined],['new-from-provider.txt','provider'],
  ]);
});

test('provider workspace review skips stopped processes', {skip:process.platform!=='darwin'}, async t=>{
  const b = await backend(t,'provider-observed-stop');
  await reviewCheckout(b.f.proj);
  const stop = new AbortController();
  const pending = b.run('Hermes','Change a file then keep running',{signal:stop.signal});
  try {
    const path = join(b.f.proj,'managed.txt');
    for (let n=0;n<200 && await readFile(path,'utf8')==='before\n';n++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(await readFile(path,'utf8'),'changed before stop\n');
  } finally { stop.abort(); }
  const result = await pending;
  assert.match(result.error?.message ?? '',/Turn interrupted/);
  assert.equal(result.events.some(e=>e.t==='tool_result' && e.changes?.length),false);
});

test('Cursor steps become tool rows, the reply is text, and its session id is passed back next turn', async t => {
  const b = await backend(t, 'cursor');
  const r = await b.run('Cursor', 'fix the bug', { turnId: 'first-cursor-turn' });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.events[0], { t: 'backend', target: 'Cursor', reason: 'Cursor selected' });
  const calls = r.events.filter(e => e.t === 'tool_call'), results = r.events.filter(e => e.t === 'tool_result');
  assert.deepEqual(calls.map(c => [c.risk, c.name]), [['write', 'edit a.ts'], ['exec', 'shell npm test']]);
  assert.deepEqual(results.map(x => x.id), calls.map(c => c.id));
  assert.equal(results[0].ok,false,'the legacy started-only edit has no result to confirm');
  assert.deepEqual(r.events.at(-1), { t: 'text', v: 'All done' });
  assert.ok(!r.events.some(e => e.t === 'permission'));
  assert.equal(b.calls[0].cwd, b.f.proj); assert.ok(!b.calls[0].args.includes('--resume'));
  const task = b.calls[0].args.at(-1)!.match(/in (\S+)\/task\.md/)![1];
  assert.equal(b.calls[0].taskText, 'fix the bug\n');
  await assert.rejects(readFile(join(task, 'task.md'), 'utf8'), { code: 'ENOENT' }, 'turn dir is cleaned up after exit');
  await b.run('Cursor', 'and the next', { turnId: 'second-cursor-turn', previousTurnId: 'first-cursor-turn' });
  assert.deepEqual(b.calls[1].args.slice(b.calls[1].args.indexOf('--resume'), b.calls[1].args.indexOf('--resume') + 2), ['--resume', 'cur-42']);
  await b.run('Cursor', 'third turn', { turnId: 'third-cursor-turn', previousTurnId: 'second-cursor-turn' });
  assert.ok(b.calls[2].args.includes('--resume'), 'a successful resume keeps its cursor without repeating the session ID');
  await b.run('Cursor', 'Replace the last prompt', {
    historyRevision: 7,
    history: [{role:'user',text:'Retained prompt'}],
  });
  assert.ok(!b.calls[3].args.includes('--resume'));
  assert.match(b.calls[3].taskText!, /Retained prompt/);
  assert.doesNotMatch(b.calls[3].taskText!, /and the next/);
});

test('returning after another provider uses a bounded portable handoff rather than a stale native resume', async t => {
  const b = await backend(t, 'cursor');
  await b.run('Cursor', 'First goal', { turnId: 'cursor-turn' });
  const current = 'Continue with this full prompt — ' + 'x'.repeat(40_000);
  await b.run('Cursor', current, {
    turnId: 'new-cursor-turn', previousTurnId: 'turn-on-a-different-provider',
    history: [
      { role: 'user', text: 'First goal: preserve the API' },
      { role: 'assistant', text: 'Older answer ' + '🚀'.repeat(15_000) },
      { role: 'user', text: 'Latest request: verify compatibility' },
      { role: 'tool', text: 'private Helios tool output', name: 'read_file' },
      { role: 'assistant', text: 'Work from the intervening provider' },
    ],
  });
  assert.ok(!b.calls[1].args.includes('--resume'));
  const task = b.calls[1].taskText!;
  assert.ok(task.endsWith(current + '\n'));
  assert.ok(Buffer.byteLength(task.slice(0,-current.length)) < 21_000);
  assert.match(task, /First goal:[\s\S]*Latest request:[\s\S]*intervening provider/);
  assert.doesNotMatch(task, /private Helios tool output|\uFFFD/);
});

test('a fresh project context starts a new native provider session and can resume it on the next turn', async t => {
  const b = await backend(t,'cursor');
  await b.run('Cursor','Old context',{turnId:'old-cursor-turn'});
  await b.run('Cursor','New context',{turnId:'fresh-cursor-turn',historyRevision:9});
  assert.ok(!b.calls[1].args.includes('--resume'));
  assert.equal(b.calls[1].taskText,'New context\n');
  await b.run('Cursor','Continue',{turnId:'next-cursor-turn',previousTurnId:'fresh-cursor-turn',historyRevision:9});
  assert.ok(b.calls[2].args.includes('--resume'));
});

test('Antigravity streams tool calls and text, avoids duplicating result text, and resumes next turn', async t => {
  const b = await backend(t, 'antigravity');
  const r = await b.run('Antigravity', 'check b.ts');
  assert.equal(r.error, undefined);
  assert.deepEqual(r.events[0], { t: 'backend', target: 'Antigravity', reason: 'Antigravity selected' });
  const calls = r.events.filter(e => e.t === 'tool_call');
  assert.deepEqual(calls.map(c => [c.risk, c.name]), [['write', 'Edit b.ts']]);
  assert.deepEqual(r.events.filter(e => e.t === 'text'), [{ t: 'text', v: 'Streamed answer' }]);
  assert.ok(!b.calls[0].args.includes('--resume'));
  await b.run('Antigravity', 'follow up');
  assert.deepEqual(b.calls[1].args.slice(b.calls[1].args.indexOf('--resume'), b.calls[1].args.indexOf('--resume') + 2), ['--resume', 'ag-77']);
});

test('Hermes answers in plain text and gets the recent transcript', async t => {
  const b = await backend(t, 'plain');
  const r = await b.run('Hermes', 'and now?', { history: [{ role: 'user', text: 'first ask' }, { role: 'assistant', text: 'first answer' }] as never });
  assert.equal(r.error, undefined); assert.deepEqual(r.events.at(-1), { t: 'text', v: 'Hermes reply' });
  const task = b.calls[0].args.at(-1)!.match(/in (\S+)\/task\.md/)![1];
  assert.match(b.calls[0].taskText!, /Daniel: first ask\n\nHelios: first answer[\s\S]*and now\?/);
  await assert.rejects(readFile(join(task, 'task.md'), 'utf8'), { code: 'ENOENT' });
});

test('a tool that never starts, is missing or cannot spawn reports a clear error', async t => {
  const text = (tool: string) => `${tool} didn't start. Check it is installed and signed in for helios-agent.`;
  const silent = await backend(t, 'silent', { startTimeoutMs: 100 });
  const started = Date.now(), r = await silent.run('Antigravity', 'go');
  assert.equal(r.error?.message, text('Antigravity')); assert.ok(Date.now() - started < 3000);
  assert.equal((await (await backend(t, 'missing')).run('Cursor', 'go')).error?.message, 'Cursor stopped unexpectedly');
  assert.equal((await (await backend(t, 'nospawn')).run('OpenCode', 'go')).error?.message, text('OpenCode'));
});

test('Stop ends the process', async t => {
  const b = await backend(t, 'slow');
  const config: HarnessConfig = { id: 'chat-2', cwd: b.f.proj, dirs: [], backend: 'Cursor', mode: 'default', sensitivity: 'cloud' };
  const controller = new AbortController();
  const it = b.make(config).turn([], 'go', { signal: controller.signal, history: [], getSensitivity: () => 'cloud' } as unknown as HarnessContext);
  const done = (async () => { try { for await (const _ of it); } catch (e) { return (e as Error).message; } })();
  for (let i = 0; i < 200 && !b.children.length; i++) await new Promise(r => setTimeout(r, 5));
  const child = b.children[0], closed = new Promise(r => child.once('close', r));
  await new Promise(r => setTimeout(r, 200));
  controller.abort();
  assert.equal(await done, 'Turn interrupted');
  await closed; assert.ok(child.signalCode === 'SIGTERM' || child.exitCode !== null);
});

test('the backend factory hands external choices to the external backend', () => {
  const seen: string[] = [];
  const factory = createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true,
    external: c => { seen.push(c.backend); return { async *turn() {}, close() {} }; } });
  factory({ id: 'chat-3', cwd: '/p', dirs: [], backend: 'OpenCode', mode: 'default', sensitivity: 'cloud' });
  assert.deepEqual(seen, ['OpenCode']);
  assert.throws(() => createBackendFactory({ models: { url: () => null }, caps: { capped: () => false, hit() {} }, tools: [], internet: async () => true })({ id: 'chat-3', cwd: '/p', dirs: [], backend: 'Hermes', mode: 'default', sensitivity: 'cloud' }), /unavailable/);
});
