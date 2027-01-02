import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAttention, findAttention, KINDS, type AttentionData, type AttentionSettings } from '../src/attention.ts';

const NOW = new Date(2026, 11, 30, 10, 0).getTime(), HOUR = 3_600_000;
const settings: AttentionSettings = { notificationRules: Object.fromEntries(KINDS.map(k => [k, {priority:'urgent',cooldownHours:4}])) as AttentionSettings['notificationRules'], projectIds:null, conflictDays:7, failureHours:24, kinds: Object.fromEntries(KINDS.map(k => [k, true])) as AttentionSettings['kinds'], deadlineDays: 3, projectDays: 14, backupHours: 30, notify: true, quietFrom: 22, quietTo: 7 };
const none = (): AttentionData => ({ events: [], missions: [], commitments: [], projects: [], jobs: [], connectors: [], backup: { state: 'ok' } });
const event = (id: string, s: number, e: number, more = {}) => ({ id, title: id, date: '2026-12-30', s, e, ...more });

test('overlapping events conflict; back-to-back, finished, all-day and duplicated ones do not', () => {
  const found = findAttention({ ...none(), events: [event('Lab', 840, 900), event('Dentist', 870, 930), event('Call', 930, 960), event('Past', 480, 540), event('Past 2', 500, 550),
    event('Trip', 0, 1440, { allDay: true }), event('Same', 1000, 1060), { ...event('copy', 1000, 1060), title: 'Same' }] }, settings, NOW);
  assert.deepEqual(found.map(f => f.title), ['Lab and Dentist overlap today']);
  assert.equal(found[0].why, 'Lab runs until 3:00 PM, and Dentist starts at 2:30 PM.');
  const later = findAttention({ ...none(), events: [event('A', 600, 660, { on: ['2027-01-02'] }), event('B', 630, 700, { on: ['2027-01-02'] })] }, settings, NOW);
  assert.equal(later[0].urgent, false); assert.match(later[0].title, /Sat, Jan 2$/);
});

test('deadlines, missions, projects, jobs, connectors and backups each say why and what next', () => {
  const mission = { id: 'm', title: 'Portfolio', status: 'active', deadline: '2026-12-31', progressedAt: 'x', summary: { done: 1, total: 3, next: 'Write it up', reason: '', blocked: false, stalled: false },
    tasks: [{ id: 't', title: 'Draft', group: false, state: 'todo', due: '2026-12-28' }, { id: 'u', title: 'Done one', group: false, state: 'done', due: '2026-12-28' }] } as any;
  const data: AttentionData = { ...none(), missions: [mission, { ...mission, id: 'p', status: 'paused' }], commitments: [{ title: 'Pay rent', due: '2026-12-29', source: 'Reminders' }, { title: 'Later', due: '2026-12-30', source: 'Reminders' }],
    projects: [{ id: 'old', name: 'Old', updatedAt: '2026-12-01T00:00:00Z' }, { id: 'past', name: 'Past', past: true, updatedAt: '2026-01-01T00:00:00Z' }],
    jobs: [{ id: 'j', t: 'Sort notes', agent: 'Reader', out: 'fail', updatedAt: new Date(NOW - HOUR).toISOString() }, { id: 'w', t: 'Watch check', agent: 'Scout', out: 'fail', watch: true, updatedAt: new Date(NOW).toISOString() },
      { id: 'o', t: 'Old', agent: 'Reader', out: 'fail', updatedAt: new Date(NOW - 30 * HOUR).toISOString() }],
    connectors: [{ id: 'garmin', name: 'Garmin', need: 'Sign in again' }], backup: { state: 'overdue', at: '2026-12-27T08:00:00Z' } };
  const found = findAttention(data, settings, NOW);
  assert.deepEqual(found.map(f => f.kind).sort(), ['backup', 'connector', 'deadline', 'deadline', 'deadline', 'job', 'project', 'watch']);
  assert.ok(found.every(f => f.why && f.next && f.href.startsWith('#/'))); assert.ok(found.findIndex(f => !f.urgent) > found.findLastIndex(f => f.urgent));
  assert.deepEqual(findAttention(data, { ...settings, kinds: { ...settings.kinds, deadline: false, job: false } }, NOW).map(f => f.kind).sort(), ['backup', 'connector', 'project', 'watch']);
});

test('snooze, dismiss, history and settings survive a restart; an unreadable source resolves nothing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'attention-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let now = NOW, unavailable: string[] = [], data = { ...none(), connectors: [{ id: 'garmin', name: 'Garmin', need: 'Sign in again' }], events: [event('Lab', 840, 900), event('Dentist', 870, 930)] };
  const make = () => createAttention({ dir, log: { append: async e => e as any }, now: () => now, data: async () => ({ data, unavailable }) });
  let a = make(), v = await a.view() as any;
  assert.equal(v.items.length, 2);
  const conflict = v.items.find((i: any) => i.kind === 'conflict').id, garmin = v.items.find((i: any) => i.kind === 'connector').id;
  v = await a.act({ action: 'snooze', id: conflict, days: 1 }); assert.equal(v.items.length, 1); assert.equal(v.history[0].state, 'snoozed');
  a = make(); v = await a.act({ action: 'dismiss', id: garmin }); assert.equal(v.items.length, 0); assert.equal(v.history.length, 2);
  data = { ...data, connectors: [] }; unavailable = ['Connectors']; v = await a.view(); assert.equal(v.history.find((h: any) => h.id === garmin).state, 'dismissed');
  unavailable = []; v = await a.view(); assert.equal(v.history.find((h: any) => h.id === garmin).state, 'resolved');
  v = await a.act({ action: 'restore', id: conflict }); assert.deepEqual(v.items.map((i: any) => i.id), [conflict]);
  now += 1; data = { ...data, events: [event('Lab', 840, 900), event('Dentist', 880, 930)] }; await a.act({ action: 'dismiss', id: conflict });
  assert.equal((await a.view()).items.length, 1, 'new times are a new alert');
  for (const bad of [{ action: 'dismiss', id: '__proto__' }, { action: 'snooze', id: conflict, days: 400 }, { action: 'settings', settings: { ...settings, quietTo: 24 } }, { action: 'settings', settings: { ...settings, kinds: { evil: true } } }, null])
    assert.ok('error' in await a.act(bad));
  await a.act({ action: 'settings', settings: { ...settings, deadlineDays: 9 } }); assert.equal(((await make().view()) as any).settings.deadlineDays, 9);
  await writeFile(join(dir, 'attention.json'), '{broken'); assert.equal((await make().view() as any).items.length, 1);
});

test('notifications: off by default, never in quiet hours, one per four hours, each alert once, and never naming it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'attention-tell-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let now = new Date(2026, 11, 30, 23, 0).getTime(); const sent: any[] = [];
  let data = { ...none(), connectors: [{ id: 'garmin', name: 'Garmin', need: 'Sign in again' }] };
  const a = createAttention({ dir, log: { append: async e => { sent.push(e); return e as any; } }, now: () => now, data: async () => ({ data, unavailable: [] }) });
  now = NOW; await a.tick(); assert.equal(sent.length, 0);
  await a.act({ action: 'settings', settings });
  now = new Date(2026, 11, 30, 23, 0).getTime(); await a.tick(); assert.equal(sent.length, 0, 'quiet');
  now = new Date(2026, 11, 31, 7, 0).getTime(); await a.tick(); assert.equal(sent.length, 1); assert.doesNotMatch(JSON.stringify(sent), /Garmin/);
  data = { ...data, connectors: [...data.connectors, { id: 'x', name: 'X', need: 'Sign in again' }] };
  now += HOUR; await a.tick(); assert.equal(sent.length, 1, 'cooldown');
  now += 4 * HOUR; await a.tick(); assert.equal(sent.length, 2); assert.equal(sent[1].title, 'Something needs your attention');
  now += 5 * HOUR; await a.tick(); assert.equal(sent.length, 2, 'each alert once');
});

test('mark as seen covers what the page had shown, never a later moment, and never goes back', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'attention-seen-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let now = NOW; const iso = (n: number) => new Date(n).toISOString();
  const a = createAttention({ dir, log: { append: async e => e as any }, now: () => now, data: async () => ({ data: none(), unavailable: [] }) });
  const shown = (await a.view() as any).at; assert.equal(shown, iso(NOW));
  now += HOUR; assert.equal((await a.act({ action: 'checked', at: shown }) as any).checkedAt, shown);
  assert.equal((await a.act({ action: 'checked', at: iso(NOW - HOUR) }) as any).checkedAt, shown, 'a stale page on another device');
  for (const at of ['soon', 5, iso(now + HOUR)]) assert.ok('error' in await a.act({ action: 'checked', at }));
  assert.equal((await a.view() as any).checkedAt, shown);
  assert.equal((await a.act({ action: 'checked' }) as any).checkedAt, iso(now), 'an app that sends no time');
});

test('weekly calendar preparation is opt-in, evidence based, and does not claim attendance', () => {
  const weekly = event('Planning', 840, 900, { repeat:'weekly', on:['2026-12-02','2026-12-09','2026-12-16','2026-12-23','2026-12-30'] });
  const d = { ...none(), events:[weekly] };
  const found = findAttention(d, settings, NOW).filter(f => f.kind === 'routine');
  assert.equal(found.length, 1); assert.match(found[0].why, /4 times.*does not confirm attendance/);
  assert.equal(found[0].href, '#/briefing/calendar');
  assert.equal(findAttention(d, {...settings,kinds:{...settings.kinds,routine:false}}, NOW).length, 0);
  assert.equal(findAttention({...d,events:[{...weekly,on:['2026-12-23','2026-12-30']}]}, settings, NOW).length, 0);
  assert.equal(findAttention({...d,events:[{...weekly,on:['2026-12-02','2026-12-09','2026-12-16','2026-12-23']}]}, settings, NOW).length, 0);
});

test('adding watch and routine controls preserves older saved settings', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'attention-migration-')); t.after(() => rm(dir, {recursive:true,force:true}));
  const {watch, routine, service, ...kinds} = settings.kinds;
  const {notificationRules,projectIds,conflictDays,failureHours,backupHours,...legacy} = settings;
  await writeFile(join(dir,'attention.json'), JSON.stringify({settings:{...legacy,kinds,deadlineDays:9,notify:false}}));
  const a = createAttention({dir,log:{append:async e=>e as any},data:async()=>({data:none(),unavailable:[]}),now:()=>NOW});
  const view = await a.view();
  assert.equal(view.settings.deadlineDays,9); assert.equal(view.settings.notify,false);
  assert.equal(view.settings.kinds.watch,true); assert.equal(view.settings.kinds.routine,false); assert.equal(view.settings.kinds.service,false);
  assert.equal(view.settings.conflictDays,7); assert.equal(view.settings.failureHours,24); assert.equal(view.settings.projectIds,null); assert.equal(view.settings.notificationRules.project.cooldownHours,4);
});


test('backup threshold is configurable and does not guess when status is unknown', () => {
  const data = {...none(), backup:{state:'ok', at:new Date(NOW - 10 * HOUR).toISOString()}};
  assert.equal(findAttention(data, settings, NOW).length, 0);
  const found = findAttention(data, {...settings,backupHours:8}, NOW);
  assert.equal(found[0].kind, 'backup'); assert.match(found[0].why, /threshold is 8 hours/);
  assert.equal(findAttention({...data,backup:{state:'unknown'}}, {...settings,backupHours:8}, NOW).length, 0);
});


test('scheduled service alerts use the latest observed failure and can be disabled', () => {
  const failed = {id:'refresh',name:'Refresh',last:{outcome:'fail' as const,at:new Date(NOW).toISOString()}};
  const data = {...none(),services:[failed]};
  const found = findAttention(data, settings, NOW);
  assert.equal(found[0].kind,'service'); assert.match(found[0].why,/latest scheduled run failed/);
  assert.equal(findAttention(data,{...settings,kinds:{...settings.kinds,service:false}},NOW).length,0);
  assert.equal(findAttention({...data,services:[{...failed,last:{...failed.last,outcome:'done'}}]},settings,NOW).length,0);
});

test('selected projects and custom thresholds only include matching evidence', () => {
  const projects = [{id:'one',name:'One',updatedAt:'2026-12-01T00:00:00Z'},{id:'two',name:'Two',updatedAt:'2026-12-01T00:00:00Z'}];
  const data = {...none(),projects,events:[event('A',840,900,{on:['2027-01-02']}),event('B',870,930,{on:['2027-01-02']})],
    jobs:[{id:'old',agent:'Reader',t:'Review',out:'fail',updatedAt:new Date(NOW-12*HOUR).toISOString()}]};
  const found=findAttention(data,{...settings,projectIds:['two'],conflictDays:2,failureHours:6},NOW);
  assert.deepEqual(found.map(f=>f.title),['Two hasn’t changed in 29 days']);
  assert.equal(findAttention(data,{...settings,projectIds:[]},NOW).filter(f=>f.kind==='project').length,0);
});

test('notification rules retain privacy and apply per-kind cooldown after restart', async t => {
  const dir=await mkdtemp(join(tmpdir(),'attention-rules-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=NOW; const sent:any[]=[];
  let data={...none(),projects:[{id:'p',name:'Private project',updatedAt:'2026-12-01T00:00:00Z'}],connectors:[{id:'a',name:'Private connector',need:'Sign in'}]};
  const make=()=>createAttention({dir,now:()=>now,data:async()=>({data,unavailable:[]}),log:{append:async e=>{sent.push(e);return e as any;}}});
  let a=make();const rules=structuredClone(settings.notificationRules);rules.project={priority:'all',cooldownHours:12};rules.connector={priority:'off',cooldownHours:4};
  await a.act({action:'settings',settings:{...settings,notificationRules:rules}});await a.tick();
  assert.equal(sent.length,1);assert.doesNotMatch(JSON.stringify(sent),/Private/);
  now+=5*HOUR;data={...data,projects:[...data.projects,{id:'q',name:'Other',updatedAt:'2026-12-01T00:00:00Z'}]};
  a=make();await a.tick();assert.equal(sent.length,1,'project rule cooldown survives restart');
  now+=18*HOUR;await a.tick();assert.equal(sent.length,2);
  const view=await a.view();assert.equal(view.settings.notificationRules.project.cooldownHours,12);
  assert.ok('error' in await a.act({action:'settings',settings:{...settings,notificationRules:{project:{priority:'all',cooldownHours:3}}}}));
  assert.ok('error' in await a.act({action:'settings',settings:{...settings,projectIds:['p','p']}}));
  const {notificationRules,projectIds,conflictDays,failureHours,...legacy} = view.settings;
  const oldClient=await a.act({action:'settings',settings:{...legacy,quietTo:8}});
  assert.equal('settings' in oldClient && oldClient.settings.notificationRules.project.cooldownHours,12);
});

test('excluding a project keeps its finding off rather than claiming resolution',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'attention-project-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const data={...none(),projects:[{id:'p',name:'Example',updatedAt:'2026-12-01T00:00:00Z'}]};
  const a=createAttention({dir,now:()=>NOW,data:async()=>({data,unavailable:[]}),log:{append:async e=>e as any}});
  const before=await a.view();assert.equal(before.items.length,1);
  const after=await a.act({action:'settings',settings:{...before.settings,projectIds:[]}});
  assert.equal('history' in after && after.history[0].state,'off');
  const restored=await a.act({action:'settings',settings:{...before.settings,projectIds:null}});
  assert.equal('items' in restored && restored.items.length,1);
});
