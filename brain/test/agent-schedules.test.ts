import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncAgentSchedules } from '../src/agent-schedules.ts';

test('an agent’s schedule follows its note: changed, added, paused and removed without a restart', async () => {
  const jobs = new Map<string, any>(), ran: string[] = [];
  const scheduler: any = { add: (j: any) => { assert.ok(!jobs.has(j.id)); jobs.set(j.id, j); }, remove: (id: string) => { jobs.delete(id); }, list: () => [...jobs.values()].map(j => ({ id: j.id, when: j.when })) };
  let agents: any[] = [{ id: 'scout', cadence: 'daily 07:00', paused: false }, { id: 'herald', cadence: 'daily 05:30' }, { id: 'helper', cadence: 'ask' }];
  const sync = (catchUp?: boolean) => syncAgentSchedules({ scheduler, agents: { list: () => agents, get: (id: string) => agents.find(a => a.id === id) } as any, run: async a => { ran.push(a.id); } }, catchUp);
  jobs.set('markets', { id: 'markets', when: 'every 6h' });
  sync(true); assert.deepEqual([...jobs.keys()], ['markets', 'agent-scout']); assert.equal(jobs.get('agent-scout').catchUp, true);
  const kept = jobs.get('agent-scout'); sync(); assert.equal(jobs.get('agent-scout'), kept, 'an unchanged schedule is left alone');
  agents = [{ id: 'scout', cadence: 'daily 09:00', paused: false }, { id: 'nova', cadence: 'every 2h', paused: false }];
  sync(); assert.deepEqual([...jobs.values()].map(j => [j.id, j.when, j.catchUp]).slice(1), [['agent-scout', 'daily 09:00', false], ['agent-nova', 'every 2h', false]]);
  await jobs.get('agent-scout').run(); agents[0].paused = true; await jobs.get('agent-scout').run(); assert.deepEqual(ran, ['scout']);
  agents = []; sync(); assert.deepEqual([...jobs.keys()], ['markets']);
});
