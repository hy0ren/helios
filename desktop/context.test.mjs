import assert from 'node:assert/strict';
import { createContext } from './context.mjs';

const calls = [];
const context = createContext({ platform: 'darwin', run: async (file, args, options) => {
  calls.push({ file, args, options });
  return { stdout: JSON.stringify(args[0] === 'foreground' ? { app: 'Fixture editor', title: 'Fixture note', windowId: 42, ownerPid: 123 } : { app: 'Fixture editor', title: 'Changed fixture title', text: 'Visible fixture text' }) };
} });
assert.deepEqual(await context.foreground(), { app: 'Fixture editor', title: 'Fixture note', windowId: 42, ownerPid: 123 });
assert.deepEqual(await context.capture(42, 123), { app: 'Fixture editor', title: 'Changed fixture title', text: 'Visible fixture text' });
assert.deepEqual(calls.map(c => c.args), [['foreground'], ['capture', '42', '123']]);
assert(calls.every(c => c.options.timeout === 20_000 && c.options.maxBuffer === 512 * 1024));
for (const id of [undefined, 0, -1, 2.5, '42', NaN, 0x100000000]) await assert.rejects(context.capture(id, 123), /Choose an open app/);
for (const pid of [undefined, 0, -1, 1.5, '123', NaN, 0x80000000]) await assert.rejects(context.capture(42, pid), /Choose an open app/);
assert.equal(calls.length, 2, 'invalid IDs or PIDs must never invoke helper');
await assert.rejects(createContext({ platform: 'linux', run: () => { throw Error('must not execute'); } }).foreground(), /macOS only/);
for (const value of [null, [], {}, { app: 'x', title: 'x', ownerPid: 0 }, { app: 'x', title: 'x', ownerPid: '123' }, { app: 'x', title: 'x', ownerPid: 123, windowId: '42' }, { app: 'x', title: 'x', ownerPid: 123, windowId: -1 }]) {
  await assert.rejects(createContext({ platform: 'darwin', run: async () => ({ stdout: JSON.stringify(value) }) }).foreground(), /invalid response/);
}
await assert.rejects(createContext({ platform: 'darwin', run: async () => ({ stdout: '{' }) }).capture(42, 123), /invalid response/);
await assert.rejects(createContext({ platform: 'darwin', run: async () => ({ stdout: '{"text":4}' }) }).capture(42, 123), /invalid response/);
const bounded = await createContext({ platform: 'darwin', run: async () => ({ stdout: JSON.stringify({ text: 'x'.repeat(70_000), app: 'a'.repeat(300), title: 'b'.repeat(2000) }) }) }).capture(42, 123);
assert.equal(bounded.text.length, 60_000); assert.equal(bounded.app.length, 200); assert.equal(bounded.title.length, 1000);
for (const [error, message] of [[{ code: 'ENOENT' }, /build.sh/], [{ stderr: 'SCREEN_PERMISSION_REQUIRED\n' }, /System Settings/], [{ stderr: 'secret contents', message: 'secret contents' }, /Could not read this window/]]) {
  await assert.rejects(createContext({ platform: 'darwin', run: async () => { throw error; } }).capture(42, 123), message);
}
console.log('Desktop context tests OK (injected helper only; no capture or permission request)');
