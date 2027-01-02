import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { bashTool } from '../src/harness/tools/bash.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { Index } from '../src/index-db.ts';
import { EventLog } from '../src/log.ts';
import { createHarness } from '../src/harness/session.ts';
import { createDispatcher } from '../src/harness/dispatch.ts';

async function waitFor(fn: () => any) {
  for (let n = 0; n < 500; n++) { const value = await fn(); if (value) return value; await new Promise(r => setTimeout(r, 10)); }
  throw Error('Timed out waiting for project check');
}

test('production project checks require scoped owner consent, stop repeated failures, and retain verified evidence', {skip:process.platform !== 'darwin'}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-check-integration-'));
  const checkout = join(dir, 'project'), vault = new Vault(join(dir, 'vault'));
  await mkdir(checkout); await vault.ensureLayout();
  await writeFile(join(checkout, 'app.mjs'), 'export const sum = (a, b) => a - b;\n');
  await writeFile(join(checkout, 'check.test.mjs'), "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {sum} from './app.mjs'; test('sum',()=>assert.equal(sum(2,3),5));\n");
  const dispatcher = createDispatcher({ tools: [bashTool], permissions: { check: async () => 'ask' } });
  const deps: any = { vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: join(dir, 'data'),
    backendFactory: () => { throw Error('No provider should run'); },
    runProjectCheck: (input: unknown, ctx: any) => (dispatcher as any)('bash', input, ctx, { projectCheck: true }) };
  const harness = await createHarness(deps);
  t.after(async () => { await harness.close(); await rm(dir, { recursive: true, force: true }); });
  const { id } = await harness.create({ cwd: checkout, backend: 'Local coder', mode: 'default' });
  const other = await harness.create({ cwd: checkout, backend: 'Local coder', mode: 'default' });
  const approve = async () => {
    const permission = await waitFor(() => harness.events(id).findLast(e => e.t === 'permission' && !harness.events(id).some(r => r.t === 'permission_resolved' && r.id === e.id)));
    assert.equal(permission.name, 'bash');
    await assert.rejects(harness.permission(other.id, permission.id, 'allow'));
    await assert.rejects(harness.permission(id, permission.id, 'always'));
    await harness.permission(id, permission.id, 'allow');
    await assert.rejects(harness.permission(id, permission.id, 'allow')); 
  };
  const first = await (harness as any).startProjectCheck(id, { command: 'node --test check.test.mjs', maxAttempts: 4 });
  await approve();
  const baseline = await waitFor(async () => { const c = (await (harness as any).projectChecks(id)).find((x: any) => x.id === first.checkId); return c?.attempts.some((a: any) => ['failed','blocked','passed'].includes(a.state)) && c; });
  assert.equal(baseline.attempts[0].state, 'failed', JSON.stringify(baseline));
  await (harness as any).startProjectCheck(id, { checkId: first.checkId }); await approve();
  const stopped = await waitFor(async () => { const c = (await (harness as any).projectChecks(id)).find((x: any) => x.id === first.checkId); return c?.stopReason && c; });
  assert.equal(stopped.verified, false);
  await assert.rejects((harness as any).startProjectCheck(id, { checkId: first.checkId }));
  const repair = await (harness as any).startProjectCheck(id, { command: 'node --test check.test.mjs', maxAttempts: 3 }); await approve();
  await waitFor(async () => (await (harness as any).projectChecks(id)).find((c: any) => c.id === repair.checkId)?.attempts.some((a: any) => a.state === 'failed'));
  await writeFile(join(checkout, 'app.mjs'), 'export const sum = (a, b) => a + b;\n');
  await (harness as any).startProjectCheck(id, { checkId: repair.checkId }); await approve();
  const verified = await waitFor(async () => { const c = (await (harness as any).projectChecks(id)).find((x: any) => x.id === repair.checkId); return c?.verified && c; });
  assert.deepEqual(verified.attempts.map((a: any) => a.state), ['failed', 'passed']);
  assert.match(verified.attempts.at(-1).output, /pass/i);
  const recovered = await createHarness({ ...deps, index: new Index(':memory:') });
  t.after(() => recovered.close());
  const persisted = (await (recovered as any).projectChecks(id)).find((x: any) => x.id === repair.checkId);
  assert.equal(persisted.verified, true);
  assert.deepEqual(persisted.attempts.map((a: any) => a.state), ['failed', 'passed']);
});

test('production checks protect checkout writes, secret files and changed test definitions', {skip:process.platform !== 'darwin'}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'helios-check-guard-'));
  const checkout = join(dir, 'project'), vault = new Vault(join(dir, 'vault'));
  await mkdir(checkout); await vault.ensureLayout();
  await writeFile(join(checkout, '.env'), 'FIXTURE_SECRET=fixture-only\n');
  const check = join(checkout, 'guard.test.mjs');
  await writeFile(check, `import {test} from 'node:test'; import assert from 'node:assert/strict'; import {readFileSync,writeFileSync} from 'node:fs';
test('sandbox',()=>{ assert.throws(()=>readFileSync('.env')); assert.throws(()=>writeFileSync('changed.txt','unsafe')); });\n`);
  const dispatcher = createDispatcher({ tools: [bashTool], permissions: { check: async () => 'ask' } });
  const deps: any = { vault, index: new Index(':memory:'), log: new EventLog(vault), dataDir: join(dir, 'data'),
    backendFactory: () => { throw Error('No provider should run'); },
    runProjectCheck: (input: unknown, ctx: any) => dispatcher('bash', input, ctx, {projectCheck:true}) };
  const harness = await createHarness(deps);
  t.after(async () => { await harness.close(); await rm(dir, {recursive:true,force:true}); });
  const {id} = await harness.create({cwd:checkout,backend:'Local coder',mode:'default'});
  const approve = async (change?:()=>Promise<void>) => {
    const permission = await waitFor(() => harness.events(id).findLast(e => e.t === 'permission' && !harness.events(id).some(r => r.t === 'permission_resolved' && r.id === e.id)));
    if (change) await change();
    await harness.permission(id, permission.id, 'allow');
  };
  const first = await harness.startProjectCheck(id, {command:'node --test guard.test.mjs',guardPaths:['guard.test.mjs']});
  await approve();
  const passing = await waitFor(async () => { const row = (await harness.projectChecks(id)).find(c=>c.id===first.checkId); return row?.stopReason && row; });
  assert.equal(passing.attempts[0].state, 'passed', JSON.stringify(passing));
  const second = await harness.startProjectCheck(id, {command:'node --test guard.test.mjs',guardPaths:['guard.test.mjs']});
  await approve(() => writeFile(check, "throw Error('changed');\n"));
  const blocked = await waitFor(async () => { const row = (await harness.projectChecks(id)).find(c=>c.id===second.checkId); return row?.stopReason && row; });
  assert.equal(blocked.attempts[0].state, 'blocked');
  assert.match((blocked.attempts[0] as any).output, /changed while waiting/i);
});
