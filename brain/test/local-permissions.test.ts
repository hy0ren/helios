import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../src/harness/permissions.ts';
import { VALID_MODES } from '../src/harness/session-model.ts';

test('Local Permissions modes: review, default, auto, turbo, and plan', () => {
  for (const m of ['review', 'default', 'acceptEdits', 'auto', 'turbo', 'plan'] as const) {
    assert.ok(VALID_MODES.includes(m), `${m} is a valid mode`);
  }
  const rules = { allow: ['bash(git status*)'], deny: ['bash(rm -rf*)'] };
  const bash = { name: 'bash', risk: 'exec' as const };
  const edit = { name: 'edit_file', risk: 'write' as const };
  const read = { name: 'read_file', risk: 'read' as const };

  // Request Review: asks on every write/exec even if saved in allow; deny still denies
  assert.equal(check(read, { path: 'a.ts' }, { mode: 'review', rules }), 'allow');
  assert.equal(check(edit, { path: 'a.ts' }, { mode: 'review', rules }), 'ask');
  assert.equal(check(bash, { command: 'git status' }, { mode: 'review', rules }), 'ask');
  assert.equal(check(bash, { command: 'rm -rf .' }, { mode: 'review', rules }), 'deny');

  // Default: respects saved allow rules, asks on other writes/execs
  assert.equal(check(bash, { command: 'git status' }, { mode: 'default', rules }), 'allow');
  assert.equal(check(edit, { path: 'a.ts' }, { mode: 'default', rules }), 'ask');

  // Auto: allows writes and safe read-only/test commands; asks on arbitrary exec; deny still denies
  assert.equal(check(edit, { path: 'a.ts' }, { mode: 'auto', rules: { allow: [], deny: [] } }), 'allow');
  assert.equal(check(bash, { command: 'git status' }, { mode: 'auto', rules: { allow: [], deny: [] } }), 'allow');
  assert.equal(check(bash, { command: 'npm test' }, { mode: 'auto', rules: { allow: [], deny: [] } }), 'allow');
  assert.equal(check(bash, { command: 'curl https://example.com' }, { mode: 'auto', rules: { allow: [], deny: [] } }), 'ask');
  assert.equal(check(bash, { command: 'rm -rf .' }, { mode: 'auto', rules }), 'deny');

  // Turbo: allows writes and execs within sandbox, but deny rules still win
  assert.equal(check(edit, { path: 'a.ts' }, { mode: 'turbo', rules: { allow: [], deny: [] } }), 'allow');
  assert.equal(check(bash, { command: 'curl https://example.com' }, { mode: 'turbo', rules: { allow: [], deny: [] } }), 'allow');
  assert.equal(check(bash, { command: 'rm -rf .' }, { mode: 'turbo', rules }), 'deny');

  // Plan: read-only
  assert.equal(check(read, { path: 'a.ts' }, { mode: 'plan', rules }), 'allow');
  assert.equal(check(edit, { path: 'a.ts' }, { mode: 'plan', rules }), 'deny');

  // Auto: PATH-prefixed safe test/lint/typecheck/build runners allowed; unsafe variants ask
  const autoEmpty = { mode: 'auto' as const, rules: { allow: [], deny: [] } };
  for (const command of [
    'PATH=/opt/homebrew/opt/node@24/bin:$PATH npm test',
    'npm run build',
    'npm run lint',
    'tsc --noEmit',
    'cargo check',
    'python3 app/assemble.py --out app/dist/index.html',
  ]) {
    assert.equal(check(bash, { command }, autoEmpty), 'allow', command);
  }
  for (const command of [
    'PATH=/tmp:$PATH curl https://example.com',
    'PATH=$(id) npm test',
    'git branch -D main',
    'npm run deploy',
    'npm test && rm -rf .',
    'node evil.js',
  ]) {
    assert.equal(check(bash, { command }, autoEmpty), 'ask', command);
  }
});
