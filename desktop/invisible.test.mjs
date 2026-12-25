import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createInvisible } from './invisible.mjs';

const fakeWindow = () => ({ calls: [], isDestroyed: () => false, setContentProtection(v) { this.calls.push(['protect', v]); }, setHiddenInMissionControl(v) { this.calls.push(['mission', v]); } });
function setup(t, platform = 'darwin') {
  const dir = mkdtempSync(join(tmpdir(), 'helios-invisible-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'invisible.json'), app = new EventEmitter(), open = [fakeWindow()], docks = [];
  const make = () => createInvisible({ app, windows: () => open, file, platform, dock: () => docks.push(1) });
  return { dir, file, app, open, docks, make };
}

test('hiding covers open windows, later windows and the next launch', t => {
  const f = setup(t), invisible = f.make(), seen = [];
  invisible.onChange(on => seen.push(on));
  assert.equal(invisible.on, false);
  f.app.emit('browser-window-created', {}, f.open[0]);
  assert.deepEqual(f.open[0].calls, [], 'a visible Helios changes no window');
  invisible.toggle();
  assert.deepEqual(f.open[0].calls, [['protect', true], ['mission', true]]);
  const later = fakeWindow(); f.app.emit('browser-window-created', {}, later);
  assert.deepEqual(later.calls, [['protect', true], ['mission', true]]);
  assert.equal(statSync(f.file).mode & 0o777, 0o600);
  assert.equal(f.make().on, true, 'the setting survives a restart');
  invisible.set(true);
  invisible.set(false);
  assert.deepEqual(seen, [true, false]);
  assert.equal(f.docks.length, 2);
  assert.deepEqual(f.open[0].calls.slice(-2), [['protect', false], ['mission', false]]);
  assert.deepEqual(readdirSync(f.dir), ['invisible.json']);
});

test('an unreadable setting starts visible, and other systems skip Mission Control', t => {
  const f = setup(t, 'win32'); writeFileSync(f.file, '{broken');
  const invisible = f.make();
  assert.equal(invisible.on, false);
  invisible.set(true);
  assert.deepEqual(f.open[0].calls, [['protect', true]]);
});
