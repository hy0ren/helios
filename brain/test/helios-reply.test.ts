import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeliosReply } from '../src/helios-reply.ts';

test('Helios replies use an ephemeral local turn and report recalled topics', async () => {
  const calls: any[] = [];
  const chat = { async *stream(request: any) { calls.push(request); yield { event: 'meta', data: {} }; yield { event: 'text', data: { t: 'Done' } }; yield { event: 'done', data: {} }; } };
  const memory = { command: async () => null, recall: async (...args: any[]) => { calls.push(args); return [{ topic: 'Deploy', text: 'Run checks', sensitivity: 'local' }]; } };
  const reply = createHeliosReply(chat as any, memory as any);
  const answer = await reply('Deploy next', 'dm-helios', true, { history: [], scope: 'project:alpha' });
  assert.match(answer, /Done/);
  assert.match(answer, /Deploy/);
  const request = calls.find(x => !Array.isArray(x));
  assert.equal(request.invisible, true);
  assert.equal(request.choice, 'Local general');
  assert.equal(request.forceLocal, true);
  assert.equal(calls.find(Array.isArray)?.[3], 'project:alpha');
});

test('memory commands bypass the model and other recipients are refused', async () => {
  let calls = 0;
  const chat = { async *stream() { calls++; yield { event: 'done', data: {} }; } };
  const memory = { command: async () => 'Memory saved', recall: async () => [] };
  const reply = createHeliosReply(chat as any, memory as any);
  assert.equal(await reply('remember Deploy: test', 'dm-helios', true, { history: [] }), 'Memory saved');
  assert.equal(calls, 0);
  await assert.rejects(reply('hello', 'dm-muse', true, { history: [] }));
  assert.equal(calls, 0);
});

test('mission summaries stay in their originating thread and selected project', async () => {
  let modelCalls = 0;
  const chat = { async *stream() { modelCalls++; yield { event: 'text', data: { t: 'model' } }; } };
  const memory = { command: async () => null, recall: async () => [] };
  const plan = (title: string, thread: string, project?: string) => ({ title, status: 'active', updatedAt: '2030-01-01', tasks: [], summary: { done: 0, total: 1, next: 'Run checks' }, origin: { channel: 'dm-helios', thread }, links: project ? [{ type: 'project', ref: project }] : [] });
  const plans = [plan('Shared plan', 'm-111'), plan('Alpha plan', 'm-111', 'p-alpha'), plan('Beta plan', 'm-111', 'p-beta'), plan('Other thread', 'm-222')];
  const reply = (createHeliosReply as any)(chat, memory, (scope: string) => scope === 'project:p-alpha', async () => plans);
  for (const text of ['continue yesterday’s work', 'morning digest', 'mission status']) {
    const personal = await reply(text, 'dm-helios', true, { history: [], thread: 'm-111' });
    assert.match(personal, /Shared plan/); assert.match(personal, /active/); assert.match(personal, /Run checks/);
    assert.doesNotMatch(personal, /Alpha plan|Beta plan|Other thread/);
    const scoped = await reply(text, 'dm-helios', true, { history: [], thread: 'm-111', scope: 'project:p-alpha' });
    assert.match(scoped, /Alpha plan/); assert.doesNotMatch(scoped, /Beta plan|Other thread/);
  }
  await assert.rejects(reply('mission status', 'dm-helios', true, { history: [], thread: 'm-111', scope: 'project:unknown' }), /project/i);
  await assert.rejects(reply('mission status', 'dm-muse', true, { history: [], thread: 'm-111' }));
  assert.equal(modelCalls, 0);
});
