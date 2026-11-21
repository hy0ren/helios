import assert from 'node:assert/strict';
import { lstatSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { terminalHistory } from './terminal/history.mjs';
import { createScreen } from './terminal/screen.mjs';

const row = (screen, n) => screen.snapshot().lines[n].map(([text]) => text).join('').trimEnd();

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
  for (let i=0;i<1100;i++) screen.write('\r\n'+i);
  const { first, next } = screen.snapshot().history;
  assert.ok(first > 0);
  assert.ok(next - first <= 1000);
  const page = screen.history(0, 200);
  assert.equal(page.first, first);
  assert.ok(page.rows.length <= 64);
  assert.deepEqual(savedText(screen.history(next-2, 64)), ['1096', '1097']);
  screen.write('\x1bc');
  assert.deepEqual(screen.snapshot().history, { first:next, next });
});

test('highly styled output hits the history memory budget before the row limit', () => {
  const screen = createScreen(160, 2);
  const colorful = '\x1b[31ma\x1b[32mb'.repeat(80);
  for (let i=0;i<100;i++) screen.write(colorful+'\r\n');
  const { first, next } = screen.snapshot().history;
  assert.equal(next,99);
  assert.ok(next-first < 64);
  assert.ok(screen.history(first,64).rows.every(row=>row.length===160));
});

test('archives scrollback and normal screen together without preserving alternate screen or control sequences', () => {
  const screen = createScreen(20, 2);
  screen.write('\x1b[31mold\x1b[0m\r\nrecent\r\nlast\x1b[?1049hfull-screen editor');
  const rows = screen.archive();
  assert.deepEqual(savedText({rows}),['old','recent','last']);
  assert.equal(rows[0][0][1].fg,1);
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
