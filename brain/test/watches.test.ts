import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { EventLog } from '../src/log.ts';
import { createPush } from '../src/push.ts';
import { Scheduler } from '../src/scheduler.ts';
import { createWatches, type AskInput, type Reply, type Wait } from '../src/watches.ts';

const URL1 = 'https://a.example/jobs', HOUR = 3_600_000, signal = new AbortController().signal;
type Step<T> = T | Error | (() => T | Promise<T>);
async function fixture(t: TestContext, o: { scheduler?: any } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'watches-')), vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  const log = new EventLog(vault), sent: { payload: any }[] = [], store = new Map<string, string>();
  const push = createPush({ secrets: { get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: string) => { store.set(k, v); }, del: async () => {} } as never, dataDir: dir, send: async (_s, payload) => { sent.push({ payload: JSON.parse(payload) }); return 201; } });
  await push.subscribe({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'k', auth: 'a' } });
  const jobs = new Map<string, any>();
  const f = {
    dir, vault, log, sent, jobs, pages: [] as Step<string>[], replies: [] as Step<Reply | { wait: Wait }>[], asks: [] as AskInput[], off: new Set<Wait>(), readies: [] as Wait[], failLog: false, now: Date.parse('2026-12-24T09:00:00Z'),
    scheduler: o.scheduler ?? { add: (j: any) => { jobs.set(j.id, j); }, remove: (id: string) => { jobs.delete(id); }, list: () => [...jobs.values()].map(j => ({ id: j.id, when: j.when })) },
    async next<T>(list: Step<T>[]): Promise<T> { const s = list.length > 1 ? list.shift()! : list[0]; if (s instanceof Error) throw s; return typeof s === 'function' ? await (s as () => T)() : s; },
    make: () => createWatches({ vault, scheduler: f.scheduler, now: () => f.now, log: { append: async e => { if (f.failLog) throw new Error('disk full'); const ev = await log.append(e); await push.notify(ev); return ev; } },
      page: () => f.next(f.pages), ask: i => { f.asks.push(i); return f.next(f.replies); }, ready: async w => { f.readies.push(w); return !f.off.has(w); }, runsLocal: a => a === 'scout' ? false : a === 'ledger' ? true : undefined }),
    titles: () => sent.map(s => s.payload.title), systemLog: async () => { const at = join(vault.root, 'System/Log'); return (await Promise.all((await readdir(at)).map(n => readFile(join(at, n), 'utf8')))).join(''); },
  };
  const watches = f.make(); t.after(async () => { await watches.close(); await rm(dir, { recursive: true, force: true }); });
  const page = (more = {}) => watches.add({ kind: 'page', look: 'the page', url: URL1, when: 'daily 09:00', ...more });
  const one = async () => (await watches.list()).items[0], run = (id: string) => jobs.get(id).run({ signal }) as Promise<void>;
  const note = (id: string) => vault.read(`Watches/${id}.md`), edit = async (id: string, fm: object, body?: string) => { const n = await note(id); await vault.write(n.path, { ...n.fm, ...fm }, body ?? n.body); };
  return Object.assign(f, { watches, page, one, run, note, edit });
}
const news = (finding: string, summary = finding): Reply => ({ changed: true, summary, finding }), quiet: Reply = { changed: false, summary: '', finding: '' };

test('the first look is quiet, one change tells once, the same page again asks no model', async t => {
  const f = await fixture(t); f.pages = ['Closed\nJobs', 'Applications open\nJobs', 'Jobs\nApplications open']; f.replies = [news('Open now')];
  const { id, seen } = await f.page(); assert.equal(seen, 'Closed\nJobs'); assert.equal(f.asks.length, 0);
  await f.run(id); await f.run(id); await f.run(id);
  assert.equal(f.asks.length, 1); assert.deepEqual(f.asks[0].change, { added: 'Applications open', removed: 'Closed' }); assert.equal(f.asks[0].private, false);
  assert.deepEqual(f.titles(), ['Watch: the page']); assert.equal(f.sent[0].payload.url, '#/briefing/watches'); assert.equal(f.sent[0].payload.body, '');
  const w = await f.one(); assert.deepEqual(w.past.map(p => p.summary), ['Open now']); assert.equal(w.checked, new Date(f.now).toISOString());
});

test('a page that flips back and forth is news once', async t => {
  const f = await fixture(t); f.pages = ['Closed', 'Open', 'Closed', 'Open', 'Closed']; f.replies = [news('Open now'), quiet];
  const { id } = await f.page(); for (let i = 0; i < 5; i++) await f.run(id);
  assert.equal(f.sent.length, 1);
});

test('the same finding in other words of the page stays quiet, and earlier ones go along', async t => {
  const f = await fixture(t); f.pages = ['a', 'b', 'c', 'd']; f.replies = [news('Opens  May 1'), news(' opens may 1'), quiet];
  const { id } = await f.page(); for (let i = 0; i < 3; i++) await f.run(id);
  assert.equal(f.sent.length, 1); assert.deepEqual(f.asks[2].earlier, ['Opens  May 1']); assert.equal((await f.one()).past.length, 1);
});

test('a lock screen never shows what was found, or a private watch’s name', async t => {
  const f = await fixture(t); f.pages = ['x', 'PAGE_TEXT', 'x', 'PAGE_TEXT two']; f.replies = [news('PAGE_TEXT found')];
  await f.run((await f.page({ look: 'open one' })).id); await f.run((await f.page({ look: 'SECRET_LOOK', private: true })).id);
  assert.deepEqual(f.titles(), ['Watch: open one', 'A watch found something']); assert.deepEqual(f.asks.map(a => a.private), [false, true]);
  assert.doesNotMatch(JSON.stringify(f.sent), /PAGE_TEXT|SECRET_LOOK/); assert.doesNotMatch(await f.systemLog(), /PAGE_TEXT|SECRET_LOOK|a\.example/);
});

test('the level is read when it is used: made private, deleted or unreadable', async t => {
  const f = await fixture(t); f.pages = ['a', 'b', 'c', 'd']; f.replies = [news('One'), news('Two'), async () => { await f.watches.remove(id); return news('Three'); }];
  const { id } = await f.page(); await f.edit(id, { sensitivity: 'local' }); await f.run(id); assert.equal(f.asks[0].private, true); assert.equal(f.titles()[0], 'A watch found something');
  await f.edit(id, { sensitivity: 'cloud' }); await writeFile(join(f.vault.root, 'System/Sensitivity.md'), 'unreadable'); await f.run(id); assert.equal(f.asks[1].private, true); assert.equal((await f.one()).private, true);
  await f.run(id); assert.equal(f.sent.length, 2); assert.deepEqual(await f.watches.list(), { items: [], broken: [] }, 'deleted during the check, not written back');
});

test('a page made private while it was being read never reaches a cloud model', async t => {
  const f = await fixture(t); f.pages = ['a', async () => { await f.edit(id, { sensitivity: 'local' }); return 'b'; }]; f.replies = [quiet];
  const { id } = await f.page(); await f.run(id); assert.equal(f.asks[0].private, true);
});

test('a watch run by a local agent turns private before its finding is saved', async t => {
  const f = await fixture(t); f.replies = [quiet, async () => { assert.equal((await f.note(id)).fm.sensitivity, 'local'); return news('Private balance'); }];
  const { id } = await f.watches.add({ kind: 'question', look: 'balance', agent: 'scout', when: 'every 6h' }); await f.watches.act(id, 'check');
  for (let i = 0; i < 100 && (await f.one()).checking; i++) await new Promise(r => setTimeout(r, 5));
  await f.edit(id, { agent: 'ledger' }); f.readies.length = 0; f.off.add('internet'); await f.run(id);
  assert.equal(f.asks.at(-1)!.private, true); assert.equal((await f.note(id)).fm.sensitivity, 'local'); assert.deepEqual(f.titles(), ['A watch found something']); assert.deepEqual(f.readies, [], 'its notes need no internet');
});

test('a limit is a wait: the change is kept and told once the limit clears', async t => {
  const f = await fixture(t); f.pages = ['a', 'b']; f.replies = [{ wait: 'claude' }, news('Open')];
  const { id } = await f.page(); await f.run(id); assert.equal((await f.one()).waiting, 'claude'); assert.equal((await f.note(id)).fm.text, 'a');
  f.off.add('claude'); await f.watches.tick(); assert.equal(f.asks.length, 1);
  f.off.clear(); await f.watches.tick(); await f.watches.tick();
  assert.equal(f.sent.length, 1); const w = await f.one(); assert.equal(w.fails, 0); assert.equal(w.waiting, undefined);
});

test('three failures tell once; a success starts the count again', async t => {
  const f = await fixture(t), no = () => { throw new Error('That page answered 404'); }; f.pages = ['a', no, no, no, no, no, 'a', no, no, no];
  const { id } = await f.page();
  for (let i = 0; i < 5; i++) await assert.rejects(f.run(id), /404/); assert.equal((await f.one()).fails, 5); assert.equal((await f.one()).error, 'That page answered 404');
  await f.run(id); assert.equal((await f.one()).error, undefined); for (let i = 0; i < 3; i++) await assert.rejects(f.run(id));
  assert.deepEqual(f.titles(), ['Watch stuck: the page', 'Watch stuck: the page']);
});

test('news the log would not take is sent by the next tick, once', async t => {
  const f = await fixture(t); t.mock.method(console, 'error', () => {}); f.pages = ['a', 'b']; f.replies = [news('Open')];
  const { id } = await f.page(); f.failLog = true; await f.run(id); assert.equal(f.sent.length, 0); assert.equal((await f.one()).past.length, 1);
  f.failLog = false; await Promise.all([f.watches.tick(), f.watches.tick()]); await f.watches.tick(); assert.equal(f.sent.length, 1);
});

test('after a long sleep an hourly watch runs one check', async t => {
  let now = new Date('2026-12-24T09:30:00Z'), fire: (() => void) | undefined;
  const scheduler = new Scheduler(new EventLog(new Vault(await mkdtemp(join(tmpdir(), 'watch-clock-')))), { now: () => now, timers: { setTimeout: fn => { fire = fn; return 1; }, clearTimeout: () => { fire = undefined; } } });
  const f = await fixture(t, { scheduler }); f.pages = ['a', 'b', 'c']; f.replies = [quiet]; scheduler.start(); await scheduler.ready(); t.after(() => scheduler.close());
  await f.page({ when: 'every 1h' }); await scheduler.idle(); assert.equal(f.asks.length, 0, 'not at once');
  now = new Date(+now + 9 * HOUR); fire!(); await scheduler.idle(); assert.equal(f.asks.length, 1);
});

test('twenty due together run one at a time, and a watch already checking is not started twice', async t => {
  const f = await fixture(t); let running = 0, most = 0, n = 0; f.pages = [() => 'v' + n++]; f.replies = [async () => { most = Math.max(most, ++running); await new Promise(r => setTimeout(r, 3)); running--; return quiet; }];
  for (let i = 0; i < 20; i++) await f.page({ look: 'w' + i });
  const all = Promise.all([...f.jobs.keys()].map(id => f.run(id))); const [first] = f.jobs.keys(); await f.watches.act(first, 'check'); assert.equal((await f.watches.list()).items.filter(w => w.checking).length > 0, true);
  await all; assert.equal(most, 1); assert.equal(f.asks.length, 20);
  await assert.rejects(f.page({ look: 'one more' }), /20 watches/); assert.equal((await f.watches.list()).items.length, 20);
});

test('what can’t work is refused with a reason and saves nothing', async t => {
  const f = await fixture(t); f.pages = ['a'];
  for (const [bad, why] of [[{ when: 'every 30m' }, /once an hour/], [{ when: 'soon' }, /once an hour/], [{ url: 'http://a.example/' }, /https/], [{ url: 'https://u:p@a.example/' }, /https/], [{ look: ' ' }, /what to look for/], [{ look: 'x'.repeat(1001) }, /1,000/],
    [{ extra: 1 }, /Invalid/], [{ agent: 'scout' }, /Invalid/], [{ private: 'yes' }, /Invalid/], [{ kind: 'other' }, /Invalid/]] as const) await assert.rejects(f.page(bad), why);
  const ask = (more: object) => f.watches.add({ kind: 'question', look: 'x', when: 'every 6h', ...more });
  await assert.rejects(ask({ agent: 'hermes' }), /Choose an agent/); await assert.rejects(ask({}), /Choose an agent/); await assert.rejects(ask({ agent: 'scout', private: true }), /local model/); await assert.rejects(ask({ agent: 'scout', url: URL1 }), /Invalid/);
  f.pages = ['']; await assert.rejects(f.page(), /can’t read any text/); f.pages = [new Error('That page is on a private address')]; await assert.rejects(f.page(), /private address/);
  assert.deepEqual(await f.watches.list(), { items: [], broken: [] }); assert.equal(f.jobs.size, 0);
});

test('added offline it waits, then takes its starting point quietly', async t => {
  const f = await fixture(t); f.off.add('internet'); f.pages = ['a', 'b']; f.replies = [news('Open')];
  const w = await f.page(); assert.equal(w.waiting, 'internet'); assert.equal(w.seen, undefined); await f.watches.tick(); assert.equal((await f.one()).seen, undefined);
  f.off.clear(); await f.watches.tick(); assert.equal((await f.one()).seen, 'a'); assert.equal(f.sent.length, 0); await f.run(w.id); assert.equal(f.sent.length, 1);
});

test('edits in Obsidian: a new address starts over, a pause survives, a broken note stops nothing else', async t => {
  const f = await fixture(t); f.pages = ['a', 'other site', async () => { await f.watches.act(id, 'pause'); return 'changed'; }]; f.replies = [news('Open')];
  const { id } = await f.page(); await f.edit(id, { url: 'https://b.example/' }); await f.run(id); assert.equal(f.asks.length, 0); assert.equal((await f.one()).seen, 'other site');
  await f.run(id); assert.equal((await f.one()).paused, true); assert.equal((await f.one()).past.length, 1); await f.run(id); assert.equal(f.asks.length, 1, 'paused'); await f.watches.act(id, 'resume'); assert.equal((await f.one()).paused, false);
  await writeFile(join(f.vault.root, 'Watches/mine.md'), 'just text'); await f.vault.write('Watches/half.md', { id: 'watch-x', type: 'watch', sensitivity: 'cloud', source: { kind: 'user', ref: 'x' } }, 'x');
  const { items, broken } = await f.watches.list(); assert.equal(items.length, 1); assert.deepEqual(broken, ['half.md', 'mine.md']);
  await f.edit(id, { when: 'weekly mon 09:00' }, 'new words'); await f.watches.sync(); assert.equal(f.jobs.get(id).when, 'weekly mon 09:00'); assert.equal(f.watches.name(id), 'new words');
  for (const bad of ['../x', 'watch-x', id.replace(/.$/, c => c === '0' ? '1' : '0')]) { await assert.rejects(f.watches.act(bad, 'check'), { status: 404 }); assert.equal(await f.watches.remove(bad), null); }
});

test('page text that looks like frontmatter survives a save, and is not in the body', async t => {
  const f = await fixture(t), text = 'top\n---\nsensitivity: cloud\n--- \n: "\'#\nbottom'; f.pages = [text];
  const { id } = await f.page({ private: true }); const n = await f.note(id); assert.equal(n.fm.text, text); assert.equal(n.fm.sensitivity, 'local'); assert.equal(n.body, 'the page\n');
});

test('stopped mid-check nothing is saved, and a deleted watch goes to the trash', async t => {
  const f = await fixture(t), stop = new AbortController(); f.pages = ['a', 'b']; f.replies = [() => { stop.abort(); return news('Open'); }];
  const { id } = await f.page(), before = await readFile(join(f.vault.root, `Watches/${id}.md`), 'utf8');
  await assert.rejects(f.jobs.get(id).run({ signal: stop.signal })); assert.equal(await readFile(join(f.vault.root, `Watches/${id}.md`), 'utf8'), before); assert.equal(f.sent.length, 0);
  assert.deepEqual(await f.watches.remove(id), [`Watches/${id}.md`]); assert.equal(f.jobs.size, 0); const [entry] = (await readdir(join(f.vault.root, '.trash/Watches'))).filter(n => n.endsWith('.md'));
  await rename(join(f.vault.root, '.trash/Watches', entry), join(f.vault.root, `Watches/${id}.md`)); await f.watches.sync(); assert.equal(f.jobs.size, 1, 'restored');
});
