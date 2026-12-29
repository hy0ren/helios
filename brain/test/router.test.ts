import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, sensitivityOf, strictest } from '../src/router.ts';
import type { RouteRequest } from '../src/router.ts';
import type { Note, Sensitivity } from '../src/vault.ts';

const uncapped = { capped: () => false };
const base: RouteRequest = { kind: 'chat', choice: 'Auto', sensitivity: 'cloud', internet: true, caps: uncapped };
const cases: { name: string; request: Partial<RouteRequest>; target?: string; reason?: string; summarizeFirst?: boolean; wait?: true }[] = [
  { name: 'private context overrides Claude', request: { sensitivity: 'local', choice: 'Claude' }, target: 'local-general', reason: 'stays on the Studio' },
  { name: 'private code overrides Codex', request: { kind: 'code', sensitivity: 'local', choice: 'Codex' }, target: 'local-coder' },
  { name: 'summary context goes through local summarization', request: { sensitivity: 'summary', choice: 'Claude' }, target: 'claude', summarizeFirst: true },
  { name: 'summary context can use Codex', request: { sensitivity: 'summary', choice: 'Codex' }, target: 'codex', summarizeFirst: true },
  { name: 'Auto code uses Codex', request: { kind: 'code' }, target: 'codex' },
  { name: 'Auto chat uses Claude', request: {}, target: 'claude' },
  { name: 'explicit Claude for code', request: { kind: 'code', choice: 'Claude' }, target: 'claude' },
  { name: 'explicit Codex for chat', request: { choice: 'Codex' }, target: 'codex' },
  { name: 'explicit local general for code', request: { kind: 'code', choice: 'Local general' }, target: 'local-general' },
  { name: 'explicit local coder for chat', request: { choice: 'Local coder', sensitivity: 'summary' }, target: 'local-coder' },
  { name: 'explicit local coder for chat offline', request: { choice: 'Local coder', internet: false }, target: 'local-coder' },
  { name: 'explicit local general for code offline', request: { kind: 'code', choice: 'Local general', internet: false }, target: 'local-general' },
  { name: 'Auto Claude cap falls back', request: { caps: { capped: t => t === 'claude' } }, target: 'local-general', reason: 'Claude is at its limit' },
  { name: 'Auto Codex cap falls back', request: { kind: 'code', caps: { capped: t => t === 'codex' } }, target: 'local-coder', reason: 'Codex is at its limit' },
  { name: 'Auto Claude cap with no local goes Free', request: { caps: { capped: t => t === 'claude' }, localReady: false }, target: 'free', reason: 'Claude is at its limit' },
  { name: 'Auto Codex cap with no local goes Free', request: { kind: 'code', caps: { capped: t => t === 'codex' }, localReady: false }, target: 'free' },
  { name: 'Auto cap with no local and summary context summarizes before Free', request: { sensitivity: 'summary', caps: { capped: t => t === 'claude' }, localReady: false }, target: 'free', summarizeFirst: true },
  { name: 'Auto cap with local loaded stays local', request: { caps: { capped: t => t === 'claude' }, localReady: true }, target: 'local-general' },
  { name: 'explicit Free', request: { choice: 'Free' }, target: 'free', reason: 'Free selected' },
  { name: 'Free with summary context summarizes first', request: { choice: 'Free', sensitivity: 'summary' }, target: 'free', summarizeFirst: true },
  { name: 'private context never goes Free', request: { choice: 'Free', sensitivity: 'local' }, target: 'local-general' },
  { name: 'Free offline stays local', request: { choice: 'Free', internet: false }, target: 'local-general' },
  { name: 'Claude cap does not affect Auto code', request: { kind: 'code', caps: { capped: t => t === 'claude' } }, target: 'codex' },
  { name: 'Codex cap does not affect Auto chat', request: { caps: { capped: t => t === 'codex' } }, target: 'claude' },
  ...(['Claude', 'Codex'] as const).map(choice => ({ name: `explicit ${choice} cap waits`, request: { choice, caps: { capped: () => true } }, wait: true as const, reason: 'Waiting on limit' })),
];
for (const c of cases) test(c.name, () => {
  const result = route({ ...base, ...c.request });
  if (c.wait) { assert.deepEqual(result, { wait: true, reason: c.reason }); return; }
  assert.ok('target' in result);
  assert.equal(result.target, c.target);
  assert.equal(result.summarizeFirst, c.summarizeFirst ?? false);
  assert.ok(result.reason.length > 0);
  if (c.reason) assert.ok(result.reason.includes(c.reason));
});

const choices = ['Auto', 'Claude', 'Codex', 'Local general', 'Local coder'] as const;
const sensitivities: Sensitivity[] = ['cloud', 'summary', 'local'];
for (const choice of choices) for (const sensitivity of sensitivities) {
  test(`offline ${sensitivity}/${choice} stays local even with caps`, () => {
    for (const kind of ['chat', 'code'] as const) {
      const result = route({ ...base, kind, choice, sensitivity, internet: false, caps: { capped: () => true } });
      assert.ok('target' in result);
      assert.equal(result.target, choice === 'Local general' ? 'local-general' : choice === 'Local coder' ? 'local-coder' : kind === 'code' ? 'local-coder' : 'local-general');
      assert.equal(result.summarizeFirst, false);
    }
  });
  test(`summarize ${sensitivity}/${choice} always uses local general`, () => {
    for (const internet of [true, false]) assert.equal((route({ ...base, choice, sensitivity, kind: 'summarize', internet, caps: { capped: () => true } }) as { target: string }).target, 'local-general');
  });
}
test('privacy overrides capped cloud and preserves an explicit local model online', () => {
  for (const choice of choices) {
    const result = route({ ...base, sensitivity: 'local', choice, caps: { capped: () => true } });
    assert.ok('target' in result);
    assert.equal(result.target, choice === 'Local coder' ? 'local-coder' : 'local-general');
    assert.equal(result.summarizeFirst, false);
  }
});

const note = (path: string, sensitivity: unknown): Note => ({ path, fm: { sensitivity } as Note['fm'], body: '' });
test('sensitivityOf takes the strictest level', () => {
  assert.equal(sensitivityOf([]), 'cloud');
  for (const levels of [['cloud'], ['cloud', 'summary'], ['summary', 'local', 'cloud']] as Sensitivity[][]) {
    const notes = levels.map(level => note('Projects/test.md', level));
    const strict = levels.includes('local') ? 'local' : levels.includes('summary') ? 'summary' : 'cloud';
    assert.equal(sensitivityOf(notes), strict);
    assert.equal(sensitivityOf(notes.reverse()), strict);
  }
});
test('strictest never lowers a level, and an unknown one counts as local', () => {
  const order = ['cloud', 'summary', 'local'] as Sensitivity[];
  for (const [i, a] of order.entries()) for (const [j, b] of order.entries()) assert.equal(strictest(a, b), order[Math.max(i, j)]);
  assert.equal(strictest('cloud', 'local', 'summary'), 'local');
  for (const odd of [undefined, '', 'Cloud', 'secret'] as any[]) for (const known of order) {
    assert.equal(strictest(odd, known), 'local'); assert.equal(strictest(known, odd), 'local');
  }
});
test('folder defaults are case insensitive, respect boundaries, and cannot weaken a note', () => {
  for (const folder of ['People', 'Financial', 'Wellness', 'Social', 'Romantic', 'Pillars/Financial', 'Pillars/Wellness', 'Pillars/Social', 'Pillars/Romantic']) {
    assert.equal(sensitivityOf([note(`${folder.toUpperCase()}/nested/test.md`, 'cloud')]), 'local', folder);
  }
  assert.equal(sensitivityOf([note('cAlEnDaR/test.md', 'cloud')]), 'summary');
  assert.equal(sensitivityOf([note('Calendar/test.md', 'local')]), 'local');
  assert.equal(sensitivityOf([note('Peopleish/test.md', 'cloud')]), 'cloud');
  assert.equal(sensitivityOf([note('Projects/People/test.md', 'cloud')]), 'cloud');
});
test('invalid note sensitivity fails protective', () => {
  for (const level of [undefined, null, '', 'Cloud', 'invalid', {}, 0]) assert.equal(sensitivityOf([note('Projects/test.md', level)]), 'local');
});
