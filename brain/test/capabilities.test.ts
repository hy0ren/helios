import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { CLAUDE_FALLBACK, CODEX_FALLBACK, LEVELS, clamp, createCapabilities, parseAntigravityModels, parseClaudeInit, parseCodexCache } from '../src/capabilities.ts';

const init = JSON.parse(readFileSync(new URL('./fixtures/claude-init.json', import.meta.url), 'utf8'));
const lv = (...xs: string[]) => xs.map(effort => ({ effort }));
const cache = { models: [
  { slug: 'gpt-6.1-terra', visibility: 'list', supported_reasoning_levels: lv(...LEVELS, 'ultra'), service_tiers: [{ id: 'priority', name: 'Fast', description: '1.5x speed' }] },
  { slug: 'gpt-6-luna', visibility: 'list', supported_reasoning_levels: lv('none', 'minimal', 'low', 'high') },
  { slug: 'gpt-hidden', visibility: 'hide', supported_reasoning_levels: lv('low') },
] };
async function home(config?: string) {
  const h = await mkdtemp(join(tmpdir(), 'caps-'));
  await mkdir(join(h, '.codex'));
  await writeFile(join(h, '.codex/models_cache.json'), JSON.stringify(cache));
  if (config) await writeFile(join(h, '.codex/config.toml'), config);
  return h;
}

test('parseClaudeInit reads levels and fast per model', () => {
  const c = parseClaudeInit(init);
  assert.deepEqual(c.opus, { levels: LEVELS, fast: 'Uses extra usage credits', ultra: false });
  assert.equal(c.sonnet.fast, null);
  assert.deepEqual(c['claude-haiku-4-5-20251001'].levels, []);
  assert.deepEqual(c['claude-opus-4-6'].levels, ['low', 'medium', 'high', 'max']);
});

test('parseCodexCache splits ultra out and reads the priority tier', () => {
  const c = parseCodexCache(cache);
  assert.deepEqual(c['gpt-6.1-terra'], { levels: LEVELS, ultra: true, fast: '1.5x speed' });
  assert.deepEqual(c['gpt-6-luna'], { levels: ['low', 'high'], ultra: false, fast: null });
  assert.equal('gpt-hidden' in c, false);
});

test('clamp takes the nearest level at or below', () => {
  assert.equal(clamp(['low', 'medium', 'high'], 'max'), 'high');
  assert.equal(clamp(LEVELS, 'xhigh'), 'xhigh');
  assert.equal(clamp(['low', 'medium', 'high', 'max'], 'xhigh'), 'high');
  assert.equal(clamp([], 'low'), undefined);
});

test('codex default comes from config.toml', async () => {
  const withCfg = createCapabilities({ probe: async () => init, home: await home('model = "gpt-6.1-terra"\n') });
  assert.equal((await withCfg.codex('')).ultra, true);
  assert.equal((await withCfg.codex('gpt-6-luna')).ultra, false);
  const without = createCapabilities({ probe: async () => init, home: await home() });
  assert.deepEqual(await without.codex(''), CODEX_FALLBACK);
});

test('a failing probe falls back', async () => {
  const c = createCapabilities({ probe: async () => { throw new Error('no claude'); }, home: await home() });
  assert.deepEqual(await c.claude('opus'), CLAUDE_FALLBACK);
});

test('answers are cached for 24 hours', async () => {
  let t = 0, n = 0;
  const c = createCapabilities({ probe: async () => { n++; return init; }, home: await home(), now: () => t });
  await c.claude('opus'); t = 23 * 3600_000; await c.claude('opus'); assert.equal(n, 1);
  t = 25 * 3600_000; await c.claude('opus'); assert.equal(n, 2);
  let fail = true, m = 0, u = 0;
  const f = createCapabilities({ probe: async () => { m++; if (fail) throw new Error('x'); return init; }, home: await home(), now: () => u });
  await f.claude('opus'); fail = false; u = 6 * 60_000; await f.claude('opus'); assert.equal(m, 2);
  await f.claude('opus'); assert.equal(m, 2);
});

test('concurrent calls share one probe', async () => {
  let n = 0;
  const c = createCapabilities({ probe: async () => { n++; await new Promise(r => setTimeout(r, 20)); return init; }, home: await home() });
  const [a, b] = await Promise.all([c.all(), c.claude('opus')]);
  assert.equal(n, 1);
  assert.equal(a.claude.opus.fast, 'Uses extra usage credits');
  assert.equal(b.fast, 'Uses extra usage credits');
});

test('a failed probe is remembered for 5 minutes, the Codex file still read', async () => {
  let t = 0, n = 0;
  const h = await home();
  const c = createCapabilities({ probe: async () => { n++; throw new Error('no claude'); }, home: h, now: () => t });
  assert.deepEqual(await c.claude('opus'), CLAUDE_FALLBACK);
  t = 4 * 60_000;
  await writeFile(join(h, '.codex/config.toml'), 'model = "gpt-6.1-terra"\n');
  assert.equal((await c.codex('')).ultra, true);
  assert.equal(n, 1);
  t = 6 * 60_000; await c.claude('opus'); assert.equal(n, 2);
});

test('an answer without models is a failure, not an empty cache', async () => {
  let t = 0, n = 0;
  const c = createCapabilities({ probe: async () => { n++; return n === 1 ? {} : init; }, home: await home(), now: () => t });
  assert.deepEqual(await c.claude('opus'), CLAUDE_FALLBACK);
  t = 6 * 60_000;
  assert.equal((await c.claude('opus')).fast, 'Uses extra usage credits');
  assert.equal(n, 2);
});

test('parseAntigravityModels extracts Gemini models and strips ANSI spinner output', () => {
  const out = '\x1b[2K\r⠋ Loading models...\n\x1b[2K\rgemini-4-neon-high             Gemini 4 Neon (High)\ngemini-4-carbon-low            Gemini 4 Carbon (Low)\nclaude-sonnet-4-6              Claude Sonnet 4.6\n';
  assert.deepEqual(parseAntigravityModels(out), [
    { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
  ]);
});

test('antigravity models are cached for 24 hours and fall back gracefully on failure', async () => {
  let t = 0, n = 0;
  const agy = [{ id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' }];
  const c = createCapabilities({
    probe: async () => init,
    probeAgy: async () => { n++; return agy; },
    home: await home(),
    now: () => t,
  });
  assert.deepEqual((await c.all()).antigravity, agy);
  t = 23 * 3600_000;
  assert.deepEqual((await c.all()).antigravity, agy);
  assert.equal(n, 1);
  t = 25 * 3600_000;
  assert.deepEqual((await c.all()).antigravity, agy);
  assert.equal(n, 2);

  const failing = createCapabilities({
    probe: async () => init,
    probeAgy: async () => { throw new Error('agy missing'); },
    home: await home(),
  });
  assert.equal((await failing.all()).antigravity, undefined);
});

test('close kills the claude and agy probes still running and waits for them to exit', async () => {
  const dir = await home(), bin = join(dir, 'bin');
  await mkdir(bin);
  // Like the real claude, each fake writes a file on its way out after SIGTERM.
  for (const name of ['claude', 'agy']) await writeFile(join(bin, name),
    `#!/bin/sh\necho $$ > "${join(dir, name)}.pid"\ntrap '/bin/kill $!; /bin/sleep 0.3; echo bye > "${join(dir, name)}.exit"; exit 0' TERM\n/bin/sleep 30 & wait\n`, { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = bin;
  try {
    const read = (file: string) => readFile(join(dir, file), 'utf8').catch(() => '');
    const pid = async (name: string) => {
      for (let i = 0; i < 100; i++) { const p = Number(await read(name + '.pid')); if (p) return p; await new Promise(r => setTimeout(r, 50)); }
      throw new Error(name + ' never started');
    };
    const alive = (p: number) => { try { process.kill(p, 0); return true; } catch { return false; } };
    // agy is asked first: closing mid-probe ends it before close returns, and claude never starts.
    const c = createCapabilities({ home: dir });
    const answer = c.all();
    const agy = await pid('agy');
    await c.close();
    assert.equal(await read('agy.exit'), 'bye\n', 'close waited for agy to finish exiting');
    assert.equal(alive(agy), false);
    assert.deepEqual((await answer).claude, {}, 'the lookup still answers, with the fallback');
    assert.equal(await read('claude.pid'), '', 'claude never starts after close');
    // claude mid-probe the same way.
    const d = createCapabilities({ home: dir, probeAgy: async () => [] });
    const second = d.all();
    const claude = await pid('claude');
    await d.close();
    assert.equal(await read('claude.exit'), 'bye\n', 'close waited for claude to finish exiting');
    assert.equal(alive(claude), false);
    assert.deepEqual((await second).claude, {});
  } finally { process.env.PATH = path; }
});
