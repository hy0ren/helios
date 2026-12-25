import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectActionOutput } from './terminal/action-output.mjs';
import { projectActionReceipts } from './terminal/action-receipts.mjs';
import { terminalHistory } from './terminal/history.mjs';
import { projectActions, readT3Actions } from './terminal/actions.mjs';
import { createScreen } from './terminal/screen.mjs';
import { projectProcessOwners, projectServerRows } from './terminal/servers.mjs';

test('a desktop terminal runs the configured shell as a single executable path', {skip:process.platform!=='darwin'}, async t => {
  const cwd=mkdtempSync(join(tmpdir(),'helios-custom-pty-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const shell=join(cwd,'shell with spaces');
  writeFileSync(shell,'#!/bin/sh\nprintf "fixture: %s\\nfeatures: %s\\n" "$1" "${fish_features-unset}"\nread answer\nprintf "received: %s\\n" "$answer"\n',{mode:0o700});
  const pty=fileURLToPath(new URL('./terminal/pty.py',import.meta.url));
  const run=(configured, answer, features={})=>new Promise((resolve,reject)=>{
    const child=spawn('/usr/bin/python3',['-I',pty,'80','24'],{
      cwd,env:{HOME:cwd,PATH:'/usr/bin:/bin',HELIOS_TERMINAL_SHELL:configured,...features},stdio:['pipe','pipe','pipe','pipe'],
    });
    t.after(()=>child.kill());
    const timeout=setTimeout(()=>{child.kill(); reject(Error('The fixture terminal did not exit'));},10_000);
    let output='', sent=false;
    child.on('error',reject);
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      output+=chunk;
      if (!sent && answer && output.includes('fixture: -i')) { sent=true; child.stdin.write(answer+'\n'); }
    });
    child.on('close',code=>{clearTimeout(timeout);resolve({code,output});});
  });
  const success=await run(shell,'hello from the PTY',{fish_features:'query-term'});
  assert.equal(success.code,0);
  assert.match(success.output,/received: hello from the PTY/);
  assert.match(success.output,/features: unset/);
  const fish=join(cwd,'fish'), alias=join(cwd,'fish alias');
  linkSync(shell,fish);
  symlinkSync(fish,alias);
  assert.match((await run(alias,'default flags')).output,/features: no-query-term/);
  assert.match((await run(fish,'explicit flags',{fish_features:'query-term,qmark-noglob'})).output,/features: query-term,qmark-noglob/);
  const invalid=await run('shell with spaces');
  assert.equal(invalid.code,1);
  assert.match(invalid.output,/absolute path to an executable/);
});

test('closing a terminal ends jobs that ignore hangup, even when short sleeps run long', {skip:process.platform!=='darwin'}, async t => {
  const dir=mkdtempSync(join(tmpdir(),'helios-pty-stop-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const pty=join(dir,'pty.py');
  const source=readFileSync(new URL('./terminal/pty.py',import.meta.url),'utf8');
  writeFileSync(pty,source.replace('stopping = False','stopping = False\n_sleep = time.sleep\ntime.sleep = lambda s: _sleep(max(s, 0.15))'));
  const child=spawn('/usr/bin/python3',['-I',pty,'80','24'],{
    cwd:dir,env:{PATH:process.env.PATH,HOME:dir,HELIOS_TERMINAL_SHELL:'/bin/bash'},stdio:['pipe','pipe','pipe','pipe'],
  });
  let output='', job;
  t.after(()=>{ child.kill('SIGKILL'); if (job) try { process.kill(job,'SIGKILL'); } catch {} });
  const closed=new Promise(resolve=>child.once('close',resolve));
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('The background job did not start: '+output)),10_000);
    child.stdout.setEncoding('utf8').on('data',chunk=>{
      output+=chunk;
      job=Number(/\nbackground-pid:(\d+)\r?\n/.exec(output)?.[1]);
      if (job) { clearTimeout(timeout); resolve(); }
    });
    child.stdin.write(`/bin/sh -c 'trap "" HUP TERM; printf "\\nbackground-pid:%s\\n" "$$"; exec /bin/sleep 30' &\n`);
  });
  const started=performance.now();
  child.kill('SIGTERM');
  await closed;
  assert.ok(performance.now()-started<2500,'the terminal stops promptly');
  // Dead is enough: a zombie only waits for its new parent to collect it.
  assert.match(spawnSync('/bin/ps',['-p',String(job),'-o','state='],{encoding:'utf8'}).stdout.trim(),/^(Z.*)?$/,'the job is gone');
});

test('project servers are TCP listeners owned by the requested terminal tree', () => {
  const owners = projectProcessOwners('31 1\n33 31\n38 33\n77 1\n79 77\n',new Map([[31,'Shell 1']]));
  assert.deepEqual([...owners.keys()],[31,33,38]);
  const sockets = [
    'p31','f4','tIPv4','n127.0.0.1:4100',
    'p33','f5','tIPv6','n*:3000','f6','tIPv4','n127.0.0.1:8500',
    'p38','f7','tIPv4','n*:5173','f8','tIPv4','n192.0.2.2:7000',
    'p79','f3','tIPv4','n127.0.0.1:9500',
  ].join('\n');
  assert.deepEqual(projectServerRows(sockets,owners,'8500'),[
    {port:3000,address:'http://[::1]:3000/',shell:'Shell 1'},
    {port:5173,address:'http://127.0.0.1:5173/',shell:'Shell 1'},
  ]);
});

const row = (screen, n) => screen.snapshot().lines[n].map(([text]) => text).join('').trimEnd();

test('find matches literal text across styles and searches scrollback and the active screen', () => {
  const screen = createScreen(20, 3);
  screen.write('old \x1b[31ma.\x1b[0mb\r\nsecond\r\nthird\r\nnew A.B');
  const live = screen.snapshot().history.next;
  assert.deepEqual(screen.find('a.b'),{matches:[{row:0,start:4,end:7},{row:live+2,start:4,end:7}],capped:false});
  assert.deepEqual(screen.find('missing'),{matches:[],capped:false});
  screen.write('\x1b[?1049happ a.b');
  assert.deepEqual(screen.find('a.b'),{matches:[{row:0,start:4,end:7}],capped:false});
});

test('cursor, erase, and style changes persist across stream chunks', () => {
  const screen = createScreen(12, 4);
  screen.write('start\r\x1b[');
  screen.write('2K\x1b[31mred\x1b[0m\x1b[2;4Hthere');
  assert.equal(row(screen, 0), 'red');
  assert.equal(row(screen, 1), '   there');
  assert.equal(screen.snapshot().lines[0][0][1].fg, 1);
  assert.deepEqual(screen.snapshot().cursor, { row: 1, column: 8 });
});

test('alternate screen, cursor replies, and xterm modes are scoped to the named sequences', () => {
  const replies = [];
  const screen = createScreen(12, 4, reply => replies.push(reply));
  screen.write('prompt\x1b[?1049h\x1b[?1;2004h');
  screen.write('app\x1b]52;clipboard;injected\x1b\\\x1b[6n');
  assert.equal(row(screen, 0), 'app');
  assert.deepEqual(replies, ['\x1b[1;4R']);
  assert.ok(screen.snapshot().alternate && screen.snapshot().applicationCursor && screen.snapshot().bracketedPaste);
  screen.write('\x1b[?1049l');
  assert.equal(row(screen, 0), 'prompt');
  assert.equal(screen.snapshot().alternate, false);
});

test('scroll margins and resize keep visible editor rows and the cursor in bounds', () => {
  const screen = createScreen(12, 4);
  screen.write('top\x1b[4;1Hbottom\x1b[2;3r\x1b[2;1Ha\r\nb\r\nc');
  assert.deepEqual([0, 1, 2, 3].map(n => row(screen, n)), ['top', 'b', 'c', 'bottom']);
  screen.resize(5, 3);
  assert.equal(screen.snapshot().lines.length, 3);
  assert.equal(screen.snapshot().columns, 5);
  assert.ok(screen.snapshot().cursor.row < 3);
  screen.resize(5, 5);
  screen.write('\x1b[3;1Hmore\r\nnext');
  assert.deepEqual([0, 1, 2, 3].map(n => row(screen, n)), ['top', 'more', 'next', '']);
});

test('mouse tracking and coordinate encoding can be toggled and reset independently', () => {
  const screen = createScreen(12, 4);
  screen.write('\x1b[?1002;1006h');
  assert.equal(screen.snapshot().mouseMode,1002);
  assert.equal(screen.snapshot().mouseEncoding,1006);
  screen.write('\x1b[?1000l\x1b[?1006l');
  assert.equal(screen.snapshot().mouseMode,1002);
  assert.equal(screen.snapshot().mouseEncoding,0);
  screen.write('\x1b[?1003;1005h\x1b[?1002l');
  assert.equal(screen.snapshot().mouseMode,1003);
  assert.equal(screen.snapshot().mouseEncoding,1005);
  screen.write('\x1bc');
  assert.equal(screen.snapshot().mouseMode,0);
  assert.equal(screen.snapshot().mouseEncoding,0);
});

const savedText = history => history.rows.map(row => row.map(([text]) => text).join('').trimEnd());

test('scrollback saves styled normal rows, excludes alternate and margin scrolling, and clears separately', () => {
  const screen = createScreen(12, 4);
  screen.write('\x1b[31mred\x1b[0m\r\nsecond\r\nthird\r\nfourth\r\nfifth');
  const { first, next } = screen.snapshot().history;
  assert.equal(next - first, 1);
  assert.deepEqual(savedText(screen.history(first, 16)), ['red']);
  assert.equal(screen.history(first, 1).rows[0][0][1].fg, 1);
  screen.write('\x1b[?1049h1\r\n2\r\n3\r\n4\r\n5\x1b[3J');
  assert.equal(screen.snapshot().history, null);
  assert.equal(screen.history(first, 16), null);
  screen.write('\x1b[?1049l\x1b[2;3r\x1b[3;1H\r\n');
  assert.deepEqual(screen.snapshot().history, { first, next });
  screen.write('\x1b[3J');
  assert.deepEqual(screen.snapshot().history, { first:next, next });
  assert.equal(row(screen, 0), 'second');
});

test('scrollback keeps absolute ids through eviction and preserves rows displaced by shrink', () => {
  const screen = createScreen(12, 4);
  screen.write('one\r\ntwo\r\nthree\r\nfour');
  screen.resize(12, 2);
  assert.deepEqual(savedText(screen.history(0, 16)), ['one', 'two']);
  for (let i=0;i<5100;i++) screen.write('\r\n'+i);
  const { first, next } = screen.snapshot().history;
  assert.ok(first > 0);
  assert.equal(next - first, 5000);
  const page = screen.history(0, 200);
  assert.equal(page.first, first);
  assert.ok(page.rows.length <= 64);
  assert.deepEqual(savedText(screen.history(next-2, 64)), ['5096', '5097']);
  screen.write('\x1bc');
  assert.deepEqual(screen.snapshot().history, { first:next, next });
});

test('highly styled output hits the history memory budget before the row limit', () => {
  const screen = createScreen(160, 2);
  const colorful = '\x1b[31ma\x1b[32mb'.repeat(80);
  for (let i=0;i<200;i++) screen.write(colorful+'\r\n');
  const { first, next } = screen.snapshot().history;
  assert.equal(next,199);
  assert.ok(first > 0);
  assert.ok(next-first < 150);
  assert.ok(screen.history(first,64).rows.every(row=>row.length===160));
});

test('archives the normal buffer and copies the buffer currently on screen', () => {
  const screen = createScreen(20, 2);
  screen.write('\x1b[31mold\x1b[0m\r\nrecent\r\nlast\x1b[?1049hfull-screen editor');
  assert.equal(screen.copyText(),'full-screen editor');
  const rows = screen.archive();
  assert.deepEqual(savedText({rows}),['old','recent','last']);
  assert.equal(rows[0][0][1].fg,1);
  screen.write('\x1b[?1049l');
  assert.equal(screen.copyText(),'old\nrecent\nlast');
  const restored = createScreen(20,2,undefined,rows);
  assert.deepEqual(savedText(restored.history(0,64)),['old','recent','last']);
  assert.equal(row(restored,0),'');
  restored.write('\x1b[3Jfresh');
  assert.deepEqual(savedText({rows:restored.archive()}),['fresh']);
});

test('terminal history files are private, bound to the checkout and refuse unsafe files', t => {
  const userData = mkdtempSync(join(tmpdir(),'helios-terminal-history-'));
  t.after(()=>rmSync(userData,{recursive:true,force:true}));
  const history = terminalHistory(userData);
  const id = 'chat-'+'a'.repeat(36), path = '/fixture/project';
  const screen = createScreen(20,2);
  screen.write('saved');
  history.write(id,{ path,tabs:[{name:'Shell 1',rows:screen.archive()}] });
  const file = join(userData,'terminal-history',id+'.json');
  assert.equal(lstatSync(file).mode & 0o777,0o600);
  assert.equal(lstatSync(join(userData,'terminal-history')).mode & 0o777,0o700);
  assert.deepEqual(savedText(history.read(id,path).tabs[0]),['saved']);
  assert.equal(history.read(id,'/different/checkout'),null);
  renameSync(file,file+'.old');
  symlinkSync(file+'.old',file);
  assert.equal(history.read(id,path),null);
  history.remove(id);
  assert.equal(history.read(id,path),null);
  writeFileSync(file,'{"version":1,', {mode:0o600});
  assert.equal(history.read(id,path),null);
});

test('restores 5,000 saved lines in each of four terminal tabs', t => {
  const userData = mkdtempSync(join(tmpdir(),'helios-terminal-history-'));
  t.after(()=>rmSync(userData,{recursive:true,force:true}));
  const history = terminalHistory(userData), id = 'chat-'+'b'.repeat(36), path = '/fixture/project';
  const screen = createScreen(160, 24);
  for (let i=1;i<=5100;i++) screen.write(String(i).padEnd(160,'\\')+'\r\n');
  const archived = screen.archive();
  assert.equal(archived.length,5000);
  history.write(id,{path,tabs:Array.from({length:4},(_,i)=>({name:'Shell '+(i+1),rows:archived}))});
  const state = history.read(id,path);
  assert.equal(state.tabs.length,4);
  for (const {rows} of state.tabs) {
    const restored = createScreen(160,24,undefined,rows);
    assert.equal(restored.snapshot().history.next,5000);
    assert.deepEqual(restored.history(0,1).rows,archived.slice(0,1));
    assert.deepEqual(restored.history(4999,1).rows,archived.slice(-1));
    assert.ok(restored.copyText().includes('5100'));
  }
});

test('T3 actions read only a bounded regular config and normalize multiline commands', async t => {
  const checkout = realpathSync(mkdtempSync(join(tmpdir(),'helios-action-import-')));
  t.after(()=>rmSync(checkout,{recursive:true,force:true}));
  const path = join(checkout,'t3.json'), other = join(checkout,'other.json');
  const source = {name:' Build ',command:'echo start\r\necho finish',icon:'play',stopOnSettle:true};
  await assert.rejects(readT3Actions(checkout),/No t3.json/);
  writeFileSync(path,'{');
  await assert.rejects(readT3Actions(checkout),/invalid JSON/);
  writeFileSync(path,'{"scripts":{}}');
  await assert.rejects(readT3Actions(checkout),/no scripts list/);
  writeFileSync(path,' '.repeat(256*1024+1));
  await assert.rejects(readT3Actions(checkout),/256 KiB/);
  writeFileSync(path,JSON.stringify({scripts:[source,source,{name:'Unsafe',command:'echo \0'}]}));
  assert.deepEqual(await readT3Actions(checkout),{candidates:[{name:'Build',command:'echo start\necho finish',stopOnSettle:true}],skipped:2});
  renameSync(path,other);
  symlinkSync(other,path);
  await assert.rejects(readT3Actions(checkout),/regular t3.json/);
  rmSync(path);
  linkSync(other,path);
  await assert.rejects(readT3Actions(checkout),/regular t3.json/);
});

test('importing saved actions is additive, idempotent, and atomic beyond project capacity', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-store-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  const store = projectActions(data), project = '/fixture/project', first = {name:'Build',command:'echo one\necho two'};
  const [existing] = store.save(project,first);
  assert.deepEqual(store.importActions(project,[first,first]),[existing]);
  const sameName = {name:'Build',command:'make build'};
  const actions = store.importActions(project,[sameName]);
  assert.equal(actions[0].id,existing.id);
  assert.equal(actions[1].command,sameName.command);
  assert.throws(()=>store.importActions(project,Array.from({length:24},(_,i)=>({name:'Action '+i,command:'make'}))),/Choose fewer/);
  assert.deepEqual(store.read(project),actions);
});


test('saved action stop on settle is an explicit boolean and defaults off', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-stop-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  const store = projectActions(data), project = '/fixture/project';
  const [legacy] = store.save(project,{name:'Legacy',command:'echo legacy'});
  assert.equal(store.read(project)[0].stopOnSettle,undefined);
  const [enabled] = store.save(project,{...legacy,stopOnSettle:true});
  assert.equal(store.read(project)[0].stopOnSettle,true);
  const [disabled] = store.save(project,{...enabled,stopOnSettle:false});
  assert.notEqual(disabled.stopOnSettle,true);
  assert.notEqual(store.read(project)[0].stopOnSettle,true);
  assert.throws(()=>store.save(project,{...disabled,stopOnSettle:'true'}),/stop on settle/i);
  assert.throws(()=>store.importActions(project,[{name:'Invalid',command:'echo',stopOnSettle:1}]),/Invalid project action/);
  assert.deepEqual(store.read(project),[disabled]);
});

test('T3 preview imports selected stop on settle and keeps existing duplicates unchanged', async t => {
  const checkout = realpathSync(mkdtempSync(join(tmpdir(),'helios-action-preview-')));
  const data = mkdtempSync(join(tmpdir(),'helios-action-store-'));
  t.after(()=>{ rmSync(checkout,{recursive:true,force:true}); rmSync(data,{recursive:true,force:true}); });
  writeFileSync(join(checkout,'t3.json'),JSON.stringify({scripts:[
    {name:'Existing',command:'echo existing',stopOnSettle:true},
    {name:'Selected',command:'echo selected',stopOnSettle:true},
    {name:'Unselected',command:'echo unselected',stopOnSettle:true},
    {name:'String',command:'echo string',stopOnSettle:'true'},
  ]}));
  const {candidates} = await readT3Actions(checkout);
  assert.equal(candidates[1].stopOnSettle,true);
  assert.notEqual(candidates[3].stopOnSettle,true);
  const store = projectActions(data), project = '/fixture/project';
  const [existing] = store.save(project,{name:'Existing',command:'echo existing'});
  const actions = store.importActions(project,[candidates[0],candidates[1],candidates[3]]);
  assert.deepEqual(actions[0],existing);
  assert.equal(actions[1].stopOnSettle,true);
  assert.notEqual(actions[2].stopOnSettle,true);
  assert.deepEqual(store.read(project),actions);
  assert.deepEqual(store.importActions(project,[candidates[0],candidates[1]]),actions);
  assert.equal(actions.some(action=>action.name === 'Unselected'),false);
});

test('settlement hooks require explicit opt-in and record when the saved command was enabled', async t => {
  const checkout = realpathSync(mkdtempSync(join(tmpdir(),'helios-action-settlement-')));
  t.after(()=>rmSync(checkout,{recursive:true,force:true}));
  let now = 100;
  const project = '/fixture/project', store = projectActions(checkout,()=>now);
  const command = 'echo clean';
  const [original] = store.save(project,{name:'Clean',command});
  assert.equal(original.runOnSettle,undefined);
  const [enabled] = store.save(project,{...original,runOnSettle:true});
  assert.equal(enabled.runOnSettle,true);
  assert.equal(enabled.runOnSettleSince,100);
  now = 200;
  const [renamed] = store.save(project,{...enabled,name:'Cleanup'});
  assert.equal(renamed.runOnSettleSince,100);
  const [updated] = store.save(project,{...renamed,command:'echo revised'});
  assert.equal(updated.runOnSettleSince,200);
  const [disabled] = store.save(project,{...updated,runOnSettle:false});
  assert.equal(disabled.runOnSettleSince,undefined);
  assert.throws(()=>store.save(project,{...disabled,runOnSettle:'true'}),/run on settle/i);
  writeFileSync(join(checkout,'t3.json'),JSON.stringify({scripts:[
    {name:'Auto clean',command,runOnSettle:true},
    {name:'Manual clean',command,runOnSettle:'true'},
  ]}));
  const {candidates} = await readT3Actions(checkout);
  assert.deepEqual(candidates,[{name:'Auto clean',command,runOnSettle:true},{name:'Manual clean',command}]);
  assert.equal(store.read(project).length,1);
  const [,scheduled,manual] = store.importActions(project,candidates);
  assert.equal(scheduled.runOnSettle,true);
  assert.equal(scheduled.runOnSettleSince,200);
  assert.equal(manual.runOnSettleSince,undefined);
});

test('imported worktree setup commands keep their own opt-in and enable time', async t => {
  const checkout = realpathSync(mkdtempSync(join(tmpdir(),'helios-action-worktree-')));
  t.after(()=>rmSync(checkout,{recursive:true,force:true}));
  let now = 100;
  const store = projectActions(checkout,()=>now), project = '/fixture/project';
  writeFileSync(join(checkout,'t3.json'),JSON.stringify({scripts:[
    {name:'Setup',command:'echo setup',runOnWorktreeCreate:true},
    {name:'Manual',command:'echo manual',runOnWorktreeCreate:'true'},
  ]}));
  const {candidates} = await readT3Actions(checkout);
  assert.deepEqual(candidates,[{name:'Setup',command:'echo setup',runOnWorktreeCreate:true},{name:'Manual',command:'echo manual'}]);
  const [setup] = store.importActions(project,[candidates[0]]);
  assert.equal(setup.runOnWorktreeCreateSince,100);
  assert.equal(setup.runOnSettle,undefined);
  now = 200;
  const [edited] = store.save(project,{...setup,command:'echo revised',runOnSettle:true});
  assert.equal(edited.runOnWorktreeCreateSince,200);
  assert.equal(edited.runOnSettleSince,200);
  assert.throws(()=>store.save(project,{...edited,runOnWorktreeCreate:'true'}),/worktree creation/i);
  assert.deepEqual(store.read(project),[edited]);
});

test('saved project actions reject unsafe directory and file permissions', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-perms-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  const store = projectActions(data), project = '/fixture/project';
  store.save(project,{name:'Build',command:'npm test'});
  const dir = join(data,'project-actions');
  chmodSync(dir,0o755);
  assert.throws(()=>store.read(project),/Could not open saved project actions/);
  assert.throws(()=>store.save(project,{name:'Lint',command:'npm run lint'}),/Could not open saved project actions/);
  chmodSync(dir,0o700);
  const [file] = store.read(project);
  assert.equal(file.name,'Build');
});

test('background action consent is private, per project, and retains its enable time', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-background-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  let now = 123;
  const store = projectActions(data,()=>now), project = '/fixture/project';
  assert.equal(store.background(project),null);
  assert.deepEqual(store.setBackground(project,true),{enabledAt:123});
  now = 456;
  assert.deepEqual(store.setBackground(project,true),{enabledAt:123});
  assert.equal(projectActions(data).background('/other/project'),null);
  assert.deepEqual(projectActions(data).background(project),{enabledAt:123});
  const dir = join(data,'project-actions');
  const path = join(dir,createHash('sha256').update(project).digest('hex')+'.json.background');
  assert.equal(lstatSync(dir).mode & 0o777,0o700);
  assert.equal(lstatSync(path).mode & 0o777,0o600);
  assert.throws(()=>store.setBackground(project,1),/boolean/);
  chmodSync(path,0o644);
  assert.throws(()=>store.background(project),/Could not read/);
  chmodSync(path,0o600);
  assert.equal(store.setBackground(project,false),null);
  assert.equal(store.background(project),null);
  assert.deepEqual(store.setBackground(project,true),{enabledAt:456});
  rmSync(path);
  symlinkSync('/dev/null',path);
  assert.throws(()=>store.background(project),/Could not open/);
});

test('action receipts persist private claims and outcomes without storing keys', t => {
  const userData = mkdtempSync(join(tmpdir(),'helios-receipts-'));
  t.after(()=>rmSync(userData,{recursive:true,force:true}));
  const first = projectActionReceipts(userData,()=>1234), second = projectActionReceipts(userData,()=>9999);
  assert.equal(first.epoch,1234);
  assert.equal(second.epoch,1234);
  assert.equal(first.read('secret command'),null);
  assert.equal(first.claim('secret command'),true);
  assert.equal(second.claim('secret command'),false);
  assert.equal(second.read('secret command'),'started');
  assert.throws(()=>first.finish('missing','failed'),/not claimed/);
  assert.throws(()=>first.finish('secret command','other'),/outcome/);
  second.finish('secret command','succeeded');
  first.finish('secret command','succeeded');
  assert.throws(()=>first.finish('secret command','failed'),{code:'EEXIST'});
  assert.equal(projectActionReceipts(userData).read('secret command'),'succeeded');
  assert.equal(first.claim('another'),true);
  first.finish('another','failed');
  assert.equal(second.read('another'),'failed');
  const dir = join(userData,'action-receipts');
  assert.equal(lstatSync(dir).mode & 0o777,0o700);
  for (const name of readdirSync(dir)) {
    assert.equal(name.includes('secret command'),false);
    assert.equal(lstatSync(join(dir,name)).mode & 0o777,0o600);
  }
});

test('action receipts reject unsafe directories and receipt symlinks', t => {
  const userData = mkdtempSync(join(tmpdir(),'helios-receipts-'));
  t.after(()=>rmSync(userData,{recursive:true,force:true}));
  const store = projectActionReceipts(userData,()=>1), dir = join(userData,'action-receipts');
  symlinkSync(join(dir,'epoch'),join(dir,createHash('sha256').update('key').digest('hex')+'.claim'));
  assert.throws(()=>store.read('key'));
  assert.equal(store.claim('key'),false);
  chmodSync(dir,0o755);
  assert.throws(()=>store.claim('other'),/Unsafe/);
  assert.throws(()=>projectActionReceipts(userData),/Unsafe/);
});


test('action output is private, bound, immutable, and bounded', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-output-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  const store = projectActionOutput(data), binding = {id:'chat-'+'a'.repeat(36),path:'/checkout',project:'/project'};
  const report = i => ({key:i.toString(16).padStart(64,'0'),name:'Build',output:'\x1b[31moutput '+i,ok:true});
  assert.deepEqual(store.read(binding),[]);
  store.write(binding,report(0));
  store.write(binding,{...report(0),output:'replacement'});
  assert.deepEqual(store.read(binding),[report(0)]);
  assert.deepEqual(store.read({...binding,path:'/other'}),[]);
  assert.throws(()=>store.write({...binding,project:'/other'},report(1)));
  for (let i=1;i<14;i++) store.write(binding,report(i));
  assert.deepEqual(store.read(binding),Array.from({length:12},(_,i)=>report(i+2)));
  const dir = join(data,'action-output'), file = join(dir,binding.id+'.json');
  assert.equal(lstatSync(dir).mode & 0o777,0o700);
  assert.equal(lstatSync(file).mode & 0o777,0o600);
  renameSync(file,file+'.old');
  symlinkSync(file+'.old',file);
  assert.deepEqual(store.read(binding),[]);
  assert.throws(()=>store.write(binding,report(20)));
  rmSync(file); linkSync(file+'.old',file);
  assert.deepEqual(store.read(binding),[]);
  assert.throws(()=>store.write(binding,report(20)));
});

test('action output retains at most 24 sessions and rejects invalid reports', t => {
  const data = mkdtempSync(join(tmpdir(),'helios-action-output-'));
  t.after(()=>rmSync(data,{recursive:true,force:true}));
  const store = projectActionOutput(data), binding = {id:'chat-'+'0'.repeat(36),path:'/checkout',project:'/project'};
  const report = {key:'a'.repeat(64),name:'Build',output:'x'.repeat(30000),ok:false};
  for (let i=0;i<25;i++) store.write({...binding,id:'chat-'+i.toString(16).padStart(36,'0')},report);
  assert.equal(readdirSync(join(data,'action-output')).filter(n=>n.endsWith('.json')).length,24);
  assert.throws(()=>store.write(binding,{...report,key:'../bad'}));
  assert.throws(()=>store.write(binding,{...report,output:'x'.repeat(30001)}));
});
