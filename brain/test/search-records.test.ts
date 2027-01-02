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

test('finds standalone decisions by reason or evidence and links to the precise record', () => {
  const at='2026-03-01T12:00:00Z';
  const source:Parameters<typeof searchRecords>[1]={missions:[], memories:[], activity:[], decisionHistory:[
    {id:'d0',text:'Use JSON',reason:'Prefer readability',status:'inferred',at,
      links:[{type:'evidence',ref:'Benchmark report'}],supersededBy:'d1'},
    {id:'d1',text:'Use SQLite',reason:'Queries can use indexes',status:'confirmed',at,links:[],supersedes:'d0'}
  ]};
  assert.equal(searchRecords('Why did I choose SQLite?',source)[0].detail,'Confirmed. Queries can use indexes');
  const [found]=searchRecords('benchmark',source);
  assert.equal(found.detail,'Superseded. Prefer readability');
  assert.equal(found.href,'#/command/timeline?decision=d0');
});

test('understands overdue task and failed job questions using saved status and dates', () => {
  const at='2026-06-05T21:00:00.000Z';
  const task=(id:string,title:string,due:string,state:string)=>({id,title,due,state,description:'',evidence:'',reason:'',completedAt:''});
  const source:Parameters<typeof searchRecords>[1]={today:'2026-06-05',memories:[],missions:[
    {id:'store',title:'Store launch',status:'active',objective:'',description:'',criteria:'',updatedAt:at,decisions:[],tasks:[
      task('late','Order labels','2026-06-04','todo'),
      task('today','Draft listings','2026-06-05','doing'),
      task('done','Publish hours','2026-06-04','done')]},
    {id:'canceled',title:'Other work',status:'cancelled',objective:'',description:'',criteria:'',updatedAt:at,decisions:[],tasks:[
      task('old','Design inserts','2026-06-04','todo')]}
  ] as any,activity:[
    {at,kind:'Job',title:'Prototype',source:'Builder',outcome:'done',href:'#/command/log'},
    {at,kind:'Run',title:'Check layout',source:'Reviewer',outcome:'fail',href:'#/command/log'}
  ]};
  assert.deepEqual(searchRecords('Show overdue tasks',source).map(r=>[r.title,r.why]),[['Order labels','Overdue since 2026-06-04']]);
  assert.deepEqual(searchRecords('Show overdue tasks for Store launch',source).map(r=>r.title),['Order labels']);
  assert.deepEqual(searchRecords('Which jobs failed?',source).map(r=>r.title),['Check layout']);
  assert.deepEqual(searchRecords('What is overdue?',source).map(r=>r.title),['Order labels']);
  assert.deepEqual(searchRecords('Which tasks are overdue?',source).map(r=>r.title),['Order labels']);
});

test('database concept finds decision titles locally and ranks explicit mentions first', () => {
  const at='2026-06-05T21:00:00.000Z';
  const source:Parameters<typeof searchRecords>[1]={missions:[],memories:[],activity:[],decisionHistory:[
    {id:'d1',text:'Choose SQLite',reason:'One file and simple backups',status:'confirmed',at,links:[]},
    {id:'d2',text:'Database durability',reason:'Ensure tests cover recovery',status:'confirmed',at,links:[]},
    {id:'d3',text:'Change label colour',reason:'Brand refresh',status:'confirmed',at,links:[]}
  ]};
  assert.deepEqual(searchRecords('Show decisions about databases',source).map(r=>[r.id,r.why]),
    [['d2','Matched decision'],['d1','Related concept in decision']]);
  assert.deepEqual(searchRecords('Why did I choose SQLite?',source).map(r=>r.id),['d1']);
});
