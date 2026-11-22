import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the shipped view's event handlers and API requests without a browser or a live vault.
const source = await readFile(new URL('../../app/sections/trash.js', import.meta.url), 'utf8');
const chats = await readFile(new URL('../../app/shell/18-chats.js', import.meta.url), 'utf8');
const escape = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const h = { esc: escape, button: (label: string, o: any) => `<button ${o.attrs}>${label}</button>`, pageHead: () => '', panel: (_t: string, _s: string, body: string) => body, empty: (s: string) => s,
  group: (_t: string, rows: string) => `<section class="lgroup"><div class="lgroup-body">${rows}</div></section>`,
  lrow: (title: string, desc: string, trail: string, o: any = {}) => `<div class="lrow ${o.cls || ''}">${o.lead ? `<span class="lrow-lead">${o.lead}</span>` : ''}<span class="lrow-title">${title}</span><span class="lrow-desc">${desc}</span><span class="lrow-trail">${trail || ''}</span></div>` };
const entry = (id: string) => ({ id, name: `Chat ${id}`, from: `Chats/${id}.md`, kind: 'Item', at: null });
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
async function until(check: () => boolean) { for (let i = 0; i < 100; i++) { if (check()) return; await tick(); } assert.fail('UI did not settle'); }

class Control {
  dataset: Record<string, string>; checked = false; disabled = false; hidden = false; indeterminate = false; textContent = ''; id = ''; isConnected = true;
  constructor(dataset: Record<string, string> = {}) { this.dataset = dataset; }
  hasAttribute(name: string) { return name === 'data-tr-select' && 'trSelect' in this.dataset; }
  setAttribute(_name: string, _value: string) {}
  closest(_selector: string) { return this.dataset.tr ? this : null; }
}
function root() {
  const all = new Control(); all.id = 'trash-all';
  const controls = [all, new Control({ tr: 'empty' }), new Control({ tr: 'restore-selected' }), new Control({ tr: 'purge-selected' })];
  const error = new Control(), count = new Control(), handlers = new Map();
  let rows: Control[] = [], markup = '';
  const box = {
    isConnected: true, setAttribute() {},
    get innerHTML() { return markup; },
    set innerHTML(value: string) { markup = value; rows = [...value.matchAll(/data-tr-select="([^"]+)"/g)].map(m => new Control({ trSelect: m[1] })); },
  };
  const el = {
    isConnected: true,
    querySelector(selector: string): any { return selector === '#trash-all' ? all : selector === '#trash-count' ? count : selector === '#trash-error' ? error : selector === '#trash-list' ? box : controls.find(c => selector === `[data-tr="${c.dataset.tr}"]`); },
    querySelectorAll(_selector: string) { return [...controls, ...rows]; },
    addEventListener(type: string, handler: any) { handlers.set(type, handler); },
    removeEventListener(type: string) { handlers.delete(type); },
  };
  return { el, all, error, count, box, rows: () => rows,
    select(id: string, checked = true) { const control = rows.find(c => c.dataset.trSelect === id)!; control.checked = checked; handlers.get('change')({ target: control }); },
    selectAll(checked: boolean) { all.checked = checked; handlers.get('change')({ target: all }); },
    click(action: string) { handlers.get('click')({ target: controls.find(c => c.dataset.tr === action) }); },
  };
}
async function fixture(ids = ['a', 'b', 'c']) {
  let view: any, dialog: any, fail = '', stored = ids.map(entry), inFlight = 0, peak = 0;
  const calls: [string, string][] = [], toasts: string[] = [], events = new Map();
  const H = { h, live: true, on: (type: string, fn: any) => events.set(type, fn), addViews: (_s: string, views: any) => { view = views.trash; },
    toast: (s: string) => toasts.push(s), openDialog: (o: any) => { dialog = o; },
    call: async (method: string, path: string) => {
      calls.push([method, path]); if (method === 'GET') return stored.slice();
      inFlight++; peak = Math.max(peak, inFlight); await tick(); inFlight--;
      const id = path.split('/')[3]; if (id === fail) throw Error('Injected failure'); stored = stored.filter(x => x.id !== id); return { ok: true };
    } };
  runInNewContext(source, { window: { Helios: H } });
  const ui = root(); let cleanup = view.mount(ui.el); await until(() => ui.rows().length === ids.length);
  return { ui, calls, toasts, dialog: () => dialog, remaining: () => stored.map(x => x.id), fail: (id: string) => { fail = id; }, peak: () => peak,
    async remount() { cleanup(); cleanup = view.mount(ui.el); await until(() => !ui.all.disabled); }, leave: () => events.get('navigate')({ section: 'chats', page: 'start' }) };
}

test('Trash only purges the confirmed selection, preserves others, and retains selection across renders', async () => {
  const f = await fixture(); f.ui.select('a'); f.ui.select('c');
  assert.equal(f.ui.all.indeterminate, true); await f.remount();
  assert.equal(f.ui.rows().filter(x => x.checked).length, 2);
  f.ui.click('purge-selected');
  assert.equal(f.calls.filter(c => c[0] === 'DELETE').length, 0, 'opening or cancelling a dialog cannot purge anything');
  assert.match(f.dialog().fields, /Chat a/); assert.match(f.dialog().fields, /Chat c/); assert.doesNotMatch(f.dialog().fields, /Chat b/);
  f.dialog().onSubmit(); await until(() => f.remaining().length === 1 && !f.ui.all.disabled);
  assert.deepEqual(f.remaining(), ['b']);
  assert.deepEqual(f.calls.filter(c => c[0] === 'DELETE').map(c => c[1]).sort(), ['/api/trash/a', '/api/trash/c']);
  assert.equal(f.ui.count.textContent, '0 selected');
});

test('Trash partial failures remain selected for retry and the error survives a render', async () => {
  const f = await fixture(); f.fail('b'); f.ui.selectAll(true); f.ui.click('purge-selected'); f.dialog().onSubmit();
  await until(() => f.ui.error.textContent.includes('Injected failure') && !f.ui.all.disabled);
  assert.deepEqual(f.remaining(), ['b']); assert.equal(f.ui.rows()[0].checked, true);
  await f.remount(); assert.match(f.ui.error.textContent, /Injected failure/);
  f.fail(''); f.ui.click('purge-selected'); f.dialog().onSubmit();
  await until(() => !f.remaining().length && f.ui.count.textContent === '0 selected');
  assert.ok(f.ui.all.disabled);
});

test('Trash select all can be cleared and bulk restore leaves unselected entries alone', async () => {
  const f = await fixture(); f.ui.selectAll(true); assert.equal(f.ui.all.checked, true);
  f.ui.selectAll(false); assert.equal(f.ui.count.textContent, '0 selected');
  f.ui.select('a'); f.ui.select('b'); f.ui.click('restore-selected');
  await until(() => f.remaining().length === 1 && !f.ui.all.disabled);
  assert.deepEqual(f.remaining(), ['c']);
  assert.deepEqual(f.calls.filter(c => c[0] === 'POST').map(c => c[1]).sort(), ['/api/trash/a/restore', '/api/trash/b/restore']);
});

test('Trash limits concurrent requests and repeated submit cannot duplicate a batch', async () => {
  const f = await fixture(Array.from({ length: 11 }, (_, i) => String(i)));
  f.ui.selectAll(true); f.ui.click('purge-selected'); f.dialog().onSubmit(); f.dialog().onSubmit();
  await until(() => !f.remaining().length && f.ui.count.textContent === '0 selected');
  assert.equal(f.calls.filter(c => c[0] === 'DELETE').length, 11); assert.equal(f.peak(), 4);
});

test('quick chat deletion uses the protected endpoint once and reports failed requests', async () => {
  const calls: string[] = [], toasts: string[] = []; let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const H: any = { h, live: true, on() {}, addViews() {}, toast: (s: string) => toasts.push(s),
    call: async (method: string, path: string) => { calls.push(method + ' ' + path); await gate; } };
  runInNewContext(chats, { window: { Helios: H } });
  const first = H.trashChat('chat-a'); await H.trashChat('chat-a');
  assert.deepEqual(calls, ['DELETE /api/chats/chat-a']); release(); await first;
  assert.deepEqual(toasts, ['Moved chat to Trash']);
  H.call = async () => { throw Error('Delete unavailable'); }; await H.trashChat('chat-b');
  assert.equal(toasts.at(-1), 'Delete unavailable');
});
