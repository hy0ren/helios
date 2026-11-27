import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecrets } from '../src/secrets.ts';
import { keyStatus } from '../src/key-status.ts';

test('key status lists names and set or not set, never a value', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'keys-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, '.env');
  await writeFile(file, 'GROQ_API_KEY=gsk-test-SECRET\nEMPTY_ONE=\n', { mode: 0o600 });
  const secrets = createSecrets({ file });
  await secrets.set('plaid-item123', 'access-test-SECRET');
  assert.deepEqual((await secrets.names()).sort(), ['GROQ_API_KEY', 'PLAID_ITEM123'], 'names with a value only');
  const s = await keyStatus(secrets);
  const groq = s.keys.find(k => k.name === 'GROQ_API_KEY')!;
  assert.equal(groq.set, true); assert.ok(groq.what && groq.area);
  assert.equal(s.keys.find(k => k.name === 'GEMINI_API_KEY')!.set, false);
  assert.deepEqual(s.other, ['PLAID_ITEM123']);
  assert.doesNotMatch(JSON.stringify(s), /SECRET/);
});
