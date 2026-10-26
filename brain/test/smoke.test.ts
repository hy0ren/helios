import { test } from 'node:test';
import assert from 'node:assert/strict';

test('node has type stripping and sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  assert.ok(new DatabaseSync(':memory:'));
});
