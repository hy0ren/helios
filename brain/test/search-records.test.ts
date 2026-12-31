import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchRecords } from '../src/search-records.ts';

test('finds missions, decisions by their reason, memories and agent work, and says where each matched', () => {
  const at = '2026-10-01T09:00:00Z', mission = { id: 'm1', title: 'Launch store', status: 'active', objective: 'Sell the first capsule', description: '', criteria: '', updatedAt: at,
    tasks: [{ id: 't1', title: 'Pick a host', description: '', evidence: 'Compared three', reason: '', state: 'done', due: '', completedAt: at }],
    decisions: [{ id: 'd1', text: 'Use Postgres', reason: 'Backups are simpler', at }, { id: 'd2', text: 'Use SQLite', reason: 'One file', at: '2026-12-01T09:00:00Z', supersedes: 'd1' }] } as any;
  const d = { missions: [mission], memories: [{ id: 'memory-1', topic: 'Database', text: 'Prefers Postgres', updated: at }] as any,
    activity: [{ at, kind: 'Job', title: 'Postgres notes', source: 'Reader', href: '#/x', jobId: 'job-1', outcome: 'done' }, { at, kind: 'System', title: 'Postgres restart', source: 'Helios', href: '#/x' }] };
  const why = searchRecords('Why did I choose Postgres?', d);
  assert.deepEqual(why.map(r => r.type).sort(), ['Agent work', 'Decision', 'Memory']); const decision = why.find(r => r.type === 'Decision')!; assert.match(decision.detail, /^Replaced later\. Backups are simpler \(Launch store\)$/); assert.equal(decision.why, 'Matched decision');
  assert.equal(searchRecords('simpler backups', d)[0].why, 'Matched reason');
  assert.deepEqual(searchRecords('postgres', d).map(r => r.type).sort(), ['Agent work', 'Decision', 'Memory']);
  assert.equal(searchRecords('compared', d)[0].type, 'Task'); assert.equal(searchRecords('launch', d)[0].type, 'Mission');
  assert.deepEqual(searchRecords('', d), []); assert.deepEqual(searchRecords('why', d), []); assert.equal(searchRecords('postgres', d, 1).length, 1);
});
