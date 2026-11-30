import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../src/vault.ts';
import { NeedsSignIn } from '../src/connectors/base.ts';
import { createTodoist } from '../src/connectors/todoist.ts';

async function fixture(t: any) {
  const dir = await mkdtemp(join(tmpdir(), 'helios-todoist-')); await chmod(dir, 0o700);
  const vault = new Vault(join(dir, 'Helios')); await vault.ensureLayout();
  t.after(() => rm(dir, { recursive: true, force: true }));
  return vault;
}
// Pages one result at a time so the cursor loop is exercised.
function fakeTodoist(data: { projects: any[]; tasks: any[] }, status = 200) {
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    assert.equal(u.origin, 'https://api.todoist.com'); assert.equal(init?.redirect, 'error');
    assert.equal((init?.headers as any).authorization, 'Bearer tok');
    if (status !== 200) return new Response('', { status });
    const all = u.pathname === '/api/v1/projects' ? data.projects : u.pathname === '/api/v1/tasks' ? data.tasks : assert.fail(u.pathname);
    const at = Number(u.searchParams.get('cursor') ?? 0);
    return Response.json({ results: all.slice(at, at + 1), next_cursor: at + 1 < all.length ? String(at + 1) : null });
  };
  return fetcher;
}
const secrets = (v: string | null) => ({ get: async (k: string) => (assert.equal(k, 'todoist'), v) });

test('Todoist projects sync as one summary note each, open tasks by due date with priority; gone projects go', async t => {
  const vault = await fixture(t);
  const data = {
    projects: [{ id: 'p1', name: 'Inbox' }, { id: 'p2', name: 'Race/prep' }],
    tasks: [
      { id: 't1', project_id: 'p1', content: 'Call bank', description: '', priority: 1, due: null },
      { id: 't2', project_id: 'p1', content: 'Renew passport', description: 'Photos first', priority: 4, due: { date: '2026-12-03T09:30:00' } },
      { id: 't3', project_id: 'p2', content: 'Buy gels', description: '', priority: 2, due: { date: '2026-12-01' } },
      { id: 't4', project_id: 'nope', content: 'Orphan', priority: 1 },
    ],
  };
  const todoist = createTodoist({ fetch: fakeTodoist(data) });
  await todoist.definition.sync({ vault, secrets: secrets('tok') } as any);
  const inbox = await vault.read('Todoist/Inbox.md');
  assert.equal(inbox.fm.sensitivity, 'summary'); assert.equal(inbox.fm.open, 2);
  assert.match(inbox.body, /Todoist/);
  assert.ok(inbox.body.indexOf('Renew passport (due 2026-12-03 09:30, high)\n  Photos first') < inbox.body.indexOf('- [ ] Call bank'));
  assert.match((await vault.read('Todoist/Race-prep.md')).body, /Buy gels \(due 2026-12-01, low\)/);

  data.projects.pop();
  await todoist.definition.sync({ vault, secrets: secrets('tok') } as any);
  await assert.rejects(vault.read('Todoist/Race-prep.md'));
});

test('a missing or refused Todoist token asks for one', async t => {
  const vault = await fixture(t);
  await assert.rejects(createTodoist({ fetch: fakeTodoist({ projects: [], tasks: [] }) }).definition.sync({ vault, secrets: secrets(null) } as any), NeedsSignIn);
  await assert.rejects(createTodoist({ fetch: fakeTodoist({ projects: [], tasks: [] }, 401) }).definition.sync({ vault, secrets: secrets('tok') } as any), NeedsSignIn);
  await assert.rejects(createTodoist({ fetch: fakeTodoist({ projects: [], tasks: [] }, 500) }).definition.sync({ vault, secrets: secrets('tok') } as any), /Todoist answered 500/);
});
