#!/usr/bin/env node
/* The Chats workspace: tiled chat windows on a real brain, temp vault, fake models. */
import './fixtures/mac-stand-in.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, realpath, writeFile } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { writeGitHistory, writeGitWorktree } from './fixtures/git-history.mjs';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { Caps } from '../../brain/src/caps.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { createAgents } from '../../brain/src/agents.ts';
import { createCity } from '../../brain/src/city.ts';
import { startServer } from '../../brain/src/server.ts';
import { createChatService } from '../../brain/src/chat.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { createGithubPullReview } from '../../brain/src/harness/pull-review.ts';
import { createGitlabReview } from '../../brain/src/harness/gitlab-review.ts';
import { createBitbucketReview } from '../../brain/src/harness/bitbucket-review.ts';
import { createGithubPush } from '../../brain/src/harness/github-push.ts';
import { createGithubPublish } from '../../brain/src/harness/github-publish.ts';
import { createDispatcher } from '../../brain/src/harness/dispatch.ts';
import { bashTool } from '../../brain/src/harness/tools/bash.ts';
import { createTaskTool } from '../../brain/src/harness/tools/task.ts';
import { createSessionTools } from '../../brain/src/harness/tools/sessions.ts';
import { check } from '../../brain/src/harness/permissions.ts';
import { launchChrome, addPasskey } from './lib.mjs';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const dir = await mkdtemp(join(tmpdir(), 'helios-workspace-'));
const appDir = join(dir, 'app');
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', join(appDir, 'index.html')]).status, 0);
const vault = new Vault(join(dir, 'vault')); await vault.ensureLayout();
const index = new Index(':memory:'), log = new EventLog(vault);
log.on(event => { if (event.type === 'notify' || event.type === 'notify.read') index.apply(event); });
const [A, B, C, E, F, G, K] = [0, 1, 2, 3, 4, 5, 6].map(() => 'chat-' + randomUUID());
const titles = { [A]: 'Alpha', [B]: 'Bravo', [C]: 'Charlie', [E]: 'Echo', [F]: 'Foxtrot', [G]: 'Golf', [K]: 'Kilo' };
for (const [i, id] of [A, B, C, E, F, G, K].entries()) {
  const at = `2026-11-12T10:0${i}:00Z`;
  await vault.write(`Chats/${titles[id]}.md`, { id, type: 'chat', title: titles[id], sensitivity: 'cloud', source: { kind: 'user', ref: id }, created: at, updated: at },
    `### Daniel · ${at}\n\nhi\n\n### Helios · ${at} · local-general\n\nhello\n\n`);
}
const L = 'chat-' + randomUUID(); titles[L] = 'Lima';
await vault.write('Chats/Lima.md', { id: L, type: 'chat', title: 'Lima', sensitivity: 'local', source: { kind: 'user', ref: L }, created: '2026-11-12T09:00:00Z', updated: '2026-11-12T09:00:00Z' },
  '### Daniel · 2026-11-12T09:00:00Z\n\nhi\n\n### Helios · 2026-11-12T09:00:00Z · local-general\n\nlocal note\nline two\n\n');
await index.rebuild(vault, log);
let gap = 180, chunks = null, fail = false, replyGate = null;   /* chunks: the next replies stream these pieces instead; fail: the next reply fails before any text */
/* Markdown a model might send, hostile lines, and lines too wide for a window */
const MD = ['### Plan for the week', '', 'Here is **the short version** with a [docs link](https://example.com/docs) and `npm test`.', '',
  '- First item', '  - Nested item', '- [x] Done task', '', '1. One', '2. Two', '',
  '| Name | Qty | Note |', '| :--- | ---: | :---: |', '| Apples | 12 | crisp |', '| Pears | 3 | soft |', '',
  '```js', 'const x = a < b && c > d;', '```', '', '> Quoted line', '', '---', '', 'Bare https://example.com/path. Done.'].join('\n');
const EVIL = ['<img src=x onerror=alert(1)>', '[x](javascript:alert(1))', '<script>alert(2)</script>', '<table><tr><td>cell</td></tr></table>',
  '[d](data:text/html,hi)', '[q](https://example.com/"onmouseover="alert(3))', '![pic](https://example.com/p.png)'].join('\n\n');
const WIDE = 'w'.repeat(600) + '\n\n| ' + Array(10).fill('a-rather-long-column-header').join(' | ') + ' |\n|' + ' --- |'.repeat(10) + '\n| ' + Array(10).fill('cell').join(' | ') + ' |';
const pieces = (text, n) => text.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g'));
let thinkNext = false;   /* the next chat reply reasons first */
let together = 0, inflight = 0, barrier = null;   /* together: the next replies wait until this many are running in the brain at once */
const local = async function*(_url, messages) {
  if (together && !String(messages?.[0]?.content).startsWith('Give a title')) { if (++inflight >= together) barrier.open(); await barrier.p; }
  if (fail) { fail = false; yield { kind: 'error' }; return; }
  if (thinkNext && !String(messages?.[0]?.content).startsWith('Give a title')) {
    thinkNext = false;
    yield { kind: 'thinking', text: '**Reading the question**\n\nWeighing the options' };
    await replyGate?.p;
  }
  if (chunks) { for (const text of chunks) { yield { kind: 'text', text }; await new Promise(r => setTimeout(r, 15)); } yield { kind: 'done' }; return; }
  yield { kind: 'text', text: 'Stream <img src=x onerror=alert(1)> ' };
  if (replyGate) await replyGate.p;
  else await new Promise(r => setTimeout(r, gap));
  yield { kind: 'text', text: 'complete' }; yield { kind: 'done' };
};
const chat = createChatService({ vault, index, caps: new Caps(dir), dataDir: dir, models: { url: () => 'http://127.0.0.1:1' }, internet: async () => true, local,
  claude: async function*() { yield* local(); }, ground: async () => ({ passages: [], block: '' }) });
/* A fake harness backend, by what Daniel types: plain, edit (asks permission), team (a Builder subagent), wide, "… ask" (asks another window). */
const wait = ms => new Promise(r => setTimeout(r, ms));
const gate = () => { let open; const p = new Promise(r => { open = r; }); return { p, open }; };
let hold = null, backgroundGate = null, steerGate = null, target = '';   /* hold keeps the Builder working; target is the window "… ask" asks */
const backend = config => ({
  steering:true,
  async *turn(_history, text, ctx) {
    if (ctx.depth) {   /* a subagent's turn: its own steps, then its answer */
      if (text === 'Build the thing') {
        await ctx.emit({ t: 'tool_call', id: 'b1', name: 'read_file', input: { path: 'plan.md' }, risk: 'read' });
        await ctx.emit({ t: 'tool_result', id: 'b1', ok: true, summary: 'Read plan.md' });
        yield { t: 'thinking', v: '**Planning**\n\nWiring the build step' };
        await hold?.p; yield { t: 'text', v: 'Built the thing' };
      } else { yield { t: 'thinking', v: 'Trimming the answer' }; await wait(200); yield { t: 'text', v: 'Heard: ' + text }; }
      return;
    }
    if (text === 'Steering fixture' || text === 'Finish before steering fixture') {
      yield {t:'backend',target:'local-coder',reason:'Steering fixture'};
      if (text.startsWith('Finish')) { await steerGate?.p; return; }
      for (let i=0; i<600 && !ctx.signal.aborted; i++) {
        const direction=await ctx.takeSteering?.();
        if (direction) { yield {t:'text',v:'Applied direction: '+direction}; return; }
        await wait(10);
      }
      return;
    }
    if (text === 'After reset fixture') {
      yield {t:'text',v:'Provider history entries: '+ctx.history.length};
      return;
    }
    if (text.endsWith(' ask')) { const r = await ctx.runTool('ask_session', { session: target, message: 'Check <b>this</b>' }); yield { t: 'text', v: 'Sender heard: ' + r.output }; }
    if (text === 'Check <b>this</b>') yield { t: 'text', v: 'Tango answer' };
    if (text.endsWith(' dispatch')) {   /* a dispatcher: a refused open, then one window opened and followed */
      await ctx.runTool('open_session', { harness: 'Local coder', folder: '/nowhere/<img src=x onerror=alert(5)>', task: 'Lost' });
      const r = await ctx.runTool('open_session', { harness: 'Local coder', folder: granted, task: '<b>Fix</b> it' }), session = JSON.parse(r.output).session;
      for (const name of ['wait_session', 'read_session', 'stop_session']) await ctx.runTool(name, { session });
      yield { t: 'text', v: 'Dispatched.' };
    }
    if (text === '<b>Fix</b> it') yield { t: 'text', v: 'Fixed <i>it</i>' };
    if (config.backend === 'Cursor') {   /* works on its own: steps and a reply, never a prompt */
      yield { t: 'tool_call', id: 'c1', name: 'edit_file', input: { path: 'cursor.txt' }, risk: 'write' };
      yield { t: 'tool_result', id: 'c1', ok: true, summary: 'Edited cursor.txt' };
      yield { t: 'text', v: 'Cursor finished.' }; return;
    }
    if (text === 'Plan the first background task' || text === 'Plan the second background task') {
      yield { t:'thinking',v:'Waiting on the background fixture' };
      await backgroundGate?.p;
      yield { t:'text',v:'Background fixture finished' };
      return;
    }
    if (text === 'Side question fixture') {
      await ctx.updateSensitivity('local');
      yield {t:'text',v:'A private detail from the side chat'};
      return;
    }
    if (text === 'think') { yield { t: 'thinking', v: '**Reading the plan**\n\nChecking the build step' }; await wait(600); yield { t: 'text', v: 'Thought it through' }; return; }
    if (text === 'plain') { await wait(300); yield { t: 'text', v: 'Plain <img src=x onerror=alert(1)> reply' }; }
    if (text === 'Follow-up while editing') yield { t: 'text', v: 'Follow-up answer' };
    if (text.startsWith('review-link ')) yield { t: 'text', v: `[Inspect commit](${text.slice('review-link '.length)})` };
    if (text.startsWith('merge-link ')) yield { t: 'text', v: `[Inspect merge request](${text.slice('merge-link '.length)})` };
    if (text.startsWith('bitbucket-link ')) yield { t: 'text', v: `[Inspect Bitbucket review](${text.slice('bitbucket-link '.length)})` };
    if (text.startsWith('pull-link ')) yield { t: 'text', v: `[Inspect pull request](${text.slice('pull-link '.length)})` };
    if (text === 'source-links') yield {t:'text',v:'[Read the fixture](./source%20fixture.txt#L2-L3) and [blocked](../external.txt#L1).'};
    if (text.startsWith('repo-source ')) yield {t:'text',v:'[Read companion]('+text.slice('repo-source '.length)+'/readme.txt#L1)'};
    if (text === 'Commit companion fixture') {
      const git = 'git -C ' + JSON.stringify(config.dirs[0]);
      const result = await ctx.runTool('bash',{command:`${git} add readme.txt && ${git} -c user.name=Fixture -c user.email=fixture@example.test commit -m companion`});
      yield {t:'text',v:result.ok ? 'Committed the companion fixture' : result.output};
    }
    if (text === 'markdown') for (const v of pieces(MD + '\n\n' + EVIL, 23)) { await wait(10); yield { t: 'text', v }; }
    if (text === 'edit') {
      const input = { path: '<img src=x onerror=alert(2)>.txt' };
      yield { t: 'tool_call', id: 'w1', name: 'write_file', input, risk: 'write' };
      yield { t: 'permission', id: 'p-' + randomUUID(), name: 'write_file', input, reason: 'Writes a file in the project' };
      yield { t: 'tool_result', id: 'w1', ok: true, summary: 'Wrote 2 lines', diff: '--- a\n+++ b\n@@ -1 +1,2 @@\n-old\n+one\n+<script>bad()</script>' };
      yield { t: 'tool_call', id: 'w2', name: 'edit_file', input, risk: 'write' };
      yield { t: 'tool_result', id: 'w2', ok: true, summary: 'Revised second line', diff: '@@ -2 +2 @@\n-two\n+three' };
      yield { t: 'tool_call', id: 'w3', name: 'write_file', input: { path: 'notes/new.txt' }, risk: 'write' };
      yield { t: 'tool_result', id: 'w3', ok: true, summary: 'Written notes/new.txt', changes:[{path:'notes/new.txt',status:'A'}] };
      yield { t: 'tool_call', id: 'w4', name: 'write_file', input: { path: 'failed.txt' }, risk: 'write' };
      yield { t: 'tool_result', id: 'w4', ok: false, summary: 'Write failed' };
      yield { t: 'tool_call', id: 'sh1', name: 'bash', input: {command:'node fixtures/partial-write.cjs'}, risk: 'exec' };
      yield { t: 'tool_result', id: 'sh1', ok: false, summary: 'Command failed', changes: [{path:'notes/new.txt',diff:'@@ -1 +1,2 @@\n old\n+shell-change',observed:true}] };
      yield { t: 'tool_call', id: 'provider-scan', name: 'Compare workspace changes', input: {}, risk: 'read' };
      yield { t: 'tool_result', id: 'provider-scan', ok: true, summary: 'Compared workspace', changes: [
        {path:'notes/new.txt',diff:'@@ -2 +2 @@\n-shell-change\n+provider-change',observed:'provider'},
        {path:'notes/new.txt',diff:'@@ -2 +2 @@\n-provider-change\n+uncommitted-change',observed:'provider-worktree'},
      ] };
      yield { t: 'tool_call', id: 'native1', name: 'write native.ts', input: {}, risk: 'write' };
      yield { t: 'tool_result', id: 'native1', ok: true, summary: 'Reviewed file lifetimes', changes: [
        {path:'native.ts',status:'D'},
        {path:'recreated.txt',diff:'--- recreated.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-former content'},
        {path:'recreated.txt',status:'A'},
        {path:'temp.txt',status:'A'}, {path:'temp.txt',status:'D'},
        {path:'old-deleted.md',diff:'--- old-deleted.md\r\n+++ /dev/null\r\n@@ -1 +0,0 @@\r\n-former note'},
      ] };
      yield { t: 'text', v: 'Edited the file.' };
    }
    if (text === 'team') {
      await ctx.runTool('task', { role: 'Builder', prompt: 'Build the thing' });
      yield { t: 'text', v: 'The team finished.' };
    }
    if (text === 'wide') {
      yield { t: 'text', v: 'x'.repeat(400) };
      yield { t: 'tool_call', id: 'd1', name: 'edit_file', input: { path: 'wide.txt' }, risk: 'write' };
      yield { t: 'tool_result', id: 'd1', ok: true, summary: 'Edited wide.txt', diff: '+' + 'y'.repeat(300) };
    }
  },
  close() {}
});
const granted = join(dir, 'granted'); await mkdir(granted);
const grants = { covers: async cwd => cwd === await realpath(granted) };   /* only this folder is granted */
/* The real task and session tools, wired late as in main.ts. A session in `lost` has its subagents forgotten; restart() is a brain restart
   (a new harness and task tool on the same vault), which the server reaches through `live`. */
const tools = [bashTool], lost = new Set();
let task = createTaskTool({ backendFactory: () => backend, runTool: (n, i, c) => runTool(n, i, c), tools: () => tools });
tools.push(task, ...createSessionTools({ harness: () => harness }));
const runTool = createDispatcher({ tools, permissions: { check: async (tool, input, c) => check(tool, input, { mode: c.mode, rules: { allow: [], deny: [] } }) } });
const subs = { roles: id => lost.has(id) ? [] : task.subs.roles(id), tell: (id, ...a) => lost.has(id) ? undefined : task.subs.tell(id, ...a), followUp: (...a) => task.subs.followUp(...a),
  saved: id => task.subs.saved(id), restore: (...a) => task.subs.restore(...a) };
const dataDir = join(dir, 'data'); await mkdir(dataDir, { mode: 0o700 });
let prHead, prBase, reviseDuringFileRead, reviseDuringFetch, prPack, packedHead, editedReadmeAt;
let prCommentCount = 0, alternateComments = 0, prConflicted = false, prCheck = 'success', prMerged = false, watchPolls = 0;
const pullRequests = [];
const postedReviews = [];
const postedReviewerRequests = [];
const postedReviewReplies = [];
let replyStatus=201;
const requestedReviewerNames = new Set(), requestedReviewerTeams = new Set();
let reviewerStatus = 201;
const inboxRequests = [];
let inboxIdentityReads = 0;
let reviewStatus = 200;
const downloads = [];
const githubPullPack = async (target, head, use) => {
  assert.deepEqual(target,{number:42,repository:'fixture/sample'});
  downloads.push(head);
  if (head !== packedHead) throw Error('Could not download the fixture pull request');
  if (reviseDuringFetch) { prHead = reviseDuringFetch; reviseDuringFetch = undefined; }
  await use(prPack);
};
let creationHead = 'a'.repeat(40), creationBase = 'b'.repeat(40);
const createdPulls = [];
let publicationBase='main', publicationDraft=true, publicationMerged=false;
const mergeCommit='c'.repeat(40), submittedMerges=[];
const githubPull = createGithubPullReview({ token:async () => 'fixture-github-token',
  reviewToken:async () => 'fixture-review-token', mergeToken:async () => 'fixture-merge-token', fetch: async (url, init) => {
  const page = new URL(String(url));
  pullRequests.push(page.pathname);
  const repo = '/repos/fixture/sample', pull = repo + '/pulls/42';
  assert.equal(page.origin,'https://api.github.com');
  assert.equal(init.redirect,'error');
  const authorization = new Headers(init.headers).get('authorization');
  const publication = '/repos/fixture/publication';
  if (page.pathname.startsWith(publication) || page.pathname.startsWith('/repos/fork/publication/git/ref/')) {
    if(page.pathname===publication+'/pulls/88'){
      assert.equal(authorization,'Bearer fixture-github-token');
      return Response.json({number:88,title:'Publish fixture',state:publicationMerged?'closed':'open',draft:publicationDraft,
        merged:publicationMerged,mergeable:true,base:{sha:creationBase,ref:publicationBase,repo:{full_name:'fixture/publication'}},
        head:{sha:creationHead,ref:'topic/test',repo:{full_name:'fork/publication'}}});
    }
    if(page.pathname===publication+'/pulls/88/merge'&&init.method==='PUT'){
      assert.equal(authorization,'Bearer fixture-merge-token');
      assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub pull request merge'));
      submittedMerges.push(JSON.parse(init.body));
      publicationMerged=true;
      return Response.json({merged:true,sha:mergeCommit});
    }
    assert.equal(authorization,'Bearer fixture-review-token');
    if (page.pathname === publication) return Response.json({full_name:'fixture/publication',default_branch:'main'});
    if (page.pathname === publication+'/git/ref/heads/main') return Response.json({ref:'refs/heads/main',object:{type:'commit',sha:creationBase}});
    if (page.pathname === '/repos/fork/publication/git/ref/heads/topic/test') return Response.json({ref:'refs/heads/topic/test',object:{type:'commit',sha:creationHead}});
    if (init.method==='POST' && page.pathname===publication+'/pulls') {
      assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub pull request creation'));
      createdPulls.push(JSON.parse(init.body));
      return Response.json({number:88,base:{repo:{full_name:'fixture/publication'},ref:'main',sha:creationBase},
        head:{repo:{full_name:'fork/publication'},ref:'topic/test',sha:creationHead}},{status:201});
    }
    return new Response(null,{status:404});
  }
  if (init.method==='POST' && page.pathname===pull+'/comments/55/replies') {
    assert.equal(authorization,'Bearer fixture-review-token');
    assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub review reply'));
    postedReviewReplies.push(JSON.parse(init.body));
    return Response.json({id:555,in_reply_to_id:55,pull_request_url:'https://api.github.com'+pull},{status:replyStatus});
  }
  if (init.method === 'POST' && page.pathname === pull+'/requested_reviewers') {
    assert.equal(authorization,'Bearer fixture-review-token');
    assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub reviewer request'));
    const payload=JSON.parse(init.body); postedReviewerRequests.push(payload);
    if(reviewerStatus!==201)return Response.json({},{status:reviewerStatus});
    payload.reviewers.forEach(name=>requestedReviewerNames.add(name));
    payload.team_reviewers.forEach(name=>requestedReviewerTeams.add(name));
    return Response.json({number:42,base:{repo:{full_name:'fixture/sample'}},
      requested_reviewers:[...requestedReviewerNames].map(login=>({login})),
      requested_teams:[...requestedReviewerTeams].map(slug=>({slug}))},{status:201});
  }
  if (init.method === 'POST') {
    assert.equal(page.pathname, pull + '/reviews');
    assert.equal(authorization, 'Bearer fixture-review-token');
    const payload = JSON.parse(init.body);
    postedReviews.push(payload);
    assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub pull request review'));
    return Response.json({id:789,commit_id:payload.commit_id,submitted_at:'2026-11-21T10:00:00Z'}, {status:reviewStatus});
  }
  const commentLookup = /^\/repos\/fixture\/sample\/pulls\/comments\/(55|56|59|61)$/.exec(page.pathname);
  assert.ok(authorization === 'Bearer fixture-github-token' || (page.pathname === pull || commentLookup) && authorization === 'Bearer fixture-review-token');
  if(commentLookup){
    const id=Number(commentLookup[1]);
    return Response.json({id,user:{login:'reviewer'},path:id===59?'.env':'readme.txt',
      ...(id===56?{in_reply_to_id:55}:{}),
      pull_request_url:'https://api.github.com'+(id===61?repo+'/pulls/43':pull)});
  }
  if (page.pathname === '/user') {
    inboxIdentityReads++;
    return Response.json({login:'fixture-owner'});
  }
  const issue = (number,title,repository='fixture/sample')=>({
    number,title,state:'open',user:{login:'reporter'},repository_url:'https://api.github.com/repos/'+repository,
    body:'The **fixture** issue body',updated_at:'2026-11-20T10:00:00Z',comments:2,
  });
  if ([repo+'/pulls',repo+'/issues','/repos/fixture/second/pulls','/repos/fixture/second/issues','/search/issues'].includes(page.pathname)) {
    inboxRequests.push(page.pathname+page.search);
    assert.equal(authorization,'Bearer fixture-github-token');
  }
  if (page.pathname === repo+'/pulls') return Response.json([{number:42,title:'Improve the editor',state:'open',draft:false,base:{repo:{full_name:'fixture/sample'}}}]);
  if (page.pathname === '/repos/fixture/second/pulls') return Response.json({},{status:404});
  if (page.pathname === '/repos/fixture/second/issues') return Response.json([issue(2,'Issue in the second project','fixture/second')]);
  if (page.pathname === repo+'/issues') return page.searchParams.get('page') === '2'
    ? Response.json([issue(7,'Keyboard bug')])
    : Response.json([{...issue(42,'PR disguised as issue'),pull_request:{}}],{headers:{Link:'<https://untrusted.invalid>; rel="next"'}});
  if (page.pathname === repo+'/issues/7') return Response.json(issue(7,'Keyboard bug'));
  if (page.pathname === repo+'/issues/7/comments') return Response.json([{issue_url:'https://api.github.com'+repo+'/issues/7',
    body:'I reproduced it.',user:{login:'contributor'},created_at:'2026-11-21T10:00:00Z'}]);
  if (page.pathname === '/search/issues') {
    const q = page.searchParams.get('q');
    if (q.includes('review-requested:fixture-owner')) return Response.json({items:q.includes('repo:fixture/sample')
      ? [{...issue(42,'Improve the editor'),pull_request:{},state:'open'}] : []});
    return Response.json({items:[issue(7,'Keyboard bug'),issue(99,'Off-project hit','unrelated/other')]});
  }
  if (page.pathname === repo+'/pulls/43') return Response.json({
    number:43,state:'open',title:'Second fixture PR',comments:alternateComments,base:{sha:prBase,repo:{full_name:'fixture/sample'}},head:{sha:prHead},
  });
  if (page.pathname === pull) return Response.json({
    number:42, title:'Improve the editor', body:'A **fixture summary**', user:{login:'developer'}, state:'open',
    merged:prMerged, mergeable:!prConflicted, comments:prCommentCount,
    base:{ref:'main',sha:prBase,repo:{full_name:'fixture/sample'}}, head:{ref:'feature',sha:prHead},
    changed_files:21, additions:3, deletions:2,
    requested_reviewers:[...requestedReviewerNames].map(login=>({login})),
    requested_teams:[...requestedReviewerTeams].map(slug=>({slug}))
  });
  if (page.pathname === pull + '/files') {
    if (reviseDuringFileRead) { prHead = reviseDuringFileRead; reviseDuringFileRead = undefined; }
    if (page.searchParams.get('page') === '2') {
      return Response.json([{filename:'second.txt',sha:'d'.repeat(40),status:'modified',
        patch:'@@ -1,2 +1,2 @@\n-old second line\n-whitespace fixture\n+next page patch\n+whitespace    fixture',additions:2,deletions:2}]);
    }
    const updated=prHead===editedReadmeAt;
    return Response.json([{filename:'readme.txt',sha:(updated?'e':'f').repeat(40),status:'modified',
      patch:'@@ -1 +1 @@\n-old line\n+'+(updated?'revised patch':'fresh patch'),additions:1,deletions:1},
      {filename:'public.txt',previous_filename:'.env',status:'renamed',patch:'PROTECTED_SENTINEL'}]);
  }
  if (page.pathname === pull + '/commits') return Response.json([{sha:prBase,commit:{message:'Local fixture commit'}}]);
  if (page.pathname === pull + '/reviews') return Response.json([{id:12,user:{login:'reviewer'},state:'APPROVED',body:'Looks good'}]);
  if (page.pathname === pull + '/comments') return Response.json([{id:55,user:{login:'reviewer'},path:'readme.txt',line:3,body:'Inline feedback'},
    {id:59,user:{login:'reviewer'},path:'.env',line:1,body:'PROTECTED_INLINE'},
    {id:56,in_reply_to_id:55,user:{login:'teammate'},path:'readme.txt',line:3,body:'Older reply'}]);
  if (page.pathname === repo + '/issues/42/comments') return Response.json([{id:34,user:{login:'developer'},body:'Discussion'}]);
  if (page.pathname === repo + '/commits/' + prHead + '/check-runs') {
    if (page.searchParams.get('filter') === 'latest') watchPolls++;
    return Response.json({total_count:1,check_runs:[{id:121,name:'Unit tests',status:'completed',conclusion:prCheck}]});
  }
  if (page.pathname === repo + '/commits/' + prHead + '/status') return Response.json({state:'failure',total_count:1,statuses:[{context:'External CI',state:'failure'}]});
  return new Response(null,{status:404});
} });
let pushedBranchTip, expectedPushHead, pushRequests = 0;
const publications = new Map();
let publishHead;
const githubPublish = createGithubPublish({token:async()=> 'fixture-push-token',fetch:async(url,init)=>{
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-push-token');
  assert.equal(init.redirect,'error');
  if(String(url)==='https://api.github.com/user')return Response.json({login:'Fixture'});
  assert.equal(String(url),'https://api.github.com/user/repos');
  assert.equal(init.method,'POST');
  const input=JSON.parse(init.body);
  assert.equal(input.auto_init,false);
  assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved publishing a GitHub repository'));
  assert.equal(publications.has(input.name),false);
  publications.set(input.name,{private:input.private,head:null});
  return Response.json({full_name:'Fixture/'+input.name,private:input.private},{status:201});
}});
const pushPacket = value => (Buffer.byteLength(value)+4).toString(16).padStart(4,'0')+value;
const githubPush = createGithubPush({token:async()=> 'fixture-push-token',fetch:async (url,init)=>{
  assert.equal(init.redirect,'error');
  assert.equal(new Headers(init.headers).get('authorization'),'Basic '+Buffer.from('x-access-token:fixture-push-token').toString('base64'));
  const published=/^https:\/\/github\.com\/fixture\/(publish-[\w-]+)\.git\/(.*)$/.exec(String(url));
  if(published) {
    const [,name,path]=published, row=publications.get(name);
    assert.ok(row);
    if(path==='info/refs?service=git-receive-pack') {
      const ref=row.head ? row.head+' refs/heads/main' : '0'.repeat(40)+' capabilities^{}';
      return new Response(pushPacket('# service=git-receive-pack\n')+'0000'+pushPacket(ref+'\0report-status\n')+'0000',
        {headers:{'content-type':'application/x-git-receive-pack-advertisement'}});
    }
    assert.equal(path,'git-receive-pack');
    const bytes=Buffer.from(await init.body.arrayBuffer());
    const command=pushPacket('0'.repeat(40)+' '+publishHead+' refs/heads/main\0report-status\n')+'0000';
    assert.equal(bytes.subarray(0,command.length+4).toString(),command+'PACK');
    const rejected=name==='publish-rejected';
    if(!rejected)row.head=publishHead;
    return new Response(pushPacket('unpack ok\n')+pushPacket(rejected?'ng refs/heads/main fixture declined\n':'ok refs/heads/main\n')+'0000',
      {headers:{'content-type':'application/x-git-receive-pack-result'}});
  }
  const prefix='https://github.com/fork/publication.git';
  if(String(url)===prefix+'/info/refs?service=git-receive-pack'){
    const data=pushPacket('# service=git-receive-pack\n')+'0000'+pushPacket(pushedBranchTip
      ? pushedBranchTip+' refs/heads/topic/test\0report-status\n' : '0'.repeat(40)+' capabilities^{}\0report-status\n')+'0000';
    return new Response(data,{headers:{'content-type':'application/x-git-receive-pack-advertisement'}});
  }
  assert.equal(String(url),prefix+'/git-receive-pack');
  assert.equal(init.method,'POST');
  assert.ok((await log.all()).some(e=>e.type==='approval'&&e.title==='Approved GitHub branch push'));
  const bytes=Buffer.from(await init.body.arrayBuffer());
  const command=pushPacket((pushedBranchTip??'0'.repeat(40))+' '+expectedPushHead+' refs/heads/topic/test\0report-status\n')+'0000';
  assert.equal(bytes.subarray(0,command.length+4).toString(),command+'PACK');
  pushRequests++;
  pushedBranchTip=expectedPushHead;
  creationHead=pushedBranchTip;
  return new Response(pushPacket('unpack ok\n')+pushPacket('ok refs/heads/topic/test\n')+'0000',{
    headers:{'content-type':'application/x-git-receive-pack-result'}
  });
}});
let cloneDownloads=0, cloneGate=null;
const cloneSources=[];
const repositoryClone=async(repository,checkout,signal)=>{
  cloneSources.push(repository);
  cloneDownloads++;
  const aborted=()=>abortReject(signal.reason);
  let abortReject;
  const cancelled=new Promise((_,reject)=>{abortReject=reject;});
  signal?.addEventListener('abort',aborted,{once:true});
  try {await Promise.race([cloneGate?.p,cancelled]);}
  finally {signal?.removeEventListener('abort',aborted);}
  await mkdir(join(checkout,'.git'),{recursive:true});
  await writeFile(join(checkout,'README.md'),'Downloaded repository fixture\n');
};
let commitDraftInput, duringCommitDraft;
const gitlabLink='https://gitlab.com/fixture/group/sample/-/merge_requests/42';
const gitlabListQueries=[];
const hostedPosts=[];
const hostedReplies=[];
const hostedInlinePosts=[];
const hostedResolutionWrites=[];
let gitlabResolved=false, bitbucketResolved=false;
const gitlabThread='e'.repeat(40);
const gitlabReview=createGitlabReview({commentToken:async()=>'fixture-write',fetch:async(url,options)=>{
  const address=new URL(String(url)), path=address.pathname;
  const endpoint='/api/v4/projects/fixture%2Fgroup%2Fsample/merge_requests/42';
  if(path===endpoint.slice(0,-3)){
    gitlabListQueries.push(address.searchParams);
    return Response.json([{iid:42,web_url:gitlabLink,title:'GitLab fixture',state:'opened'}]);
  }
  if(path===endpoint)return Response.json({iid:42,web_url:gitlabLink,title:'GitLab fixture',description:'Project review',
    diff_refs:{base_sha:'1'.repeat(40),start_sha:'2'.repeat(40),head_sha:'3'.repeat(40)}});
  if(path===endpoint+'/commits')return Response.json([{id:'3'.repeat(40),title:'GitLab fixture commit',author_name:'GitLab author'}]);
  if(path===endpoint+'/pipelines')return Response.json([{id:27,status:'success',sha:'3'.repeat(40)}]);
  if(path===endpoint+'/notes'){
    assert.equal(options?.method,'POST');
    assert.equal(new Headers(options.headers).get('private-token'),'fixture-write');
    hostedPosts.push(['gitlab',JSON.parse(String(options.body)).body]);
    return Response.json({id:90},{status:201});
  }
  if(path===endpoint+'/discussions/'+gitlabThread+'/notes'){
    assert.equal(options?.method,'POST');
    assert.equal(new Headers(options.headers).get('private-token'),'fixture-write');
    hostedReplies.push(['gitlab',gitlabThread,JSON.parse(String(options.body)).body]);
    return Response.json({id:93},{status:201});
  }
  if(path===endpoint+'/discussions'&&options?.method==='POST'){
    assert.equal(new Headers(options.headers).get('private-token'),'fixture-write');
    hostedInlinePosts.push(['gitlab',JSON.parse(String(options.body))]);
    return Response.json({id:'d'.repeat(40),notes:[{id:95}]},{status:201});
  }
  if(path===endpoint+'/discussions/'+gitlabThread){
    assert.equal(options?.method,'PUT');
    assert.equal(new Headers(options.headers).get('private-token'),'fixture-write');
    gitlabResolved=address.searchParams.get('resolved')==='true';
    hostedResolutionWrites.push(['gitlab',gitlabThread,gitlabResolved]);
    return Response.json({id:gitlabThread,notes:[{resolved:gitlabResolved}]});
  }
  if(path===endpoint+'/discussions')return Response.json([{id:gitlabThread,notes:[
    {body:'GitLab general comment',author:{username:'gitlab-author'},resolvable:true,resolved:gitlabResolved},
    {body:'GitLab reply',author:{username:'gitlab-reviewer'}},
  ]}]);
  assert.equal(path,endpoint+'/diffs');
  return Response.json([{old_path:'readme.txt',new_path:'readme.txt',diff:'@@ -1 +1 @@\n-previous\n+GitLab review change'}]);
}});
const bitbucketLink='https://bitbucket.org/fixture/sample/pull-requests/42';
const bitbucketListQueries=[];
const bitbucketReview=createBitbucketReview({commentToken:async()=>'fixture-write',fetch:async(url,options)=>{
  const address=new URL(String(url)), path=address.pathname, root='/2.0/repositories/fixture/sample';
  const head='a'.repeat(40), base='b'.repeat(40), spec='/'+head+'..'+base;
  if(path===root+'/pullrequests'){
    bitbucketListQueries.push(address.searchParams);
    const state=address.searchParams.get('state');
    return Response.json({values:[{id:42,links:{html:{href:bitbucketLink}},title:'Bitbucket fixture',state,
      destination:{repository:{full_name:'fixture/sample'}}}]});
  }
  if(path===root+'/pullrequests/42')return Response.json({id:42,links:{html:{href:bitbucketLink}},title:'Bitbucket fixture',
    source:{commit:{hash:head}},destination:{repository:{full_name:'fixture/sample'},commit:{hash:base}}});
  if(path===root+'/pullrequests/42/commits'){
    const second=address.searchParams.get('cursor')==='second';
    address.searchParams.set('cursor','second');
    return Response.json({values:[{hash:second?base:head,message:second?'Bitbucket second page':'Bitbucket fixture commit',
      author:{user:{display_name:'Bitbucket author'}}}],...(second?{}:{next:address.href})});
  }
  if(path===root+'/pullrequests/42/statuses')return Response.json({values:[
    {key:'tests',name:'Project tests',state:'SUCCESSFUL'},
    {key:'lint',name:'Lint',state:'INPROGRESS'},
  ]});
  if(path===root+'/pullrequests/42/comments'&&options?.method==='POST'){
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-write');
    const payload=JSON.parse(String(options.body));
    if(payload.inline){
      hostedInlinePosts.push(['bitbucket',payload]);
      return Response.json({id:96},{status:201});
    }
    if(payload.parent)hostedReplies.push(['bitbucket',payload.parent.id,payload.content.raw]);
    else hostedPosts.push(['bitbucket',payload.content.raw]);
    return Response.json({id:payload.parent?94:91},{status:201});
  }
  if(path===root+'/pullrequests/42/comments/11/resolve'){
    assert.ok(['POST','DELETE'].includes(options.method));
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer fixture-write');
    bitbucketResolved=options.method==='POST';
    hostedResolutionWrites.push(['bitbucket',11,bitbucketResolved]);
    return bitbucketResolved ? Response.json({type:'comment_resolution'}) : new Response(null,{status:204});
  }
  if(path===root+'/pullrequests/42/comments')return Response.json({values:[
    {id:11,content:{raw:'Read the <script>literal</script> inline'},user:{display_name:'Bitbucket Reviewer'},inline:{path:'readme.txt',to:1},
      ...(bitbucketResolved?{resolution:{type:'comment_resolution'}}:{})},
  ]});
  if(path===root+'/diffstat'+spec)return Response.json({values:[{old:{path:'readme.txt'},new:{path:'readme.txt'}}]});
  assert.equal(path,root+'/diff'+spec);
  return new Response('diff --git a/readme.txt b/readme.txt\n--- a/readme.txt\n+++ b/readme.txt\n@@ -1 +1 @@\n-before\n+Bitbucket review change');
}});
const start = () => createHarness({ vault, index, log, dataDir, homeDir: dir, backendFactory: backend, runTool, subs, grants, githubPull, githubPullPack, githubPush, githubPublish, repositoryClone, pullWatchIntervalMs:100,
  gitlabReview, bitbucketReview,
  writeGitDraft:async (kind,changes)=>{
    if(kind==='guide'){
      assert.match(changes,/fresh patch/);
      assert.match(changes,/next page patch/);
      assert.doesNotMatch(changes,/PROTECTED_SENTINEL/);
      await duringCommitDraft?.();
      return JSON.stringify([{file:2,focus:true,note:'Inspect the second page behavior.',side:'right',line:2},
        {file:1,focus:false,note:'Read the first change.',side:'left',line:900}]);
    }
    commitDraftInput=changes;
    await duringCommitDraft?.();
    return kind==='pull' ? 'Draft PR title\n\nDraft PR description' : 'Draft staged update';
  } });
let harness = await start();
const live = new Proxy({}, { get: (_, k) => harness[k] });
const restart = async () => {
  await harness.close();
  const fresh = createTaskTool({ backendFactory: () => backend, runTool: (n, i, c) => runTool(n, i, c), tools: () => tools });
  tools[tools.indexOf(task)] = fresh; task = fresh; harness = await start();
};
const city = createCity({ vault, log, agents: createAgents({ vault, log }), jobs: () => [], nextRun: () => null });
const server = await startServer({ config: { vault: dir, root: vault.root, port: 0, dataDir: dir, owner: '', hosts: [] }, vault, index, log, policy: createPolicy(log), appDir, chat, city, harness: live, probe: async () => true });
let browser;
try {
  browser = await launchChrome(chromium);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }), page = await context.newPage();
  page.setDefaultTimeout(10000); page.setDefaultNavigationTimeout(30000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const requests = []; page.on('request', r => { if (r.url().endsWith('/api/chat')) requests.push(r.postDataJSON()); });
  const lv = ['low', 'medium', 'high', 'xhigh', 'max'];   /* this test brain has no models service: what the models offer */
  await page.route('**/api/models/capabilities', r => r.fulfill({ json: { claude: { levels: lv, fast: null }, codex: { levels: lv, ultra: true, fast: '1.5x speed' }, free: { levels: lv.slice(0, 3) }, local: { levels: [], thinking: true } } }));
  await page.route(/\/api\/models\/capabilities\?provider=/, r => {
    const {searchParams} = new URL(r.request().url());
    const levels = searchParams.get('model')==='gpt-project' ? ['low','medium'] : ['low','high'];
    return r.fulfill({json:{levels,fast:null,ultra:false}});
  });
  await page.route('**/api/agent-models', r => r.fulfill({ json: { claude: { models: [{ id:'sonnet',label:'Sonnet' }] }, codex: { models: [{ id:'gpt-project',label:'gpt-project' }] } } }));
  const cdp = await context.newCDPSession(page); await addPasskey(cdp);
  await page.goto(server.url); await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' });
  await page.waitForFunction(() => Helios.data.list('chats').length === 8);
  const signedIn = async () => {
    await page.waitForFunction(() => document.querySelector('.signin-go, .ws-win'));
    if (await page.locator('.signin-go').count()) { await page.locator('.signin-go').click(); await page.locator('.signin').waitFor({ state: 'detached' }); }
  };
  const wins = () => page.locator('.ws-win');
  const win = id => page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: titles[id] }) });
  const row = id => page.locator(`#tree .t-row[data-page="${id}"]`);
  const box = async id => { const b = await win(id).boundingBox(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const page_ = () => page.evaluate(() => Helios.current.page);
  const shot = async name => { if (process.env.WORKSPACE_SCREENSHOT_DIR) { await mkdir(process.env.WORKSPACE_SCREENSHOT_DIR, { recursive: true }); await page.screenshot({ path: join(process.env.WORKSPACE_SCREENSHOT_DIR, name + '.png') }); } };
  const widthOf = async (id, want) => { let w; for (let i = 0; i < 40; i++) { w = (await box(id)).w; if (Math.abs(w - want) <= 4) break; await page.waitForTimeout(25); } return w; };

  // One window for the chat in the address.
  await page.evaluate(id => Helios.navigate('chats', id), A);
  await win(A).waitFor();
  assert.equal(await wins().count(), 1);
  assert.match(await win(A).locator('.ws-log').innerText(), /hello/);

  // A data refresh can land after opening a split (including Fork here) but before hashchange.
  const splitFocus = await page.evaluate(id => {
    Helios.workspace.open({ kind: 'chat', id }, 'right');
    Helios.rerender();
    return Helios.workspace.windows().find(w => w.focused).leaf.id;
  }, B);
  assert.equal(splitFocus, B, 'a refresh preserves the new split and its pending route');
  await page.waitForFunction(id => Helios.current.page === id, B);
  await win(B).locator('[data-ws="close"]').click();
  await page.waitForFunction(id => Helios.current.page === id, A);

  // A second switch before hashchange wins over the first.
  await page.evaluate(([a, b]) => { Helios.workspace.open({ kind: 'chat', id: b }, 'tab'); Helios.workspace.open({ kind: 'chat', id: a }, 'tab'); }, [A, B]);
  await page.waitForFunction(id => Helios.current.page === id && location.hash.split('?')[0] === '#/chats/' + encodeURIComponent(id), A);
  await win(A).waitFor();

  // Tabs keep a parked conversation and its draft, restore selection, and support keyboard navigation.
  await win(A).locator('textarea').fill('draft in Alpha');
  await win(A).locator('[data-cx="local"]').click();
  await row(B).click(); await win(B).waitFor();
  assert.equal(await wins().count(), 1);
  assert.equal(await page.locator('.ws-tab[role=tab]').count() >= 2, true);
  await page.locator('.ws-tab-item', { hasText: titles[A] }).locator('.ws-tab').click();
  assert.equal(await win(A).locator('textarea').inputValue(), 'draft in Alpha');
  await page.locator('.ws-tab-item', { hasText: titles[B] }).locator('.ws-tab').click();
  await page.waitForFunction(id => Helios.current.page === id, B);
  await page.reload(); await signedIn(); await win(B).waitFor();
  assert.equal(await page.locator('.ws-tab[aria-selected=true]').innerText(), titles[B]);
  await page.locator('.ws-tab-item', { hasText: titles[A] }).locator('.ws-tab').click();
  assert.equal(await win(A).locator('textarea').inputValue(), 'draft in Alpha', 'parked chat draft survives reload');
  assert.equal(await win(A).locator('[data-cx="local"]').getAttribute('aria-pressed'), 'true');
  await page.locator('.ws-tab[aria-selected=true]').press('ArrowRight');
  assert.equal(await page.locator('.ws-tab[aria-selected=true]').innerText(), titles[B]);
  await page.waitForFunction(() => document.activeElement?.matches('.ws-tab[aria-selected=true]'));
  {
    const tabRow=id=>page.locator('.ws-tab-item',{hasText:titles[id]});
    const order=()=>page.locator('.ws-tab-title').evaluateAll(tabs=>tabs.map(tab=>tab.textContent).filter(title=>['Alpha','Bravo'].includes(title)));
    await tabRow(B).waitFor();
    // Drop inside the right half, clear of the neighboring tab as the active tab resizes.
    // Found and measured in one step: a refresh in between would leave a detached tab, 0 wide.
    const targetPosition=await page.evaluate(title=>{
      const tab=[...document.querySelectorAll('.ws-tab-item')].find(item=>item.textContent.includes(title));
      return {x:tab.offsetWidth*0.7,y:tab.offsetHeight/2};
    },titles[B]);
    await tabRow(A).locator('.ws-tab').dragTo(tabRow(B),{targetPosition});
    assert.deepEqual(await order(),['Bravo','Alpha']);
    assert.equal(await page.locator('.ws-tab[aria-selected=true]').innerText(),titles[B]);
    await page.reload(); await signedIn(); await win(B).waitFor();
    assert.deepEqual(await order(),['Bravo','Alpha'],'drag order survives reload');
    await tabRow(B).locator('.ws-tab').press('Alt+Shift+ArrowRight');
    assert.deepEqual(await order(),['Alpha','Bravo']);
    assert.equal(await page.locator('.ws-tab:focus').innerText(),titles[B]);
    assert.equal(await page_(),B);
    await win(B).locator('textarea').fill('Draft survives closing the tab');
    await tabRow(B).locator('.ws-tab-close').click();
    await tabRow(B).waitFor({state:'detached'});
    await tabRow(A).locator('.ws-tab').click({button:'right'});
    await page.getByRole('menuitem',{name:'Reopen closed chat tab'}).click();
    assert.deepEqual(await order(),['Alpha','Bravo']);
    assert.equal(await win(B).locator('textarea').inputValue(),'Draft survives closing the tab');
    await win(B).locator('textarea').fill('');
    // Focus moved into the composer before the address catches up stays there: on the tab, Delete would close it.
    await tabRow(A).locator('.ws-tab').click();
    await page.waitForFunction(id=>Helios.current.page===id,A);
    await page.evaluate(title=>{
      [...document.querySelectorAll('.ws-tab-item')].find(item=>item.textContent.includes(title)).querySelector('.ws-tab').click();
      document.querySelector('.ws-win.focus textarea').focus();
    },titles[B]);
    await page.waitForFunction(id=>Helios.current.page===id,B);
    assert.equal(await page.evaluate(()=>!!document.activeElement.closest('.ws-win.focus')),true,'the composer keeps focus');
  }
  // Live data landing while the button is held down must not lose the click.
  {
    const count=await page.locator('.ws-tab-item').count();
    await page.locator('.ws-tab-new').hover();
    await page.mouse.down();
    await page.evaluate(()=>{
      window.refreshes=0; Helios.on('render',()=>{window.refreshes++;});
      Helios.data.replace('projects',[...Helios.data.list('projects')]);
    });
    assert.equal(await page.evaluate(()=>window.refreshes),0,'a refresh waits for the release');
    assert.equal(await page.evaluate(async()=>{
      for(const type of ['pointerup','pointerdown'])document.body.dispatchEvent(new PointerEvent(type,{bubbles:true}));
      await new Promise(done=>setTimeout(done,50));
      return window.refreshes;
    }),0,'a refresh waits for a second press that follows at once');
    await page.mouse.up();
    await page.waitForFunction(count=>document.querySelectorAll('.ws-tab-item').length===count+1,count);
    await page.waitForFunction(()=>window.refreshes>0);
    // The address follows the click and redraws the tabs once more: the next click waits for that.
    await page.waitForFunction(()=>Helios.current.page==='start');
  }
  assert.equal(await page.locator('.ws-tab[aria-selected=true]').innerText(), 'New chat');
  const tabCount=count=>page.waitForFunction(count=>document.querySelectorAll('.ws-tab-item').length===count,count);
  const tabsBefore=await page.locator('.ws-tab-item').count();
  for(const more of [1,2]){
    await page.locator('.ws-tab-new').click();
    await tabCount(tabsBefore+more);
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(() => {
    const list=document.querySelector('.ws-tablist');
    const tab=list.querySelector('.ws-tab-item.active').getBoundingClientRect();
    const bounds=list.getBoundingClientRect();
    return list.scrollWidth>list.clientWidth && tab.left>=bounds.left-1 && tab.right<=bounds.right+1;
  });
  await page.setViewportSize({width:1440,height:1000});
  for(const more of [1,0,-1]){
    await page.locator('.ws-tab-item.active .ws-tab-close').click();
    await tabCount(tabsBefore+more);
  }
  await page.locator('.ws-tab-item', { hasText: titles[B] }).locator('.ws-tab-close').click();
  await page.locator('.ws-tab-item', { hasText: titles[A] }).locator('.ws-tab').click();
  await win(A).locator('textarea').fill('');
  await win(A).locator('[data-cx="local"]').click();

  // The Markdown renderer on its own: what each piece of syntax becomes, and hostile text staying text.
  const A_ = ' target="_blank" rel="noopener noreferrer"';
  const cases = [
    ['**b** *i* _i2_ ~~s~~ `c`', '<p><strong>b</strong> <em>i</em> <em>i2</em> <s>s</s> <code>c</code></p>'],
    ['snake_case_name, 2 * 3 * 4 and __init__', '<p>snake_case_name, 2 * 3 * 4 and __init__</p>'],
    ['a\nb', '<p>a<br>b</p>'],
    ['# One\n## Two\n#### Four\n####### Seven', '<h3>One</h3><h4>Two</h4><h6>Four</h6><p>####### Seven</p>'],
    ['- a\n  - b\n- [ ] c\n\n3. x\n4. y', '<ul><li>a<ul><li>b</li></ul></li><li class="md-task"><input type="checkbox" disabled="">c</li></ul><ol start="3"><li>x</li><li>y</li></ol>'],
    ['| a | b |\n|---|--:|\n| 1 | 2 |', '<div class="md-table"><table class="table"><thead><tr><th>a</th><th class="r">b</th></tr></thead><tbody><tr><td>1</td><td class="r">2</td></tr></tbody></table></div>'],
    ['| a | b |\n|--', '<p>| a | b |<br>|--</p>'],
    ['```py\nx = 1\n', '<div class="md-code"><div class="md-lang">py</div><pre><code>x = 1\n</code></pre></div>'],
    ['> q\n> **b**', '<blockquote><p>q<br><strong>b</strong></p></blockquote>'],
    ['---\n***\n- - -', '<hr><hr><hr>'],
    ['see https://a.example/x_y. and <https://b.example> or [m](mailto:me@example.com)',
      `<p>see <a href="https://a.example/x_y"${A_}>https://a.example/x_y</a>. and <a href="https://b.example/"${A_}>https://b.example</a> or <a href="mailto:me@example.com"${A_}>m</a></p>`],
    ['[**bold** link](https://a.example)', `<p><a href="https://a.example/"${A_}><strong>bold</strong> link</a></p>`],
    ['[q](https://a.example/"x"onmouseover="y)', `<p><a href="https://a.example/%22x%22onmouseover=%22y"${A_}>q</a></p>`],
    ['[x](javascript:alert(1)) [d](data:text/html,hi) <img src=x onerror=alert(1)> ![p](https://a.example/p.png)',
      '<p>[x](javascript:alert(1)) [d](data:text/html,hi) &lt;img src=x onerror=alert(1)&gt; ![p](https://a.example/p.png)</p>'],
    ['<script>alert(1)</script><table><tr><td>t</td></tr></table>', '<p>&lt;script&gt;alert(1)&lt;/script&gt;&lt;table&gt;&lt;tr&gt;&lt;td&gt;t&lt;/td&gt;&lt;/tr&gt;&lt;/table&gt;</p>'],
    ['\\*not em\\* and a \\| pipe', '<p>*not em* and a | pipe</p>']
  ];
  const html = await page.evaluate(cs => cs.map(([src]) => { const d = document.createElement('div'); d.append(...Helios.markdown.render(src)); return d.innerHTML; }), cases);
  cases.forEach(([src, want], i) => assert.equal(html[i], want, src));
  // Every prefix of a long reply (each moment of a stream) parses without falling back, and makes only safe elements.
  const unsafe = await page.evaluate(doc => {
    const tags = new Set('a blockquote br code del div em h3 h4 h5 h6 hr input li ol p pre s strong table tbody td th thead tr ul'.split(' ')), attrs = new Set(['checked', 'class', 'disabled', 'href', 'rel', 'start', 'target', 'type']);
    const bad = [];
    for (let n = 0; n <= doc.length; n++) {
      const d = document.createElement('div'); d.append(...Helios.markdown.render(doc.slice(0, n)));
      if (d.querySelector('.md-plain')) bad.push(n + ': fell back');
      for (const e of d.querySelectorAll('*')) {
        if (!tags.has(e.localName)) bad.push(n + ': ' + e.localName);
        for (const a of e.attributes) if (!attrs.has(a.name) || (a.name === 'href' && !/^(https?|mailto):/.test(a.value))) bad.push(n + ': ' + a.name + '=' + a.value);
      }
    }
    const deep = Helios.markdown.render('>'.repeat(3000) + ' x');   /* too deep to parse: plain text, never an exception */
    if (!deep.map(n => n.textContent).join('').includes('x')) bad.push('deep');
    return bad.slice(0, 5);
  }, MD + '\n\n' + EVIL + '\n\n' + WIDE);
  assert.deepEqual(unsafe, []);

  // ⌘-click opens beside the focused window, in this page.
  await row(B).click({ modifiers: ['Meta'] });
  await win(B).waitFor();
  assert.equal(await wins().count(), 2);
  let a = await box(A), b = await box(B);
  assert.ok(b.x > a.x, 'B opens to the right'); assert.equal(a.y, b.y);
  await page.waitForFunction(id => Helios.current.page === id, B);
  assert.equal(context.pages().length, 1, 'no new browser page');

  // Right-click, Open below: splits the focused window (B).
  await row(C).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open below' }).click();
  await win(C).waitFor();
  assert.equal(await wins().count(), 3);
  b = await box(B); let c = await box(C);
  assert.ok(c.y > b.y, 'C opens below B'); assert.equal(c.x, b.x);

  // A plain click on an open chat focuses its window.
  await row(A).click();
  await page.waitForFunction(id => Helios.current.page === id, A);
  assert.equal(await wins().count(), 3);
  assert.equal(await win(A).evaluate(n => n.classList.contains('focus')), true);

  // Two windows stream at once; Enter while a reply runs keeps the draft and sends nothing.
  replyGate = gate();
  await win(A).locator('textarea').fill('First question'); await win(B).locator('textarea').fill('Second question');
  await win(A).locator('[data-cx="send"]').click(); await win(B).locator('[data-cx="send"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.ws-win[data-s="run"]').length === 2);
  const sentA = requests.filter(r => r.chatId === A).length;
  await win(A).locator('textarea').fill('Wait for it'); await win(A).locator('textarea').press('Enter');
  assert.equal(await win(A).locator('textarea').inputValue(), 'Wait for it');
  replyGate.open(); replyGate = null;
  for (const id of [A, B]) await win(id).locator('[data-ws-reply]', { hasText: 'complete' }).waitFor();
  assert.equal(requests.filter(r => r.chatId === A).length, sentA, 'no second request while A streams');
  assert.equal(await win(A).locator('textarea').inputValue(), 'Wait for it');
  assert.equal(await page.locator('.ws-win img').count(), 0, 'model text renders as text');
  await page.waitForFunction(() => !document.querySelector('.ws-win[data-s="run"]'));

  // Markdown replies render; Daniel's own words stay as typed. Streamed in pieces that split the table mid-row, it ends whole.
  const rendered = r => r.evaluate(n => {
    const md = n.querySelector(':scope > .md'), all = [...md.querySelectorAll('*')];
    return {
      tags: [...new Set(all.map(e => e.localName))].sort(),
      attrs: [...new Set(all.flatMap(e => [...e.attributes].map(a => a.name)))].sort(),
      links: [...md.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href'), a.target, a.rel]),
      table: [...md.querySelector('table').rows].map(r => [...r.cells].map(c => (c.className ? c.className + ':' : '') + c.textContent)),
      heading: md.querySelector('h5')?.textContent, strong: md.querySelector('p strong')?.textContent,
      nested: md.querySelector('ul > li > ul > li')?.textContent, task: md.querySelector('li.md-task input[checked][disabled]')?.parentNode.textContent,
      ordered: [...md.querySelectorAll('ol > li')].map(li => li.textContent),
      lang: md.querySelector('.md-code .md-lang')?.textContent, code: md.querySelector('.md-code pre > code')?.textContent,
      quote: md.querySelector('blockquote')?.textContent, rule: md.querySelectorAll('hr').length,
      text: md.innerText
    };
  });
  const expectMarkdown = got => {
    assert.deepEqual(got.tags, ['a', 'blockquote', 'code', 'div', 'h5', 'hr', 'input', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul']);
    assert.deepEqual(got.attrs, ['checked', 'class', 'disabled', 'href', 'rel', 'target', 'type'], 'no handler or other attribute comes from the text');
    const out = ['_blank', 'noopener noreferrer'];
    assert.deepEqual(got.links, [['docs link', 'https://example.com/docs', ...out], ['https://example.com/path', 'https://example.com/path', ...out], ['q', 'https://example.com/%22onmouseover=%22alert(3)', ...out]]);
    assert.deepEqual(got.table, [['Name', 'r:Qty', 'md-c:Note'], ['Apples', 'r:12', 'md-c:crisp'], ['Pears', 'r:3', 'md-c:soft']]);
    assert.deepEqual([got.heading, got.strong, got.nested, got.task, got.ordered, got.lang, got.code, got.quote, got.rule],
      ['Plan for the week', 'the short version', 'Nested item', 'Done task', ['One', 'Two'], 'js', 'const x = a < b && c > d;', 'Quoted line', 1]);
    for (const t of EVIL.split('\n\n').filter(t => !t.startsWith('[q]'))) assert.ok(got.text.includes(t), 'shows as text: ' + t);
  };
  chunks = pieces(MD + '\n\n' + EVIL + '\n\n' + WIDE, 37);
  await win(A).locator('textarea').fill('Format **this** <b>please</b>'); await win(A).locator('[data-cx="send"]').click();
  await page.waitForFunction(() => document.querySelector('.ws-win[data-s="run"]'));
  await page.waitForFunction(() => !document.querySelector('.ws-win[data-s="run"]'));
  chunks = null; await page.waitForTimeout(200);
  const mdA = win(A).locator('[data-ws-reply]', { has: page.locator('.md table') }).last();
  expectMarkdown(await rendered(mdA));
  assert.equal(await win(A).locator('.entry.me', { hasText: 'Format **this** <b>please</b>' }).count(), 1);
  assert.equal(await win(A).locator('.entry.me strong, .entry.me b').count(), 0, "Daniel's message stays as typed");
  assert.equal(await page.locator('.ws-win img, .ws-win script, .ws-win .md [onerror], .ws-win .md [onmouseover]').count(), 0);
  // A very long word and a wide table stay inside the window: the table scrolls sideways on its own.
  const fit = await win(A).evaluate(w => {
    const r = w.getBoundingClientRect(), wide = [...w.querySelectorAll('.md .md-table')].pop(), long = [...w.querySelectorAll('.md p')].find(p => p.textContent.startsWith('www'));
    return { win: w.scrollWidth <= w.clientWidth, root: document.querySelector('.ws-root').scrollWidth <= document.querySelector('.ws-root').clientWidth,
      scrolls: wide.scrollWidth > wide.clientWidth, inside: wide.getBoundingClientRect().right <= r.right && long.getBoundingClientRect().right <= r.right };
  });
  assert.deepEqual(fit, { win: true, root: true, scrolls: true, inside: true });
  await shot('chats-1440');
  // Send to… hands on the Markdown as written, not the rendered text.
  await mdA.hover(); await mdA.locator('.ws-send').click();
  await page.getByRole('menuitem', { name: 'Bravo', exact: true }).click();
  assert.equal(await win(B).locator('textarea').inputValue(), 'From Alpha:\n' + (MD + '\n\n' + EVIL + '\n\n' + WIDE).split('\n').map(l => '> ' + l).join('\n') + '\n\n');
  await win(B).locator('textarea').fill('');
  // Once saved, typed turns fold into the record: a reply to A from elsewhere (the panel, the phone) then shows here, once, in order.
  await page.evaluate(id => Helios.chat.request({ chatId: id, text: 'From the phone', choice: 'Auto', effort: 'Medium' }, () => {}), A);
  await win(A).locator('.entry.me', { hasText: 'From the phone' }).waitFor();
  assert.deepEqual(await win(A).locator('.entry.me').allInnerTexts(), ['hi', 'First question', 'Format **this** <b>please</b>', 'From the phone']);
  assert.equal(await win(A).locator('.cx-new > *').count(), 0, 'no turn left as live nodes');
  // Thinking: shown live above the reply, folded once it answers, and still there to open after the turn is saved.
  replyGate = gate();
  thinkNext = true; await win(A).locator('textarea').fill('Think first'); await win(A).locator('textarea').press('Enter');
  await page.waitForFunction(id => [...document.querySelectorAll('.ws-win')].some(w => w.querySelector('.chat-thought.live .ct-gist')?.textContent === 'Weighing the options'), A);
  // Scrolled up while it works: three dots say Helios is still on it, and jump back to the latest.
  const working = win(A).getByRole('button', { name: 'Helios is working, jump to latest' });
  assert.equal(await working.count(), 0, 'hidden (inert) at the bottom');
  await win(A).locator('.ws-log').evaluate(l => { l.scrollTop = 0; });
  await working.waitFor();
  const afterRerender = await win(A).locator('.ws-log').evaluate(l => {
    Helios.rerender();
    const button = l.closest('.ws-win').querySelector('.ws-thinking');
    return { scrollTop: l.scrollTop, shown: button.hasAttribute('data-show'), inert: button.inert };
  });
  assert.deepEqual(afterRerender, { scrollTop: 0, shown: true, inert: false }, 'the jump button stays available after a re-render');
  await shot('thinking-1440');
  await working.click();
  await page.waitForFunction(id => { const w = [...document.querySelectorAll('.ws-win')].find(n => n.querySelector('.ws-title')?.textContent === 'Alpha'), l = w.querySelector('.ws-log');
    return l.scrollHeight - l.scrollTop - l.clientHeight < 2 && !w.querySelector('.ws-thinking[data-show]'); });
  replyGate.open(); replyGate = null;
  await win(A).locator('.entry.me', { hasText: 'Think first' }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('.ws-win .ws-rec .chat-thought summary')].some(s => /^Thought for \d+s$/.test(s.textContent)));
  assert.equal(await win(A).locator('.cx-new > *').count(), 0, 'the thought moved onto the saved reply');
  await win(A).locator('.ws-title').click(); await page.waitForFunction(id => Helios.current.page === id, A);

  // The divider between A and the B/C column resizes, and stops at the minimum width.
  const div = page.locator('.ws-root > .ws-split > .ws-div'), d = await div.boundingBox(), before = (await box(A)).w;
  await page.mouse.move(d.x + 3, d.y + d.height / 2); await page.mouse.down(); await page.mouse.move(d.x + 123, d.y + d.height / 2, { steps: 4 }); await page.mouse.up();
  assert.ok(Math.abs(await widthOf(A, before + 120) - before - 120) <= 4, 'A grows by the drag');
  await page.mouse.move(d.x + 123, d.y + d.height / 2); await page.mouse.down(); await page.mouse.move(0, d.y + d.height / 2, { steps: 4 }); await page.mouse.up();
  assert.ok(Math.abs(await widthOf(A, 240) - 240) <= 2, 'A stops at 240px');
  const d2 = await div.boundingBox();
  await page.mouse.move(d2.x + 3, d2.y + d2.height / 2); await page.mouse.down(); await page.mouse.move(2000, d2.y + d2.height / 2, { steps: 4 }); await page.mouse.up();

  // Split right until four columns: each split adds an equal column; a fifth is refused with a toast, and the count stops growing.
  await row(A).click(); await page.waitForFunction(id => Helios.current.page === id, A);
  let last = await wins().count();
  for (let i = 0; i < 8 && !(await page.locator('.toast', { hasText: 'Four columns is the most that fit' }).count()); i++) {
    last = await wins().count();
    await page.locator('.ws-win.focus [data-ws="right"]').click();
  }
  await page.locator('.toast', { hasText: 'Four columns is the most that fit' }).waitFor();
  assert.equal(await wins().count(), last, 'the refused split adds nothing');
  assert.equal(last, 5, 'A, two new columns and the B/C column');
  const grid = () => wins().evaluateAll(ns => ns.map(n => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }));
  const cols = Object.values(Object.fromEntries((await grid()).map(b => [b.x, b.w])));
  assert.equal(cols.length, 4); assert.ok(Math.max(...cols) - Math.min(...cols) <= 2, 'four equal columns: ' + cols);
  assert.ok(Math.max(...cols) - Math.min(...cols) <= 2, 'four equal columns: ' + cols);
  while (await page.locator('.ws-win .ws-empty').count()) await page.locator('.ws-win:has(.ws-empty) [data-ws="close"]').first().click();
  assert.equal(await wins().count(), 3);

  // Reload: the same windows in the same places, the same focus.
  await row(B).click(); await page.waitForFunction(id => Helios.current.page === id, B);
  const layout = { A: await box(A), B: await box(B), C: await box(C) };
  await page.reload(); await signedIn();
  await win(C).waitFor();
  assert.equal(await wins().count(), 3);
  assert.deepEqual({ A: await box(A), B: await box(B), C: await box(C) }, layout);
  assert.equal(await win(B).evaluate(n => n.classList.contains('focus')), true);

  // Closing a window keeps the chat.
  await win(B).locator('[data-ws="close"]').click();
  assert.equal(await wins().count(), 2);
  assert.equal(await row(B).count(), 1, 'B stays in the list');

  // A chat moved to Trash while open: its window closes and focus moves to a neighbour.
  await win(C).locator('.ws-title').click(); await page.waitForFunction(id => Helios.current.page === id, C);
  await page.locator(`#tree [data-chat-trash="${C}"]`).click();
  await page.waitForFunction(() => document.querySelectorAll('.ws-win').length === 1);
  assert.equal(await win(A).evaluate(n => n.classList.contains('focus')), true);
  await page.waitForFunction(id => Helios.current.page === id, A);

  // A broken saved layout opens one empty New chat window.
  await page.addInitScript(() => { if (!sessionStorage.getItem('ws-bad')) { sessionStorage.setItem('ws-bad', '1'); localStorage.setItem('helios.workspace', '{bad'); } });
  await page.goto(server.url + '/#/chats/start'); await signedIn();
  await page.locator('.ws-win .ws-empty').waitFor();
  assert.equal(await wins().count(), 1);
  assert.equal(await page.locator('.ws-win .ws-title').innerText(), 'New chat');

  // Narrow canvas: only the focused window shows.
  await page.evaluate(id => Helios.workspace.open({ kind: 'chat', id }, 'right'), A);
  assert.equal(await wins().count(), 2);
  await page.setViewportSize({ width: 500, height: 900 });
  await page.waitForFunction(() => [...document.querySelectorAll('.ws-win')].filter(n => n.offsetParent).length === 1);
  assert.equal(await page.locator('.ws-win.focus').isVisible(), true);
  assert.equal(await page_(), A);
  await page.setViewportSize({ width: 390, height: 844 }); await shot('chats-390');

  // Project windows: the New project dialog in the list.
  await page.setViewportSize({ width: 1440, height: 1000 });
  while (await wins().count() > 1) await page.locator('.ws-win [data-ws="close"]').first().click();
  const sessions = () => page.evaluate(() => Helios.call('GET', '/api/harness/sessions'));
  await page.locator('#tree [data-add="ws-project"]').click();
  const dlg = page.locator('dialog.dlg');
  await dlg.locator('[name="cwd"]').fill('/no/such/folder/for/helios');
  await dlg.locator('button[type="submit"]').click();
  await dlg.locator('.dlg-error', { hasText: /no such file|Invalid/ }).waitFor();
  assert.deepEqual(await sessions(), [], 'a bad folder creates nothing');
  const folder = join(dir, 'proj-folder'); await mkdir(folder);
  await dlg.locator('[name="cwd"]').fill(folder);
  await dlg.locator('[name="backend"]').selectOption('Local general');
  await dlg.locator('[name="mode"]').selectOption('default');
  await dlg.locator('button[type="submit"]').click();
  await dlg.waitFor({ state: 'detached' });
  const P = (await sessions())[0].id, proj = page.locator('.ws-win', { has: page.locator('.ws-proj-log') });
  await proj.waitFor();
  assert.match(await proj.locator('.ws-head').innerText(), /proj-folder/);
  await page.waitForFunction(id => Helios.current.page === id, P);
  await page.evaluate(id => Helios.workspace.open({kind:'chat',id},'tab'), A);
  await page.waitForFunction(id => Helios.current.page === id, A);
  // A native window can take focus while a press is still down, so the page misses pointerup.
  await win(A).locator('textarea').dispatchEvent('pointerdown',{pointerId:1,button:0,buttons:1});
  await page.evaluate(id => {
    window.dispatchEvent(new Event('blur'));
    Helios.workspace.open({kind:'project',id},'tab');
  }, P);
  await page.waitForFunction(id => Helios.current.page === id && location.hash === '#/chats/'+id, P);
  await proj.waitFor();
  await proj.getByRole('textbox',{name:'Message',exact:true}).fill('Unsent project draft\nsecond line');
  await page.reload(); await signedIn(); await proj.waitFor();
  assert.equal(await proj.getByRole('textbox',{name:'Message',exact:true}).inputValue(), 'Unsent project draft\nsecond line', 'project draft survives reload');
  await proj.getByRole('textbox',{name:'Message',exact:true}).fill('');

  // It is listed under Projects, never under Recent.
  const group = label => page.locator('#tree .tree-group', { has: page.locator('.tree-ghead', { hasText: label }) });
  await group('Projects').locator(`.t-row[data-page="${P}"]`).waitFor();
  assert.equal(await group('Recent').locator(`.t-row[data-page="${P}"]`).count(), 0);

  // Projects group by folder, like Claude Code: one row per folder, its sessions inside, newest first.
  const real = await realpath(folder), fold = f => page.locator(`#tree .tree-ghead[data-tip="${f}"]`), under = f => fold(f).locator('xpath=..');
  const ids = f => under(f).locator('.t-row[data-page]').evaluateAll(rs => rs.map(r => r.dataset.page));
  assert.equal(await fold(real).innerText(), 'proj-folder');
  assert.deepEqual(await ids(real), [P]);
  // The folder row only folds: no window, no navigation.
  await fold(real).click();
  assert.equal(await fold(real).getAttribute('aria-expanded'), 'false');
  await row(P).waitFor({ state: 'hidden' });
  await fold(real).click(); await row(P).waitFor();
  assert.equal(await wins().count(), 1); assert.equal(await page_(), P);
  await page.locator('#tree [data-add="ws-organize-projects"]').click();
  const organize = page.getByRole('dialog', { name: 'Organize projects' });
  await organize.locator(`[data-project-folder="${real}"]`).getByRole('button', { name: 'Session defaults', exact: true }).click();
  const defaults = page.getByRole('dialog', { name: 'Session defaults' });
  await defaults.getByRole('combobox', { name: 'Model', exact: true }).selectOption('Claude');
  await defaults.locator('[name="model"]').fill('sonnet');
  await defaults.getByRole('combobox', { name: 'Reasoning effort', exact: true }).selectOption('high');
  await defaults.getByRole('textbox', {name:'Worktree branch prefix'}).fill('feature');
  await defaults.getByRole('button', { name: 'Save', exact: true }).click();
  await defaults.waitFor({ state: 'detached' });
  assert.equal((await harness.projectOrganization()).find(entry=>entry.folder===real).defaults.branchPrefix,'feature/');
  await page.reload(); await signedIn(); await fold(real).waitFor();
  // Its New session row opens the dialog on that folder; the session lands in the same folder row.
  await under(real).getByRole('button', { name: 'New session' }).click();
  assert.equal(await dlg.locator('[name="cwd"]').inputValue(), real);
  assert.equal(await dlg.locator('[name="backend"]').inputValue(), 'Claude');
  assert.equal(await dlg.locator('[name="model"]').inputValue(), 'sonnet');
  assert.equal(await dlg.locator('[name="effort"]').inputValue(), 'high');
  assert.equal(await dlg.locator('[name="mode"]').inputValue(), 'default');
  await dlg.locator('button[type="submit"]').click(); await dlg.waitFor({ state: 'detached' });
  const P2 = (await sessions()).map(s => s.id).find(id => id !== P);
  assert.equal(harness.get(P2).backend, 'Claude');
  assert.equal(harness.get(P2).model, 'sonnet');
  assert.equal(harness.get(P2).effort, 'high');
  await page.waitForFunction(id => Helios.current.page === id, P2);
  await page.waitForFunction(([f, n]) => document.querySelectorAll(`#tree .tree-ghead[data-tip="${f}"] + .t-gbody .t-row[data-page]`).length === n, [real, 2]);
  assert.equal(await fold(real).count(), 1);
  assert.deepEqual(await ids(real), [P2, P]);
  // Another folder with the same name gets its own row, told apart by its parent; the newest folder comes first.
  const alt = join(dir, 'alt', 'proj-folder'); await mkdir(alt, { recursive: true });
  const Q = (await page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend: 'Local coder', mode: 'default' }), alt)).id, realAlt = await realpath(alt);
  await fold(realAlt).waitFor();
  assert.equal(await fold(realAlt).innerText(), 'alt/proj-folder');
  assert.equal(await fold(real).innerText(), real.split('/').slice(-2).join('/'));
  assert.deepEqual(await page.locator('#tree .tree-ghead[data-tip]').evaluateAll(hs => hs.map(h => h.dataset.tip)), [realAlt, real]);
  assert.deepEqual(await ids(realAlt), [Q]);
  // A nested session opens on click, and beside the focused window with ⌘-click.
  const open = id => page.evaluate(id => Helios.workspace.windows().some(w => w.leaf.id === id), id);
  await row(Q).click();
  await page.waitForFunction(id => Helios.current.page === id, Q);
  assert.equal(await open(Q), true); assert.equal(await wins().count(), 1);
  await row(P).click({ modifiers: ['Meta'] });
  await page.waitForFunction(id => Helios.current.page === id, P);
  assert.equal(await wins().count(), 2); assert.equal(await open(P), true);
  await page.evaluate(id => Helios.workspace.close('project:' + id), Q);
  assert.equal(await wins().count(), 1);

  const send = async text => { await proj.getByRole('textbox',{name:'Message',exact:true}).fill(text); await proj.getByRole('textbox',{name:'Message',exact:true}).press('Enter'); };
  const idle = () => page.waitForFunction(() => { const w = [...document.querySelectorAll('.ws-win')].find(n => n.querySelector('.ws-proj-log')); return w && !w.dataset.s; });

  // plain: Daniel's line and the reply; the dot runs, then clears.
  await send('plain');
  await page.waitForFunction(() => document.querySelector('.ws-win[data-s="run"] .ws-proj-log'));
  await proj.locator('[data-ws-reply]', { hasText: 'Plain' }).waitFor();
  await idle();
  assert.equal(await proj.locator('.entry.me', { hasText: 'plain' }).count(), 1);
  await page.reload(); await signedIn(); await proj.waitFor();
  assert.equal(await proj.getByRole('textbox',{name:'Message',exact:true}).inputValue(), '', 'sent project draft stays cleared after reload');

  // think: reasoning shows live above the reply, folds to "Thought for Ns", and is never replayed.
  await send('think');
  await page.waitForFunction(() => document.querySelector('.ws-proj-log .chat-thought.live .ct-gist')?.textContent === 'Checking the build step');
  await proj.locator('[data-ws-reply]', { hasText: 'Thought it through' }).waitFor(); await idle();
  assert.match(await proj.locator('.chat-thought summary').last().textContent(), /^Thought for \d+s$/);
  await page.reload(); await signedIn(); await proj.waitFor(); await proj.locator('[data-ws-reply]', { hasText: 'Thought it through' }).waitFor();
  assert.equal(await proj.locator('.chat-thought:not([hidden])').count(), 0, 'reasoning is live only');

  // markdown: a project window renders the same reply, streamed in small pieces.
  await send('markdown'); await idle();
  const mdP = proj.locator('[data-ws-reply]', { has: page.locator('.md table') });
  await mdP.locator('.md p', { hasText: '![pic](https://example.com/p.png)' }).waitFor();
  expectMarkdown(await rendered(mdP));
  await writeFile(join(folder,'source fixture.txt'),'First\nSecond\nThird\nFourth\n');
  await send('source-links'); await idle();
  await proj.getByRole('button',{name:'Read the fixture',exact:true}).press('Enter',{timeout:4000});
  const fileInspector=proj.getByRole('complementary',{name:'Workspace inspector',exact:true});
  const linkedFile=fileInspector.getByRole('region',{name:'Project files',exact:true});
  await linkedFile.locator('mark').waitFor({timeout:4000});
  assert.equal(await page.getByRole('dialog',{name:'Project files',exact:true}).count(),0);
  assert.equal(await linkedFile.locator('mark').textContent(),'Second\nThird');
  assert.equal(await linkedFile.getByRole('spinbutton',{name:'First line'}).inputValue(),'2');
  assert.equal(await linkedFile.getByRole('spinbutton',{name:'Last line'}).inputValue(),'3');
  assert.equal(await linkedFile.getByRole('heading',{name:'source fixture.txt',exact:true}).evaluate(heading=>heading===document.activeElement),true);
  await fileInspector.getByRole('button',{name:'Close side panel',exact:true}).click();
  await linkedFile.waitFor({state:'hidden'});
  assert.equal(await proj.getByRole('button',{name:'blocked',exact:true}).count(),0);

  // edit: a permission prompt makes the window need Daniel; Allow resolves it.
  await send('edit');
  await page.waitForFunction(() => document.querySelector('.ws-win[data-s="you"] .ws-ask'));
  await fold(real).locator('.t-count.need', { hasText: 'Needs you' }).waitFor({ state: 'attached' });   /* the folder rolls up its sessions */
  const ask = proj.locator('.ws-ask');
  assert.match(await ask.innerText(), /write_file/); assert.match(await ask.innerText(), /Writes a file in the project/); assert.match(await ask.innerText(), /onerror=alert\(2\)/);
  for (const name of ['Allow', 'Always allow', 'Deny']) assert.equal(await ask.getByRole('button', { name, exact: true }).count(), 1);
  await shot('permission-1440');
  await page.evaluate(() => Helios.navigate('command', 'inbox'));
  const projectAlert = page.locator('.nf-row').filter({ hasText: 'Project turn needs approval' });
  await projectAlert.waitFor();
  assert.doesNotMatch(await projectAlert.innerText(), /write_file|onerror|proj-folder/);
  assert.deepEqual(await page.evaluate(() => Helios.notify.list().find(n => n.title === 'Project turn needs approval').link), ['chats', P]);
  await projectAlert.press('Enter');
  await page.waitForFunction(id => Helios.current.section === 'chats' && Helios.current.page === id, P);
  assert.equal(new URL(page.url()).hash, '#/chats/' + P);
  await ask.getByRole('button', { name: 'Allow', exact: true }).waitFor();
  assert.equal(harness.get(P).state, 'waiting', 'opening an alert leaves the decision to the user');

  await page.evaluate(()=>Helios.prefs.set('sendShortcut','modifier'));
  const queuedComposer = proj.getByRole('textbox',{name:'Message'});
  await queuedComposer.fill('Cancel this follow-up');
  await queuedComposer.press('Enter');
  assert.equal(await queuedComposer.inputValue(),'Cancel this follow-up\n');
  assert.ok(!harness.events(P).some(event=>event.t==='user' && event.v==='Cancel this follow-up'));
  await queuedComposer.press(process.platform==='darwin'?'Meta+Enter':'Control+Enter');
  await page.evaluate(()=>Helios.prefs.set('sendShortcut','enter'));
  const cancelledTurn = proj.locator('.ws-turn', { hasText: 'Cancel this follow-up' });
  await send('Follow-up while editing');
  const editTurn = proj.locator('.ws-turn', { has: page.locator('.entry.me p', { hasText: /^edit$/ }) });
  const followTurn = proj.locator('.ws-turn', { hasText: 'Follow-up while editing' });
  await followTurn.getByRole('button', { name: 'Cancel queued message' }).waitFor();
  await cancelledTurn.getByRole('button', { name: 'Cancel queued message' }).click();
  await cancelledTurn.getByText('Cancelled before starting', { exact: true }).waitFor();
  await send('Draft follow-up');
  const draftTurn = proj.locator('.ws-turn', { hasText: 'Draft follow-up' });
  await draftTurn.getByRole('button', { name: 'Edit queued message' }).waitFor();
  await queuedComposer.fill('Keep this draft while editing');
  const editDialog = page.getByRole('dialog', { name: 'Edit queued message' });
  await queuedComposer.press('End');
  await queuedComposer.press('Alt+ArrowUp');
  assert.equal(await editDialog.count(),0,'the shortcut only opens from the start of the draft');
  await queuedComposer.press('Home');
  await queuedComposer.press('Alt+ArrowUp');
  const message = editDialog.getByRole('textbox', { name: 'Message' });
  await message.waitFor({timeout:3000});
  assert.equal(await message.inputValue(), 'Draft follow-up');
  await message.fill('Revised follow-up');
  await editDialog.getByRole('button', { name: 'Save', exact: true }).click();
  await editDialog.waitFor({ state: 'detached' });
  assert.equal(await queuedComposer.inputValue(),'Keep this draft while editing');
  const revisedTurn = proj.locator('.ws-turn', { hasText: 'Revised follow-up' });
  await revisedTurn.getByRole('button', { name: 'Move up', exact: true }).click();
  const queuedText = () => proj.locator('.ws-turn[data-queue-turn] .entry.me > p').allInnerTexts();
  await revisedTurn.locator('xpath=following-sibling::*[1]').getByText('Follow-up while editing', { exact: true }).waitFor();
  assert.deepEqual(await queuedText(), ['Revised follow-up', 'Follow-up while editing']);
  await queuedComposer.fill('');
  await queuedComposer.press('Alt+ArrowUp');
  await message.waitFor({timeout:3000});
  assert.equal(await message.inputValue(),'Revised follow-up','moves do not change which message was queued most recently');
  await message.press('Escape');
  await editDialog.waitFor({state:'detached'});
  console.log('workspace: queued message keyboard editing preserves the current draft');
  assert.equal(await editTurn.locator('.ws-ask').count(), 1);
  assert.equal(await proj.getAttribute('data-s'), 'you');
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewChanges','1'));
  await ask.getByRole('button', { name: 'Allow', exact: true }).click();
  await ask.waitFor({ state: 'detached' });
  await proj.locator('[data-ws-reply]', { hasText: 'Edited the file.' }).waitFor();
  await editTurn.locator('.ws-tool', { hasText: 'Wrote 2 lines' }).waitFor();
  const review = editTurn.locator('.ws-turn-review');
  await review.getByText('Review changes (6 files)', { exact: true }).click();
  const changed = review.locator('.ws-diff', { hasText: '<img src=x onerror=alert(2)>.txt' });
  await changed.locator('summary').click();
  await changed.locator('.ws-patch-add', { hasText: '+three' }).waitFor();
  assert.equal(await changed.locator('pre').count(), 2);
  assert.equal(await changed.locator('.ws-patch-add', { hasText: '<script>bad()</script>' }).count(), 1);
  assert.equal(await changed.locator('img, script').count(), 0);
  assert.equal(await changed.locator('.ws-patch-remove').count(), 2);
  await page.evaluate(() => { navigator.clipboard.writeText = text => { window.copiedPatch = text; return Promise.resolve(); }; });
  await changed.getByRole('button', { name:'Copy patch', exact:true }).first().click();
  assert.equal(await page.evaluate(() => window.copiedPatch), await changed.locator('pre').first().textContent());
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('Clipboard unavailable')); });
  await changed.getByRole('button', { name:'Copy patch', exact:true }).last().click();
  assert.equal(await page.evaluate(() => window.getSelection().toString()), await changed.locator('pre').last().textContent());
  await changed.getByRole('button', { name: 'Ask Helios about this change' }).first().click();
  const recordedDraft = proj.getByRole('textbox', { name: 'Message', exact: true });
  assert.match(await recordedDraft.inputValue(), /Recorded turn change/);
  assert.match(await recordedDraft.inputValue(), /<img src=x onerror=alert\(2\)>\.txt/);
  assert.match(await recordedDraft.inputValue(), /^> @@ /m);
  await recordedDraft.fill('');
  await review.getByText('notes/new.txt', { exact: true }).click();
  await review.getByText('No patch recorded', { exact: true }).waitFor();
  await review.locator('.ws-patch-add', {hasText:'+shell-change'}).waitFor();
  await review.getByText('Workspace change observed during shell command',{exact:true}).waitFor();
  await review.getByText('Workspace change observed during provider turn',{exact:true}).waitFor();
  await review.getByText('Uncommitted change observed during provider turn',{exact:true}).waitFor();
  const noNativePatch = review.locator('.ws-diff', {has:page.getByText('native.ts',{exact:true})});
  await noNativePatch.locator('summary').click();
  await noNativePatch.getByText('No patch recorded', {exact:true}).waitFor();
  assert.equal(await review.getByText('failed.txt', { exact: true }).count(), 0);
  const turnPanel = proj.locator('.ws-side-panel');
  await turnPanel.waitFor();
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewChanges',''));
  await turnPanel.getByRole('combobox',{name:'Review turn',exact:true}).waitFor();
  await turnPanel.getByRole('button',{name:'Find in diff',exact:true}).click();
  await turnPanel.getByRole('searchbox',{name:'Find in diff',exact:true}).fill('three');
  await turnPanel.getByText(/^1 of 1/).waitFor();
  await turnPanel.locator('.ws-patch-add').filter({hasText:'+three'}).waitFor();
  assert.equal(await turnPanel.locator('[data-turn-patch]').count(),7);
  const turnFile = name => turnPanel.locator('.ws-rv-card',{has:page.locator('.ws-rv-fname',{hasText:new RegExp('^'+name.replaceAll('.','\\.')+'$')})});
  await turnFile('new.txt').getByText('Added',{exact:true}).waitFor();
  await turnFile('native.ts').getByText('Deleted',{exact:true}).waitFor();
  assert.equal(await turnFile('native.ts').getByRole('button',{name:'Open working copy of native.ts',exact:true}).count(),0);
  await turnFile('old-deleted.md').getByText('Deleted',{exact:true}).waitFor();
  await turnFile('recreated.txt').getByText('Modified',{exact:true}).waitFor();
  await turnFile('recreated.txt').getByRole('button',{name:'Open working copy of recreated.txt',exact:true}).waitFor();
  await turnFile('temp.txt').getByText('Added then deleted',{exact:true}).waitFor();
  await turnPanel.getByText('Workspace change observed during shell command',{exact:true}).waitFor();
  await turnPanel.getByText('Workspace change observed during provider turn',{exact:true}).waitFor();
  await turnPanel.getByText('Uncommitted change observed during provider turn',{exact:true}).waitFor();
  const changedFilePath = join(folder,'notes','new.txt');
  await mkdir(join(folder,'notes'),{recursive:true});
  await writeFile(changedFilePath,'intro\nold\nuncommitted-change\n');
  await turnPanel.getByRole('button',{name:'Review actions',exact:true}).click();
  await page.getByText('Filter changed files',{exact:true}).click();
  await turnPanel.getByRole('searchbox',{name:'Filter changed files',exact:true}).fill('new.txt');
  const recordedFile = fileInspector.getByRole('region',{name:'Project files',exact:true});
  const openRecordedLine = turnFile('new.txt').getByRole('button',{name:'Open notes/new.txt at recorded line 2',exact:true}).last();
  await openRecordedLine.press('Enter',{timeout:4000});
  await recordedFile.getByText('Line 3',{exact:true}).waitFor();
  assert.equal(await recordedFile.locator('mark').textContent(),'uncommitted-change');
  await turnPanel.getByRole('button',{name:'Review',exact:true}).click();
  await turnPanel.getByRole('combobox',{name:'Review turn',exact:true}).waitFor();
  const rememberedFilter=turnPanel.getByRole('searchbox',{name:'Filter changed files',exact:true});
  assert.equal(await rememberedFilter.inputValue(),'new.txt');
  await turnFile('new.txt').getByText('Added',{exact:true}).waitFor();
  await rememberedFilter.press('Escape');
  await writeFile(changedFilePath,'uncommitted-change\nold\nuncommitted-change\n');
  const inlineRecordedLine = review.locator('.ws-diff',{hasText:'notes/new.txt'}).getByRole('button',{name:'Open notes/new.txt at recorded line 2',exact:true}).last();
  await inlineRecordedLine.click();
  await recordedFile.getByText('Recorded line could not be located in the working copy',{exact:true}).waitFor();
  assert.equal(await recordedFile.locator('mark').count(),0);
  await turnPanel.getByRole('button',{name:'Review',exact:true}).click();
  await turnPanel.getByRole('combobox',{name:'Review turn',exact:true}).waitFor();
  await rm(changedFilePath);
  const deletedRecordedFile = review.locator('.ws-diff',{hasText:'old-deleted.md'});
  await deletedRecordedFile.locator('summary').click();
  await deletedRecordedFile.getByRole('button',{name:'Copy patch',exact:true}).waitFor();
  assert.equal(await deletedRecordedFile.getByRole('button',{name:'Open working copy of old-deleted.md',exact:true}).count(),0);
  assert.equal(await turnPanel.locator('img, script').count(),0);
  assert.equal(await turnPanel.getByRole('button',{name:'Commit',exact:true}).count(),0);
  await turnPanel.getByRole('button',{name:'Close side panel',exact:true}).click();
  await followTurn.getByText('Follow-up answer', { exact: true }).waitFor();
  assert.equal(await editTurn.getByText('Edited the file.', { exact: true }).count(), 1);
  assert.equal(await followTurn.locator('.ws-diff, .ws-queued').count(), 0);
  const recall = proj.getByRole('textbox',{name:'Message',exact:true});
  await recall.press('ArrowUp');
  assert.equal(await recall.inputValue(), 'Follow-up while editing');
  await recall.press('ArrowUp');
  assert.equal(await recall.inputValue(), 'Revised follow-up');
  await recall.press('ArrowDown');
  assert.equal(await recall.inputValue(), 'Follow-up while editing');
  await recall.press('ArrowDown');
  assert.equal(await recall.inputValue(), '');
  await recall.fill('An unsent draft');
  await recall.press('ArrowUp');
  assert.equal(await recall.inputValue(), 'An unsent draft');
  await recall.fill('');
  const stashUrl = `${server.url}/api/harness/sessions/${P}/stashes`;
  assert.equal((await fetch(stashUrl)).status, 401);
  await recall.fill('  Save this <draft>\n');
  await recall.press('Control+s');
  await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea')?.value === '');
  const stashPath = new URL(stashUrl).pathname + '/';
  const removedAfterRestore = page.waitForResponse(r => new URL(r.url()).pathname.startsWith(stashPath) && r.request().method() === 'POST' && r.ok());
  await recall.press('Control+s');
  await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea')?.value === '  Save this <draft>\n');
  await removedAfterRestore;
  await recall.press('Control+s');
  await page.waitForFunction(() => document.querySelector('.ws-win.focus textarea')?.value === '');
  await recall.fill('Second saved draft');
  await proj.getByRole('button', { name: 'Saved prompts' }).click();
  const saved = page.getByRole('dialog', { name: 'Saved prompts' });
  await saved.getByRole('button', { name: 'Save current draft' }).click();
  await saved.waitFor({ state: 'detached' });
  await recall.press('Control+s');
  await saved.getByRole('button', { name: 'Remove Second saved draft' }).click();
  await saved.getByRole('button', { name: 'Confirm removal of Second saved draft' }).click();
  await saved.getByRole('button', { name: 'Confirm removal of Second saved draft' }).waitFor({ state: 'detached' });
  await saved.getByRole('button', { name: 'Restore Save this <draft>' }).click();
  await page.locator('dialog', { has: page.locator('h2', { hasText: /^Saved prompts$/ }) }).waitFor({ state: 'detached' });
  assert.equal(await recall.inputValue(), '  Save this <draft>\n');
  assert.equal(harness.events(P).some(e => e.t === 'user' && /Save this|Second saved/.test(e.v)), false);
  await recall.fill('');
  const navigator = proj.getByRole('combobox', { name: 'Jump to turn' });
  await navigator.focus();
  await navigator.selectOption({ label: 'edit' });
  assert.ok(await editTurn.locator('.entry.me').evaluate(e => document.activeElement === e));
  await idle();
  // With the Mac away a project message waits in its box, then goes out once.
  await page.evaluate(() => { const { conn } = Helios, set = conn.set; set('unreachable'); conn.set = () => {}; window.macBack = () => { conn.set = set; set('nominal'); }; });
  const heldSent = () => harness.events(P).filter(e => e.t === 'user' && e.v === 'held for the project').length;
  await recall.fill('held for the project'); await recall.press('Enter'); await proj.getByText('Sends when your Mac is back').waitFor();
  assert.equal(await recall.inputValue(), 'held for the project'); assert.equal(heldSent(), 0);
  await page.evaluate(() => window.macBack()); await proj.getByText('Sends when your Mac is back').waitFor({ state: 'detached' });
  for (let i = 0; i < 50 && !heldSent(); i++) await page.waitForTimeout(100);
  assert.equal(heldSent(), 1); assert.equal(await recall.inputValue(), ''); await idle();

  // Copy the turn's stable address and reopen it from the same project.
  await page.evaluate(() => { window.testTurnLink=''; navigator.clipboard.writeText = async text => { window.testTurnLink=text; }; });
  await editTurn.getByRole('button',{name:'Copy turn link'}).click();
  const turnLink=await page.evaluate(()=>window.testTurnLink);
  const turnId=harness.events(P).find(event=>event.t==='user' && event.v==='edit').turnId;
  const appOrigin=new URL(page.url()).origin;
  assert.equal(turnLink,appOrigin+'/#/chats/'+P+'?turn='+turnId);
  assert.equal(await page.evaluate(()=>Helios.commands.run('open-conversation-link')),true);
  const reference=page.getByRole('dialog',{name:'Open conversation link'});
  await reference.getByRole('textbox',{name:'Link'}).fill(turnLink+'&other=1');
  await reference.getByRole('button',{name:'Open',exact:true}).click();
  await reference.getByText('Paste a Helios conversation or turn link.',{exact:true}).waitFor();
  await reference.getByRole('textbox',{name:'Link'}).fill(turnLink.replace(appOrigin,'helios://app'));
  await reference.getByRole('button',{name:'Open',exact:true}).click();
  await page.waitForURL(turnLink);
  await editTurn.locator('.entry.me:focus').waitFor();
  await page.reload(); await signedIn();
  await editTurn.locator('.entry.me:focus').waitFor();
  await page.evaluate(id=>Helios.navigate('chats',id),P);
  await page.waitForURL(appOrigin+'/#/chats/'+P);

  {
    // A copied prompt link preserves the draft text and only adds it to another draft.
    const promptText='Review <staged> & keep spacing\n  before sending';
    await page.evaluate(() => { window.testPromptLink=''; navigator.clipboard.writeText = async text => { window.testPromptLink=text; }; });
    await recall.fill(promptText);
    assert.equal(await page.evaluate(()=>Helios.commands.run('copy-prompt-link')),true);
    await page.waitForFunction(()=>window.testPromptLink.includes('prompt='));
    const promptLink=await page.evaluate(()=>window.testPromptLink);
    const link=new URL(promptLink);
    assert.equal(link.search,'','prompts live in the URL fragment');
    assert.equal(new URLSearchParams(link.hash.split('?')[1]).get('prompt'),promptText);
    const originalTurns=harness.events(P).filter(e=>e.t==='user').length;
    await recall.fill('Existing draft');
    await page.evaluate(url=>{ location.hash=new URL(url).hash; },promptLink);
    const addPrompt=page.getByRole('dialog',{name:'Add linked prompt to draft?'});
    await addPrompt.waitFor();
    await page.waitForURL(appOrigin+'/#/chats/'+P);
    assert.equal(await addPrompt.getByRole('textbox',{name:'Linked prompt'}).inputValue(),promptText);
    await addPrompt.getByRole('button',{name:'Cancel'}).click();
    assert.equal(await recall.inputValue(),'Existing draft');
    await page.evaluate(url=>{ location.hash=new URL(url).hash; },promptLink);
    await addPrompt.getByRole('button',{name:'Add to draft'}).click();
    await addPrompt.waitFor({state:'detached'});
    await page.waitForFunction(text=>document.querySelector('.ws-win.focus .ws-dock textarea')?.value===text,
      'Existing draft\n\n'+promptText);
    assert.equal(harness.events(P).filter(e=>e.t==='user').length,originalTurns);
    await recall.fill('');

    // Pasting a new-chat prompt from a different device uses this Brain and strips invisible controls.
    const newPrompt='New draft'+String.fromCharCode(0x202e)+' for review';
    assert.equal(await page.evaluate(()=>Helios.commands.run('open-conversation-link')),true);
    await reference.getByRole('textbox',{name:'Link'}).fill('https://other-helios.example/#/chats/start?'+new URLSearchParams({prompt:newPrompt}));
    await reference.getByRole('button',{name:'Open',exact:true}).click();
    await page.waitForURL(appOrigin+'/#/chats/start');
    const imported=page.locator('.ws-win.focus .ws-dock textarea');
    await page.waitForFunction(()=>document.querySelector('.ws-win.focus .ws-dock textarea')?.value==='New draft for review');
    await page.evaluate(()=>Helios.workspace.windows().find(w=>w.focused).pane.forceLocal());
    assert.equal(await page.evaluate(()=>Helios.commands.run('copy-prompt-link')),true);
    await page.getByText('Local-only drafts stay in Helios',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.testPromptLink),promptLink);
    await imported.fill('');
    await page.evaluate(id=>{ Helios.workspace.closeActiveTab(); Helios.navigate('chats',id); },P);
    await page.waitForURL(appOrigin+'/#/chats/'+P);
  }

  // Find is scoped to conversation text, including phrases split across Markdown nodes.
  await recall.press('Control+f');
  const find = proj.getByRole('searchbox', { name:'Find in project chat' });
  const findStatus = proj.getByRole('search', { name:'Find in project chat' }).getByRole('status');
  await find.waitFor();
  await find.fill('HERE IS the short VERSION');
  await findStatus.getByText('1 of 1', {exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(() => Array.from(CSS.highlights.get('helios-thread-find'), range => range.toString())),
    ['Here is the short version']);
  await find.fill('Wrote 2 lines');
  await findStatus.getByText('No matches', {exact:true}).waitFor();
  await find.fill('follow-up');
  await findStatus.getByText('1 of 4', {exact:true}).waitFor();
  assert.match(await proj.locator('.ws-find-current').textContent(), /Cancel this follow-up/);
  await find.press('Shift+Enter');
  await findStatus.getByText('4 of 4', {exact:true}).waitFor();
  assert.match(await proj.locator('.ws-find-current').textContent(), /Follow-up answer/);
  await find.press('Enter');
  await findStatus.getByText('1 of 4', {exact:true}).waitFor();
  await find.press('Escape');
  await find.waitFor({ state:'hidden' });
  assert.equal(await proj.locator('.ws-find-current').count(),0);
  assert.equal(await recall.evaluate(el=>document.activeElement===el),true);

  const cite = proj.getByRole('button', {name:'Cite in composer', exact:true});
  const selectReply = () => followTurn.getByText('Follow-up answer', {exact:true}).evaluate(node => {
    const range = document.createRange(), selection = window.getSelection();
    range.setStart(node.firstChild,10);
    range.setEnd(node.firstChild,16);
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await recall.fill('BeforeAfter');
  await recall.evaluate(input=>{input.setSelectionRange(6,6);input.blur();});
  await selectReply();
  await cite.click();
  const quote = proj.getByRole('button', {name:/^Assistant quote · /});
  await quote.waitFor();
  assert.equal(await page.evaluate(() => Helios.workspace.windows().find(w=>w.focused).pane.appendDraft.stash().excerpts[0].at),6);
  await proj.getByRole('button', {name:'Add quote comment', exact:true}).click();
  await proj.getByRole('textbox', {name:'Quote comment', exact:true}).fill('Explain this wording');
  await recall.evaluate(input=>{input.focus();input.setSelectionRange(0,0);});
  await recall.press('Shift+B');
  await page.reload(); await signedIn();
  await followTurn.getByText('Follow-up answer', {exact:true}).waitFor();
  assert.equal(await proj.getByRole('textbox', {name:'Quote comment', exact:true}).inputValue(),'Explain this wording');
  await recall.press('Control+s');
  await quote.waitFor({state:'detached'});
  const quoteRestored = page.waitForResponse(r => new URL(r.url()).pathname.startsWith(stashPath) && r.request().method()==='POST' && r.ok());
  await recall.press('Control+s');
  await quote.waitFor();
  await quoteRestored;
  assert.equal(await proj.getByRole('textbox', {name:'Quote comment', exact:true}).inputValue(),'Explain this wording');
  await quote.click();
  assert.equal(await followTurn.locator('[data-ws-reply]').evaluate(node=>node===document.activeElement),true);
  assert.equal(await page.evaluate(() => Helios.workspace.windows().find(w=>w.focused).pane.appendDraft.text()),
    'BBefore\n\nAssistant quote\n> answer\n\nComment: Explain this wording\n\nAfter');
  await recall.evaluate(input=>{input.focus();input.setSelectionRange(0,0);});
  await proj.getByRole('button',{name:'Move assistant quote to cursor',exact:true}).click();
  assert.match(await page.evaluate(() => Helios.workspace.windows().find(w=>w.focused).pane.appendDraft.text()), /^Assistant quote\n/);
  await proj.getByRole('button', {name:'Remove assistant quote', exact:true}).click();
  await quote.waitFor({state:'detached'});
  assert.equal(await recall.inputValue(),'BBeforeAfter');
  await recall.fill('');
  console.log('workspace: reply quote, comment, draft recovery, stash and source navigation passed');

  // team: the Builder's steps fold into one row; Open shows them in its own window, where Daniel can talk to it.
  hold = gate();
  await recall.press('Meta+f');
  await find.fill('Team finished');
  await findStatus.getByText('No matches', {exact:true}).waitFor();
  await send('team');
  const sub = proj.locator('.ws-sub');
  await sub.getByRole('button', { name: /Open/ }).click();
  const watch = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: /^Builder$/ }) });
  await watch.locator('.ws-log', { hasText: 'Read plan.md' }).waitFor();
  await sub.locator('.ws-step', { hasText: 'Wiring the build step' }).waitFor();   // the row shows what the Builder is thinking
  const tell = watch.locator('textarea');
  await tell.waitFor();
  assert.equal(await tell.getAttribute('placeholder'), 'Tell Builder…');
  // While it works, a message is queued, then delivered after its current answer.
  await tell.fill('shorter please'); await tell.press('Enter');
  const queued = watch.locator('.entry.me', { hasText: 'shorter please' });
  await queued.locator('.ws-queued', { hasText: 'Queued, Builder will read this after its current step' }).waitFor();
  assert.equal(await queued.evaluate(n => getComputedStyle(n, '::before').content), '"You"');
  hold.open(); hold = null;
  await watch.locator('.chat-thought summary', { hasText: /^Thought for \d+s$/ }).waitFor();   // its window folds what it thought before answering
  await proj.locator('[data-ws-reply]', { hasText: 'The team finished.' }).waitFor();
  await findStatus.getByText('1 of 1', {exact:true}).waitFor();
  await find.fill('Read plan.md');
  await findStatus.getByText('No matches', {exact:true}).waitFor();
  await proj.getByRole('button',{name:'Close find',exact:true}).click();
  await watch.locator('[data-ws-reply]', { hasText: 'Heard: shorter please' }).waitFor();
  assert.equal(await watch.locator('.ws-queued').count(), 0, 'delivered');
  assert.equal(await queued.count(), 1, 'shown once');
  assert.deepEqual(await watch.locator('.ws-log > .entry').evaluateAll(es => es.map(e => [getComputedStyle(e, '::before').content, e.querySelector(':scope > p, :scope > .md p').textContent])),
    [['"Task"', 'Build the thing'], ['"Builder"', 'Built the thing'], ['"You"', 'shorter please'], ['"Builder"', 'Heard: shorter please']]);
  assert.equal(await sub.count(), 1);
  assert.match(await sub.innerText(), /Builder/); assert.match(await sub.innerText(), /Built the thing/);
  await idle();
  // Idle, a message is a follow-up; nothing it says lands in the project's own log. Text stays text.
  await tell.fill('<img src=x onerror=alert(3)> again'); await tell.press('Enter');
  await watch.locator('[data-ws-reply]', { hasText: 'Heard: <img src=x onerror=alert(3)> again' }).waitFor();
  assert.equal(await watch.locator('.entry.me', { hasText: '<img src=x onerror=alert(3)> again' }).count(), 1);
  await idle();
  assert.equal(await sub.count(), 1, 'the same row');
  assert.equal(await proj.locator('.entry', { hasText: /shorter please|Heard|again/ }).count(), 0, 'kept out of the project log');
  assert.equal(await page.locator('.ws-win img').count(), 0);
  // Send to… can target it; it takes local-only text only on a local model (this one runs on Local coder).
  const subPane = () => page.evaluate(() => { const p = Helios.workspace.windows().find(w => w.leaf.kind === 'sub').pane; return { draft: !!p.appendDraft, local: p.takesLocal() }; });
  assert.deepEqual(await subPane(), { draft: true, local: true });
  const done = proj.locator('[data-ws-reply]', { hasText: 'The team finished.' });
  await done.hover(); await done.locator('.ws-send').click();
  await page.getByRole('menuitem', { name: 'Builder', exact: true }).click();
  assert.equal(await tell.inputValue(), `From ${await proj.locator('.ws-title').innerText()}:\n> The team finished.\n\n`);
  await tell.fill('');
  // Stopped while a message waits: its line says it wasn't delivered, and its text comes back to the empty box.
  hold = gate();
  await send('team');
  await page.waitForFunction(() => [...document.querySelectorAll('.ws-win')].find(w => w.querySelector('.ws-title')?.textContent === 'Builder')?.querySelectorAll('.ws-tool').length >= 2);
  await tell.fill('wait for me <b>now</b>'); await tell.press('Enter');
  const waiting = watch.locator('.entry.me', { hasText: 'wait for me <b>now</b>' });
  await waiting.locator('.ws-queued').waitFor();
  await harness.interrupt(P); hold.open(); hold = null;
  await waiting.locator('.ws-undelivered', { hasText: 'Not delivered, Builder stopped' }).waitFor();
  assert.equal(await watch.locator('.ws-queued').count(), 0, 'no longer queued');
  assert.equal(await tell.inputValue(), 'wait for me <b>now</b>', 'the text is back in the box');
  await idle(); await tell.fill('');
  // After a brain restart the Builder's conversation comes back: its window keeps its composer, and a follow-up runs.
  await restart();
  await page.reload(); await signedIn();
  await watch.locator('.ws-undelivered', { hasText: 'Not delivered, Builder stopped' }).waitFor();
  await tell.waitFor();
  assert.equal(await tell.inputValue(), '', 'a replayed report fills nothing');
  await tell.fill('after the restart'); await tell.press('Enter');
  await watch.locator('[data-ws-reply]', { hasText: 'Heard: after the restart' }).waitFor();
  await idle();
  // Once the brain answers 404 (it no longer has that subagent), the window goes back to watch-only.
  lost.add(P);
  await tell.fill('still there?'); await tell.press('Enter');
  await page.locator('.toast', { hasText: "That subagent isn't running any more." }).waitFor();
  await watch.locator('.ws-watch', { hasText: 'Watching only.' }).waitFor();
  assert.equal(await tell.isVisible(), false);
  assert.deepEqual(await subPane(), { draft: false, local: true });

  // A dropped stream reconnects from the last event: nothing renders twice.
  await page.evaluate(() => Helios.workspace.windows().find(w => w.leaf.kind === 'project').pane.reconnect());
  await send('plain');
  await page.waitForFunction(() => document.querySelectorAll('.ws-proj-log [data-ws-reply]').length >= 4 && [...document.querySelectorAll('.ws-proj-log .entry.me')].filter(n => n.textContent.includes('plain')).length === 2);
  await idle(); await page.waitForTimeout(300);
  assert.equal(await proj.locator('.entry.me', { hasText: 'plain' }).count(), 2);
  assert.equal(await proj.locator('[data-ws-reply]', { hasText: 'Plain' }).count(), 2);
  assert.equal(await proj.locator('.ws-sub').count(), 2, 'one row per task');

  // wide: long tokens and wide diffs stay inside the window.
  await send('wide');
  await proj.locator('.ws-tool', { hasText: 'Edited wide.txt' }).waitFor(); await idle();
  const wideReview = proj.locator('.ws-turn-review', { has: page.getByText('wide.txt', { exact: true }) });
  await wideReview.locator(':scope > summary').click();
  await wideReview.getByText('wide.txt', { exact: true }).click();
  const widePatch = wideReview.locator('pre');
  await widePatch.waitFor();
  assert.ok(await widePatch.evaluate(n => n.scrollWidth > n.clientWidth), 'long patch lines scroll inside their file');
  assert.ok(await page.locator('#main-scroll .ws-root').evaluate(n => n.scrollWidth <= n.clientWidth), 'the layout never widens');

  // Reload: the project window comes back and replays its log.
  await page.reload(); await signedIn();
  await proj.locator('[data-ws-reply]', { hasText: 'The team finished.' }).waitFor();
  await mdP.locator('.md p', { hasText: '![pic](https://example.com/p.png)' }).waitFor();
  expectMarkdown(await rendered(mdP));   /* replayed history renders too */
  await proj.locator('[data-ws="menu"]').click();
  await page.getByRole('menuitem',{name:'Find in chat',exact:true}).click();
  await find.fill('Edited the file.');
  await findStatus.getByText('1 of 1', {exact:true}).waitFor();
  await proj.getByRole('button',{name:'Close find',exact:true}).click();
  await review.getByText('Review changes (6 files)', { exact: true }).waitFor();
  assert.equal(await review.locator('details.ws-diff').count(), 6);
  await review.locator(':scope > summary').click();
  await review.getByText('notes/new.txt', {exact:true}).click();
  await review.locator('.ws-patch-add', {hasText:'+shell-change'}).waitFor();
  await review.getByText('Workspace change observed during shell command',{exact:true}).waitFor();
  await review.getByText('Workspace change observed during provider turn',{exact:true}).waitFor();
  await review.getByText('Uncommitted change observed during provider turn',{exact:true}).waitFor();
  await noNativePatch.locator('summary').click();
  await noNativePatch.getByText('No patch recorded', {exact:true}).waitFor();
  await noNativePatch.getByText('Deleted',{exact:true}).waitFor();
  assert.equal(await followTurn.getByText('Follow-up answer', { exact: true }).count(), 1);
  assert.equal(await cancelledTurn.getByText('Cancelled before starting', { exact: true }).count(), 1);
  assert.equal(await cancelledTurn.locator('[data-ws-reply]').count(), 0);
  assert.equal(await draftTurn.count(), 0);
  assert.equal(await revisedTurn.locator('xpath=following-sibling::*[1]').getByText('Follow-up while editing', { exact: true }).count(), 1);
  assert.equal(await proj.locator('.entry.me', { hasText: 'plain' }).count(), 2);
  assert.equal(await page.locator('.ws-win img').count(), 0, 'model and tool text render as text');

  // Send to…: a reply lands quoted in another window's draft, focused, and nothing is sent.
  await page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: /^Builder$/ }) }).locator('[data-ws="close"]').click();
  await page.evaluate(([a, b, l]) => { const W = Helios.workspace; W.open({ kind: 'chat', id: a }, 'right'); W.open({ kind: 'chat', id: b }, 'down'); W.open({ kind: 'chat', id: l }, 'down'); }, [A, B, L]);
  await win(L).waitFor();
  const sendTo = async (id, text, target) => {
    const r = win(id).locator('[data-ws-reply]', { hasText: text }).last();
    await r.hover(); await r.locator('.ws-send').click();
    await page.getByRole('menuitem', { name: target, exact: true }).click();
  };
  const sentBefore = requests.length, projTitle = await proj.locator('.ws-title').innerText();
  const hello = win(A).locator('[data-ws-reply]', { hasText: 'hello' }).first();
  await hello.hover(); await hello.locator('.ws-send').click();
  const items = await page.getByRole('menuitem').allInnerTexts();
  assert.deepEqual(items.sort(), ['Bravo', 'Lima', projTitle].sort(), 'every other window, not the source');
  await page.getByRole('menuitem', { name: 'Bravo', exact: true }).click();
  assert.equal(await win(B).locator('textarea').inputValue(), 'From Alpha:\n> hello\n\n');
  await page.waitForFunction(() => document.querySelector('.ws-win.focus .ws-title')?.textContent === 'Bravo');
  assert.equal(await win(B).locator('[data-cx="local"]').getAttribute('aria-pressed'), 'false');
  // From a local-only chat: a chat target is forced local; a cloud project target refuses.
  await win(B).locator('textarea').fill('');
  await sendTo(L, 'local note', 'Bravo');
  assert.equal(await win(B).locator('textarea').inputValue(), 'From Lima:\n> local note\n> line two\n\n');
  assert.equal(await win(B).locator('[data-cx="local"]').getAttribute('aria-pressed'), 'true');
  await sendTo(L, 'local note', projTitle);
  await page.reload(); await signedIn(); await proj.waitFor();
  const projectDraft = proj.getByRole('textbox',{name:'Message',exact:true});
  assert.equal(await projectDraft.inputValue(), 'From Lima:\n> local note\n> line two\n\n');
  await proj.locator('[data-wp="model"]').click();
  await page.getByRole('group', {name:'Model and intelligence'}).getByRole('option', {name:/^Claude(,|$)/}).click();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => Helios.workspace.windows().find(w => w.leaf.kind === 'project').pane.takesLocal() === false);
  await projectDraft.press('Enter');
  await page.getByText('This draft contains local-only data. Choose a local model to send it.', {exact:true}).waitFor();
  assert.match(await projectDraft.inputValue(), /local note/);
  await projectDraft.fill('');
  await sendTo(L, 'local note', projTitle);
  await page.locator('.toast', { hasText: 'This came from local-only data. Send it to a window on a local model.' }).waitFor();
  assert.equal(await proj.getByRole('textbox',{name:'Message',exact:true}).inputValue(), '');
  assert.equal(requests.length, sentBefore, 'Send to sends nothing');
  // Alone: the menu says so.
  while (await wins().count() > 1) await page.locator('.ws-win:not(:has(.ws-proj-log)) [data-ws="close"]').first().click();
  await proj.locator('[data-ws-reply]').first().hover(); await proj.locator('[data-ws-reply] .ws-send').first().click();
  assert.equal(await page.getByRole('menuitem', { name: 'No other windows open' }).isDisabled(), true);
  await proj.locator('.ws-title').click();

  // Project-only tools have their own group. Antigravity is shared with chat and still uses the project grant rules.
  await page.locator('#tree [data-add="ws-project"]').click();
  assert.deepEqual(await dlg.locator('optgroup[label="Works on its own"] option').allInnerTexts(), ['Cursor', 'OpenCode', 'Hermes']);
  const ownLine = dlg.getByText('Edits and commands in this folder run without asking.');
  assert.equal(await ownLine.isVisible(), false);
  await dlg.locator('[name="backend"]').selectOption('Antigravity');
  await ownLine.waitFor(); assert.equal(await dlg.locator('[name="mode"]').isVisible(), false);
  await dlg.locator('[name="backend"]').selectOption('Cursor');
  await ownLine.waitFor(); assert.equal(await dlg.locator('[name="mode"]').isVisible(), false);
  await dlg.locator('[name="backend"]').selectOption('Claude');
  await ownLine.waitFor({ state: 'hidden' }); assert.equal(await dlg.locator('[name="mode"]').isVisible(), true);
  await dlg.locator('[name="backend"]').selectOption('Cursor');
  // An ungranted folder: the brain's text, as is.
  await dlg.locator('[name="cwd"]').fill(folder);
  // Entering a folder applies its saved model defaults.
  await dlg.locator('[name="backend"]').selectOption('Cursor');
  await dlg.locator('button[type="submit"]').click();
  await dlg.locator('.dlg-error', { hasText: 'Grant the folder first' }).waitFor();
  assert.equal(await dlg.locator('.dlg-error').innerText(), `Helios can't use Cursor here yet. Grant the folder first: sudo bash ops/grant-folder.sh grant ${await realpath(folder)}`);
  const had = (await sessions()).length;
  await dlg.locator('[name="cwd"]').fill(granted);
  await dlg.locator('[name="backend"]').selectOption('Cursor');
  await dlg.locator('button[type="submit"]').click();
  await dlg.waitFor({ state: 'detached' });
  assert.equal((await sessions()).length, had + 1);
  const cur = page.locator('.ws-win', { has: page.locator('.ws-head', { hasText: 'On its own' }) });
  await cur.waitFor();
  const head = cur.locator('.ws-head');
  assert.match(await head.innerText(), /Cursor/);
  assert.equal(await head.locator('.cc-e').isVisible(), false, 'no effort');
  assert.equal(await head.locator('[data-wp="mode"]').count(), 0, 'no mode menu');
  await cur.locator('textarea').fill('go'); await cur.locator('textarea').press('Enter');
  await cur.locator('[data-ws-reply]', { hasText: 'Cursor finished.' }).waitFor();
  assert.match(await cur.locator('.ws-tool', { hasText: 'edit_file' }).innerText(), /Edited cursor\.txt/);
  assert.equal(await cur.locator('.ws-ask').count(), 0, 'no prompt');
  // Its picker includes the independent tools and does not offer intelligence for Cursor.
  await head.locator('[data-wp="model"]').click();
  let picker = page.getByRole('group', {name:'Model and intelligence'});
  const highlighted = () => picker.locator('[role=option][aria-selected=true]').getAttribute('aria-label');
  assert.match(await highlighted(), /^Cursor/);
  assert.equal(await picker.getByRole('slider',{name:'Intelligence'}).count(), 0);
  await page.keyboard.press('Escape');
  // A project model and its intelligence are saved together in one request.
  {
    const cfg = []; const spy = r => { if (/\/api\/harness\/sessions\/[^/]+\/config$/.test(r.url())) cfg.push(r.postDataJSON()); };
    page.on('request', spy);
    const { id: X } = await page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend: 'Codex', mode: 'default' }), folder);
    await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'right'), X);
    const xw = page.locator('.ws-win', { has: page.locator('.ws-head [data-wp="model"] .cc-m', { hasText: 'Codex' }) });
    await xw.waitFor();
    await xw.locator('[data-wp="model"]').click();
    await picker.getByRole('option', {name:/^Codex(,|$)/}).click();
    await picker.getByRole('option', {name:/^gpt-project(,|$)/}).click();
    await picker.getByRole('slider',{name:'Intelligence'}).first().waitFor();
    await picker.getByRole('slider',{name:'Intelligence'}).press('Home');
    await picker.getByRole('button',{name:'Use model'}).click();
    const modelChip = xw.getByRole('button',{name:'Model: Codex, gpt-project, intelligence: Low',exact:true});
    await modelChip.waitFor();
    assert.equal(await modelChip.locator('.cc-version').textContent(),'gpt-project');
    assert.equal(await modelChip.locator('.cc-e').textContent(),'Low');
    assert.equal(cfg.length, 1, 'one config request');
    assert.equal(cfg[0].backend, 'Codex');
    assert.equal(cfg[0].model, 'gpt-project');
    assert.equal(cfg[0].effort, 'low');
    await xw.locator('[data-wp="model"]').click();
    await picker.getByRole('option', {name:/^Codex(,|$)/}).click();
    await picker.getByRole('slider',{name:'Intelligence'}).first().waitFor();
    assert.match(await highlighted(), /^gpt-project/);
    assert.equal(await picker.getByLabel('Ultra').count(), 0, 'exact model capabilities suppress unsupported flags');
    assert.equal(await picker.getByLabel('Fast').count(), 0);
    await page.keyboard.press('Escape');
    page.off('request', spy);
    const composer = xw.locator('.ws-dock'), box = composer.getByRole('textbox');
    const clipboard = (text,inline=false) => box.evaluate((input,{text,inline}) => {
      if (inline) input.dispatchEvent(new KeyboardEvent('keydown',{key:'V',metaKey:true,shiftKey:true,bubbles:true}));
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain',text);
      return input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },{text,inline});
    const pastedText = 'Pasted fixture\n'+'é'.repeat(16_384)+'\nEnd of pasted fixture';
    assert.equal(await clipboard('short clipboard text'),true);
    assert.equal(await clipboard(pastedText,true),true);
    await box.fill('BeforeREPLACEAfter');
    await box.evaluate(input=>input.setSelectionRange(6,13));
    assert.equal(await clipboard(pastedText),false);
    const pasteChip = composer.getByRole('button',{name:'Pasted text',exact:true});
    await pasteChip.waitFor();
    assert.equal(await box.inputValue(),'BeforeAfter');
    await pasteChip.click();
    assert.equal(await composer.locator('.ws-excerpt-preview:visible').textContent(),pastedText);
    assert.equal(await clipboard('z'.repeat(200_001)),false);
    assert.equal(await box.inputValue(),'BeforeAfter','oversized paste does not replace the draft');
    await page.reload(); await signedIn(); await xw.waitFor();
    await pasteChip.waitFor();
    assert.equal(await box.inputValue(),'BeforeAfter');
    const stashPath = `/api/harness/sessions/${X}/stashes`;
    await box.press('Control+s');
    await pasteChip.waitFor({state:'detached'});
    const pastedDraft = (await page.evaluate(url=>Helios.call('GET',url),stashPath))[0];
    assert.deepEqual(pastedDraft.excerpts,[{kind:'paste',name:'Pasted text',text:pastedText,at:6}]);
    const restoredPaste = page.waitForResponse(r=>r.url().endsWith(stashPath+'/'+pastedDraft.id) && r.request().method()==='POST' && r.ok());
    await box.press('Control+s');
    await pasteChip.waitFor();
    await restoredPaste;
    const pastedMessagePath = url=>url.pathname.endsWith(`/sessions/${X}/messages`);
    const sentPaste = page.waitForRequest(r=>r.method()==='POST' && pastedMessagePath(new URL(r.url())));
    await page.route(pastedMessagePath,r=>r.fulfill({status:400,json:{error:'Fixture paste send rejected'}}),{times:1});
    await box.press('Enter');
    assert.equal((await sentPaste).postDataJSON().text,'Before\n\nPasted text\n'+pastedText.split('\n').map(line=>'> '+line).join('\n')+'\n\nAfter');
    await pasteChip.waitFor();
    await composer.getByRole('button',{name:'Remove pasted text',exact:true}).click();
    await box.fill('');
    const image = composer.getByRole('img',{name:'Attached image'});
    const file = await page.evaluateHandle(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 20; canvas.height = 10;
      const png = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
      const transfer = new DataTransfer();
      transfer.items.add(new File([png],'layout.png',{type:'image/png'}));
      return transfer;
    });
    assert.equal(await box.evaluate((node,clipboardData) => node.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true})),file),false);
    await image.waitFor({timeout:4000});
    assert.match(await image.getAttribute('src'),/^data:image\/jpeg;base64,\/9j\//);
    const original = await image.getAttribute('src');
    const imageStash = `/api/harness/sessions/${X}/stashes`;
    await box.press('Control+s');
    await image.waitFor({state:'detached'});
    const imageEntries = await page.evaluate(url=>Helios.call('GET',url),imageStash);
    assert.equal(imageEntries.length,1);
    assert.equal(imageEntries[0].text,'');
    assert.equal(imageEntries[0].imageKind,'attachment');
    assert.equal(imageEntries[0].image,undefined,'the stash list omits the image data');
    const consumed = page.waitForResponse(r=>r.url().endsWith(imageStash+'/'+imageEntries[0].id) && r.request().method()==='POST' && r.ok());
    await box.press('Control+s');
    await image.waitFor();
    await consumed;
    assert.equal(await image.getAttribute('src'),original);
    console.log('workspace: image-only stash, metadata and recovery passed');
    const drop = () => composer.evaluate((node,dataTransfer) => node.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true})),file);
    assert.equal(await drop(),false);
    await image.nth(1).waitFor();
    assert.equal(await image.first().getAttribute('src'),original);
    await composer.getByRole('button',{name:'Remove attached image 2',exact:true}).click();
    await composer.getByRole('button',{name:'Remove attached image'}).click();
    const chooser = page.waitForEvent('filechooser');
    await composer.getByRole('button',{name:'Attach image',exact:true}).click();
    const bytes = await file.evaluate(async data => Array.from(new Uint8Array(await data.files[0].arrayBuffer())));
    const otherBytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 10; canvas.height = 20;
      const brush = canvas.getContext('2d');
      brush.fillStyle = '#c60';
      brush.fillRect(0,0,10,20);
      const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    await (await chooser).setFiles([bytes,otherBytes].map((data,i)=>({name:`layout-${i+1}.png`,mimeType:'image/png',buffer:Buffer.from(data)})));
    await image.nth(1).waitFor({timeout:4000});
    const secondImage = await image.nth(1).getAttribute('src');
    assert.notEqual(original,secondImage);
    assert.equal(await drop(),false);
    await image.nth(2).waitFor();
    await composer.getByRole('button',{name:'Remove attached image 3',exact:true}).click();
    await box.press('Control+s');
    await image.first().waitFor({state:'detached'});
    const multi = (await page.evaluate(url=>Helios.call('GET',url),imageStash))[0];
    assert.deepEqual(multi.imageKinds,['attachment','attachment']);
    assert.equal(multi.images,undefined,'list responses contain no JPEG bytes');
    const restored = page.waitForResponse(r=>r.url().endsWith(imageStash+'/'+multi.id) && r.request().method()==='POST' && r.ok());
    await box.press('Control+s');
    await image.nth(1).waitFor();
    await restored;
    assert.equal(harness.events(X).filter(event=>event.t==='user').length,0);
    await box.fill('Check the attached layout');
    await file.dispose();
    await page.reload(); await signedIn(); await xw.waitFor();
    assert.equal(await box.inputValue(),'Check the attached layout');
    await image.nth(1).waitFor({timeout:4000});
    assert.equal(await image.first().getAttribute('src'),original);
    assert.equal(await image.nth(1).getAttribute('src'),secondImage);
    const messagePath = url=>url.pathname.endsWith(`/sessions/${X}/messages`);
    const rejected = page.waitForRequest(r=>r.method()==='POST'&&messagePath(new URL(r.url())));
    await page.route(messagePath,r=>r.fulfill({status:400,json:{error:'Fixture image send rejected'}}),{times:1});
    await box.fill('');
    await box.press('Enter');
    assert.equal((await rejected).postDataJSON().text,'Inspect the attached images.');
    await page.getByText('Fixture image send rejected',{exact:true}).waitFor();
    await image.nth(1).waitFor();
    assert.equal(await box.inputValue(),'');
    await box.fill('Check the attached layout');
    const posted = page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith(`/sessions/${X}/messages`));
    await box.press('Enter');
    const payload = (await posted).postDataJSON();
    assert.deepEqual(payload.images,[original.split(',')[1],secondImage.split(',')[1]]);
    await xw.getByText('2 images attached',{exact:true}).waitFor();
    await image.first().waitFor({state:'detached'});
    await page.reload(); await signedIn(); await xw.waitFor();
    assert.equal(await box.inputValue(),'');
    assert.equal(await image.count(),0);
    const sourceChat = await page.evaluate(async cwd=>{
      const {id}=await Helios.call('POST','/api/harness/sessions',{cwd,backend:'Codex',mode:'default'});
      await Helios.call('POST',`/api/harness/sessions/${id}/title`,{title:'Mentionable project fixture'});
      return id;
    },folder);
    await page.waitForFunction(id=>Helios.workspace.projects().some(s=>s.id===id),sourceChat);
    await box.fill('@Mentionable');
    await composer.getByRole('option',{name:'Chat Mentionable project fixture',exact:true}).click();
    const token = '@chat:'+sourceChat;
    assert.equal(await box.inputValue(),token+' ');
    const draftReference = composer.getByRole('button',{name:'Open Mentionable project fixture',exact:true});
    await draftReference.waitFor();
    await page.reload(); await signedIn(); await xw.waitFor();
    assert.equal(await box.inputValue(),token+' ');
    await draftReference.waitFor();
    await composer.getByRole('button',{name:'Remove reference to Mentionable project fixture',exact:true}).click();
    assert.equal((await box.inputValue()).trim(),'');
    await draftReference.waitFor({state:'detached'});
    const chatRow = page.locator(`#tree [data-project-chat-drag][data-page="${sourceChat}"]`);
    const transfer = await page.evaluateHandle(()=>new DataTransfer());
    await chatRow.dispatchEvent('dragstart',{dataTransfer:transfer});
    await composer.dispatchEvent('dragenter',{dataTransfer:transfer});
    await composer.dispatchEvent('drop',{dataTransfer:transfer});
    await chatRow.dispatchEvent('dragend',{dataTransfer:transfer});
    await transfer.dispose();
    assert.equal(await box.inputValue(),token+' ');
    await draftReference.waitFor();
    await box.fill('');
    assert.equal(await clipboard('https://example.com/#/chats/'+sourceChat),true);
    assert.equal(await clipboard((await page.evaluate(()=>location.href.split('#')[0]))+'#/chats/'+sourceChat),false);
    assert.equal(await box.inputValue(),token);
    const referenced = page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith(`/sessions/${X}/messages`));
    await box.press('Enter');
    assert.deepEqual((await referenced).postDataJSON(),{text:token,chatReferences:[sourceChat]});
    const quoted = page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith(`/sessions/${X}/messages`));
    await box.fill('> '+token);
    await box.press('Enter');
    assert.deepEqual((await quoted).postDataJSON(),{text:'> '+token});
    const sentReference = xw.locator('.ws-chat-references-sent').getByRole('button',{name:'Open Mentionable project fixture',exact:true});
    await sentReference.waitFor();
    assert.equal(await sentReference.count(),1);
    await page.reload(); await signedIn(); await xw.waitFor();
    await sentReference.click();
    await page.waitForFunction(id=>Helios.current.page===id,sourceChat);
    await page.locator('.ws-win.focus [data-ws="close"]').click();
    await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),X);
    await xw.locator('[data-ws="close"]').click();
  }
  // Send to… from the local-only chat: refused, as for any cloud window.
  while (await wins().count() > 1) await page.locator('.ws-win:not(:has-text("On its own")) [data-ws="close"]').first().click();
  await page.evaluate(l => Helios.workspace.open({ kind: 'chat', id: l }, 'right'), L);
  await win(L).waitFor();
  assert.equal(await page.evaluate(() => Helios.workspace.windows().find(w => w.leaf.kind === 'project').pane.takesLocal()), false);
  await sendTo(L, 'local note', await cur.locator('.ws-title').innerText());
  await page.locator('.toast', { hasText: 'This came from local-only data. Send it to a window on a local model.' }).last().waitFor();
  assert.equal(await cur.locator('textarea').inputValue(), '');
  await cur.locator('.ws-title').click();

  // /project in a chat box opens the same dialog.
  await page.evaluate(() => Helios.workspace.open({ kind: 'chat', id: '' }, 'down'));
  await page.waitForFunction(() => Helios.current.page === 'start');
  await page.locator('.ws-win.focus textarea').fill('/project');
  await page.locator('.menu-item', { hasText: '/project' }).click();
  await dlg.locator('[name="cwd"]').waitFor();
  await dlg.locator('[data-cancel]').click();

  // New chat in the list: the focused window becomes a new chat; ⌘-click opens one beside it instead.
  await page.locator('#tree .t-row', { hasText: titles[A] }).first().click();
  await page.waitForFunction(id => Helios.current.page === id, A);
  const openNow = await wins().count();
  await page.locator('#tree [data-add="ws-chat"]').click();
  await page.waitForFunction(() => Helios.current.page === 'start');
  assert.equal(await wins().count(), openNow, 'New chat reuses the focused window');
  assert.match(await page.locator('.ws-win.focus .ws-title').innerText(), /New chat/);

  // One window asks another: "Asked <title>" in the sender, a "From <title>" turn in the target; the row opens the target, then focuses it.
  const until = async (fn, what) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await wait(25); } throw Error('timeout: ' + what); };
  const quiet = id => until(() => harness.get(id).state === 'idle', id);
  const T = (await harness.create({ cwd: folder, backend: 'Local coder', mode: 'default' })).id, S = (await harness.create({ cwd: folder, backend: 'Local coder', mode: 'acceptEdits' })).id;
  await harness.send(T, '<i>Tango</i>'); await quiet(T);
  target = T;
  while (await wins().count() > 1) await page.locator('.ws-win [data-ws="close"]').first().click();
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), S);
  const sender = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: 'onerror=alert(4)' }) }), recipient = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: '<i>Tango</i>' }) });
  await harness.send(S, '<img src=x onerror=alert(4)> ask'); await quiet(S);
  await sender.locator('[data-ws-reply]', { hasText: 'Sender heard: Tango answer' }).waitFor();
  const asked = sender.locator('.ws-tool', { has: page.getByRole('button', { name: 'Asked <i>Tango</i>', exact: true }) });
  assert.match(await asked.innerText(), /Check <b>this<\/b>/); assert.match(await asked.innerText(), /Tango answer/);
  await asked.getByRole('button').click();
  const from = recipient.locator('.entry.me', { hasText: 'Check <b>this</b>' });
  await from.waitFor();
  assert.equal(await wins().count(), 2);
  let s_ = await sender.boundingBox(), r_ = await recipient.boundingBox();
  assert.ok(r_.x > s_.x, 'the target opens to the right');
  assert.equal(await from.evaluate(n => getComputedStyle(n, '::before').content), '"From <img src=x onerror=alert(4)> ask"');
  await recipient.locator('[data-ws-reply]', { hasText: 'Tango answer' }).waitFor();
  await sender.locator('.ws-title').click();
  await asked.getByRole('button').click();
  await page.waitForFunction(id => Helios.workspace.windows().find(w => w.focused)?.leaf.id === id, T);
  assert.equal(await wins().count(), 2, 'focused, not opened again');
  assert.equal(await page.locator('.ws-win img, .ws-win .ws-log i, .ws-win .ws-log b:not(.ws-tool-h b):not(.ws-sub b)').count(), 0, 'window titles and messages render as text');

  // A dispatcher opens a window and follows it: Opened, Waited for, Read and Stopped rows, each focusing that window or opening it to the right.
  const D = (await harness.create({ cwd: folder, backend: 'Local coder', mode: 'default' })).id;
  while (await wins().count() > 1) await page.locator('.ws-win [data-ws="close"]').first().click();
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), D);
  const desk = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: '<u>Desk</u> dispatch' }) });
  await harness.send(D, '<u>Desk</u> dispatch'); await quiet(D);
  await desk.locator('[data-ws-reply]', { hasText: 'Dispatched.' }).waitFor();
  const O = harness.list().find(s => s.openedBy === D).id, realGranted = await realpath(granted);
  await quiet(O);
  assert.equal(await wins().count(), 1, 'an opened window is not put into the layout');
  // The opened window is listed under its folder.
  await under(realGranted).locator(`.t-row[data-page="${O}"]`).waitFor();
  const kinds = () => desk.locator('.ws-tool .ws-asked').evaluateAll(bs => bs.map(b => [b.textContent, b.disabled]));
  assert.deepEqual(await kinds(), [['Opened Lost', true], ['Opened <b>Fix</b> it', false], ['Waited for <b>Fix</b> it', false], ['Read <b>Fix</b> it', false], ['Stopped <b>Fix</b> it', false]]);
  const tool = name => desk.locator('.ws-tool', { has: page.getByRole('button', { name, exact: true }) });
  // A refused open: its reason as the result, nothing to click.
  const lostRow = tool('Opened Lost');
  assert.equal(await lostRow.locator('.ws-arg').innerText(), 'Local coder · <img src=x onerror=alert(5)>');
  assert.match(await lostRow.locator('.ws-sum').innerText(), /^Helios hasn't worked in \/nowhere\/<img src=x onerror=alert\(5\)> before/);
  assert.equal(await lostRow.evaluate(n => n.classList.contains('fail')), true);
  assert.equal(await tool('Opened <b>Fix</b> it').locator('.ws-arg').innerText(), 'Local coder · granted');
  assert.equal(await tool('Waited for <b>Fix</b> it').locator('.ws-sum').innerText(), 'Fixed <i>it</i>');
  assert.equal(await tool('Read <b>Fix</b> it').locator('.ws-sum').innerText(), 'Idle: Fixed <i>it</i>', 'read_session reads as a line, not JSON');
  assert.equal(await tool('Stopped <b>Fix</b> it').locator('.ws-sum').innerText(), "<b>Fix</b> it isn't working.");
  // Opened opens it to the right, with its From turn; the others then focus it.
  await tool('Opened <b>Fix</b> it').getByRole('button').click();
  const opened = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: '<b>Fix</b> it' }) });
  const fromDesk = opened.locator('.entry.me', { hasText: '<b>Fix</b> it' });
  await fromDesk.waitFor();
  assert.equal(await wins().count(), 2);
  assert.ok((await opened.boundingBox()).x > (await desk.boundingBox()).x, 'the opened window opens to the right');
  assert.equal(await fromDesk.evaluate(n => getComputedStyle(n, '::before').content), '"From <u>Desk</u> dispatch"');
  await opened.locator('[data-ws-reply]', { hasText: 'Fixed <i>it</i>' }).waitFor();
  for (const name of ['Waited for <b>Fix</b> it', 'Read <b>Fix</b> it', 'Stopped <b>Fix</b> it']) {
    await desk.locator('.ws-title').click(); await page.waitForFunction(id => Helios.workspace.windows().find(w => w.focused)?.leaf.id === id, D);
    await tool(name).getByRole('button').click();
    await page.waitForFunction(id => Helios.workspace.windows().find(w => w.focused)?.leaf.id === id, O);
    assert.equal(await wins().count(), 2, name + ' focuses, not opens again');
  }
  assert.equal(await page.locator('.ws-win img, .ws-win .ws-log i, .ws-win .ws-log u, .ws-win .ws-log b:not(.ws-tool-h b):not(.ws-sub b)').count(), 0, 'titles, tasks and folder names render as text');

  // Turns that end badly still give way to the record, so later turns and replies from elsewhere show once, in order. Each case has its own chat.
  await page.evaluate(() => { const bind = Helios.voice.bind; Helios.voice.bind = (b, make) => { b._turn = make; bind(b, make); }; });   /* reach a window's voice turn */
  const only = async id => {
    await page.evaluate(id => { const W = Helios.workspace; W.open({ kind: 'chat', id }, 'right'); W.windows().filter(w => w.leaf.id !== id).forEach(w => W.close(w.leaf.kind + ':' + w.leaf.id + (w.leaf.role ? ':' + w.leaf.role : ''))); }, id);
    await win(id).waitFor(); return win(id);
  };
  const typed = async (w, text) => { await w.locator('textarea').fill(text); await w.locator('[data-cx="send"]').click(); };
  const savedTurn = (id, text) => page.waitForFunction(([id, t]) => { const m = Helios.data.list('chats').find(c => c.id === id).messages; return m.at(-2)?.text === t && m.at(-1)?.role === 'assistant'; }, [id, text]);
  const phone = (id, text, extra) => page.evaluate(([id, text, extra]) => Helios.chat.request({ chatId: id, text, choice: 'Auto', effort: 'Medium', ...extra }, () => {}), [id, text, extra]);
  const mirrors = async (id, what) => {   /* the window shows the record: each saved turn once, nothing left live */
    await page.waitForFunction(() => !document.querySelector('.ws-win[data-s="run"]')); await page.waitForTimeout(150);
    const got = await win(id).evaluate(w => ({ me: [...w.querySelectorAll('.entry.me')].map(e => e.textContent), ai: w.querySelectorAll('[data-ws-reply]').length, live: w.querySelectorAll('.cx-new > *').length }));
    const m = await page.evaluate(id => Helios.data.list('chats').find(c => c.id === id).messages, id);
    const want = { me: m.filter(x => x.role === 'user').map(x => x.text), ai: m.filter(x => x.role === 'assistant').length, live: 0 };
    assert.deepEqual(got, want, `${what}: shows ${JSON.stringify(got)}, the record has ${JSON.stringify(want)}`);
  };
  const problems = [], kase = async (what, run) => { try { await run(); } catch (e) { problems.push(what + ': ' + e.message.split('\n')[0]); } finally { gap = 180; fail = false; } };
  await kase('stopped', async () => {
    const w = await only(E);
    gap = 1500; await typed(w, 'Stop here');
    await w.locator('.cx-new [data-ws-reply]', { hasText: 'Stream' }).waitFor();
    await w.locator('[data-cx="send"]').click();   /* Stop reply */
    await page.waitForFunction(id => Helios.data.list('chats').find(c => c.id === id).messages.at(-1).text.endsWith('> Reply interrupted'), E);
    gap = 180; await typed(w, 'After the stop'); await savedTurn(E, 'After the stop');
    await phone(E, 'Phone after the stop'); await savedTurn(E, 'Phone after the stop');
    await mirrors(E, 'after a stopped turn');
    assert.equal(await w.locator('.ws-rec [data-ws-reply] blockquote', { hasText: 'Reply interrupted' }).count(), 1, 'the stopped turn shows as saved, marker and all');
  });
  await kase('spoken, no reply', async () => {
    const w = await only(F), mic = w.locator('[data-cx="mic"]');
    await mic.evaluate(b => { const t = b._turn(); t.receive('heard', { text: 'Helios, brief me' }); t.receive('done', {}); });   /* read aloud: nothing saved */
    await w.locator('.cx-new .entry.me', { hasText: 'Helios, brief me' }).waitFor();
    await mic.evaluate(b => { window.__t = b._turn(); window.__t.receive('heard', { text: 'Spoken but failed' }); });
    fail = true; await phone(F, 'Spoken but failed', { via: 'voice' });   /* what the voice route saves when the model fails before any text */
    await mic.evaluate(() => window.__t.receive('error', { message: 'Reply interrupted' }));
    await typed(w, 'After the voice'); await savedTurn(F, 'After the voice');
    await phone(F, 'Phone after the voice'); await savedTurn(F, 'Phone after the voice');
    await mirrors(F, 'after spoken turns with no reply');
  });
  await kase('errored, then abandoned', async () => {
    const w = await only(G), retry = w.locator('.cx-new button', { hasText: 'Retry locally' });
    fail = true; await typed(w, 'This one fails');
    await retry.waitFor(); await savedTurn(G, 'This one fails'); await page.waitForTimeout(150);
    assert.equal(await retry.count(), 1, 'the latest turn keeps its Retry');
    await typed(w, 'Not retrying'); await savedTurn(G, 'Not retrying');
    await phone(G, 'Phone after the error'); await savedTurn(G, 'Phone after the error');
    await mirrors(G, 'after an abandoned error');
  });
  await kase('reply ends after the record reloads', async () => {
    const w = await only(K);
    await page.route('**/api/chat', async route => {   /* hold the reply until the saved turn has reached the page */
      const response = await route.fetch();
      await savedTurn(K, 'Late reply'); await route.fulfill({ response });
    }, { times: 1 });
    await typed(w, 'Late reply');
    await mirrors(K, 'after a reply that ends after the reload');
  });
  assert.deepEqual(problems, []);

  // A 4x4 grid on Daniel's MacBook Pro (1512x982, the Chats list open), built from one window two ways:
  // always splitting the newest window, and splitting the same window again and again. A fifth column or row is refused.
  await page.setViewportSize({ width: 1512, height: 982 });
  const closeAll = () => page.evaluate(() => { const W = Helios.workspace; W.windows().forEach(w => W.close(w.key)); });
  const focusAt = async n => { await wins().nth(n).locator('.ws-head').click({ position: { x: 4, y: 4 } }); await page.waitForFunction(n => document.querySelectorAll('.ws-win')[n].classList.contains('focus'), n); };
  const splitFocused = async where => { const n = await wins().count(); await page.locator(`.ws-win.focus [data-ws="${where}"]`).click(); await page.waitForFunction(n => document.querySelectorAll('.ws-win').length === n + 1, n); };
  const toast = async text => { await page.locator('.toast', { hasText: text }).waitFor(); await page.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); };
  const columnTops = async () => { const g = await grid(); return [...new Set(g.map(b => b.x))].sort((a, b) => a - b).map(x => g.findIndex(b => b.x === x && b.y === Math.min(...g.filter(c => c.x === x).map(c => c.y)))); };
  const MIN = { w: 240, h: 180 };
  /* each window stays usable small: header controls, the composer and its chips inside the window, none overlapping, room for the log */
  const unusable = () => wins().evaluateAll(ns => ns.flatMap((n, i) => {
    const name = e => e.dataset.ws || e.dataset.cx || e.dataset.wp || e.className || e.localName;
    const r = n.getBoundingClientRect(), parts = [...n.querySelectorAll('.ws-head .btn-icon:not([hidden]), .ws-title, .ws-head [data-wp], .ws-head .comp-chip, textarea, [data-cx], .ws-dock .send')].filter(e => e.offsetParent).map(e => [e, e.getBoundingClientRect()]);
    const out = parts.filter(([, b]) => b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5 || !b.width || !b.height).map(([e]) => i + ': ' + name(e) + ' cut off');
    parts.forEach(([e, a], j) => parts.slice(j + 1).forEach(([f, b]) => { if (!e.contains(f) && !f.contains(e) && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push(i + ': ' + name(e) + ' overlaps ' + name(f)); }));
    if (n.querySelector('.ws-log').clientHeight < 40) out.push(i + ': no room for the log');
    const mid = e => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
    if (Math.abs(mid(n.querySelector('.ws-title')) - mid(n.querySelector('[data-ws="close"]'))) > 4) out.push(i + ': the title and the window buttons are not on one line');
    return out;
  }));
  const checkGrid = async how => {
    const g = await grid();
    assert.equal(g.length, 16, how);
    assert.equal(new Set(g.map(b => b.x)).size, 4, how + ': four columns'); assert.equal(new Set(g.map(b => b.y)).size, 4, how + ': four rows');
    for (const b of g) assert.ok(b.w >= MIN.w - 1 && b.h >= MIN.h - 1, `${how}: ${JSON.stringify(b)} is at least the minimum`);
    assert.ok(Math.max(...g.map(b => b.w)) - Math.min(...g.map(b => b.w)) <= 2 && Math.max(...g.map(b => b.h)) - Math.min(...g.map(b => b.h)) <= 2, how + ': equal windows ' + JSON.stringify(g));
    assert.ok(await page.evaluate(() => { const r = document.querySelector('.ws-root'); return r.scrollWidth <= r.clientWidth && r.scrollHeight <= r.clientHeight; }), how + ': nothing spills');
    assert.deepEqual(await unusable(), [], how);
    await page.locator('.ws-win.focus [data-ws="right"]').click(); await toast('Four columns is the most that fit');
    await page.locator('.ws-win.focus [data-ws="down"]').click(); await toast('Four rows is the most that fit');
    assert.equal(await wins().count(), 16, how + ': the refused splits add nothing');
  };
  await closeAll(); await page.waitForFunction(() => document.querySelectorAll('.ws-win').length === 1);
  for (let i = 0; i < 3; i++) await splitFocused('right');
  for (let c = 0; c < 4; c++) { await focusAt((await columnTops())[c]); for (let i = 0; i < 3; i++) await splitFocused('down'); }
  await checkGrid('newest window');
  /* at full size the composer stays one line, so each reply keeps room to read */
  assert.deepEqual(await wins().evaluateAll(ns => ns.map(n => n.querySelector('.ws-log').clientHeight).filter(h => h < 110)), [], 'every log has room at 4x4');
  await closeAll(); await page.waitForFunction(() => document.querySelectorAll('.ws-win').length === 1);
  for (let i = 0; i < 3; i++) { await focusAt(0); await splitFocused('right'); }
  for (let c = 0; c < 4; c++) for (let i = 0; i < 3; i++) { await focusAt((await columnTops())[c]); await splitFocused('down'); }
  await checkGrid('same window');
  assert.equal(await page.evaluate(() => { const r = document.querySelector('.ws-root').getBoundingClientRect(), p = r && document.querySelector('.sec-chats').getBoundingClientRect(), t = document.querySelector('.ws-tabs').getBoundingClientRect(); return r.left === p.left && r.right === p.right && r.top === t.bottom && r.bottom === p.bottom; }), true, 'the canvas fills the space below the tabs');
  // Shrunk until every window is at its minimum (240x180), it all still fits and every window stays usable.
  await page.setViewportSize({ width: 1242, height: 830 });   /* 8px more each way for the glass frame's inset pane */
  await page.waitForFunction(() => { const r = document.querySelector('.ws-win').getBoundingClientRect(); return Math.round(r.width) <= 243 && Math.round(r.height) <= 183; });
  await checkGrid('at the minimum');
  const cornerInput = page.locator('.ws-corner textarea');
  await cornerInput.focus();
  assert.deepEqual(await unusable(), [], 'the focused composer fits alongside the panel button');
  assert.ok((await cornerInput.boundingBox()).width >= 40, 'room to type in the smallest composer');
  await page.setViewportSize({ width: 1512, height: 982 });

  // Sixteen replies at once: every one is running in the brain before any finishes (no browser connection cap holds one back).
  together = 16; inflight = 0; barrier = gate(); gap = 400;
  for (let i = 0; i < 16; i++) { const w = wins().nth(i); await w.locator('textarea').fill('Grid question ' + (i + 1)); await w.locator('[data-cx="send"]').click(); }
  await page.waitForFunction(() => document.querySelectorAll('.ws-win .ws-log [data-ws-reply]').length >= 16 && [...document.querySelectorAll('.ws-win')].every(w => /complete/.test(w.querySelector('.ws-log').textContent)), null, { timeout: 30000 });
  assert.equal(inflight, 16); together = 0; gap = 180;
  await page.waitForFunction(() => !document.querySelector('.ws-win[data-s="run"]'));
  await page.waitForFunction(() => Helios.data.list('chats').filter(c => /^Grid question/.test(c.messages[0]?.text) && /complete/.test(c.messages.at(-1)?.text || '')).length === 16);

  // The saved 4x4 layout restores; a reply in flight across the reload finishes, is saved, and shows.
  const last16 = await grid(), reloadId = (await page.evaluate(() => Helios.workspace.windows()[5].leaf.id)), shut = (await page.evaluate(() => Helios.workspace.windows()[6].leaf.id));
  gap = 1500;
  await wins().nth(5).locator('textarea').fill('Across the reload'); await wins().nth(5).locator('[data-cx="send"]').click();
  await wins().nth(5).locator('.cx-new [data-ws-reply]', { hasText: 'Stream' }).waitFor();
  await page.reload(); await signedIn();
  await page.waitForFunction(() => document.querySelectorAll('.ws-win').length === 16);
  assert.deepEqual(await grid(), last16, 'the 4x4 layout comes back as it was');
  const lastReply = (id, text) => page.waitForFunction(([id, t]) => { const m = Helios.data.list('chats').find(c => c.id === id)?.messages || []; return m.at(-2)?.text === t && /Stream[\s\S]*complete$/.test(m.at(-1)?.text || '') && m.at(-1).role === 'assistant'; }, [id, text], { timeout: 10000 });
  await lastReply(reloadId, 'Across the reload');
  await page.locator('.ws-win').nth(5).locator('.ws-rec [data-ws-reply]', { hasText: 'complete' }).last().waitFor();
  assert.equal(await page.locator('.ws-win').nth(5).locator('.entry.me', { hasText: 'Across the reload' }).count(), 1);
  // Closing a window mid-reply doesn't stop it.
  const w6 = page.locator('.ws-win').nth(6);
  await w6.locator('textarea').fill('Closed mid-reply'); await w6.locator('[data-cx="send"]').click();
  await w6.locator('.cx-new [data-ws-reply]', { hasText: 'Stream' }).waitFor();
  await w6.locator('[data-ws="close"]').click();
  assert.equal(await wins().count(), 15);
  await lastReply(shut, 'Closed mid-reply');
  gap = 180;

  // Project windows share one event stream too: eight open, and the app still answers.
  await closeAll();
  for (let i = 0; i < 8; i++) {
    const f = join(dir, 'grid-' + i); await mkdir(f);
    const { id } = await page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend: 'Local coder', mode: 'default' }), f);
    if (i >= 4) await focusAt((i - 4) * 2);   /* four across, then one below each */
    assert.equal(await page.evaluate(([id, where]) => Helios.workspace.open({ kind: 'project', id }, where), [id, i === 0 ? 'focus' : i < 4 ? 'right' : 'down']), true);
  }
  await page.waitForFunction(() => document.querySelectorAll('.ws-win .ws-proj-log').length === 8);
  assert.deepEqual(await unusable(), [], 'project windows');
  await page.setViewportSize({ width: 1234, height: 822 });   /* 8px more each way for the glass frame's inset pane */
  await page.waitForFunction(() => Math.round(document.querySelector('.ws-win').getBoundingClientRect().width) <= 243);
  assert.deepEqual(await unusable(), [], 'project windows at the minimum width');
  const t0 = Date.now(); await page.evaluate(() => Helios.call('GET', '/api/health')); assert.ok(Date.now() - t0 < 3000, 'the app still answers');
  await page.evaluate(id => Helios.chat.request({ chatId: id, text: 'With projects open', choice: 'Auto', effort: 'Medium' }, () => {}), A);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Fork at an earlier completed turn. The copy replays the conversation through that turn only.
  await closeAll();
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), P);
  await editTurn.getByRole('button', { name: 'Fork here', exact: true }).click();
  const fork = page.locator('.ws-win', { has: page.locator('.ws-title', { hasText: /^Fork of / }) });
  await fork.getByText('Edited the file.', { exact: true }).waitFor();
  assert.equal(await wins().count(), 2);
  assert.equal(await fork.getByText('Follow-up answer', { exact: true }).count(), 0);
  assert.equal(await fork.locator('.ws-turn-review, .ws-ask, .ws-tool').count(), 0);
  assert.equal(await fork.locator('textarea').inputValue(), '');
  await page.waitForFunction(id => Helios.current.page !== id && Helios.workspace.windows().some(win => win.focused && win.leaf.id === Helios.current.page), P);
  const forkId = await page.evaluate(() => Helios.current.page);
  assert.equal(harness.get(forkId).forkedFrom.id, P);
  await fork.getByRole('button',{name:'Open source turn',exact:true}).click({timeout:3500});
  await page.waitForFunction(id => Helios.current.page===id,P);
  await editTurn.locator('.entry.me').first().waitFor();
  await page.waitForFunction(() => document.activeElement?.closest('.ws-turn')?.textContent.includes('Edited the file.'));
  await page.locator('.ws-win.focus').getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('menuitem',{name:'Related sessions',exact:true}).click();
  const related = page.getByRole('dialog',{name:'Related sessions',exact:true});
  await related.getByRole('heading',{name:'Continued from this session',exact:true}).waitFor();
  await related.getByRole('button',{name:/^Fork of /}).click();
  await related.waitFor({state:'detached'});
  await page.waitForFunction(id => Helios.current.page===id,forkId);
  await fork.getByRole('button', { name: 'Close window' }).click();
  await fork.waitFor({ state: 'detached' });
  await proj.getByRole('textbox',{name:'Message',exact:true}).fill('Keep this source draft');
  await followTurn.getByRole('button', { name: 'Edit in new session', exact: true }).click();
  await fork.getByText('Edited the file.', { exact: true }).waitFor();
  await until(async () => await fork.locator('textarea').inputValue() === 'Follow-up while editing', 'fork receives the edited prompt');
  assert.equal(await fork.getByText('Follow-up answer', { exact: true }).count(), 0);
  const original = page.locator('.ws-win', { has: page.getByText('Follow-up answer', { exact: true }) });
  assert.equal(await original.locator('textarea').inputValue(), 'Keep this source draft');
  await fork.getByRole('button', { name: 'Close window' }).click();
  await fork.waitFor({ state: 'detached' });
  await original.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Continue in new session' }).click();
  await fork.getByText('Follow-up answer', { exact: true }).waitFor();
  await page.waitForFunction(id => Helios.current.page !== id && Helios.workspace.windows().some(win => win.focused && win.leaf.id === Helios.current.page), P);
  const continued = await page.evaluate(() => Helios.current.page);
  assert.equal(harness.get(continued).forkedFrom.id, P);
  assert.equal(await fork.locator('textarea').inputValue(), '');

  // Git review reads the linked checkout and compares against the shared branch history.
  await closeAll();
  const repo = join(dir, 'git-review '), checkout = join(dir, 'git-review-linked');
  await mkdir(repo);
  const git = (cwd, ...args) => assert.equal(spawnSync('/usr/bin/git', ['-C', cwd, ...args], {
    env: { PATH: '/usr/bin:/bin', HOME: dir, GIT_CONFIG_NOSYSTEM: '1' }
  }).status, 0);
  git(repo, 'init', '-q', '-b', 'review-primary');
  git(repo, 'remote', 'add', 'origin', 'git@github.com:fixture/sample.git');
  const originalLines = Array.from({ length: 25 }, (_, i) => `old line ${i + 1}`);
  const history = await writeGitHistory(repo, 'workspace-review', { 'many-lines.txt': originalLines.join('\n') + '\n' });
  prHead = history.head;
  prBase = history.base;
  await writeGitWorktree(repo, checkout, 'workspace-review');
  await writeFile(join(checkout, 'readme.txt'), 'staged version\n');
  git(checkout, 'add', '--', 'readme.txt');
  await writeFile(join(checkout, 'readme.txt'), 'working version\n');
  await writeFile(join(checkout, '.env'), 'private value\n');
  await writeFile(join(checkout, 'many-lines.txt'), originalLines.join('\n') + '\n');
  git(checkout, 'add', '--', 'many-lines.txt');
  const editedLines = [...originalLines];
  editedLines[0] = 'first change';
  editedLines[24] = 'second change';
  await writeFile(join(checkout, 'many-lines.txt'), editedLines.join('\n') + '\n');
  const { id: gitId } = await page.evaluate(cwd => Helios.call('POST', '/api/harness/sessions', { cwd, backend: 'Local coder', mode: 'default' }), checkout);
  assert.equal((await fetch(`${server.url}/api/harness/sessions/${gitId}/git`)).status, 401);
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), gitId);
  const fileRoot = join(checkout,'preview-fixture');
  await mkdir(fileRoot);
  await writeFile(join(fileRoot,'hello & world.txt'),'<script>preview only</script>\n世界\n');
  await writeFile(join(fileRoot,'asset.bin'),Buffer.from([0,255,1]));
  const filesEndpoint = server.url+'/api/harness/sessions/'+gitId+'/files';
  assert.equal((await fetch(filesEndpoint+'?kind=directory')).status,401);
  const fileDraft = proj.getByRole('textbox',{name:'Message',exact:true});
  const suggestions = proj.getByRole('listbox',{name:'Project file and chat suggestions'});
  await page.waitForFunction(id=>Helios.current.page===id,gitId);
  await fileDraft.fill('Read @hello');
  const helloFile = suggestions.getByRole('option',{name:'preview-fixture/hello & world.txt',exact:true});
  await helloFile.waitFor();
  await fileDraft.blur();
  await suggestions.waitFor({state:'hidden'});
  await fileDraft.focus();
  await helloFile.waitFor();
  await fileDraft.press('Enter');
  assert.equal(await fileDraft.inputValue(),'Read `./preview-fixture/hello & world.txt` ');
  assert.equal(harness.events(gitId).length,0,'choosing a path leaves it in the draft');
  await fileDraft.fill('Check @.env');
  await proj.getByText('No matching project files',{exact:true}).waitFor();
  assert.equal(await suggestions.getByRole('option').count(),0);
  await fileDraft.press('Escape');
  await suggestions.waitFor({state:'hidden'});
  await fileDraft.fill('Use @note:Personal');
  assert.equal(await suggestions.count(),0);
  await fileDraft.fill('');
  await proj.locator('[data-ws="menu"]').click();
  await page.getByRole('menuitem',{name:'Project files',exact:true}).click();
  const browserFiles=page.getByRole('dialog',{name:'Project files',exact:true});
  await browserFiles.getByRole('button',{name:'Open folder preview-fixture',exact:true}).waitFor();
  assert.equal(await browserFiles.getByRole('button',{name:'.env',exact:true}).count(),0);
  assert.equal(await browserFiles.getByRole('button',{name:'.git',exact:true}).count(),0);
  await browserFiles.getByRole('button',{name:'Open folder preview-fixture',exact:true}).click();
  await browserFiles.getByRole('button',{name:'hello & world.txt',exact:true}).click();
  const filePreview=browserFiles.getByRole('region',{name:'File preview'});
  await filePreview.locator('pre').waitFor();
  assert.equal(await filePreview.locator('pre').textContent(),'<script>preview only</script>\n世界\n');
  assert.equal(await filePreview.locator('script').count(),0);
  await browserFiles.getByRole('button',{name:'asset.bin',exact:true}).click();
  await filePreview.getByText('Preview unavailable for binary files',{exact:true}).waitFor();
  await browserFiles.getByRole('navigation',{name:'Project folders'}).getByRole('button',{name:'Project',exact:true}).click();
  await browserFiles.getByRole('button',{name:'readme.txt',exact:true}).click();
  await filePreview.locator('pre').waitFor();
  assert.equal(await filePreview.locator('pre').textContent(),'working version\n');
  const projectSearch=browserFiles.getByRole('searchbox',{name:'Search project files'});
  await projectSearch.fill('hello & world');
  await browserFiles.getByRole('button',{name:'preview-fixture/hello & world.txt',exact:true}).click();
  await filePreview.locator('pre').waitFor();
  assert.equal(await filePreview.locator('pre').textContent(),'<script>preview only</script>\n世界\n');
  const contentShortcut=process.platform==='darwin'?'Meta+Shift+F':'Control+Shift+F';
  const fileSearchMode=browserFiles.getByRole('combobox',{name:'Search in'});
  await projectSearch.press(contentShortcut);
  assert.equal(await fileSearchMode.inputValue(),'content');
  assert.equal(await projectSearch.inputValue(),'hello & world','switching modes keeps the current search');
  assert.equal(await browserFiles.count(),1);
  const contentRequest=page.waitForRequest(req=>{
    const url=new URL(req.url());
    return url.pathname===new URL(filesEndpoint).pathname && !url.search && req.method()==='POST' && req.postDataJSON()?.q==='PREVIEW ONLY';
  });
  await projectSearch.fill('PREVIEW ONLY');
  await contentRequest;
  const lineResult=browserFiles.getByRole('button',{name:/preview-fixture\/hello & world\.txt:1/});
  await lineResult.click();
  assert.equal(await filePreview.locator('mark').textContent(),'<script>preview only</script>');
  assert.equal(await filePreview.locator('script').count(),0);
  const firstLine=filePreview.getByRole('spinbutton',{name:'First line'});
  const lastLine=filePreview.getByRole('spinbutton',{name:'Last line'});
  assert.equal(await firstLine.inputValue(),'1');
  await lastLine.fill('3');
  const lineComment=filePreview.getByRole('textbox',{name:'Line comment (optional)',exact:true});
  await lineComment.fill('Explain this markup.');
  await lineComment.press('End');
  await lineComment.press('Enter');
  await lineComment.pressSequentially('Check Unicode too.');
  const attachRange = filePreview.getByRole('button',{name:'Add lines to draft',exact:true});
  await attachRange.click({timeout:3500});
  await filePreview.getByText('Choose a line range within this preview.',{exact:true}).waitFor();
  assert.equal(await lineComment.inputValue(),'Explain this markup.\nCheck Unicode too.');
  await filePreview.locator('pre').evaluate(pre=>{
    const range=document.createRange();
    range.selectNodeContents(pre);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    pre.dispatchEvent(new PointerEvent('pointerup'));
  });
  assert.equal(await lastLine.inputValue(),'2');
  await attachRange.click({timeout:3500});
  await browserFiles.waitFor({state:'detached'});
  await fileDraft.and(page.locator(':focus')).waitFor();
  const fileExcerpt = proj.getByRole('button',{name:'File excerpt · ./preview-fixture/hello & world.txt:1–2',exact:true});
  await fileExcerpt.click();
  assert.equal(await proj.locator('.ws-excerpt-preview').textContent(),'<script>preview only</script>\n世界');
  assert.equal(harness.events(gitId).length,0,'attaching lines leaves them in the draft');
  await page.reload(); await signedIn(); await fileExcerpt.waitFor();
  const draftFileComment=proj.getByRole('textbox',{name:'Comment on ./preview-fixture/hello & world.txt:1–2',exact:true});
  assert.equal(await draftFileComment.inputValue(),'Explain this markup.\nCheck Unicode too.');
  await draftFileComment.fill('Explain the markup and Unicode.');
  await fileDraft.press('Control+s');
  await fileExcerpt.waitFor({state:'detached'});
  await fileDraft.press('Control+s');
  await fileExcerpt.waitFor();
  assert.equal(await draftFileComment.inputValue(),'Explain the markup and Unicode.');
  assert.equal(await page.evaluate(() => Helios.workspace.windows().find(w=>w.focused).pane.appendDraft.text()),
    'File excerpt from ./preview-fixture/hello & world.txt:1–2\n> <script>preview only</script>\n> 世界\n\nComment: Explain the markup and Unicode.');
  await proj.getByRole('button',{name:'Remove file excerpt from ./preview-fixture/hello & world.txt:1–2',exact:true}).click();
  await fileExcerpt.waitFor({state:'detached'});
  await fileDraft.press(contentShortcut);
  await projectSearch.and(page.locator(':focus')).waitFor();
  assert.equal(await fileSearchMode.inputValue(),'content');
  await projectSearch.press(contentShortcut);
  await browserFiles.waitFor({state:'detached'});
  await fileDraft.and(page.locator(':focus')).waitFor();
  await fileDraft.press(contentShortcut);
  await projectSearch.and(page.locator(':focus')).waitFor();
  await projectSearch.fill('private value');
  await browserFiles.getByText('No matching lines',{exact:true}).waitFor();
  assert.equal(await browserFiles.locator('.ws-file-list button').count(),0);
  await writeFile(join(fileRoot,'large.txt'),'padding\n'.repeat(18_000)+'Large file search landmark\n');
  await projectSearch.fill('Large file search landmark');
  await browserFiles.getByRole('button',{name:/preview-fixture\/large\.txt:18001/}).click();
  await filePreview.locator('mark').filter({hasText:'Large file search landmark'}).waitFor();
  assert.equal(await firstLine.inputValue(),'18001');
  assert.equal(await lastLine.inputValue(),'18001');
  await projectSearch.fill('');
  await browserFiles.getByRole('button',{name:'Open folder preview-fixture',exact:true}).waitFor();
  await browserFiles.getByRole('button',{name:'Close',exact:true}).click();
  await browserFiles.waitFor({state:'detached'});
  console.log('workspace: project content search shortcut opens, switches, and closes the file search');
  await rm(fileRoot,{recursive:true,force:true});
  await proj.getByRole('button', { name: 'Git changes' }).click();
  const gitDialog = page.getByRole('dialog', { name: 'Git changes' });
  await gitDialog.getByRole('status').filter({ hasText: /^workspace-review$/ }).waitFor();
  assert.equal(await gitDialog.getByText('.env', { exact: true }).count(), 0);
  await gitDialog.getByText('readme.txt', { exact: true }).click();
  await gitDialog.getByText('+staged version', { exact: true }).waitFor();
  await gitDialog.getByText('+working version', { exact: true }).waitFor();
  const stagedPatch = gitDialog.locator('.ws-git-patch').filter({ has:page.getByRole('heading', { name:'Staged', exact:true }) });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    stagedPatch.getByRole('button', { name:'Download patch', exact:true }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'readme.txt-staged.patch');
  assert.equal(await readFile(await download.path(), 'utf8'), await stagedPatch.locator('pre').textContent());
  const diffSearch = gitDialog.getByRole('searchbox', { name:'Find in diff' });
  const diffStatus = gitDialog.getByRole('search',{name:'Find in diff'}).getByRole('status');
  const closedPatch = gitDialog.locator('details.ws-diff').filter({ has:page.getByText('many-lines.txt',{exact:true}) });
  assert.equal(await closedPatch.evaluate(node=>node.open),false);
  await gitDialog.getByRole('button',{name:'Find in diff',exact:true}).press('Control+f');
  await diffSearch.fill('CHANGE');
  await diffStatus.getByText(/^1 of 2/).waitFor();
  await diffSearch.press('Enter');
  await diffStatus.getByText(/^2 of 2/).waitFor();
  await page.waitForFunction(() => Array.from(CSS.highlights.get('helios-thread-find')).some(range=>{
    const line = range.startContainer.parentElement;
    if (range.toString()!=='change' || !line.textContent.includes('second change')) return false;
    const hit = range.getBoundingClientRect(), pre = line.closest('pre').getBoundingClientRect();
    return hit.top >= pre.top && hit.bottom <= pre.bottom;
  }));
  assert.equal(await closedPatch.evaluate(node=>node.open),true);
  await diffSearch.press('Escape');
  await diffSearch.waitFor({state:'hidden'});
  assert.equal(await gitDialog.isVisible(),true);
  await gitDialog.getByRole('button', { name: 'Close', exact: true }).click();
  const gitDraft = proj.getByRole('textbox', { name: 'Message', exact: true });
  await gitDraft.fill('My existing draft');
  await proj.getByRole('button', { name: 'Git changes' }).click();
  await gitDialog.getByText('many-lines.txt', { exact: true }).click();
  const secondHunk = gitDialog.getByRole('combobox', { name: 'Diff hunk' });
  await secondHunk.selectOption({ index: 1 });
  await gitDialog.getByRole('button', { name: 'Ask Helios about this change' }).click();
  await page.locator('dialog', { has: page.getByRole('heading', { name: 'Git changes', exact: true, includeHidden: true }) }).waitFor({ state: 'detached' });
  assert.match(await gitDraft.inputValue(), /^My existing draft\n\n/);
  assert.match(await gitDraft.inputValue(), /Working tree.*many-lines\.txt/);
  assert.match(await gitDraft.inputValue(), /^> \+second change$/m);
  assert.doesNotMatch(await gitDraft.inputValue(), /first change/);
  assert.equal(await gitDraft.evaluate(node => document.activeElement === node), true);
  assert.deepEqual(harness.events(gitId), []);
  await gitDraft.fill('');
  await proj.getByRole('button', { name: 'Git changes' }).click();
  const hunkFile = gitDialog.locator('details.ws-diff',{has:page.getByText('many-lines.txt',{exact:true})});
  await hunkFile.locator('summary').click();
  const changedLine=hunkFile.getByText('+second change',{exact:true});
  const diffCommentAction=hunkFile.getByRole('button',{name:'Comment on lines…',exact:true});
  const diffCommentDialog=page.getByRole('dialog',{name:'Comment on diff lines',exact:true});
  await changedLine.evaluate(node=>window.getSelection().setBaseAndExtent(node.firstChild,node.textContent.length,node.firstChild,1));
  await diffCommentAction.click();
  const diffComment=diffCommentDialog.getByRole('textbox',{name:'Diff comment',exact:true});
  await diffComment.and(page.locator(':focus')).waitFor();
  const firstDiffLine=diffCommentDialog.getByRole('combobox',{name:'First diff line',exact:true});
  assert.match(await firstDiffLine.locator('option:checked').textContent(),/^new line \d+\s+\+second change$/);
  await diffCommentDialog.getByRole('button',{name:'Add to draft',exact:true}).click();
  await diffCommentDialog.getByRole('alert').filter({hasText:/Write a comment/}).waitFor();
  await diffCommentDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await diffCommentDialog.waitFor({state:'detached'});
  await diffCommentAction.and(page.locator(':focus')).waitFor();
  await page.evaluate(()=>window.getSelection().removeAllRanges());
  await hunkFile.getByRole('combobox',{name:'Diff hunk'}).selectOption({index:1});
  await diffCommentAction.press('Enter');
  await firstDiffLine.selectOption(await firstDiffLine.locator('option').filter({hasText:'+second change'}).getAttribute('value'));
  const lastDiffLine=diffCommentDialog.getByRole('combobox',{name:'Last diff line',exact:true});
  await lastDiffLine.selectOption(await firstDiffLine.inputValue());
  await diffComment.fill('Explain this replacement.\nKeep the public behavior.');
  await diffCommentDialog.getByRole('button',{name:'Add to draft',exact:true}).click();
  await gitDialog.waitFor({state:'detached'});
  await gitDraft.and(page.locator(':focus')).waitFor();
  const diffExcerpt=proj.getByRole('button',{name:/^Diff excerpt.*Working tree.*many-lines\.txt.*new line/});
  await diffExcerpt.waitFor();
  const pendingDiff=await page.evaluate(()=>Helios.workspace.windows().find(w=>w.focused).pane.appendDraft.text());
  assert.match(pendingDiff,/^> \+second change$/m);
  assert.match(pendingDiff,/\n\nComment: Explain this replacement\.\nKeep the public behavior\.$/);
  assert.doesNotMatch(pendingDiff,/first change|^> -/m);
  assert.deepEqual(harness.events(gitId),[]);
  await proj.getByRole('button',{name:/^Remove diff excerpt from Working tree/}).click();
  await proj.getByRole('button',{name:'Git changes'}).click();
  await hunkFile.locator('summary').click();
  await hunkFile.getByRole('combobox',{name:'Diff hunk'}).selectOption({index:1});
  await hunkFile.getByRole('button',{name:'Stage change',exact:true}).click();
  const unstageHunk = hunkFile.getByRole('button',{name:'Unstage change',exact:true});
  await unstageHunk.waitFor();
  const stagedHunk = await harness.gitChanges(gitId,{path:'many-lines.txt',kind:'staged'});
  assert.match(stagedHunk.patch,/^\+second change$/m);
  assert.doesNotMatch(stagedHunk.patch,/first change/);
  await unstageHunk.click();
  await unstageHunk.waitFor({state:'detached'});
  assert.equal((await harness.gitChanges(gitId,{path:'many-lines.txt',kind:'staged'})).patch,'');
  assert.equal(await readFile(join(checkout,'many-lines.txt'),'utf8'),editedLines.join('\n')+'\n');
  await writeFile(join(checkout, 'fresh.txt'), 'new file\n');
  await gitDialog.getByRole('button', { name: 'Refresh' }).click();
  await gitDialog.getByText('fresh.txt', { exact: true }).click();
  await gitDialog.getByText('+new file', { exact: true }).waitFor();
  const freshFile = gitDialog.locator('details.ws-diff',{has:page.getByText('fresh.txt',{exact:true})});
  await freshFile.getByRole('button',{name:'Stage file',exact:true}).click();
  await freshFile.getByRole('button',{name:'Unstage file',exact:true}).waitFor();
  assert.match((await harness.gitChanges(gitId,{path:'fresh.txt',kind:'staged'})).patch,/^\+new file$/m);
  await freshFile.getByRole('button',{name:'Unstage file',exact:true}).click();
  await freshFile.getByRole('button',{name:'Stage file',exact:true}).waitFor();
  assert.equal(await readFile(join(checkout,'fresh.txt'),'utf8'),'new file\n');
  const indexURL = '/api/harness/sessions/'+gitId+'/git/index';
  await assert.rejects(page.evaluate(url=>Helios.call('POST',url,{path:'.env',action:'stage'}),indexURL),/protected|outside/i);
  assert.equal((await fetch(server.url+indexURL,{method:'POST',headers:{origin:new URL(server.url).origin,'content-type':'application/json'},
    body:JSON.stringify({path:'fresh.txt',action:'stage'})})).status,401);
  const reviewSource = gitDialog.getByLabel('Review source');
  await reviewSource.selectOption('refs/remotes/origin/main');
  await gitDialog.getByText('Changes since the merge base with origin/main', { exact: true }).waitFor();
  const fullPatch = gitDialog.getByRole('button', { name: 'Download full patch' });
  const [comparisonDownload] = await Promise.all([page.waitForEvent('download'), fullPatch.click()]);
  assert.equal(comparisonDownload.suggestedFilename(), 'comparison.patch');
  const comparisonPatch = await readFile(await comparisonDownload.path(), 'utf8');
  assert.match(comparisonPatch, /^\+branch-only version$/m);
  assert.doesNotMatch(comparisonPatch, /^\+(?:new file|working version)$/m);
  await gitDialog.getByText('readme.txt', { exact: true }).click();
  await gitDialog.getByText('+branch-only version', { exact: true }).waitFor();
  assert.equal(await gitDialog.getByRole('button',{name:'Stage file',exact:true}).count(),0);
  assert.equal(await gitDialog.getByText('fresh.txt', { exact: true }).count(), 0);
  assert.equal(await gitDialog.getByText('+working version', { exact: true }).count(), 0);
  await reviewSource.selectOption('commits');
  const commit = gitDialog.getByLabel('Commit', { exact: true });
  await gitDialog.getByRole('status').filter({ hasText: 'Changes in commit ' + history.head.slice(0, 12) }).waitFor();
  await commit.selectOption(history.ancestor);
  await gitDialog.getByRole('status').filter({ hasText: 'Changes in commit ' + history.ancestor.slice(0, 12) }).waitFor();
  const [commitDownload] = await Promise.all([page.waitForEvent('download'), fullPatch.click()]);
  assert.equal(commitDownload.suggestedFilename(), history.ancestor.slice(0, 12) + '.patch');
  assert.match(await readFile(await commitDownload.path(), 'utf8'), /^\+shared version$/m);
  await gitDialog.getByText('readme.txt', { exact: true }).click();
  await gitDialog.getByText('+shared version', { exact: true }).waitFor();
  await gitDialog.getByLabel('Commit range').selectOption('refs/remotes/origin/main');
  await gitDialog.getByRole('status').filter({ hasText: 'Changes in commit ' + history.head.slice(0, 12) }).waitFor();
  assert.equal(await commit.locator('option').count(), 1);
  await gitDialog.getByText('readme.txt', { exact: true }).click();
  await gitDialog.getByText('+branch-only version', { exact: true }).waitFor();
  assert.equal(await gitDialog.getByText('+working version', { exact: true }).count(), 0);
  await reviewSource.selectOption('');
  await gitDialog.getByText('fresh.txt', { exact: true }).waitFor();
  await gitDialog.getByText('Other worktrees', { exact: true }).click();
  const primary = await realpath(repo);
  const statusFixture = join(primary,'worktree-status-fixture.txt');
  await writeFile(statusFixture,'untracked work\n');
  await gitDialog.getByRole('option', { name: new RegExp('review-primary') }).waitFor({ state: 'attached' });
  await gitDialog.getByRole('combobox', { name: 'Worktree' }).selectOption(primary);
  await gitDialog.getByText('Has local changes',{exact:true}).waitFor();
  await gitDialog.getByRole('button',{name:'Check cleanup',exact:true}).click();
  await gitDialog.getByText('This is the primary checkout.',{exact:true}).waitFor();
  const otherReviewCount = harness.list().length;
  await gitDialog.getByRole('button',{name:'Review changes',exact:true}).click();
  const otherReview = page.getByRole('dialog',{name:'Worktree changes',exact:true});
  await otherReview.getByText('worktree-status-fixture.txt',{exact:true}).click();
  await otherReview.getByText('+untracked work',{exact:true}).waitFor();
  assert.equal(harness.list().length,otherReviewCount,'reviewing another checkout leaves the session list alone');
  await otherReview.getByRole('button',{name:'Close',exact:true}).click();
  await rm(statusFixture);
  await proj.getByRole('button',{name:'Git changes'}).click();
  await gitDialog.getByText('Other worktrees',{exact:true}).click();
  await gitDialog.getByRole('combobox',{name:'Worktree'}).selectOption(primary);
  await gitDialog.getByRole('button', { name: 'Open worktree' }).click();
  const newSession = page.getByRole('dialog', { name: 'New session' });
  assert.equal(await newSession.locator('[name="cwd"]').inputValue(), primary);
  await newSession.getByRole('button', { name: 'Create', exact: true }).click();
  await newSession.waitFor({ state: 'detached' });
  await page.waitForFunction(id => Helios.current.section === 'chats' && Helios.current.page !== id, gitId);
  const primaryId = await page.evaluate(() => Helios.current.page);
  assert.equal(harness.get(primaryId).cwd, primary);
  assert.equal(harness.get(primaryId).mode, 'default');
  assert.deepEqual(harness.events(primaryId), []);
  const countBeforeResume = harness.list().length;
  await closeAll();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),gitId);
  await proj.getByRole('button',{name:'Git changes'}).click();
  await gitDialog.getByText('Other worktrees',{exact:true}).click();
  await gitDialog.getByRole('combobox',{name:'Worktree'}).selectOption(primary);
  await gitDialog.getByRole('button',{name:'Check cleanup',exact:true}).click();
  await gitDialog.getByText('A saved project session uses this folder.',{exact:true}).waitFor();
  await gitDialog.getByRole('group',{name:'Sessions in this worktree'}).getByRole('button',{name:/^Resume /}).click();
  await page.waitForFunction(id=>Helios.current.page===id,primaryId);
  assert.equal(harness.list().length,countBeforeResume,'resuming the checkout opens its existing session');
  await closeAll();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),primaryId);

  // Compare a different checkout's committed changes without including its local edits.
  await proj.getByRole('button',{name:'Git changes'}).click();
  await gitDialog.getByText('Other worktrees',{exact:true}).click();
  const linkedCheckout = await realpath(checkout);
  await gitDialog.getByRole('combobox',{name:'Worktree'}).selectOption(linkedCheckout);
  await gitDialog.getByRole('button',{name:'Review changes',exact:true}).click();
  const linkedSource = otherReview.getByLabel('Review source');
  await linkedSource.selectOption('refs/remotes/origin/main');
  assert.equal(await linkedSource.locator('option[value="commits"]').count(),0);
  await otherReview.getByText('readme.txt',{exact:true}).click();
  await otherReview.getByText('+branch-only version',{exact:true}).waitFor();
  const [worktreePatch] = await Promise.all([
    page.waitForEvent('download'),otherReview.getByRole('button',{name:'Download full patch'}).click()
  ]);
  assert.equal(worktreePatch.suggestedFilename(),'comparison.patch');
  const patchText = await readFile(await worktreePatch.path(),'utf8');
  assert.match(patchText,/^\+branch-only version$/m);
  assert.doesNotMatch(patchText,/working version|staged version|fresh\.txt/);
  const reviewURL = '/api/harness/sessions/'+primaryId+'/git?'+new URLSearchParams({worktrees:'1',checkout:linkedCheckout,review:'1'});
  for (const invalid of [
    '&base=refs/remotes/origin/main&path=readme.txt',
    '&base=refs/remotes/origin/main&export=1',
    '&base=refs/remotes/origin/main&base=refs/heads/workspace-review',
    '&base=refs/remotes/origin/main&kind=staged',
    '&commit='+history.head
  ]) {
    await assert.rejects(page.evaluate(url=>Helios.call('GET',url),reviewURL+invalid),/Invalid worktree /);
  }
  await linkedSource.selectOption('');
  await otherReview.getByText('fresh.txt',{exact:true}).waitFor();
  await otherReview.getByRole('button',{name:'Close',exact:true}).click();

  // Remove a clean worktree through passkey confirmation and keep its branch.
  const removable = await harness.createWorktree(primaryId,{name:'cleanup-fixture',start:'refs/remotes/origin/main',branch:'worktree-cleanup-fixture'});
  const removeURL = '/api/harness/sessions/'+primaryId+'/git/submit-remove-worktree';
  await assert.rejects(page.evaluate(({url,checkout})=>Helios.call('POST',url,{checkout,revision:'0'.repeat(64)}),
    {url:removeURL,checkout:removable.path}),/Step-up required/);
  await proj.getByRole('button',{name:'Git changes'}).click();
  await gitDialog.getByText('Other worktrees',{exact:true}).click();
  const checkoutPicker = gitDialog.getByRole('combobox',{name:'Worktree'});
  await checkoutPicker.selectOption(removable.path);
  await gitDialog.getByRole('button',{name:'Check cleanup',exact:true}).click();
  await gitDialog.getByRole('button',{name:'Remove worktree',exact:true}).click();
  const removeDialog = page.getByRole('dialog',{name:'Remove worktree',exact:true});
  await removeDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await realpath(removable.path),removable.path);
  await gitDialog.getByRole('button',{name:'Remove worktree',exact:true}).click();
  await removeDialog.getByRole('button',{name:'Remove worktree',exact:true}).click();
  await removeDialog.waitFor({state:'detached'});
  await checkoutPicker.getByRole('option',{name:/cleanup-fixture/}).waitFor({state:'detached'});
  await assert.rejects(realpath(removable.path),{code:'ENOENT'});
  assert.equal((await readFile(join(repo,'.git/refs/heads/worktree-cleanup-fixture'),'utf8')).trim(),history.base);
  await gitDialog.getByRole('button',{name:'Close',exact:true}).click();

  // Create a named worktree in the temp repository, then open a new session there.
  const createUrl = `${server.url}/api/harness/sessions/${primaryId}/git/worktree`;
  const unattended = await fetch(createUrl, { method: 'POST', headers: { origin: new URL(server.url).origin, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'unauthorized', start: 'HEAD' }) });
  assert.equal(unattended.status, 401);
  const branchDefaults={backend:'Auto',effort:'medium',branchPrefix:'feature/'};
  const expectBranch=branch=>page.waitForFunction(value=>document.querySelector('dialog[open] [name="branch"]')?.value===value,branch);
  await harness.organizeProject(primary,{defaults:branchDefaults});
  await proj.getByRole('button', { name: 'Git changes' }).click();
  await gitDialog.getByText('Other worktrees', { exact: true }).click();
  await gitDialog.getByRole('button', { name: 'Create worktree' }).click();
  const createWorktree = page.getByRole('dialog', { name: 'Create worktree' });
  await createWorktree.getByRole('textbox', { name: 'Folder name' }).fill('new-checkout');
  const checkoutMode = createWorktree.locator('[name="checkout"]');
  await checkoutMode.selectOption('attach');
  assert.equal(await createWorktree.locator('[name="start"]').inputValue(), 'refs/heads/workspace-review');
  assert.equal(await createWorktree.locator('[name="start"] option[value="refs/remotes/origin/main"]').evaluate(option => option.disabled), true);
  await checkoutMode.selectOption('new');
  await expectBranch('feature/new-checkout');
  await createWorktree.getByRole('textbox', { name: 'New branch name' }).fill('helios/review');
  await createWorktree.locator('[name="start"]').selectOption('refs/remotes/origin/main');
  await createWorktree.getByRole('button', { name: 'Create worktree', exact: true }).click();
  const created = join(await realpath(dir), 'new-checkout');
  assert.equal(await newSession.locator('[name="cwd"]').inputValue(), created);
  await newSession.getByRole('button', { name: 'Create', exact: true }).click();
  await newSession.waitFor({ state: 'detached' });
  await page.waitForFunction(id => Helios.current.section === 'chats' && Helios.current.page !== id, primaryId);
  assert.equal(harness.get(await page.evaluate(() => Helios.current.page)).cwd, created);
  assert.equal((await harness.gitChanges(await page.evaluate(() => Helios.current.page))).branch, 'helios/review');

  await closeAll();
  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), gitId);
  await proj.getByRole('button', { name: 'Git changes' }).click();
  await reviewSource.selectOption('commits');
  await commit.selectOption(history.ancestor);
  await gitDialog.getByRole('status').filter({ hasText: 'Changes in commit ' + history.ancestor.slice(0, 12) }).waitFor();
  await harness.organizeProject(primary, { defaults: { backend: 'Claude', effort: 'high', checkout:'worktree', branchPrefix:'feature/' } });
  await gitDialog.getByRole('button', { name: 'Create worktree from commit' }).click();
  assert.equal(await createWorktree.locator('[name="start"]').inputValue(), history.ancestor);
  await createWorktree.getByRole('textbox', { name: 'Folder name' }).fill('historical-checkout');
  await createWorktree.getByRole('button', { name: 'Create worktree', exact: true }).click();
  const earlier = join(await realpath(dir), 'historical-checkout');
  assert.equal(await newSession.locator('[name="cwd"]').inputValue(), earlier);
  await page.waitForFunction(() => document.querySelector('dialog[open] [name="backend"]')?.value === 'Claude');
  assert.equal(await newSession.locator('[name="effort"]').inputValue(), 'high');
  assert.equal(await newSession.locator('[name="checkout"]').inputValue(), 'folder','a worktree already created by Git changes opens directly');
  assert.equal(await readFile(join(earlier, 'readme.txt'), 'utf8'), 'shared version\n');
  assert.equal(await readFile(join(checkout, 'readme.txt'), 'utf8'), 'working version\n');

  await newSession.getByRole('button', { name: 'Cancel' }).click();
  await page.evaluate(path => Helios.workspace.newProject(path), harness.get(gitId).cwd);
  await newSession.locator('[name="worktreeName"]').waitFor();
  assert.equal(await newSession.locator('[name="checkout"]').inputValue(),'worktree');
  await newSession.locator('[name="worktreeName"]').fill('isolated-session');
  assert.equal(await newSession.locator('[name="worktreeBranch"]').inputValue(),'feature/isolated-session');
  await newSession.locator('[name="backend"]').selectOption('Local general');
  await newSession.getByRole('button', { name: 'Create', exact: true }).click();
  await newSession.waitFor({ state: 'detached' });
  await page.waitForFunction(id => Helios.current.section === 'chats' && Helios.current.page !== id, gitId);
  const isolated = await page.evaluate(() => Helios.current.page);
  assert.equal(harness.get(isolated).cwd, join(await realpath(dir), 'isolated-session'));
  assert.equal((await harness.gitChanges(isolated)).branch, 'feature/isolated-session');
  assert.deepEqual(harness.events(isolated), []);
  for (const id of [gitId, primaryId, isolated]) {
    const row = page.locator(`#tree [data-page="${id}"]`);
    await row.waitFor({ state: 'attached' });
    assert.equal(await row.evaluate(node => node.closest('.tree-group').querySelector(':scope > .tree-ghead').dataset.tip), primary);
  }
  await page.locator(`#tree [data-add="ws-project:${primary}"]`).click();
  assert.equal(await newSession.locator('[name="cwd"]').inputValue(), primary);
  await newSession.locator('[name="worktreeName"]').fill('suggested name');
  assert.equal(await newSession.locator('[name="worktreeBranch"]').inputValue(),'feature/suggested-name');
  await newSession.locator('[name="worktreeBranch"]').fill('custom/branch');
  await newSession.locator('[name="worktreeName"]').fill('changed name');
  assert.equal(await newSession.locator('[name="worktreeBranch"]').inputValue(),'custom/branch');
  await newSession.getByRole('button', { name: 'Cancel' }).click();
  await harness.organizeProject(primary, { defaults: null });

  const manage = page.locator('#tree [data-add="ws-organize-projects"]');
  const organization = page.getByRole('dialog', { name: 'Organize projects' });
  const projectSettings = organization.locator('[data-project-folder]').filter({ hasText: primary });
  await manage.click();
  await projectSettings.getByRole('button', { name: 'Pin', exact: true }).click();
  await projectSettings.getByRole('button', { name: 'Unpin', exact: true }).waitFor();
  const firstProject = page.locator('#tree .tree-ghead[data-key="chats/Projects"] + .t-gbody > .tree-group > .tree-ghead').first();
  assert.equal(await firstProject.getAttribute('data-tip'), primary);
  await projectSettings.getByRole('button', { name: 'Archive', exact: true }).click();
  await projectSettings.getByRole('button', { name: 'Unarchive', exact: true }).waitFor();
  assert.equal(await page.locator(`#tree [data-page="${isolated}"]`).count(), 0);
  assert.equal(harness.get(isolated).cwd, join(await realpath(dir), 'isolated-session'));
  await projectSettings.getByRole('button', { name: 'Unarchive', exact: true }).click();
  await page.locator(`#tree [data-page="${isolated}"]`).waitFor({ state: 'attached' });
  assert.equal(await firstProject.getAttribute('data-tip'), primary);
  await organization.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('dialog', { has: page.locator('h2', { hasText: /^Organize projects$/ }) }).waitFor({ state: 'detached' });

  await page.evaluate(id => Helios.workspace.open({ kind: 'project', id }, 'focus'), gitId);
  const sessionMenu = page.locator('.ws-win.focus [data-ws="menu"]');
  await sessionMenu.click();
  await page.getByRole('menuitem', { name: 'Pin session' }).click();
  const sessionRow = page.locator(`#tree [data-page="${gitId}"]`);
  await sessionRow.locator('svg').waitFor({ state: 'attached' });
  await page.waitForFunction(id => {
    const row = document.querySelector(`#tree [data-page="${id}"]`);
    return row?.parentElement === row?.closest('.t-gbody')?.firstElementChild;
  }, gitId);
  await sessionMenu.click();
  await page.getByRole('menuitem', { name: 'Archive session' }).click();
  const archives = page.getByRole('button', { name: 'Archived sessions', exact: true });
  await archives.waitFor();
  assert.equal(await archives.getAttribute('aria-expanded'), 'false');
  assert.equal(await sessionRow.isVisible(), false);
  await archives.click();
  await sessionRow.waitFor({ state: 'visible' });
  await sessionMenu.click();
  await page.getByRole('menuitem', { name: 'Restore session' }).click();
  await archives.waitFor({ state: 'detached' });
  assert.equal(harness.get(gitId).pinned, true);
  assert.equal(harness.get(gitId).archived, false);
  await sessionMenu.click();
  await page.getByRole('menuitem', { name: 'Rename session' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename session' });
  await rename.getByRole('textbox', { name: 'Session title' }).fill('Release <review>');
  await rename.getByRole('button', { name: 'Save', exact: true }).click();
  await sessionRow.getByText('Release <review>', { exact: true }).waitFor();
  assert.equal(await page.locator('.ws-win.focus .ws-title').textContent(), 'Release <review>');
  assert.equal(harness.get(gitId).title, 'Release <review>');
  await page.locator('dialog', { has: page.locator('h2', { hasText: /^Rename session$/ }) }).waitFor({ state: 'detached' });
  const carried = 'Continue reviewing the checkout';
  const expectHandoff = async (response, prompt) => {
    assert.ok(response.ok(), await response.text());
    const { id } = await response.json();
    assert.ok(harness.events(id).some(event=>event.t==='user' && event.v===prompt),'the fork retains the saved prompt');
    const picked = page.locator('.ws-win.focus', { has: page.locator('.ws-title', { hasText: /^Fork of Release/ }) });
    try {
      await picked.locator('.entry.me').getByText(prompt, { exact:true }).waitFor();
    } catch (error) {
      const workspace = await page.evaluate(() => ({route:location.hash,
        panes:Helios.workspace.windows().map(w=>({leaf:w.leaf,focused:w.focused})),
        visible:[...document.querySelectorAll('.ws-win')].map(w=>({title:w.querySelector('.ws-title')?.textContent,
          prompts:[...w.querySelectorAll('.entry.me')].map(node=>node.textContent)})),
        dialogs:[...document.querySelectorAll('dialog[open] h2')].map(node=>node.textContent),
        toasts:[...document.querySelectorAll('.toast')].map(node=>node.textContent)
      }));
      throw Error('Expected to open '+id+' with its saved conversation. '+JSON.stringify(workspace),{cause:error});
    }
    assert.equal(await page.evaluate(()=>Helios.workspace.windows().find(w=>w.focused)?.leaf.id),id);
    return id;
  };
  const { turnId: carryTurn } = await harness.send(gitId, carried);
  await harness.organizeProject(primary,{defaults:branchDefaults});
  await page.locator('.ws-win.focus').getByRole('button', { name:'Fork here', exact:true }).waitFor();
  await sessionMenu.click();
  await page.getByRole('menuitem', { name:'Continue in new worktree', exact:true }).click();
  const handoff = page.getByRole('dialog', { name:'Continue in new worktree' });
  await handoff.locator('[name="name"]').fill('handoff-checkout');
  await expectBranch('feature/handoff-checkout');
  await handoff.locator('[name="branch"]').fill('helios/handoff');
  await handoff.getByRole('checkbox', { name:'Copy staged and unstaged edits and new files' }).check();
  const carriedWorktree = page.waitForResponse(r => new URL(r.url()).pathname === '/api/harness/sessions/' + gitId + '/fork' && r.request().method() === 'POST');
  await handoff.getByRole('button', { name:'Continue', exact:true }).click();
  const handoffResponse = await carriedWorktree;
  const handoffId = await expectHandoff(handoffResponse,carried);
  assert.deepEqual(harness.get(handoffId).forkedFrom, { id:gitId, turnId:carryTurn });
  assert.equal(harness.get(handoffId).cwd, join(await realpath(dir), 'handoff-checkout'));
  assert.equal((await harness.gitChanges(handoffId)).branch, 'helios/handoff');
  const handoffPath = harness.get(handoffId).cwd;
  assert.equal(await readFile(join(handoffPath, 'readme.txt'), 'utf8'), 'working version\n');
  assert.deepEqual((await harness.gitChanges(handoffId)).files.find(file => file.path === 'readme.txt'), { path:'readme.txt', staged:'M', working:'M' });
  assert.equal(await readFile(join(handoffPath, 'fresh.txt'), 'utf8'), 'new file\n');
  assert.deepEqual((await harness.gitChanges(handoffId)).files.find(file => file.path === 'fresh.txt'), { path:'fresh.txt', staged:'?', working:'?' });
  assert.equal(await readFile(join(checkout, 'readme.txt'), 'utf8'), 'working version\n');
  await page.evaluate(id => {
    const source = Helios.workspace.windows().find(w=>w.leaf.id===id);
    if (source) Helios.workspace.close(source.key);
  },gitId);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Open source turn',exact:true}).click();
  await page.waitForFunction(id=>Helios.current.page===id,gitId);
  await page.waitForFunction(prompt=>document.activeElement?.textContent===prompt,carried);

  await closeAll();
  await page.evaluate(id => Helios.workspace.open({ kind:'project', id }, 'focus'), gitId);
  assert.equal((await fetch(`${server.url}/api/harness/sessions/${gitId}/checkpoints`)).status, 401);
  await sessionMenu.click();
  await page.getByRole('menuitem', { name:'Checkpoints', exact:true }).click();
  const checkpoints = page.getByRole('dialog', { name:'Checkpoints', exact:true });
  await checkpoints.getByRole('checkbox', { name:'Save automatic checkpoints' }).check();
  await page.getByRole('button', { name:'Cancel', exact:true }).click();
  await until(() => harness.get(gitId).autoCheckpoint === true, 'automatic checkpoints enabled');
  const { turnId:automaticTurn } = await harness.send(gitId, 'Automatic review');
  await proj.getByText('Checkpoint saved', { exact:true }).waitFor();
  await sessionMenu.click();
  await page.getByRole('menuitem', { name:'Checkpoints', exact:true }).click();
  await checkpoints.getByText('Automatic review', { exact:true }).waitFor();
  await checkpoints.getByRole('textbox', { name:'Checkpoint name' }).fill('Before review');
  await checkpoints.getByRole('button', { name:'Save checkpoint', exact:true }).click();
  await checkpoints.getByText('Before review', { exact:true }).waitFor();
  await writeFile(join(checkout, 'readme.txt'), 'updated since checkpoint\n');
  await writeFile(join(checkout, 'fresh.txt'), 'new version since checkpoint\n');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await checkpoints.locator('.ws-checkpoint-row', { hasText:'Before review' }).getByRole('button', { name:'Continue from checkpoint' }).click();
  const resume = page.getByRole('dialog', { name:'Continue from checkpoint' });
  await resume.getByRole('textbox', { name:'Worktree folder name' }).fill('checkpoint-checkout');
  await expectBranch('feature/checkpoint-checkout');
  await resume.locator('[name="branch"]').fill('');
  const resumedWorktree = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/harness/sessions/'+gitId+'/fork'&&r.request().method()==='POST');
  await resume.getByRole('button', { name:'Continue', exact:true }).click();
  const resumeResponse = await resumedWorktree;
  const resumeId = await expectHandoff(resumeResponse,carried);
  assert.ok(!('branch' in resumeResponse.request().postDataJSON().worktree),'clearing a suggestion requests a detached worktree');
  assert.equal((await harness.gitChanges(resumeId)).branch,'HEAD (no branch)');
  assert.deepEqual(harness.get(resumeId).forkedFrom,{id:gitId,turnId:automaticTurn});
  await page.locator('.ws-win.focus .entry.me').getByText('Automatic review',{exact:true}).waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  const resumePath = join(await realpath(dir), 'checkpoint-checkout');
  assert.equal(await readFile(join(resumePath, 'readme.txt'), 'utf8'), 'working version\n');
  assert.equal(await readFile(join(resumePath, 'fresh.txt'), 'utf8'), 'new file\n');
  assert.equal(await readFile(join(checkout, 'readme.txt'), 'utf8'), 'updated since checkpoint\n');
  await closeAll();
  await page.evaluate(id => Helios.workspace.open({ kind:'project', id }, 'focus'), gitId);
  const link = 'https://github.com/fixture/sample/commit/' + history.base;
  await harness.send(gitId, 'review-link ' + link);
  await proj.getByRole('link', { name:'Inspect commit' }).click();
  const linkedReview = page.getByRole('dialog', { name:'Commit changes' });
  await linkedReview.getByRole('status').filter({ hasText:history.base.slice(0, 12) }).waitFor();
  const [linkedDownload] = await Promise.all([
    page.waitForEvent('download'),
    linkedReview.getByRole('button', { name: 'Download full patch' }).click()
  ]);
  assert.equal(linkedDownload.suggestedFilename(), history.base.slice(0, 12) + '.patch');
  assert.match(await readFile(await linkedDownload.path(), 'utf8'), /^\+base-only version$/m);
  await linkedReview.getByText('readme.txt', { exact:true }).click();
  await linkedReview.getByText('+base-only version', { exact:true }).waitFor();
  assert.equal(await linkedReview.getByRole('link', { name:'Open in browser' }).getAttribute('href'), link);

  await linkedReview.getByRole('button', { name:'Close', exact:true }).click();
  await page.locator('dialog', { has: page.locator('h2', { hasText: /^Commit changes$/ }) }).waitFor({ state:'detached' });
  const unavailable = 'https://github.com/fixture/sample/commit/' + 'a'.repeat(40);
  await harness.send(gitId, 'review-link ' + unavailable);
  await proj.locator(`a[href="${unavailable}"]`).click();
  await linkedReview.getByText('This commit is unavailable in this checkout.').waitFor();
  assert.equal(await linkedReview.getByRole('link', { name:'Open in browser' }).getAttribute('href'), unavailable);

  await linkedReview.getByRole('button', { name:'Close', exact:true }).click();
  await page.locator('dialog', { has: page.locator('h2', { hasText:/^Commit changes$/ }) }).waitFor({state:'detached'});
  const pull = 'https://github.com/fixture/sample/pull/42';
  const denied = await fetch(`${server.url}/api/harness/sessions/${gitId}/pull?link=${encodeURIComponent(pull)}`);
  assert.equal(denied.status,401);
  assert.equal(pullRequests.length,0);
  await assert.rejects(harness.pullReview(gitId,'https://github.com/another/project/pull/42'), /different repository/i);
  await assert.rejects(harness.hostedPullReview(gitId,'gitlab',gitlabLink),/different repository/i);
  assert.deepEqual(await harness.hostedReviewRepositories(gitId,'gitlab'),{repositories:[]});
  await assert.rejects(harness.hostedPullReview(gitId,'bitbucket',bitbucketLink),/different repository/i);
  git(repo,'remote','add','gitlab-fixture','git@gitlab.com:fixture/group/sample.git');
  git(repo,'remote','add','gitlab-duplicate','https://gitlab.com/fixture/group/sample.git');
  git(repo,'remote','add','gitlab-secondary','https://gitlab.com/fixture/group/second.git');
  assert.deepEqual(await harness.hostedReviewRepositories(gitId,'gitlab'),{repositories:['fixture/group/sample','fixture/group/second']});
  await assert.rejects(harness.listHostedReviews(gitId,'gitlab','outside/fixture',{state:'opened',query:'',page:1}),/different repository/i);
  await assert.rejects(harness.listHostedReviews(gitId,'bitbucket','outside/fixture',{state:'opened',query:'',page:1}),/different repository/i);
  await harness.send(gitId,'merge-link '+gitlabLink);
  await proj.getByRole('link',{name:'Inspect merge request',exact:true}).click();
  const gitlab=page.getByRole('dialog',{name:'GitLab merge request review',exact:true});
  await gitlab.getByRole('heading',{name:'GitLab fixture',exact:true}).waitFor();
  await gitlab.getByText('readme.txt',{exact:true}).click();
  await gitlab.getByText('+GitLab review change',{exact:true}).waitFor();
  const hostedView = async(dialog,name) => {
    await dialog.getByRole('combobox',{name:'Review view'}).click();
    await page.getByRole('option',{name,exact:true}).click();
  };
  const sendHostedInline=async(dialog,line,body)=>{
    const button=dialog.getByRole('button',{name:'Comment on a line',exact:true});
    await button.click();
    const composer=page.getByRole('dialog',{name:'Comment on a changed line',exact:true});
    const lines=composer.getByRole('combobox',{name:'Changed line',exact:true});
    await lines.press('Enter');
    await page.getByRole('option',{name:line,exact:true}).click();
    await composer.getByRole('textbox',{name:'Comment',exact:true}).fill(body);
    await composer.getByRole('button',{name:'Post comment',exact:true}).click();
    await composer.waitFor({state:'detached'});
    assert.equal(await button.evaluate(element=>element===document.activeElement),true);
  };
  await sendHostedInline(gitlab,'−1 · previous','GitLab old line comment');
  assert.deepEqual(hostedInlinePosts,[['gitlab',{body:'GitLab old line comment',position:{position_type:'text',
    base_sha:'1'.repeat(40),start_sha:'2'.repeat(40),head_sha:'3'.repeat(40),old_path:'readme.txt',new_path:'readme.txt',old_line:1}}]]);
  await hostedView(gitlab,'Commits');
  await gitlab.getByText('GitLab fixture commit',{exact:true}).waitFor();
  await gitlab.getByText(/GitLab author/).waitFor();
  await hostedView(gitlab,'Checks');
  await gitlab.getByRole('heading',{name:'Merge request pipelines'}).waitFor();
  await gitlab.getByText('Pipeline #27',{exact:true}).waitFor();
  await gitlab.getByText('Success · 333333333333',{exact:true}).waitFor();
  await hostedView(gitlab,'Discussion');
  const discussion=gitlab.getByRole('article').filter({hasText:'GitLab general comment'});
  await discussion.getByText('GitLab reply',{exact:true}).waitFor();
  const commentRequest={provider:'gitlab',link:gitlabLink,revision:[1,2,3].map(n=>String(n).repeat(40)).join('.'),body:'Approved GitLab comment'};
  const inline={path:'readme.txt',side:'left',line:1,page:1};
  const inlineRequest={...commentRequest,body:'GitLab old line comment',inline};
  assert.equal((await harness.previewHostedComment(gitId,inlineRequest)).inlineContext,'readme.txt:1\n-previous');
  assert.deepEqual(await harness.submitHostedComment(gitId,inlineRequest,'passkey'),{id:95});
  await assert.rejects(harness.previewHostedComment(gitId,{...inlineRequest,revision:'a'.repeat(40)+commentRequest.revision.slice(40)}),/changed/i);
  await assert.rejects(harness.previewHostedComment(gitId,{...inlineRequest,inline:{...inline,line:900}}),/changed line is unavailable/i);
  assert.equal(hostedInlinePosts.length,1);
  const commentRoute=`/api/harness/sessions/${gitId}/pull/submit-hosted-comment`;
  await assert.rejects(page.evaluate(({route,input})=>Helios.call('POST',route,input),{route:commentRoute,input:commentRequest}),/Step-up required/);
  await gitlab.getByRole('textbox',{name:'Discussion comment'}).fill('Looks ready\n /merge');
  await gitlab.getByRole('button',{name:'Post comment'}).click();
  await gitlab.getByText(/slash commands are unavailable/).waitFor();
  assert.deepEqual(hostedPosts,[]);
  await gitlab.getByRole('textbox',{name:'Discussion comment'}).fill(commentRequest.body);
  await gitlab.getByRole('button',{name:'Post comment'}).click();
  await gitlab.getByText('Comment posted on GitLab.',{exact:true}).waitFor();
  assert.deepEqual(await harness.submitHostedComment(gitId,commentRequest,'passkey'),{id:90});
  assert.deepEqual(hostedPosts,[['gitlab',commentRequest.body]]);
  await assert.rejects(harness.previewHostedComment(gitId,{...commentRequest,reply:{thread:'f'.repeat(40),page:1}}),/discussion is unavailable/i);
  const sendHostedReply=async(thread,body)=>{
    await thread.getByRole('button',{name:'Reply',exact:true}).click();
    const reply=page.getByRole('dialog',{name:'Reply to discussion',exact:true});
    await reply.getByRole('textbox',{name:'Reply',exact:true}).fill(body);
    await reply.getByRole('button',{name:'Post reply',exact:true}).click();
    await reply.waitFor({state:'detached'});
  };
  await sendHostedReply(discussion,'Approved GitLab reply');
  await gitlab.getByText('Reply posted on GitLab.',{exact:true}).waitFor();
  assert.deepEqual(hostedReplies,[['gitlab',gitlabThread,'Approved GitLab reply']]);
  const toggleDiscussion=async(thread,host,verb,cancel=false)=>{
    await thread.getByRole('button',{name:verb+' discussion',exact:true}).click();
    const confirmation=page.getByRole('dialog',{name:`${verb} discussion on ${host}?`,exact:true});
    await confirmation.getByRole('button',{name:cancel?'Cancel':verb,exact:true}).click();
    await confirmation.waitFor({state:'detached'});
    await thread.getByRole('button',{name:(cancel?verb:verb==='Resolve'?'Reopen':'Resolve')+' discussion',exact:true}).waitFor();
  };
  const resolution={provider:'gitlab',link:gitlabLink,revision:commentRequest.revision,thread:gitlabThread,page:1,resolved:true};
  const {context:resolutionContext,...resolutionPreview}=await harness.previewHostedResolution(gitId,resolution);
  assert.match(resolutionContext,/GitLab general comment/);
  await assert.rejects(harness.submitHostedResolution(gitId,{...resolutionPreview,fingerprint:'0'.repeat(64)},'passkey'),/discussion changed/i);
  const resolutionRoute=commentRoute.replace('hosted-comment','hosted-resolution');
  await assert.rejects(page.evaluate(({route,input})=>Helios.call('POST',route,input),{route:resolutionRoute,input:resolutionPreview}),/Step-up required/);
  await toggleDiscussion(discussion,'GitLab','Resolve',true);
  assert.deepEqual(hostedResolutionWrites,[]);
  await toggleDiscussion(discussion,'GitLab','Resolve');
  await toggleDiscussion(discussion,'GitLab','Reopen');
  await hostedView(gitlab,'Changed files');
  await gitlab.getByText('readme.txt',{exact:true}).waitFor();
  await gitlab.getByRole('button',{name:'Close',exact:true}).click();
  await sessionMenu.click();
  await page.getByRole('menuitem',{name:'Browse GitLab merge requests',exact:true}).click();
  const gitlabList=page.getByRole('dialog',{name:'GitLab merge requests',exact:true});
  await gitlabList.getByRole('button',{name:'!42 GitLab fixture',exact:true}).waitFor();
  await gitlabList.getByRole('combobox',{name:'GitLab repository',exact:true}).click();
  await page.getByRole('option',{name:'fixture/group/second',exact:true}).waitFor();
  await gitlabList.getByRole('combobox',{name:'GitLab repository',exact:true}).press('Escape');
  await gitlabList.getByRole('searchbox',{name:'Search titles',exact:true}).fill('GitLab fixture');
  await gitlabList.getByRole('searchbox',{name:'Search titles',exact:true}).press('Enter');
  await gitlabList.getByRole('button',{name:'!42 GitLab fixture',exact:true}).click();
  assert.equal(gitlabListQueries.at(-1).get('search'),'GitLab fixture');
  await gitlab.getByRole('heading',{name:'GitLab fixture',exact:true}).waitFor();
  await gitlab.getByRole('button',{name:'Close',exact:true}).click();
  git(repo,'remote','add','bitbucket-fixture','git@bitbucket.org:fixture/sample.git');
  await harness.send(gitId,'bitbucket-link '+bitbucketLink);
  await proj.getByRole('link',{name:'Inspect Bitbucket review',exact:true}).click();
  const bitbucket=page.getByRole('dialog',{name:'Bitbucket pull request review',exact:true});
  await bitbucket.getByRole('heading',{name:'Bitbucket fixture',exact:true}).waitFor();
  await bitbucket.getByText('readme.txt',{exact:true}).click();
  await bitbucket.getByText('+Bitbucket review change',{exact:true}).waitFor();
  await sendHostedInline(bitbucket,'+1 · Bitbucket review change','Bitbucket new line comment');
  assert.deepEqual(hostedInlinePosts.at(-1),['bitbucket',{content:{raw:'Bitbucket new line comment'},inline:{path:'readme.txt',to:1}}]);
  await hostedView(bitbucket,'Commits');
  await bitbucket.getByText('Bitbucket fixture commit',{exact:true}).waitFor();
  await bitbucket.getByRole('button',{name:'Next',exact:true}).click();
  await bitbucket.getByText('Bitbucket second page',{exact:true}).waitFor();
  await hostedView(bitbucket,'Changed files');
  await bitbucket.getByText('readme.txt',{exact:true}).waitFor();
  await hostedView(bitbucket,'Commits');
  await bitbucket.getByText('Bitbucket second page',{exact:true}).waitFor();
  await hostedView(bitbucket,'Checks');
  await bitbucket.getByRole('heading',{name:'Pull request build statuses'}).waitFor();
  await bitbucket.getByText('Project tests',{exact:true}).waitFor();
  await bitbucket.getByText('Successful',{exact:true}).waitFor();
  await bitbucket.getByText('In progress',{exact:true}).waitFor();
  await hostedView(bitbucket,'Discussion');
  await bitbucket.getByText('Bitbucket Reviewer · readme.txt:1',{exact:true}).waitFor();
  await bitbucket.getByText('Read the <script>literal</script> inline',{exact:true}).waitFor();
  assert.equal(await bitbucket.locator('script').count(),0);
  await bitbucket.getByRole('textbox',{name:'Discussion comment'}).fill('Approved Bitbucket comment');
  await bitbucket.getByRole('button',{name:'Post comment'}).click();
  await bitbucket.getByText('Comment posted on Bitbucket.',{exact:true}).waitFor();
  assert.deepEqual(hostedPosts,[['gitlab',commentRequest.body],['bitbucket','Approved Bitbucket comment']]);
  await sendHostedReply(bitbucket.getByRole('article').filter({hasText:'Bitbucket Reviewer'}),'Approved Bitbucket reply');
  await bitbucket.getByText('Reply posted on Bitbucket.',{exact:true}).waitFor();
  assert.deepEqual(hostedReplies,[['gitlab',gitlabThread,'Approved GitLab reply'],['bitbucket',11,'Approved Bitbucket reply']]);
  const bitbucketThread=bitbucket.getByRole('article').filter({hasText:'Bitbucket Reviewer'});
  await toggleDiscussion(bitbucketThread,'Bitbucket','Resolve');
  await toggleDiscussion(bitbucketThread,'Bitbucket','Reopen');
  assert.deepEqual(hostedResolutionWrites,[['gitlab',gitlabThread,true],['gitlab',gitlabThread,false],['bitbucket',11,true],['bitbucket',11,false]]);
  await bitbucket.getByRole('button',{name:'Close',exact:true}).click();
  await sessionMenu.click();
  await page.getByRole('menuitem',{name:'Browse Bitbucket pull requests',exact:true}).click();
  const bitbucketList=page.getByRole('dialog',{name:'Bitbucket pull requests',exact:true});
  const bitbucketResult=bitbucketList.getByRole('button',{name:'#42 Bitbucket fixture',exact:true});
  await bitbucketResult.waitFor();
  await bitbucketList.getByRole('combobox',{name:'Pull request state',exact:true}).click();
  await page.getByRole('option',{name:'Merged',exact:true}).click();
  await bitbucketList.getByText('Merged',{exact:true}).filter({visible:true}).last().waitFor();
  await bitbucketList.getByRole('searchbox',{name:'Search titles',exact:true}).fill('Bitbucket fixture');
  await bitbucketList.getByRole('searchbox',{name:'Search titles',exact:true}).press('Enter');
  await bitbucketResult.click();
  assert.equal(bitbucketListQueries.at(-1).get('state'),'MERGED');
  assert.equal(bitbucketListQueries.at(-1).get('q'),'title ~ "Bitbucket fixture"');
  await bitbucket.getByRole('heading',{name:'Bitbucket fixture',exact:true}).waitFor();
  await bitbucket.getByRole('button',{name:'Close',exact:true}).click();
  assert.equal(pullRequests.length,0);
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewPulls','1'));
  await harness.send(gitId,'pull-link ' + pull);
  const pr = page.getByRole('dialog', { name:'Pull request review', exact:true });
  await pr.getByRole('heading', { name:'#42 Improve the editor' }).waitFor();
  const replayPage = await page.context().newPage();
  try {
    await replayPage.goto(page.url());
    await replayPage.getByRole('link',{name:'Inspect pull request',exact:true}).waitFor();
    await replayPage.locator('.ws-win.focus[data-s=""]').waitFor();
    assert.equal(await replayPage.getByRole('dialog',{name:'Pull request review',exact:true}).count(),0);
  } finally { await replayPage.close(); }
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewPulls',''));
  await pr.getByText('fixture summary', { exact:true }).waitFor();
  const prView = pr.getByLabel('Pull request view');
  const guideHead=prHead;
  duringCommitDraft=async()=>{prHead=history.ancestor;};
  await assert.rejects(harness.writePullGuide(gitId,pull,prBase+'.'+guideHead,AbortSignal.timeout(30_000)),/pull request changed/i);
  duringCommitDraft=undefined;
  prHead=guideHead;
  await prView.selectOption('guide');
  await pr.getByRole('button',{name:'Write guide',exact:true}).press('Enter');
  await pr.getByText('Inspect the second page behavior.',{exact:true}).waitFor();
  await restart();
  const savedGuide = await harness.readPullGuide(gitId,pull,prBase+'.'+prHead);
  assert.equal(savedGuide.guide.entries[0].path,'second.txt');
  assert.deepEqual(savedGuide.guide.entries[0].anchor,{side:'right',line:2});
  assert.equal(savedGuide.guide.entries[1].anchor,undefined);
  await prView.selectOption('');
  await prView.selectOption('guide');
  await pr.getByRole('button',{name:'Rewrite guide',exact:true}).waitFor();
  await pr.getByRole('button',{name:'Review second.txt at new line 2',exact:true}).press('Enter');
  await pr.getByText('+next page patch',{exact:true}).waitFor();
  const guidedLine=pr.locator('.ws-pull-target').filter({hasText:'+whitespace    fixture'});
  await guidedLine.waitFor();
  assert.equal(await guidedLine.evaluate(line=>line===document.activeElement),true);
  await pr.getByRole('button',{name:'Draft inline note',exact:true}).click();
  await pr.getByRole('textbox',{name:'Inline review note for second.txt:2 (added)',exact:true}).waitFor();
  await pr.locator('.ws-pull-editor').getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await prView.inputValue(),'files');
  await prView.selectOption('');
  await prView.selectOption('files');
  const firstViewed=pr.getByRole('checkbox',{name:'Viewed readme.txt',exact:true});
  const initialReviewRevision=prBase+'.'+prHead;
  await pr.getByText('readme.txt',{exact:true}).click();
  await pr.getByLabel('Changed line for review').selectOption({label:'+1 · fresh patch'});
  await pr.getByRole('button',{name:'Draft inline note',exact:true}).click();
  await pr.getByRole('textbox',{name:'Inline review note for readme.txt:1 (added)'}).fill('Check the editor fallback.');
  await pr.getByRole('button',{name:'Save draft',exact:true}).click();
  await pr.getByText('Check the editor fallback.',{exact:true}).waitFor();
  assert.equal((await harness.pullDrafts(gitId,pull)).drafts[0].line,1);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('Clipboard unavailable')); });
  await pr.getByRole('button',{name:'Copy current review'}).click();
  assert.equal(await pr.getByRole('textbox',{name:'Review text to copy'}).inputValue(),
    [pull,'Revision '+initialReviewRevision,'readme.txt:1 (added)\nCheck the editor fallback.'].join('\n\n'));
  await assert.rejects(harness.savePullDraft(gitId,pull,{revision:initialReviewRevision,page:1,path:'readme.txt',side:'right',line:2,
    text:'Invalid anchor'}),/changed line is unavailable/);
  await assert.rejects(harness.savePullDraft(gitId,pull,{revision:initialReviewRevision,page:1,path:'public.txt',side:'right',line:1,
    text:'Protected rename'}),/changed line is unavailable/);
  await firstViewed.check();
  await pr.getByText('1 of 1 files viewed on this page',{exact:true}).waitFor();
  assert.equal(await firstViewed.evaluate(input=>input.closest('details').open),false);
  await assert.rejects(harness.markPullFile(gitId,{link:pull,revision:initialReviewRevision,page:1,path:'public.txt',viewed:true}),/unavailable/);
  await pr.getByRole('button',{name:'Find in diff',exact:true}).click();
  const prFind = pr.getByRole('searchbox',{name:'Find in diff'});
  const prFindStatus = pr.getByRole('search',{name:'Find in diff'}).getByRole('status');
  await prFind.fill('PROTECTED_SENTINEL');
  await prFindStatus.getByText(/No matches.*Some patches unavailable or skipped/).waitFor();
  const searchedPages = pullRequests.filter(path=>path.endsWith('/files')).length;
  await prFind.fill('PATCH');
  await prFindStatus.getByText(/^1 of 2/).waitFor();
  await pr.getByText('+fresh patch', { exact:true }).waitFor();
  assert.equal(await pr.getByText('public.txt', { exact:true }).count(),0);
  await pr.getByText('Protected paths were excluded.', { exact:true }).waitFor();
  await prFind.press('Enter');
  await prFindStatus.getByText(/^2 of 2/).waitFor();
  await pr.getByText('+next page patch', {exact:true}).waitFor();
  const pullWhitespace = pr.getByRole('switch',{name:'Ignore whitespace',exact:true});
  await pullWhitespace.click();
  await pr.getByText('1 whitespace-only line change hidden',{exact:true}).waitFor();
  await pr.locator('pre [data-patch-row="4"]').waitFor({state:'hidden'});
  await pr.getByText('+next page patch',{exact:true}).waitFor();
  await prFind.fill('whitespace');
  await prFindStatus.getByText(/^No matches/).waitFor();
  await pullWhitespace.click();
  await prFindStatus.getByText(/^1 of 2/).waitFor();
  await prFind.fill('PATCH');
  await prFindStatus.getByText(/^1 of 2/).waitFor();
  await prFind.press('Enter');
  await pr.getByText('+next page patch',{exact:true}).waitFor();
  assert.equal(await pullRequests.filter(path=>path.endsWith('/files')).length,searchedPages);
  await prFind.press('Shift+Enter');
  await pr.getByText('+fresh patch', {exact:true}).waitFor();
  await pr.getByRole('button',{name:'Next',exact:true}).click();
  await pr.getByText('second.txt', {exact:true}).waitFor();
  await pr.getByRole('checkbox',{name:'Viewed second.txt',exact:true}).check();
  await pr.getByText('1 of 1 files viewed on this page',{exact:true}).waitFor();
  await prFindStatus.getByText(/^2 matches/).waitFor();
  await prFind.fill('next page');
  await prFindStatus.getByText(/^1 of 1/).waitFor();
  await pr.getByText('+next page patch', {exact:true}).waitFor();
  const reviewedHead = prHead;
  reviseDuringFileRead = history.ancestor;
  await pr.getByRole('button',{name:'Refresh',exact:true}).click();
  await pr.getByText('The pull request changed. Refresh the review.',{exact:true}).waitFor();
  assert.equal(await pr.getByText('second.txt',{exact:true}).count(),0);
  assert.equal(await pr.getByText('readme.txt',{exact:true}).count(),0);
  assert.equal(await pr.getByRole('button',{name:'Work on this pull request',exact:true}).isDisabled(),true);
  prHead = reviewedHead;
  await pr.getByRole('button',{name:'Refresh',exact:true}).click();
  await prFindStatus.getByText(/^1 of 1/).waitFor();
  await prView.selectOption('activity');
  await prFind.waitFor({state:'hidden'});
  await pr.getByText('Discussion', { exact:true }).waitFor();
  await pr.getByText('Looks good', { exact:true }).waitFor();
  await pr.getByText('Inline feedback', { exact:true }).waitFor();
  assert.equal(await pr.getByText('PROTECTED_INLINE', { exact:true }).count(),0);
  await prView.selectOption('checks');
  await pr.getByText('Unit tests · Success', { exact:true }).waitFor();
  await pr.getByText('External CI · Failure', { exact:true }).waitFor();
  prHead = editedReadmeAt = history.ancestor;
  assert.deepEqual(await harness.readPullGuide(gitId,pull,prBase+'.'+prHead),{guide:null,rewrite:true});
  await assert.rejects(harness.markPullFile(gitId,{link:pull,revision:initialReviewRevision,page:1,path:'readme.txt',viewed:false}),/pull request changed/i);
  const newReview=await harness.pullReview(gitId,pull,{section:'files',revision:prBase+'.'+prHead,page:1});
  const revisedReadme=newReview.files.find(file=>file.path==='readme.txt');
  assert.equal(revisedReadme.viewed,false);
  assert.equal(revisedReadme.changedSinceViewed,true);
  const unchangedPage=await harness.pullReview(gitId,pull,{section:'files',revision:prBase+'.'+prHead,page:2});
  assert.equal(unchangedPage.files.find(file=>file.path==='second.txt').viewed,true);
  await prView.selectOption('commits');
  await pr.getByText('The pull request changed. Refresh the review.', { exact:true }).waitFor();
  await pr.getByRole('button', { name:'Refresh', exact:true }).click();
  await pr.getByText(/Local fixture commit/).waitFor();
  await page.evaluate(()=>Helios.prefs.set('gitFileExpansion','expanded'));
  await prView.selectOption('files');
  await pr.getByText('Changed since viewed',{exact:true}).waitFor();
  assert.equal(await firstViewed.evaluate(input=>input.closest('details').open),true);
  await pr.getByText('+revised patch',{exact:true}).waitFor();
  await pr.getByRole('button',{name:'Next',exact:true}).click();
  const carriedViewed=pr.getByRole('checkbox',{name:'Viewed second.txt',exact:true});
  await carriedViewed.waitFor();
  assert.equal(await carriedViewed.isChecked(),true);
  assert.equal(await carriedViewed.evaluate(input=>input.closest('details').open),false);
  await page.evaluate(()=>Helios.prefs.set('gitFileExpansion',''));
  await prView.selectOption('commits');
  await pr.getByText('readme.txt:1 (added) · Earlier revision',{exact:true}).waitFor();
  assert.equal(await pr.getByRole('button',{name:'Copy current review'}).isDisabled(),true);
  await assert.rejects(harness.savePullDraft(gitId,pull,{revision:initialReviewRevision,page:1,path:'readme.txt',side:'right',line:1,
    text:'Outdated anchor'}),/pull request changed/i);
  await pr.getByRole('button', { name:'Review locally', exact:true }).click();
  await linkedReview.getByRole('status').filter({hasText:history.base.slice(0,12)}).waitFor();
  await linkedReview.getByRole('button', { name:'Close', exact:true }).click();
  await page.locator('dialog', { has:page.locator('h2', {hasText:/^Commit changes$/}) }).waitFor({state:'detached'});
  await sessionMenu.click();
  await page.getByRole('menuitem', { name:'Review GitHub pull request', exact:true }).click();
  const input = page.getByRole('dialog', { name:'Review GitHub pull request' });
  await input.getByRole('textbox', { name:'Pull request link' }).fill(pull);
  await input.getByRole('button', { name:'Review', exact:true }).click();
  await pr.getByRole('heading', { name:'#42 Improve the editor' }).waitFor();
  await pr.getByText('Review drafts',{exact:true}).click();
  await pr.getByText('Check the editor fallback.',{exact:true}).waitFor();
  await pr.getByRole('button',{name:'Delete draft for readme.txt:1 (added)'}).click();
  await pr.getByText('Draft deleted',{exact:true}).waitFor();
  assert.deepEqual(await harness.pullDrafts(gitId,pull),{drafts:[]});
  await prView.selectOption('files');
  await pr.getByText('Changed since viewed',{exact:true}).waitFor();
  await pr.getByRole('button',{name:'Draft inline note',exact:true}).click();
  await pr.getByRole('textbox',{name:'Inline review note for readme.txt:1 (removed)'}).fill('Please retain this behavior.');
  await pr.getByRole('button',{name:'Save draft',exact:true}).click();
  await pr.getByText('Please retain this behavior.',{exact:true}).waitFor();
  const noteFingerprints = (await harness.pullDrafts(gitId,pull)).drafts.map(draft=>draft.fingerprint);
  const revision = prBase+'.'+prHead;
  const reviewPayload = {link:pull,revision,event:'REQUEST_CHANGES',body:'Please adjust the fallback.',notes:noteFingerprints};
  const submitEndpoint = '/api/harness/sessions/'+gitId+'/pull/submit-review';
  const rejected = await page.evaluate(async ({endpoint,payload})=>{
    const response = await fetch(endpoint,{method:'POST',headers:{...Helios.auth.headers(),'content-type':'application/json',
      'x-helios-approver':'desktop'},body:JSON.stringify(payload)});
    return response.status;
  },{endpoint:submitEndpoint,payload:reviewPayload});
  assert.equal(rejected,403);
  assert.deepEqual(postedReviews,[]);
  await assert.rejects(harness.submitPullSubmission(gitId,{...reviewPayload,notes:[]},'passkey'),/Review drafts changed/);
  const oldHead = prHead;
  prHead = history.head;
  await assert.rejects(harness.submitPullSubmission(gitId,reviewPayload,'passkey'),/pull request changed/i);
  prHead = oldHead;
  assert.deepEqual(postedReviews,[]);
  await pr.getByLabel('Review outcome').selectOption('REQUEST_CHANGES');
  await pr.getByLabel('Review summary').fill(reviewPayload.body);
  await pr.getByRole('button',{name:'Submit review to GitHub',exact:true}).click();
  await pr.getByText('Review submitted to GitHub',{exact:true}).waitFor();
  assert.equal(await pr.getByRole('link',{name:'View submitted review'}).getAttribute('href'),pull+'#pullrequestreview-789');
  assert.deepEqual(postedReviews,[{commit_id:oldHead,event:'REQUEST_CHANGES',body:reviewPayload.body,
    comments:[{path:'readme.txt',line:1,side:'LEFT',body:'Please retain this behavior.'}]}]);
  assert.deepEqual(await harness.pullDrafts(gitId,pull),{drafts:[]});
  const uncertain = {...reviewPayload,body:'Check uncertain delivery.',event:'COMMENT',notes:[]};
  reviewStatus = 500;
  await assert.rejects(harness.submitPullSubmission(gitId,uncertain,'passkey'),/may have received/);
  await assert.rejects(harness.submitPullSubmission(gitId,uncertain,'passkey'),/may have been sent/);
  assert.equal(postedReviews.length,2);
  reviewStatus = 200;
  const reviewerPayload={link:pull,revision,reviewers:['review-person'],teams:['review-team']};
  const reviewerEndpoint=submitEndpoint.replace(/submit-review$/,'submit-reviewers');
  assert.equal(await page.evaluate(async ({endpoint,payload})=>(await fetch(endpoint,{method:'POST',
    headers:{...Helios.auth.headers(),'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify(payload)})).status,{endpoint:reviewerEndpoint,payload:reviewerPayload}),403);
  assert.ok(!postedReviewerRequests.length);
  await assert.rejects(harness.previewReviewerRequest(gitId,{...reviewerPayload,reviewers:['review-person extra']}),/without spaces/);
  prHead=history.head;
  await assert.rejects(harness.submitReviewerRequest(gitId,reviewerPayload,'passkey'),/pull request changed/i);
  prHead=oldHead;
  await pr.getByRole('button',{name:'Request reviewers',exact:true}).click();
  const reviewerDialog=page.getByRole('dialog',{name:'Request reviewers',exact:true});
  await reviewerDialog.getByLabel('GitHub usernames').fill('@Review-Person, review-person');
  await reviewerDialog.getByLabel('GitHub team slugs').fill('review-team');
  await reviewerDialog.getByRole('button',{name:'Confirm reviewer request'}).click();
  await pr.getByText('Review requested on GitHub',{exact:true}).waitFor();
  await pr.getByText('Awaiting review from @review-person, Team review-team',{exact:true}).waitFor();
  assert.deepEqual(postedReviewerRequests,[{reviewers:['review-person'],team_reviewers:['review-team']}]);
  assert.equal((await harness.submitReviewerRequest(gitId,reviewerPayload,'passkey')).state,'pending');
  assert.equal(postedReviewerRequests.length,1);
  const ambiguousReviewer={...reviewerPayload,reviewers:['other-person'],teams:[]};
  reviewerStatus=500;
  await assert.rejects(harness.submitReviewerRequest(gitId,ambiguousReviewer,'passkey'),/may have received/);
  await assert.rejects(harness.submitReviewerRequest(gitId,ambiguousReviewer,'passkey'),/may have been sent/);
  assert.equal(postedReviewerRequests.length,2);
  reviewerStatus=201;
  const replyPayload={link:pull,revision,comment:55,body:'I will update the fallback.'};
  const replyEndpoint=submitEndpoint.replace(/submit-review$/,'submit-reply');
  assert.equal(await page.evaluate(async ({endpoint,payload})=>(await fetch(endpoint,{method:'POST',
    headers:{...Helios.auth.headers(),'content-type':'application/json','x-helios-approver':'desktop'},
    body:JSON.stringify(payload)})).status,{endpoint:replyEndpoint,payload:replyPayload}),403);
  for(const comment of [56,59,61]){
    await assert.rejects(harness.submitReviewReply(gitId,{...replyPayload,comment},'passkey'),/comment is unavailable/);
  }
  prHead=history.head;
  await assert.rejects(harness.submitReviewReply(gitId,replyPayload,'passkey'),/pull request changed/i);
  prHead=oldHead;
  assert.equal(postedReviewReplies.length,0);
  await prView.selectOption('activity');
  await pr.getByText('Inline feedback',{exact:true}).waitFor();
  assert.equal(await pr.getByRole('button',{name:'Reply',exact:true}).count(),1);
  await pr.getByRole('button',{name:'Reply',exact:true}).click();
  const replyDialog=page.getByRole('dialog',{name:'Reply to review comment',exact:true});
  await replyDialog.getByRole('textbox',{name:'Reply'}).fill(replyPayload.body);
  await replyDialog.getByRole('button',{name:'Post reply',exact:true}).click();
  await pr.getByText('Reply posted',{exact:true}).waitFor();
  assert.equal(await pr.getByRole('link',{name:'Open reply on GitHub'}).getAttribute('href'),pull+'#discussion_r555');
  assert.deepEqual(postedReviewReplies,[{body:replyPayload.body}]);
  assert.equal((await harness.submitReviewReply(gitId,replyPayload,'passkey')).url,pull+'#discussion_r555');
  assert.equal(postedReviewReplies.length,1);
  replyStatus=500;
  const ambiguousReply={...replyPayload,body:'An uncertain reply.'};
  await assert.rejects(harness.submitReviewReply(gitId,ambiguousReply,'passkey'),/may have received/);
  await assert.rejects(harness.submitReviewReply(gitId,ambiguousReply,'passkey'),/may have been sent/);
  assert.equal(postedReviewReplies.length,2);
  replyStatus=201;
  const linkToChat=pr.getByRole('button',{name:'Link to this chat',exact:true});
  const unlinkFromChat=pr.getByRole('button',{name:'Unlink from this chat',exact:true});
  const eventsBeforeLink=harness.events(gitId);
  const checkoutBeforeLink=harness.get(gitId).cwd;
  await assert.rejects(harness.setPullLink(gitId,{link:pull,revision:prBase+'.'+history.head}),/pull request changed/i);
  await assert.rejects(harness.setPullLink(gitId,{link:'https://github.com/other/repo/pull/42',revision:prBase+'.'+prHead}),/different repository/i);
  await linkToChat.click();
  await unlinkFromChat.waitFor();
  assert.deepEqual(harness.get(gitId).pullRequest,{url:pull,revision:prBase+'.'+history.ancestor});
  assert.equal(harness.get(gitId).cwd,checkoutBeforeLink);
  assert.deepEqual(harness.events(gitId),eventsBeforeLink);

  // Worktree creation rechecks the reviewed revision and uses the PR head even when it is outside the current branch.
  const originalReadme = await readFile(join(checkout,'readme.txt'),'utf8');
  prHead = history.base;
  const workOn = pr.getByRole('button', { name:'Work on this pull request', exact:true });
  await workOn.click();
  const startPull = page.getByRole('dialog', { name:'Work on this pull request', exact:true });
  await expectBranch('feature/pr-42');
  await startPull.getByRole('button', { name:'Create worktree', exact:true }).click();
  await startPull.getByText('The pull request changed. Refresh the review.', { exact:true }).waitFor();
  await assert.rejects(readFile(join(dir,'pr-42','.git')), {code:'ENOENT'});
  await startPull.getByRole('button', {name:'Cancel',exact:true}).click();
  assert.deepEqual(downloads,[]);
  prHead = 'a'.repeat(40);
  await assert.rejects(harness.createPullSession(gitId, {link:pull,revision:prBase+'.'+prHead,name:'missing-pr'}), /Could not download/);
  await assert.rejects(readFile(join(dir,'missing-pr','.git')), {code:'ENOENT'});
  const forkRepo = join(dir,'pr-fork-fixture');
  await mkdir(forkRepo);
  git(forkRepo,'init','-q','-b','fixture');
  const forkHistory = await writeGitHistory(forkRepo,'feature',{'only-in-pr.txt':'from the fork\n'});
  packedHead = forkHistory.head;
  prPack = join(dir,'fixture-pr.pack');
  const githubGit = (cwd,args,input) => spawnSync('/usr/bin/git',['-C',cwd,...args],{
    input,env:{PATH:'/usr/bin:/bin',HOME:dir,GIT_CONFIG_NOSYSTEM:'1'}
  });
  const pack = githubGit(forkRepo,['pack-objects','--stdout','--revs'],packedHead+'\n');
  assert.equal(pack.status,0,pack.stderr.toString());
  await writeFile(prPack,pack.stdout);
  const localHead = () => githubGit(checkout,['cat-file','-t',packedHead]);
  assert.notEqual(localHead().status,0);
  const sourceIndex = await readFile(join(repo,'.git','worktrees','git-review-linked','index'));
  const sourceRefs = githubGit(checkout,['show-ref']).stdout;
  const actual = prHead = packedHead;
  reviseDuringFetch = history.ancestor;
  await assert.rejects(harness.createPullSession(gitId,{link:pull,revision:prBase+'.'+actual,name:'raced-pr'}), /pull request changed/i);
  await assert.rejects(readFile(join(dir,'raced-pr','.git')), {code:'ENOENT'});
  assert.notEqual(localHead().status,0,'a stale download is discarded before import');
  prHead = actual;
  await pr.getByRole('button', { name:'Refresh', exact:true }).click();
  await workOn.click();
  await startPull.getByRole('textbox', { name:'New branch name' }).fill('helios/pr-review');
  await startPull.getByRole('button', { name:'Create worktree', exact:true }).click();
  await page.locator('.ws-win.focus .ws-title').getByText('PR #42 · Improve the editor', { exact:true }).waitFor();
  await page.waitForFunction(id => Helios.current.page!==id,gitId);
  const reviewId = await page.evaluate(() => Helios.current.page);
  const reviewSession = harness.get(reviewId);
  const prFolder = join(await realpath(dir),'pr-42');
  assert.equal(reviewSession.cwd,prFolder);
  assert.deepEqual(reviewSession.pullRequest,{url:pull,revision:prBase+'.'+actual});
  assert.deepEqual(harness.events(reviewId),[]);
  const composer = page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true});
  assert.equal(await composer.inputValue(),`Review GitHub pull request #42 at commit ${actual}.\n${pull}`);
  assert.equal((await harness.gitChanges(reviewId)).branch,'helios/pr-review');
  assert.equal(await readFile(join(prFolder,'only-in-pr.txt'),'utf8'),'from the fork\n');
  assert.equal(githubGit(prFolder,['rev-parse','HEAD']).stdout.toString().trim(),actual);
  assert.deepEqual(downloads,['a'.repeat(40),actual,actual]);
  assert.deepEqual(await readFile(join(repo,'.git','worktrees','git-review-linked','index')),sourceIndex);
  assert.deepEqual(githubGit(checkout,['show-ref']).stdout.toString().split('\n').filter(line=>!line.endsWith(' refs/heads/helios/pr-review')).join('\n'),sourceRefs.toString());
  await assert.rejects(readFile(join(repo,'.git','FETCH_HEAD')), {code:'ENOENT'});
  const cached = await harness.createPullSession(gitId,{link:pull,revision:prBase+'.'+actual,name:'cached-pr'});
  assert.equal(githubGit(harness.get(cached.id).cwd,['rev-parse','HEAD']).stdout.toString().trim(),actual);
  assert.equal(downloads.length,3,'the same head can be reused without downloading it again');
  assert.equal(await readFile(join(checkout,'readme.txt'),'utf8'),originalReadme);
  await sessionMenu.click();
  await page.getByRole('menuitem', { name:'Review linked pull request', exact:true }).click();
  await pr.getByRole('heading', { name:'#42 Improve the editor' }).waitFor();
  const watcher = pr.getByRole('button',{name:'Watch pull request',exact:true});
  const stopWatching = pr.getByRole('button',{name:'Stop watching',exact:true});
  /* the toggle is live once the dialog's watch state has loaded; the dialog opens that load, so wait for it */
  const watchReady = () => page.waitForFunction(() => {
    const toggle = document.querySelector('dialog[open] [data-pull-watch]');
    return !!toggle && !toggle.hidden && !toggle.disabled;
  });
  const watchEndpoint = server.url+'/api/harness/sessions/'+reviewId+'/pull/watch';
  assert.equal((await fetch(watchEndpoint)).status,401);
  assert.equal((await fetch(watchEndpoint,{method:'POST',headers:{'content-type':'application/json'},body:'{"enabled":true}'})).status,403);
  const watchNotices = async()=> (await log.all()).filter(e=>e.type==='notify'&&e.by==='GitHub'&&e.link?.[1]===reviewId);
  await watchReady();
  await watcher.click();
  await stopWatching.waitFor();
  await until(()=>watchPolls>=2,'watch poll after baseline');
  assert.deepEqual(await watchNotices(),[],'watching starts without announcing existing activity');
  prCheck = 'failure'; prCommentCount = 1; prConflicted = true;
  await until(async()=> (await watchNotices()).length===1,'background pull request notification');
  const [update] = await watchNotices();
  assert.deepEqual(update.link,['chats',reviewId]);
  assert.match(update.detail,/New pull request comments.*Merge conflicts detected.*Checks failed/);
  const observed = watchPolls;
  await until(()=>watchPolls>=observed+2,'unchanged watch polls');
  assert.equal((await watchNotices()).length,1);
  await stopWatching.click();
  await watcher.waitFor();
  assert.equal((await harness.pullWatch(reviewId)).enabled,false);
  await watchReady();
  await watcher.click();
  await stopWatching.waitFor();
  await prView.selectOption('files');
  await pr.getByText('readme.txt', { exact:true }).click();
  await pr.getByRole('button', {name:'Ask Helios about this change',exact:true}).click();
  await page.locator('dialog', {has:page.locator('h2',{hasText:/^Pull request review$/})}).waitFor({state:'detached'});
  const prDraft = await composer.inputValue();
  assert.match(prDraft,/GitHub pull request #42 at commit/);
  assert.match(prDraft,/^> \+fresh patch$/m);
  assert.deepEqual(harness.events(reviewId),[]);
  const journal=await vault.resolve('System/Harness/'+reviewId+'.jsonl');
  const journalRows=(await readFile(journal,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  for(const row of journalRows){
    if(row.kind==='config'&&row.config.pullRequests){
      row.config.pullRequest=row.config.pullRequests[0];
      delete row.config.pullRequests;
    }
    if(row.kind==='pullWatch')delete row.link;
  }
  await writeFile(journal,journalRows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  await restart();
  assert.deepEqual(harness.get(reviewId).pullRequest,reviewSession.pullRequest);
  assert.equal((await harness.pullWatch(reviewId)).enabled,true);
  const migrated=(await readFile(journal,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  assert.ok(migrated.some(row=>row.kind==='config'&&row.config.pullRequests?.[0]?.url===pull));
  assert.ok(migrated.some(row=>row.kind==='pullWatch'&&row.link===pull));
  prMerged = true;
  await until(async()=>!(await harness.pullWatch(reviewId)).enabled,'merged pull request stops the watch');
  await until(async()=>(await watchNotices()).length===2,'merged pull request notification');
  assert.equal((await watchNotices()).at(-1).detail,'Pull request merged');
  await until(()=>harness.get(reviewId).settled,'chat settles after its watched pull request merges');
  assert.equal(harness.get(gitId).pullRequest.url,pull,'an existing chat keeps its attachment across restart');
  prMerged = false;
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),gitId);
  await sessionMenu.click();
  await page.getByRole('menuitem',{name:'Review linked pull request',exact:true}).click();
  await watchReady();
  await watcher.click();
  await stopWatching.waitFor();
  assert.equal((await harness.pullWatch(gitId)).enabled,true);
  // A notification refresh started before unlink must not paint the old link back onto the dialog.
  const delayedWatch = await page.evaluateHandle(async () => {
    const call = Helios.call, held = Promise.withResolvers();
    let refresh;
    Helios.call = (method, url, ...args) => {
      const result = call(method, url, ...args);
      if (method !== 'GET' || !url.includes('/pull/watch?')) return result;
      refresh = result;
      return held.promise;
    };
    try { Helios.emit('notify'); } finally { Helios.call = call; }
    if (!refresh) throw new Error('Expected a pull request watch refresh');
    const previous = await refresh;
    return () => held.resolve(previous);
  });
  await unlinkFromChat.click();
  await linkToChat.waitFor();
  await delayedWatch.evaluate(release => release());
  await delayedWatch.dispose();
  assert.equal(await linkToChat.isVisible(),true,'a late watch refresh cannot undo unlink');
  assert.deepEqual(await harness.pullWatch(gitId),{link:null,enabled:false});
  await harness.setPullLink(gitId,{link:pull,remove:true});
  await restart();
  assert.equal(harness.get(gitId).pullRequest,undefined);
  assert.deepEqual(harness.events(gitId),eventsBeforeLink);
  const alternatePull='https://github.com/fixture/sample/pull/43', latestRevision=prBase+'.'+prHead;
  await harness.setPullLink(gitId,{link:'https://github.com/Fixture/Sample/pull/43#discussion',revision:latestRevision});
  assert.equal(harness.get(gitId).pullRequest.url,alternatePull);
  await harness.setPullLink(gitId,{link:pull,revision:latestRevision});
  assert.deepEqual(harness.get(gitId).pullRequests.map(item=>item.url),[alternatePull,pull]);
  assert.deepEqual(await harness.pullWatch(gitId),{link:alternatePull,enabled:false});
  await Promise.all([harness.setPullWatch(gitId,true,alternatePull),harness.setPullWatch(gitId,true,pull)]);
  assert.equal((await harness.pullWatch(gitId,alternatePull)).enabled,true);
  assert.equal((await harness.pullWatch(gitId,pull)).enabled,true);
  await restart();
  await page.reload();
  await page.waitForFunction(()=>Helios.live&&Helios.workspace);
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),gitId);
  const pullPrompt = page.locator('.ws-win.focus .ws-dock textarea');
  await pullPrompt.fill('# Heading');
  assert.equal(await pullPrompt.getAttribute('aria-expanded'),'false');
  await pullPrompt.fill('> #43');
  assert.equal(await pullPrompt.getAttribute('aria-expanded'),'false');
  await pullPrompt.fill('#43');
  const pullSuggestions = page.getByRole('listbox',{name:'Pull request suggestions'});
  await pullSuggestions.getByRole('option',{name:/#43.*Second fixture PR/}).waitFor();
  await pullPrompt.press('Enter');
  assert.equal((await pullPrompt.inputValue()).trim(),alternatePull);
  const suggestionLink = page.locator('.ws-win.focus .ws-pull-reference');
  assert.equal(await suggestionLink.getAttribute('href'),alternatePull);
  assert.deepEqual(harness.get(gitId).pullRequests.map(item=>item.url),[alternatePull,pull]);
  await pullPrompt.fill('#');
  await pullSuggestions.getByRole('option',{name:/#42.*Improve the editor/}).waitFor();
  await pullPrompt.press('Escape');
  await pullSuggestions.waitFor({state:'hidden'});
  await pullPrompt.fill('');
  await sessionMenu.click();
  await page.getByRole('menuitem',{name:'Review linked pull requests',exact:true}).click();
  const linkedPulls=page.getByRole('dialog',{name:'Linked pull requests',exact:true});
  await linkedPulls.getByRole('button',{name:'Review PR #43',exact:true}).click();
  await pr.getByRole('heading',{name:'#43 Second fixture PR'}).waitFor();
  await stopWatching.waitFor();
  alternateComments++;
  await until(async()=>(await log.all()).some(e=>e.title==='GitHub PR #43 updated'&&e.link?.[1]===gitId),'notification for the alternate pull request');
  assert.equal((await harness.pullWatch(gitId,pull)).enabled,true);
  await unlinkFromChat.click();
  await linkToChat.waitFor();
  assert.deepEqual(harness.get(gitId).pullRequests.map(item=>item.url),[pull]);
  assert.equal((await harness.pullWatch(gitId,pull)).enabled,true);
  await harness.setPullWatch(gitId,false,pull);
  prHead=initialReviewRevision.slice(41);
  const readViewed = async page => (await harness.pullReview(gitId,pull,{section:'files',revision:initialReviewRevision,page})).files;
  assert.equal((await readViewed(1)).find(file=>file.path==='readme.txt').viewed,true);
  assert.equal((await readViewed(2)).find(file=>file.path==='second.txt').viewed,true);
  await harness.markPullFile(gitId,{link:pull,revision:initialReviewRevision,page:1,path:'readme.txt',viewed:false});
  assert.equal((await readViewed(1)).find(file=>file.path==='readme.txt').viewed,false);
  assert.equal((await readViewed(2)).find(file=>file.path==='second.txt').viewed,true);

  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),gitId);
  const openDeepReview=async url=>{
    await sessionMenu.click();
    await page.getByRole('menuitem',{name:'Review GitHub pull request',exact:true}).click();
    await input.getByRole('textbox',{name:'Pull request link'}).fill(url);
    await input.getByRole('button',{name:'Review',exact:true}).click();
    await pr.getByRole('heading',{name:'#42 Improve the editor'}).waitFor();
    assert.equal(await pr.getByRole('link',{name:'Open on GitHub',exact:true}).getAttribute('href'),url);
  };
  const secondHash = createHash('sha256').update('second.txt').digest('hex');
  const fileDeepLink=pull+'/files#diff-'+secondHash+'R1';
  await harness.send(gitId,'pull-link '+fileDeepLink);
  const deepLink=page.locator('.ws-win.focus').locator('a[href="'+fileDeepLink+'"]');
  await deepLink.click();
  await pr.locator('.ws-pull-target').filter({hasText:'+next page patch'}).waitFor();
  assert.equal(await prView.inputValue(),'files');
  const prLayout = pr.getByRole('radiogroup',{name:'Diff layout',exact:true});
  await prLayout.getByRole('radio',{name:'Side by side',exact:true}).click();
  await pr.locator('.ws-pull-target.ws-split-after').filter({hasText:'+next page patch'}).waitFor();
  await prLayout.getByRole('radio',{name:'Unified',exact:true}).click();
  await pr.locator('.ws-pull-target:not(.ws-split-after)').filter({hasText:'+next page patch'}).waitFor();
  await pullWhitespace.click();
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await openDeepReview(pull+'/files#diff-'+secondHash+'R2');
  await pr.locator('.ws-pull-target[data-patch-row="4"]').filter({hasText:'+whitespace fixture'}).waitFor();
  assert.equal(await pullWhitespace.getAttribute('aria-checked'),'true');
  await pullWhitespace.click();
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await openDeepReview(pull+'/commits/'+prBase);
  await pr.locator('.ws-pull-target').getByText(/Local fixture commit/).waitFor();
  assert.equal(await prView.inputValue(),'commits');
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await openDeepReview(pull+'/checks?check_run_id=121');
  await pr.locator('.ws-pull-target').filter({hasText:'Unit tests'}).waitFor();
  assert.equal(await prView.inputValue(),'checks');
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await openDeepReview(pull+'#discussion_r55');
  await pr.locator('.ws-pull-target').getByText('Inline feedback',{exact:true}).waitFor();
  assert.equal(await prView.inputValue(),'activity');
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  const protectedHash=createHash('sha256').update('.env').digest('hex');
  await openDeepReview(pull+'/files#diff-'+protectedHash+'R1');
  await pr.getByText(/The linked item was unavailable/).waitFor();
  assert.equal(await pr.getByText('PROTECTED_SENTINEL').count(),0);
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  const secondRepo=join(dir,'second-inbox-repository');
  await mkdir(secondRepo);
  git(secondRepo,'init','-q');
  git(secondRepo,'remote','add','origin','git@github.com:Fixture/Second.git');
  git(secondRepo,'remote','add','backup','https://github.com/fixture/second');
  const secondInboxSession=await harness.create({cwd:secondRepo,backend:'Local coder',mode:'default'});
  assert.equal((await fetch(server.url+'/api/harness/projects/github')).status,401);
  assert.deepEqual((await harness.githubInboxProjects()).projects.map(project=>project.repository),['fixture/sample','fixture/second']);
  await assert.rejects(harness.githubInboxPage(secondInboxSession.id,'fixture/sample',{kind:'pulls',state:'open',page:1,query:''}),/different repository/i);
  const inboxButton=page.locator('[data-add="ws-github-inbox"]');
  await inboxButton.click();
  const inbox=page.getByRole('dialog',{name:'GitHub inbox',exact:true});
  await inbox.getByRole('button',{name:'#42 Improve the editor',exact:true}).waitFor();
  await inbox.getByText(/GitHub could not find/).waitFor();
  await inbox.getByLabel('Involvement').selectOption('requested');
  await inbox.getByRole('button',{name:'#42 Improve the editor',exact:true}).waitFor();
  await inbox.getByText('No matching items.',{exact:true}).waitFor();
  assert.equal(inboxIdentityReads,1);
  assert.ok(inboxRequests.some(path=>new URL(path,'https://api.github.com').searchParams.get('q')==='repo:fixture/sample is:pr is:open review-requested:fixture-owner'));
  await inbox.getByRole('button',{name:'#42 Improve the editor',exact:true}).click();
  await pr.getByRole('heading',{name:'#42 Improve the editor'}).waitFor();
  await pr.getByRole('button',{name:'Close',exact:true}).click();
  await inboxButton.click();
  await inbox.getByLabel('Items').selectOption('issues');
  assert.equal(await inbox.getByLabel('Involvement').inputValue(),'');
  await inbox.getByRole('button',{name:'#2 Issue in the second project',exact:true}).waitFor();
  assert.equal(await inbox.getByText('PR disguised as issue').count(),0);
  await inbox.getByRole('button',{name:'Load more',exact:true}).click();
  await inbox.getByRole('button',{name:'#7 Keyboard bug',exact:true}).waitFor();
  assert.equal(inboxRequests.some(path=>path.includes('page=2')),true);
  await inbox.getByLabel('Repository').selectOption('fixture/sample');
  await inbox.getByLabel('Sort',{exact:false}).selectOption('created-asc');
  await inbox.getByRole('searchbox',{name:'Search GitHub'}).fill('keyboard');
  await inbox.getByRole('button',{name:'Search',exact:true}).click();
  await inbox.getByRole('button',{name:'#7 Keyboard bug',exact:true}).waitFor();
  assert.equal(await inbox.getByText('Off-project hit').count(),0);
  assert.ok(inboxRequests.some(path=>new URL(path,'https://api.github.com').searchParams.get('q')==='repo:fixture/sample is:issue is:open "keyboard"'));
  await inbox.getByLabel('Involvement').selectOption('assigned');
  await inbox.getByRole('button',{name:'#7 Keyboard bug',exact:true}).waitFor();
  assert.ok(inboxRequests.some(path=>{
    const query=new URL(path,'https://api.github.com').searchParams;
    return query.get('q')==='repo:fixture/sample is:issue is:open assignee:fixture-owner "keyboard"'
      &&query.get('sort')==='created'&&query.get('order')==='asc';
  }));
  await inbox.getByText('Saved views',{exact:true}).click();
  await inbox.getByLabel('View name').fill('Keyboard triage');
  await inbox.getByRole('button',{name:'Save current view'}).click();
  assert.equal(await inbox.getByLabel('Saved view',{exact:true}).inputValue(),'Keyboard triage');
  await inbox.getByRole('button',{name:'Close',exact:true}).click();
  await inboxButton.click();
  await inbox.getByRole('button',{name:'#7 Keyboard bug',exact:true}).waitFor();
  await inbox.getByRole('searchbox',{name:'Search GitHub'}).fill('different filter');
  await inbox.getByText('Saved views',{exact:true}).click();
  await inbox.getByLabel('Saved view',{exact:true}).selectOption('Keyboard triage');
  assert.equal(await inbox.getByRole('searchbox',{name:'Search GitHub'}).inputValue(),'keyboard');
  assert.equal(await inbox.getByLabel('Involvement').inputValue(),'assigned');
  assert.equal(await inbox.getByLabel('Sort',{exact:false}).inputValue(),'created-asc');
  await inbox.getByRole('button',{name:'#7 Keyboard bug',exact:true}).click();
  const issueDialog=page.getByRole('dialog',{name:'GitHub issue',exact:true});
  await issueDialog.getByRole('heading',{name:'#7 Keyboard bug'}).waitFor();
  await issueDialog.getByText('fixture',{exact:true}).waitFor();
  await issueDialog.getByText('I reproduced it.',{exact:true}).waitFor();
  const savedIssue='https://github.com/fixture/sample/issues/7';
  const issueChat=(await harness.githubInboxProjects()).projects.find(project=>project.repository==='fixture/sample').id;
  const issueEvents=harness.events(issueChat);
  await assert.rejects(harness.setGithubIssueLink(secondInboxSession.id,savedIssue,false),/different repository/i);
  await assert.rejects(harness.setGithubIssueLink(issueChat,pull,false),/Invalid GitHub issue link/);
  await issueDialog.getByRole('button',{name:'Link to project chat',exact:true}).click();
  await issueDialog.getByText('Issue linked',{exact:true}).waitFor();
  assert.deepEqual(harness.get(issueChat).githubIssues,[{url:savedIssue,title:'Keyboard bug'}]);
  assert.deepEqual((await harness.setGithubIssueLink(issueChat,'https://github.com/Fixture/Sample/issues/7#discussion',false)).githubIssues,
    harness.get(issueChat).githubIssues);
  await issueDialog.getByRole('button',{name:'Discuss in project chat'}).click();
  await issueDialog.waitFor({state:'detached'});
  assert.match(await page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true}).inputValue(),/https:\/\/github.com\/fixture\/sample\/issues\/7/);
  assert.deepEqual(harness.events(issueChat),issueEvents);
  await restart();
  assert.deepEqual(harness.get(issueChat).githubIssues,[{url:savedIssue,title:'Keyboard bug'}]);
  await page.reload(); await signedIn();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),issueChat);
  const issueChip=page.locator('.ws-win.focus').getByRole('button',{name:'Linked GitHub issues',exact:true});
  await issueChip.click();
  const linkedIssues=page.getByRole('dialog',{name:'Linked GitHub issues',exact:true});
  await linkedIssues.getByRole('button',{name:'Open issue #7',exact:true}).click();
  await issueDialog.getByRole('button',{name:'Unlink from project chat',exact:true}).waitFor();
  await issueDialog.getByRole('button',{name:'Close',exact:true}).click();
  await issueChip.click();
  await linkedIssues.getByRole('button',{name:'Unlink issue #7',exact:true}).click();
  await linkedIssues.getByText('No linked issues',{exact:true}).waitFor();
  assert.equal(harness.get(issueChat).githubIssues,undefined);
  await restart();
  assert.equal(harness.get(issueChat).githubIssues,undefined);
  await linkedIssues.getByRole('button',{name:'Close',exact:true}).click();
  const issueSource=harness.get(issueChat);
  const beforeIssueSessions=harness.list().length;
  await assert.rejects(harness.createGithubIssueSession(secondInboxSession.id,{link:savedIssue}),/different repository/i);
  await assert.rejects(harness.createGithubIssueSession(issueChat,{link:savedIssue,worktree:{name:'unsafe-issue',carryEdits:true}}),/clean checkout/i);
  assert.equal(harness.list().length,beforeIssueSessions);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const issueContainer=page.locator('dialog.dlg').filter({has:page.locator('h2').filter({hasText:/^GitHub issue$/})});
  const workDialog=page.getByRole('dialog',{name:'Work on this issue',exact:true});
  const startIssue=async()=>{
    await page.locator('.ws-win.focus [data-ws="menu"]').focus();
    assert.equal(await page.evaluate(({id,link})=>Helios.workspace.openGithubIssue(id,link),{id:issueChat,link:savedIssue}),true);
    await issueDialog.getByRole('button',{name:'Work on this issue',exact:true}).click();
    await workDialog.getByLabel('Checkout').waitFor();
  };
  const createIssueChat=async worktree=>{
    const response=page.waitForResponse(r=>r.url().endsWith('/pull/issue-session')&&r.request().method()==='POST');
    await workDialog.getByRole('button',{name:'Create project chat',exact:true}).click();
    const created=await response;
    assert.equal(created.status(),201,await created.text());
    assert.deepEqual(created.request().postDataJSON(),{link:savedIssue,...(worktree?{worktree}:{})});
    const {session:{id}}=await created.json();
    await issueContainer.waitFor({state:'detached'});
    await page.waitForFunction(id=>Helios.current.page===id,id);
    await page.locator('.ws-win.focus .ws-title').getByText('Issue #7 · Keyboard bug',{exact:true}).waitFor();
    const result=harness.get(id);
    assert.deepEqual(result.githubIssues,[{url:savedIssue,title:'Keyboard bug'}]);
    assert.deepEqual(harness.events(id),[]);
    assert.equal(await page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true}).inputValue(),
      'Investigate this GitHub issue and propose an approach.\n\n'+savedIssue);
    await page.locator('.ws-win.focus textarea:focus').waitFor();
    assert.equal(result.mode,issueSource.mode);
    assert.equal(result.sensitivity,issueSource.sensitivity);
    return result;
  };
  await startIssue();
  const directIssue=await createIssueChat();
  assert.equal(directIssue.cwd,issueSource.cwd);
  assert.equal(harness.get(issueChat).githubIssues,undefined);
  await startIssue();
  await workDialog.getByLabel('Checkout').selectOption('worktree');
  await workDialog.getByLabel('Worktree folder name').fill('issue-workspace-fixture');
  await expectBranch('feature/issue-workspace-fixture');
  const isolatedIssue=await createIssueChat({name:'issue-workspace-fixture',branch:'feature/issue-workspace-fixture'});
  assert.equal(isolatedIssue.cwd,join(dirname(issueSource.cwd),'issue-workspace-fixture'));
  assert.equal((await harness.gitChanges(isolatedIssue.id)).branch,'feature/issue-workspace-fixture');
  assert.equal(githubGit(isolatedIssue.cwd,['rev-parse','HEAD']).stdout.toString(),githubGit(issueSource.cwd,['rev-parse','HEAD']).stdout.toString());
  assert.equal(githubGit(isolatedIssue.cwd,['status','--porcelain']).stdout.toString(),'');
  await restart();
  for(const id of [directIssue.id,isolatedIssue.id])assert.equal(harness.get(id).githubIssues[0].url,savedIssue);

  // Review a staged snapshot, cancel once, then confirm it with the fixture passkey.
  const commitRepo = join(dir,'commit-fixture');
  await mkdir(commitRepo);
  git(commitRepo,'init','-q','-b','main');
  git(commitRepo,'config','user.name','Helios Fixture');
  git(commitRepo,'config','user.email','helios@example.test');
  const commitFile = join(commitRepo,'commit-me.txt');
  await writeFile(commitFile,'reviewed staged content\n');
  git(commitRepo,'add','--','commit-me.txt');
  await writeFile(commitFile,'working content\n');
  const {id:commitSession} = await harness.create({cwd:commitRepo,backend:'Local coder',mode:'default'});
  const commitURL = '/api/harness/sessions/'+commitSession+'/git';
  const previousGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = '/dev/null';
  try {
    duringCommitDraft=async()=>{
      git(commitRepo,'add','--','commit-me.txt');
    };
    await assert.rejects(harness.draftCommitMessage(commitSession),/Staged changes moved/);
    duringCommitDraft=undefined;
    await writeFile(commitFile,'reviewed staged content\n');
    git(commitRepo,'add','--','commit-me.txt');
    await writeFile(commitFile,'working content\n');
    const pending = await page.evaluate(url=>Helios.call('POST',url+'/preview-commit',{message:'Fixture commit'}),commitURL);
    await assert.rejects(page.evaluate(({url,revision})=>Helios.call('POST',url+'/submit-commit',{message:'Fixture commit',revision}),
      {url:commitURL,revision:pending.revision}),/Step-up required/);
    await closeAll();
    await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),commitSession);
    await proj.getByRole('button',{name:'Git changes'}).click();
    const openCommit = gitDialog.getByRole('button',{name:'Commit staged changes',exact:true});
    const commitDialog = page.getByRole('dialog',{name:'Commit staged changes',exact:true});
    await openCommit.click();
    await commitDialog.getByRole('button',{name:'Draft commit message',exact:true}).press('Enter');
    await commitDialog.getByText('Draft ready to edit',{exact:true}).waitFor();
    assert.equal(await commitDialog.getByRole('textbox',{name:'Commit message'}).inputValue(),'Draft staged update');
    assert.match(commitDraftInput,/\+reviewed staged content/);
    assert.doesNotMatch(commitDraftInput,/working content/);
    await assert.rejects(readFile(join(commitRepo,'.git/refs/heads/main')),{code:'ENOENT'});
    await commitDialog.getByRole('textbox',{name:'Commit message'}).fill('Fixture commit');
    await commitDialog.getByRole('button',{name:'Review commit',exact:true}).click();
    await commitDialog.getByText('commit-me.txt',{exact:true}).waitFor();
    await commitDialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await assert.rejects(readFile(join(commitRepo,'.git/refs/heads/main')),{code:'ENOENT'});
    await openCommit.click();
    assert.equal(await commitDialog.getByRole('textbox',{name:'Commit message'}).inputValue(),'Fixture commit');
    await commitDialog.getByRole('button',{name:'Review commit',exact:true}).click();
    await commitDialog.getByRole('button',{name:'Create commit',exact:true}).click();
    await commitDialog.waitFor({state:'detached'});
    assert.match(await readFile(join(commitRepo,'.git/refs/heads/main'),'utf8'),/^[0-9a-f]{40}\n$/);
    assert.equal(await readFile(commitFile,'utf8'),'working content\n');
    await gitDialog.getByRole('button',{name:'Close',exact:true}).click();
  } finally {
    if (previousGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previousGlobalConfig;
  }

  // Push the checked-out branch to a configured fork, then create a draft pull request.
  const publication = join(dir,'pr-creation-fixture');
  await mkdir(publication);
  git(publication,'init','-q','-b','topic/test');
  await mkdir(join(publication,'.git/refs/heads/topic'));
  const publicationHistory = await writeGitHistory(publication,'topic/test');
  creationBase=publicationHistory.base;
  git(publication,'remote','add','upstream','https://github.com/fixture/publication.git');
  git(publication,'remote','add','origin','git@github.com:fork/publication.git');
  const {id:publicationId}=await harness.create({cwd:publication,backend:'Local coder',mode:'default'});
  const publicationApi='/api/harness/sessions/'+publicationId+'/pull/';
  const draft={repository:'fixture/publication',headRepository:'fork/publication',base:'',title:'Publish fixture',body:'Fixture summary',draft:true};
  const previewPublication=input=>page.evaluate(({api,input})=>Helios.call('POST',api+'preview-creation',input),{api:publicationApi,input});
  await assert.rejects(previewPublication(draft),/push the current local commit/i);
  await closeAll();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),publicationId);
  await proj.getByRole('button',{name:'Git changes'}).click();
  // Preview and publish one branch against the test transport, then confirm it is up to date.
  expectedPushHead=publicationHistory.head;
  const pushApi='/api/harness/sessions/'+publicationId+'/git/';
  const pushPreview=await page.evaluate(api=>Helios.call('POST',api+'preview-push',{repository:'fork/publication'}),pushApi);
  assert.equal(pushPreview.previous,null);
  assert.equal(pushPreview.upToDate,false);
  await assert.rejects(page.evaluate(({api,revision})=>Helios.call('POST',api+'submit-push',{repository:'fork/publication',revision}),
    {api:pushApi,revision:pushPreview.revision}),/step-up required/i);
  assert.equal(pushRequests,0);
  await gitDialog.getByRole('button',{name:'Push branch',exact:true}).click();
  const pushDialog=page.getByRole('dialog',{name:'Push branch',exact:true});
  await pushDialog.getByLabel('Repository').selectOption('fork/publication');
  await pushDialog.getByRole('button',{name:'Review push',exact:true}).click();
  await pushDialog.getByText('fork/publication:topic/test',{exact:true}).waitFor();
  await pushDialog.getByRole('button',{name:'Push branch',exact:true}).click();
  assert.equal(await pushDialog.getByRole('link',{name:'Open on GitHub'}).getAttribute('href'),
    'https://github.com/fork/publication/commit/'+expectedPushHead);
  assert.equal(pushRequests,1);
  await pushDialog.getByRole('button',{name:'Close',exact:true}).click();
  await gitDialog.getByRole('button',{name:'Push branch',exact:true}).click();
  await pushDialog.getByLabel('Repository').selectOption('fork/publication');
  await pushDialog.getByRole('button',{name:'Review push',exact:true}).click();
  await pushDialog.getByText('Branch is already up to date.',{exact:true}).waitFor();
  assert.equal(pushRequests,1);
  await pushDialog.getByRole('button',{name:'Close',exact:true}).click();

  await assert.rejects(previewPublication({...draft,repository:'unrelated/repo'}),/configured as remotes/i);
  const reviewed=await previewPublication(draft);
  const publishWithoutStep=()=>page.evaluate(({api,draft,revision})=>Helios.call('POST',api+'submit-creation',{...draft,revision}),
    {api:publicationApi,draft,revision:reviewed.revision});
  await assert.rejects(publishWithoutStep(),/step-up required/i);
  assert.equal(createdPulls.length,0);
  duringCommitDraft=async()=>{ creationBase=publicationHistory.ancestor; };
  await assert.rejects(harness.draftPullCreation(publicationId,{
    repository:draft.repository,headRepository:draft.headRepository,base:draft.base
  },AbortSignal.timeout(30_000)),/branches or draft changed/i);
  duringCommitDraft=undefined;
  creationBase=publicationHistory.base;
  await gitDialog.getByRole('button',{name:'Create pull request',exact:true}).click();
  const createPull=page.getByRole('dialog',{name:'Create pull request',exact:true});
  await createPull.getByLabel('Source repository').selectOption(draft.headRepository);
  await createPull.getByLabel('Target repository').selectOption(draft.repository);
  await createPull.getByRole('button',{name:'Draft pull request',exact:true}).press('Enter');
  await createPull.getByText('Draft ready to edit',{exact:true}).waitFor();
  assert.equal(await createPull.getByLabel('Title',{exact:true}).inputValue(),'Draft PR title');
  assert.equal(await createPull.getByLabel('Description',{exact:true}).inputValue(),'Draft PR description');
  assert.match(commitDraftInput,/\+branch-only version/);
  assert.doesNotMatch(commitDraftInput,/base-only version/);
  assert.equal(createdPulls.length,0);
  await createPull.getByLabel('Title',{exact:true}).fill(draft.title);
  await createPull.getByLabel('Description',{exact:true}).fill(draft.body);
  await createPull.getByLabel('Create as draft').check();
  await createPull.getByRole('button',{name:'Review pull request'}).click();
  await createPull.getByText('fork/publication:topic/test → fixture/publication:main',{exact:true}).waitFor();
  await createPull.getByRole('button',{name:'Create draft PR'}).click();
  assert.equal(await createPull.getByRole('link',{name:'Open on GitHub'}).getAttribute('href'),'https://github.com/fixture/publication/pull/88');
  const repeated=await page.evaluate(async ({api,input})=>Helios.call('POST',api+'submit-creation',input,{'X-Helios-StepUp':await Helios.auth.stepUp()}),
    {api:publicationApi,input:{revision:reviewed.revision,draft:true,body:draft.body,title:draft.title,base:'main',
      headRepository:draft.headRepository,repository:draft.repository}});
  assert.equal(repeated.url,'https://github.com/fixture/publication/pull/88');
  assert.deepEqual(createdPulls,[{title:draft.title,body:draft.body,base:'main',head:'fork:topic/test',draft:true,head_repo:'publication'}]);
  await createPull.getByRole('button',{name:'Close',exact:true}).click();

  await gitDialog.getByRole('button',{name:'Close',exact:true}).click();

  // Merge the published pull request after review, with GitHub pinning the head commit.
  const mergeInput={link:repeated.url,revision:creationBase+'.'+creationHead,method:'squash'};
  const mergePreview=input=>page.evaluate(({api,input})=>Helios.call('POST',api+'preview-merge',input),{api:publicationApi,input});
  await assert.rejects(mergePreview(mergeInput),/only open pull requests/i);
  publicationDraft=false;
  const approvedMerge=await mergePreview(mergeInput);
  const mergeRequest={...mergeInput,confirmation:approvedMerge.confirmation};
  await assert.rejects(page.evaluate(({api,input})=>Helios.call('POST',api+'submit-merge',input),{api:publicationApi,input:mergeRequest}),/step-up required/i);
  publicationBase='another-base';
  await assert.rejects(page.evaluate(async ({api,input})=>Helios.call('POST',api+'submit-merge',input,{'X-Helios-StepUp':await Helios.auth.stepUp()}),
    {api:publicationApi,input:mergeRequest}),/review the merge again/i);
  assert.equal(submittedMerges.length,0);
  publicationBase='main';
  await harness.send(publicationId,'pull-link '+repeated.url);
  await proj.getByRole('link',{name:'Inspect pull request'}).click();
  const publicationReview=page.getByRole('dialog',{name:'Pull request review',exact:true});
  await publicationReview.getByRole('button',{name:'Merge pull request',exact:true}).click();
  const mergeDialog=page.getByRole('dialog',{name:'Merge pull request',exact:true});
  await mergeDialog.getByLabel('Merge method').selectOption('squash');
  await mergeDialog.getByRole('button',{name:'Review merge',exact:true}).click();
  await mergeDialog.getByText('topic/test → main',{exact:true}).waitFor();
  await mergeDialog.getByRole('button',{name:'Merge pull request',exact:true}).click();
  await mergeDialog.getByText('Pull request merged · '+mergeCommit.slice(0,12),{exact:true}).waitFor();
  await mergeDialog.getByRole('button',{name:'Close',exact:true}).click();
  await publicationReview.getByText(/^Merged · /).waitFor();
  assert.deepEqual(submittedMerges,[{sha:creationHead,merge_method:'squash'}]);
  await publicationReview.getByRole('button',{name:'Close',exact:true}).click();

  // Restore a saved snapshot in the same session with an independently saved recovery checkpoint.
  const restoreRepo=join(dir,'restore-fixture');
  await mkdir(restoreRepo);
  git(restoreRepo,'init','-q','-b','main');
  const restoreHistory=await writeGitHistory(restoreRepo,'main');
  git(restoreRepo,'read-tree',restoreHistory.head);
  git(restoreRepo,'checkout-index','-a');
  const restoreFile=join(restoreRepo,'readme.txt');
  await writeFile(restoreFile,'saved working file\n');
  const {id:restoreId}=await harness.create({cwd:restoreRepo,backend:'Local coder',mode:'default'});
  const {turnId:restoreTurn}=await harness.send(restoreId,'Remember the restore fixture');
  await until(()=>harness.events(restoreId).some(e=>e.turnId===restoreTurn&&e.t==='done')&&harness.get(restoreId).state==='idle','restore fixture completed');
  const restoreSaved=await harness.saveCheckpoint(restoreId,'Saved working state');
  await writeFile(join(restoreRepo,'.git/refs/heads/main'),restoreHistory.base+'\n');
  git(restoreRepo,'read-tree',restoreHistory.base);
  git(restoreRepo,'checkout-index','-af');
  await writeFile(restoreFile,'working after checkpoint\n');
  await writeFile(join(restoreRepo,'later.txt'),'file to recover\n');
  const restoreEvents=harness.events(restoreId).length;
  const restoreEndpoint='/api/harness/sessions/'+restoreId+'/git/';
  const restorePreview=await page.evaluate(({api,checkpoint})=>Helios.call('POST',api+'preview-restore',{checkpoint}),
    {api:restoreEndpoint,checkpoint:restoreSaved.id});
  assert.equal(restorePreview.currentCommit,restoreHistory.base);
  assert.deepEqual(restorePreview.stagedPaths,['readme.txt']);
  await assert.rejects(page.evaluate(({api,input})=>Helios.call('POST',api+'submit-restore',input),
    {api:restoreEndpoint,input:{checkpoint:restoreSaved.id,revision:restorePreview.revision}}),/step-up required/i);
  await closeAll();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'focus'),restoreId);
  await sessionMenu.click();
  await page.getByRole('menuitem',{name:'Checkpoints',exact:true}).click();
  await checkpoints.getByRole('button',{name:'Restore Saved working state here',exact:true}).click();
  const confirmRestore=page.getByRole('dialog',{name:'Restore checkpoint here',exact:true});
  await confirmRestore.getByText('later.txt',{exact:true}).waitFor();
  await confirmRestore.getByText('· Staged after restore',{exact:true}).waitFor();
  await confirmRestore.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await readFile(restoreFile,'utf8'),'working after checkpoint\n');
  await checkpoints.getByRole('button',{name:'Restore Saved working state here',exact:true}).click();
  await confirmRestore.getByRole('button',{name:'Restore here',exact:true}).click();
  await confirmRestore.waitFor({state:'detached'});
  await checkpoints.getByText('Before restoring Saved working state',{exact:true}).waitFor();
  assert.equal(await readFile(restoreFile,'utf8'),'saved working file\n');
  await assert.rejects(readFile(join(restoreRepo,'later.txt')),{code:'ENOENT'});
  assert.equal(harness.events(restoreId).length,restoreEvents);
  assert.equal((await harness.gitChanges(restoreId)).branch,'main');
  assert.equal(await readFile(join(restoreRepo,'.git/refs/heads/main'),'utf8'),restoreHistory.base+'\n');
  assert.match((await harness.gitChanges(restoreId,{path:'readme.txt',kind:'staged'})).patch,/^\+branch-only version$/m);
  await checkpoints.getByRole('button',{name:'Cancel',exact:true}).click();
  await checkpoints.waitFor({state:'detached'});

  // Initialize Git from an existing project chat, then stage the first file.
  const initRepo = await realpath(await mkdtemp(join(dir,'initialize-git-')));
  await writeFile(join(initRepo,'hello.txt'),'Existing project file\n');
  const {id:initId} = await harness.create({cwd:initRepo,backend:'Local coder',mode:'default'});
  const initURL = '/api/harness/sessions/'+initId+'/git';
  const {revision:initRevision} = await page.evaluate(url=>Helios.call('POST',url+'/preview-init',{}),initURL);
  await assert.rejects(page.evaluate(({url,revision})=>Helios.call('POST',url+'/submit-init',{revision}),
    {url:initURL,revision:initRevision}),/step-up required/i);
  await page.evaluate(()=>Helios.navigate('chats','start'));
  await page.locator('#main-scroll .ws-root').waitFor();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),initId);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Git changes',exact:true}).click();
  const initReview=page.getByRole('dialog',{name:'Git changes',exact:true});
  const initButton=initReview.getByRole('button',{name:'Initialize Git',exact:true});
  const initDialog=page.getByRole('dialog',{name:'Initialize Git',exact:true});
  await initButton.click();
  await initDialog.getByText(initRepo,{exact:true}).waitFor();
  await initDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await initDialog.waitFor({state:'detached'});
  await assert.rejects(readFile(join(initRepo,'.git/HEAD')),{code:'ENOENT'});
  await initButton.click();
  await initDialog.getByRole('button',{name:'Initialize Git',exact:true}).click();
  await initDialog.waitFor({state:'detached'});
  await initReview.getByText('hello.txt',{exact:true}).waitFor();
  assert.equal(await readFile(join(initRepo,'.git/HEAD'),'utf8'),'ref: refs/heads/main\n');
  assert.equal(await readFile(join(initRepo,'hello.txt'),'utf8'),'Existing project file\n');
  assert.equal(await initButton.count(),0);
  await initReview.locator('summary',{hasText:'hello.txt'}).click();
  await initReview.getByRole('button',{name:'Stage file',exact:true}).click();
  await initReview.getByRole('button',{name:'Commit staged changes',exact:true}).waitFor();
  await initReview.getByRole('button',{name:'Close',exact:true}).click();
  await initReview.waitFor({state:'detached'});

  // Publish one committed branch to GitHub and keep a newly created origin if its push fails.
  async function preparePublication(name) {
    const cwd=await realpath(await mkdtemp(join(dir,name+'-')));
    const init=spawnSync('/usr/bin/git',['-C',cwd,'init','-q','-b','main'],{env:{PATH:'/usr/bin:/bin',HOME:dir,GIT_CONFIG_NOSYSTEM:'1'}});
    assert.equal(init.status,0);
    const {head}=await writeGitHistory(cwd,'main');
    await writeFile(join(cwd,'uncommitted.txt'),'This file remains local\n');
    const {id}=await harness.create({cwd,backend:'Local coder',mode:'default'});
    const url='/api/harness/sessions/'+id+'/git/';
    const preview=await page.evaluate(({url,name})=>Helios.call('POST',url+'preview-publish',{name,private:true}),{url,name});
    assert.equal(preview.head,head);
    assert.equal(preview.repository,'fixture/'+name);
    assert.equal(publications.has(name),false);
    return {cwd,head,id,url,preview};
  }
  const ready=await preparePublication('publish-complete');
  publishHead=ready.head;
  await assert.rejects(harness.submitPublish(ready.id,'publish-complete',false,ready.preview.revision,'passkey'),/review it again/i);
  await assert.rejects(page.evaluate(({url,revision})=>Helios.call('POST',url+'submit-publish',{name:'publish-complete',private:true,revision}),
    {url:ready.url,revision:ready.preview.revision}),/step-up required/i);
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),ready.id);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Git changes',exact:true}).click();
  const publishReview=page.getByRole('dialog',{name:'Git changes',exact:true});
  await publishReview.getByRole('button',{name:'Publish to GitHub',exact:true}).click();
  const publishDialog=page.getByRole('dialog',{name:'Publish to GitHub',exact:true});
  assert.equal(await publishDialog.getByLabel('Visibility').inputValue(),'private');
  await publishDialog.getByRole('textbox',{name:'Repository name'}).fill('publish-complete');
  await publishDialog.getByRole('button',{name:'Review publication',exact:true}).click();
  await publishDialog.getByText('fixture/publish-complete (Private)',{exact:true}).waitFor();
  assert.equal(publications.size,0);
  await publishDialog.getByRole('button',{name:'Publish to GitHub',exact:true}).click();
  assert.equal(await publishDialog.getByRole('link',{name:'Open on GitHub'}).getAttribute('href'),'https://github.com/fixture/publish-complete');
  assert.deepEqual(publications.get('publish-complete'),{private:true,head:ready.head});
  assert.match(await readFile(join(ready.cwd,'.git/config'),'utf8'),/https:\/\/github\.com\/fixture\/publish-complete\.git/);
  assert.equal(await readFile(join(ready.cwd,'uncommitted.txt'),'utf8'),'This file remains local\n');
  await publishDialog.getByRole('button',{name:'Close',exact:true}).click();
  await publishDialog.waitFor({state:'detached'});
  assert.equal(await publishReview.getByRole('button',{name:'Publish to GitHub',exact:true}).count(),0);
  await publishReview.getByRole('button',{name:'Close',exact:true}).click();
  await publishReview.waitFor({state:'detached'});

  const rejectedPublication=await preparePublication('publish-rejected');
  publishHead=rejectedPublication.head;
  const partialPublication=await harness.submitPublish(rejectedPublication.id,'publish-rejected',true,rejectedPublication.preview.revision,'passkey');
  assert.match(partialPublication.warning,/Push branch/);
  assert.deepEqual(publications.get('publish-rejected'),{private:true,head:null});
  assert.deepEqual((await harness.pushOptions(rejectedPublication.id)).repositories,['fixture/publish-rejected']);

  // Start two independent worktree chats without closing the new-session draft.
  const backgroundRepo=await realpath(await mkdtemp(join(dir,'background-project-')));
  const backgroundGit=spawnSync('/usr/bin/git',['-C',backgroundRepo,'init','-q','-b','main'],{
    env:{PATH:'/usr/bin:/bin',HOME:dir,GIT_CONFIG_NOSYSTEM:'1'}
  });
  assert.equal(backgroundGit.status,0);
  const backgroundHistory=await writeGitHistory(backgroundRepo,'main');
  await writeFile(join(backgroundRepo,'.git/refs/heads/review'),backgroundHistory.ancestor+'\n');
  await writeFile(join(backgroundRepo,'.git/refs/remotes/origin/HEAD'),'ref: refs/remotes/origin/main\n');
  await page.evaluate(()=>Helios.navigate('chats','start'));
  await page.waitForFunction(()=>Helios.current.section==='chats');
  const beforeBackground=await page.evaluate(()=>Helios.current.page);
  await page.evaluate(folder=>Helios.workspace.newProject(folder),backgroundRepo);
  const backgroundSetup=page.getByRole('dialog',{name:'New session',exact:true});
  const backgroundMessage=backgroundSetup.getByRole('textbox',{name:'First message draft',exact:true});
  const startBackground=backgroundSetup.getByRole('button',{name:'Start in background',exact:true});
  const backgroundCheckout=backgroundSetup.locator('[name=checkout]'), backgroundModel=backgroundSetup.locator('[name=backend]'),
    backgroundMode=backgroundSetup.locator('[name=mode]');
  await backgroundCheckout.selectOption('worktree');
  await backgroundModel.selectOption('Local general');
  await backgroundMode.selectOption('plan');
  const backgroundBase=backgroundSetup.locator('[name=worktreeStart]');
  await backgroundBase.locator('option[value="refs/remotes/origin/main"]').waitFor({state:'attached'});
  assert.equal(await backgroundBase.locator('option[value="refs/remotes/origin/HEAD"]').count(),0);
  await backgroundBase.selectOption('refs/heads/review');
  const plainProject=await realpath(await mkdtemp(join(dir,'background-plain-')));
  const backgroundFolder=backgroundSetup.locator('[name=cwd]');
  await backgroundFolder.fill(plainProject);
  await backgroundSetup.getByText('Open a Git checkout to choose a starting branch.',{exact:true}).waitFor();
  assert.equal(await backgroundBase.inputValue(),'HEAD');
  assert.equal(await backgroundBase.locator('option[value="refs/heads/review"]').count(),0);
  await backgroundFolder.fill(backgroundRepo);
  await backgroundBase.locator('option[value="refs/remotes/origin/main"]').waitFor({state:'attached'});
  const carryBackground=backgroundSetup.locator('[name=carryEdits]');
  await carryBackground.check();
  await backgroundBase.selectOption('refs/remotes/origin/main');
  assert.equal(await carryBackground.isDisabled(),true);
  await backgroundSetup.locator('[name=worktreeName]').fill('../invalid');
  const firstTask='Plan the first background task', secondTask='Plan the second background task';
  await backgroundMessage.fill(firstTask);
  await startBackground.click();
  await backgroundSetup.getByRole('alert').filter({hasText:'Invalid worktree folder name'}).waitFor();
  assert.equal(await backgroundMessage.inputValue(),firstTask);
  assert.equal(harness.list().some(row=>row.title===firstTask),false);
  await backgroundSetup.locator('[name=worktreeName]').fill('');
  backgroundGate=gate();
  await backgroundMessage.press(process.platform==='darwin'?'Meta+Enter':'Control+Enter');
  await backgroundSetup.getByRole('button',{name:'Open started chat',exact:true}).waitFor();
  assert.equal(await backgroundMessage.inputValue(),'');
  assert.equal(await page.evaluate(()=>Helios.current.page),beforeBackground);
  assert.equal(await backgroundMode.inputValue(),'plan');
  assert.equal(await backgroundCheckout.inputValue(),'worktree');
  assert.equal(await backgroundModel.inputValue(),'Local general');
  assert.equal(await backgroundBase.inputValue(),'refs/remotes/origin/main');
  const firstStarted=harness.list().find(row=>row.title===firstTask);
  assert.ok(firstStarted);
  assert.equal(firstStarted.projectRoot,backgroundRepo);
  assert.notEqual(harness.get(firstStarted.id).state,'idle');
  await backgroundMessage.fill(secondTask);
  await startBackground.click();
  await until(()=>harness.list().some(row=>row.title===secondTask),'second background chat started');
  const secondStarted=harness.list().find(row=>row.title===secondTask);
  assert.equal(secondStarted.projectRoot,backgroundRepo);
  assert.notEqual(secondStarted.cwd,firstStarted.cwd);
  for (const session of [firstStarted,secondStarted]) {
    assert.equal(session.mode,'plan');
    assert.equal(harness.events(session.id).filter(event=>event.t==='user').length,1);
    assert.match(await readFile(join(session.cwd,'.git'),'utf8'),/^gitdir: /);
    assert.equal(await readFile(join(session.cwd,'readme.txt'),'utf8'),'base-only version\n');
  }
  assert.equal(await readFile(join(backgroundRepo,'.git/HEAD'),'utf8'),'ref: refs/heads/main\n');
  assert.equal(await readFile(join(backgroundRepo,'.git/refs/heads/main'),'utf8'),backgroundHistory.head+'\n');
  assert.notEqual(harness.get(firstStarted.id).state,'idle');
  const workingGroup = page.locator(`[data-key="chats/working-sessions:${backgroundRepo}"]`);
  const workingRows = workingGroup.locator('xpath=..').locator('.t-gbody');
  await workingRows.locator(`[data-page="${firstStarted.id}"]`).waitFor({state:'attached'});
  await workingRows.locator(`[data-page="${secondStarted.id}"]`).waitFor({state:'attached'});
  assert.equal(await workingGroup.getAttribute('aria-expanded'),'false');
  await page.evaluate(()=>Helios.prefs.set('workingGroup',''));
  await workingGroup.waitFor({state:'detached'});
  await page.evaluate(()=>Helios.prefs.set('workingGroup','1'));
  await workingGroup.waitFor({state:'attached'});
  backgroundGate.open();
  await workingGroup.waitFor({state:'detached'});
  await backgroundSetup.locator('[name=firstMessage]:enabled').waitFor();
  await backgroundSetup.getByRole('button',{name:'Open started chat',exact:true}).click();
  await page.waitForFunction(id=>Helios.current.page===id,secondStarted.id);
  await backgroundSetup.waitFor({state:'detached'});

  // Compare models from one draft, with an independent checkout for each session.
  const compareTask='Compare the same implementation task';
  await page.evaluate(folder=>Helios.workspace.newProject(folder),backgroundRepo);
  const compareSetup=page.getByRole('dialog',{name:'New session',exact:true});
  await compareSetup.locator('[name=checkout]').selectOption('worktree');
  const compareBase=compareSetup.locator('[name=worktreeStart]');
  await compareBase.locator('option[value="refs/remotes/origin/main"]').waitFor({state:'attached'});
  await compareBase.selectOption('refs/remotes/origin/main');
  await compareSetup.locator('[name=backend]').selectOption('Local general');
  await compareSetup.locator('[data-compare-toggle]').click();
  await compareSetup.locator('[data-compare-rows] [data-compare-backend]').selectOption('Claude');
  await compareSetup.locator('[data-compare-version]').fill('sonnet');
  await compareSetup.getByRole('textbox',{name:'First message draft',exact:true}).fill(compareTask);
  await page.route('**/api/harness/projects/compare-models',async route=>{
    const input=route.request().postDataJSON();
    const response=await route.fetch({postData:JSON.stringify({...input,models:[input.models[0]]})});
    const result=await response.json();
    await route.fulfill({response,json:{...result,results:[...result.results,{...input.models[1],error:'Fixture start failed'}]}});
  },{times:1});
  const compareResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/harness/projects/compare-models'));
  await compareSetup.getByRole('button',{name:'Start comparison',exact:true}).click();
  const compared=await compareResponse;
  assert.equal(compared.status(),200);
  const compareInput=compared.request().postDataJSON();
  assert.equal(compareInput.firstMessage,compareTask);
  assert.equal(compareInput.worktree.start,'refs/remotes/origin/main');
  assert.deepEqual(compareInput.models.map(model=>model.backend),['Local general','Claude']);
  assert.equal(compareInput.models[1].model,'sonnet');
  const partial=await compared.json();
  assert.equal(partial.results.length,2);
  assert.ok(partial.results[0].id);
  const comparisonRegion=compareSetup.locator('[data-comparison-results]');
  await comparisonRegion.getByText('Claude (sonnet) could not start. Fixture start failed',{exact:true}).waitFor();
  assert.equal(await comparisonRegion.getByRole('button',{name:/^Open .*chat$/}).count(),1);
  const retryResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/harness/projects/compare-models'));
  await comparisonRegion.getByRole('button',{name:'Retry failed starts',exact:true}).click();
  const retried=await retryResponse;
  assert.equal(retried.status(),200);
  assert.deepEqual(retried.request().postDataJSON().models,[compareInput.models[1]]);
  assert.equal(retried.request().postDataJSON().revision,partial.revision);
  const compareResults=[partial.results[0],...(await retried.json()).results];
  assert.ok(compareResults.every(result=>result.id&&!result.error));
  await comparisonRegion.getByRole('button',{name:/^Open .*chat$/}).nth(1).waitFor();
  assert.equal(await comparisonRegion.getByRole('button',{name:/^Open .*chat$/}).count(),2);
  const comparedSessions=compareResults.map(result=>harness.get(result.id));
  assert.deepEqual(comparedSessions.map(session=>session.backend),['Local general','Claude']);
  assert.equal(comparedSessions[1].model,'sonnet');
  assert.notEqual(comparedSessions[0].cwd,comparedSessions[1].cwd);
  for(const session of comparedSessions) {
    assert.equal(session.projectRoot,backgroundRepo);
    assert.deepEqual(harness.events(session.id).filter(event=>event.t==='user').map(event=>event.v),[compareTask]);
    assert.match(await readFile(join(session.cwd,'.git'),'utf8'),/^gitdir: /);
    assert.equal(await readFile(join(session.cwd,'readme.txt'),'utf8'),'base-only version\n');
    assert.match((await harness.gitChanges(session.id)).branch,/^helios\/compare-/);
  }
  assert.equal(await readFile(join(backgroundRepo,'.git/HEAD'),'utf8'),'ref: refs/heads/main\n');
  assert.equal(await readFile(join(backgroundRepo,'.git/refs/heads/main'),'utf8'),backgroundHistory.head+'\n');
  await comparisonRegion.getByRole('button',{name:/^Open .*chat$/}).first().click();
  await compareSetup.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.page===id,compareResults[0].id);

  // Start a contextual side chat while its parent keeps working.
  const {id:sideParent}=await harness.create({cwd:backgroundRepo,backend:'Local coder',mode:'plan'});
  const {turnId:sideContext}=await harness.send(sideParent,'plain');
  await until(()=>harness.events(sideParent).some(event=>event.turnId===sideContext&&event.t==='status'&&event.state==='idle'),'side context saved');
  backgroundGate=gate();
  const {turnId:parentActive}=await harness.send(sideParent,'Plan the first background task');
  await until(()=>harness.events(sideParent).some(event=>event.turnId===parentActive&&event.t==='status'&&event.state==='thinking'),'parent working');
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),sideParent);
  const sidePost=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/'+sideParent+'/side-chat'));
  const parentComposer=page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true});
  await parentComposer.fill('/side Side question fixture');
  await page.locator('.ws-win.focus').getByRole('button',{name:'Send',exact:true}).click();
  const openedSide=await sidePost;
  assert.equal(openedSide.status(),201);
  const {id:sideId}=await openedSide.json();
  const side=harness.get(sideId);
  assert.equal(side.sideOf,sideParent);
  assert.equal(side.cwd,backgroundRepo);
  assert.equal(side.mode,'plan');
  assert.equal(side.backend,'Local coder');
  assert.deepEqual(harness.events(sideId).filter(event=>event.t==='user').map(event=>event.v),['plain','Side question fixture']);
  assert.notEqual(harness.get(sideParent).state,'idle');
  assert.equal(harness.events(sideParent).some(event=>event.t==='user'&&event.v.includes('Side question fixture')),false);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Open parent chat',exact:true}).waitFor();
  await page.waitForFunction(id=>Helios.workspace.projects().some(row=>row.id===id),sideId);
  assert.equal(await page.locator(`#tree .t-row[data-page="${sideId}"]`).count(),0);
  const preservedDraft='A note already in the parent draft';
  await page.evaluate(({parent,side,text})=>{
    const workspace=Helios.workspace;
    workspace.open({kind:'project',id:parent},'tab');
    workspace.windows().find(win=>win.leaf.id===parent).pane.appendDraft(text,false);
    workspace.open({kind:'project',id:side},'tab');
  },{parent:sideParent,side:sideId,text:preservedDraft});
  await page.waitForFunction(id=>Helios.current.page===id,sideId);
  const sideHandoff=page.locator('.ws-win.focus .ws-turn').filter({hasText:'A private detail from the side chat'})
    .getByRole('button',{name:'Add reply to parent draft',exact:true});
  await sideHandoff.click();
  await page.waitForFunction(id=>Helios.current.page===id,sideParent);
  assert.equal(await parentComposer.inputValue(),preservedDraft+'\n\nSide chat reply\n\nA private detail from the side chat');
  await page.evaluate(async id=>{
    const summary=await Helios.call('POST','/api/harness/sessions/'+id+'/config',{backend:'Codex'});
    Helios.workspace.windows().find(win=>win.leaf.id===id).pane.applySession(summary);
  },sideParent);
  await page.reload(); await signedIn();
  await page.locator('.ws-win.focus').getByRole('button',{name:/^Model: Codex\b/}).waitFor();
  assert.equal(await parentComposer.inputValue(),preservedDraft+'\n\nSide chat reply\n\nA private detail from the side chat');
  await page.locator('.ws-win.focus').getByRole('button',{name:'Send',exact:true}).click();
  await page.getByText('This draft contains local-only data. Choose a local model to send it.',{exact:true}).waitFor();
  assert.equal(harness.events(sideParent).some(event=>event.t==='user'&&event.v.includes('A private detail')),false);
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),sideId);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Open parent chat',exact:true}).click();
  await page.waitForFunction(id=>Helios.current.page===id,sideParent);
  await page.locator('.ws-win.focus [data-ws="menu"]').click();
  await page.getByRole('menuitem',{name:'Related sessions',exact:true}).click();
  const sideRelations=page.getByRole('dialog',{name:'Related sessions',exact:true});
  await sideRelations.getByRole('heading',{name:'Side chats',exact:true}).waitFor();
  await sideRelations.getByRole('button',{name:'Close',exact:true}).click();
  await sideRelations.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>Helios.commands.run('project-side-chat')),true);
  const sideStart=page.getByRole('dialog',{name:'Start a side chat',exact:true});
  await sideStart.getByRole('textbox',{name:'Question',exact:true}).fill('Side question from menu');
  const menuSide=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/'+sideParent+'/side-chat'));
  await sideStart.getByRole('button',{name:'Ask in side chat',exact:true}).click();
  const menuSideResult=await menuSide;
  assert.equal(menuSideResult.status(),201);
  const {id:menuSideId}=await menuSideResult.json();
  await sideStart.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.page===id,menuSideId);
  assert.equal(harness.get(menuSideId).sideOf,sideParent);
  backgroundGate.open();

  // Settled sessions stay available and return to the active list after a new message.
  const {id:settledProject}=await harness.create({cwd:backgroundRepo,backend:'Local coder',mode:'plan'});
  await harness.renameSession(settledProject,'Chat lifecycle fixture');
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),settledProject);
  const lifecyclePane=page.locator('.ws-win[aria-label="Chat lifecycle fixture"]');
  await lifecyclePane.locator('[data-wp="model"]').waitFor();
  const settleMenu=lifecyclePane.locator('[data-ws="menu"]');
  const sessionOrganizationMenu=page.locator('[role="menu"]:not([inert])');
  const chooseSessionAction=name=>settleMenu.evaluate((button,label)=>{
    button.click();
    const options=[...document.querySelectorAll('[role="menu"]:not([inert]) [role="menuitem"]')];
    const item=options.find(option=>option.querySelector('.mi-text > span')?.textContent===label);
    if(!item)throw Error(`Missing session menu action ${label}`);
    item.click();
  },name);
  const organizationResponse=()=>page.waitForResponse(response=>response.url().endsWith(`/${settledProject}/organization`) && response.request().method()==='POST');
  const [optedOut]=await Promise.all([organizationResponse(),chooseSessionAction('Turn off auto-settle')]);
  assert.equal((await optedOut.json()).autoSettle,false);
  const undoOptOut=page.locator('.toast:not([inert])').filter({hasText:'Auto-settle off'}).getByRole('button',{name:'Undo',exact:true});
  const [optedIn]=await Promise.all([organizationResponse(),undoOptOut.evaluate(button=>button.click())]);
  assert.equal(optedIn.ok(),true);
  assert.equal((await optedIn.json()).autoSettle,undefined);
  const settle=async()=>{
    const [changed]=await Promise.all([organizationResponse(),chooseSessionAction('Settle session')]);
    assert.equal((await changed.json()).settled,true);
  };
  await settle();
  const settledHeader=page.locator(`button[data-key="chats/settled-sessions:${backgroundRepo}"]`);
  await settledHeader.waitFor();
  assert.equal(await settledHeader.getAttribute('aria-expanded'),'false');
  await settledHeader.click();
  await settledHeader.locator('xpath=..').locator(`[data-page="${settledProject}"]`).waitFor();
  await page.waitForFunction(id=>Helios.data.list('chats').find(row=>row.id===id)?.settled===true,settledProject);
  await page.waitForFunction(id=>Helios.workspace.windows().find(window=>window.leaf.id===id)?.pane.menu().some(item=>item.label==='Return to active'),settledProject);
  const [activeResponse]=await Promise.all([organizationResponse(),chooseSessionAction('Return to active')]);
  assert.equal((await activeResponse.json()).settled,false);
  await settledHeader.waitFor({state:'detached'});
  await page.waitForFunction(id=>!Helios.data.list('chats').find(row=>row.id===id)?.settled,settledProject);
  const remoteUpdate=page.waitForResponse(response=>response.url().endsWith('/'+settledProject) && response.request().method()==='GET' && response.ok());
  await harness.organizeSession(settledProject,{settled:true});
  assert.equal((await (await remoteUpdate).json()).settled,true);
  await settledHeader.waitFor();
  await settleMenu.evaluate(button=>button.click());
  await sessionOrganizationMenu.getByRole('menuitem',{name:'Return to active',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.reload(); await signedIn();
  await page.waitForFunction(id=>Helios.current.page===id,settledProject);
  await settledHeader.waitFor();
  const settledComposer=lifecyclePane.getByRole('textbox',{name:'Message',exact:true});
  await settledComposer.fill('Resume the settled session');
  await page.locator('.ws-win.focus').getByRole('button',{name:'Send',exact:true}).click();
  await settledHeader.waitFor({state:'detached'});
  assert.equal(harness.get(settledProject).settled,false);
  assert.equal(harness.events(settledProject).filter(event=>event.t==='user').length,1);

  // Snooze choices persist, and an incoming message wakes the chat.
  await until(()=>harness.get(settledProject).state==='idle','resumed project idle');
  const snoozedHeader=page.locator(`button[data-key="chats/snoozed-sessions:${backgroundRepo}"]`);
  const openSnooze=async()=>{
    await chooseSessionAction('Snooze session');
    return page.locator('dialog[open]').filter({hasText:'Snooze session'});
  };
  let snoozeDialog=await openSnooze();
  await snoozeDialog.locator('[name="duration"]').selectOption('indefinite');
  const submitSnooze=dialog=>dialog.getByRole('button',{name:'Snooze',exact:true}).evaluate(button=>button.click());
  const [indefiniteResponse]=await Promise.all([organizationResponse(),submitSnooze(snoozeDialog)]);
  assert.equal((await indefiniteResponse.json()).snoozedUntil,'indefinite');
  await snoozedHeader.waitFor();
  assert.equal(await snoozedHeader.getAttribute('aria-expanded'),'false');
  assert.equal(harness.get(settledProject).snoozedUntil,'indefinite');
  await page.reload(); await signedIn();
  await snoozedHeader.waitFor();
  await page.locator('.ws-win.focus [data-wp="model"]').waitFor();
  const [awakeResponse]=await Promise.all([organizationResponse(),chooseSessionAction('Wake session')]);
  assert.equal((await awakeResponse.json()).snoozedUntil,undefined);
  await snoozedHeader.waitFor({state:'detached'});
  await page.waitForFunction(id=>!Helios.data.list('chats').find(row=>row.id===id)?.snoozedUntil,settledProject);
  snoozeDialog=await openSnooze();
  await snoozeDialog.locator('[name="duration"]').selectOption('custom');
  const future=await page.evaluate(()=>{
    const date=new Date(); date.setDate(date.getDate()+2);
    return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  });
  await snoozeDialog.locator('[name="wakeAt"]').fill(future);
  const [timedResponse]=await Promise.all([organizationResponse(),submitSnooze(snoozeDialog)]);
  const expectedWakeAt=await page.evaluate(value=>new Date(value).toISOString(),future);
  assert.equal((await timedResponse.json()).snoozedUntil,expectedWakeAt);
  await snoozeDialog.waitFor({state:'detached'});
  await snoozedHeader.waitFor();
  assert.equal(harness.get(settledProject).snoozedUntil,expectedWakeAt);
  await page.waitForFunction(id=>Helios.workspace.windows().some(win=>win.focused && win.leaf.id===id),settledProject);
  await settledComposer.fill('Wake the snoozed session');
  const [wakeMessage]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith(`/${settledProject}/messages`) && response.request().method()==='POST'),
    page.locator('.ws-win.focus').getByRole('button',{name:'Send',exact:true}).press('Enter')
  ]);
  assert.equal(wakeMessage.ok(),true,await wakeMessage.text());
  await snoozedHeader.waitFor({state:'detached'});
  assert.equal(harness.get(settledProject).snoozedUntil,undefined);

  // Review a destination, then authorize a clone before opening setup for the downloaded folder.
  const cloneParent=await realpath(await mkdtemp(join(dir,'clone-parent-'))), cloned=join(cloneParent,'clone-source');
  const cloneInput={repository:'https://github.com/fixture/clone-source.git',parent:cloneParent};
  const clonePreview=await page.evaluate(input=>Helios.call('POST','/api/harness/projects/preview-clone',input),cloneInput);
  assert.equal(clonePreview.path,cloned);
  await assert.rejects(page.evaluate(input=>Helios.call('POST','/api/harness/projects/submit-clone',input),
    {...cloneInput,revision:clonePreview.revision}),/step-up required/i);
  assert.equal(cloneDownloads,0);
  assert.equal(await page.evaluate(()=>Helios.commands.run('clone-project')),true);
  const cloneDialog=page.getByRole('dialog',{name:'Clone repository',exact:true});
  await cloneDialog.getByLabel('Repository',{exact:true}).fill(cloneInput.repository);
  await cloneDialog.getByLabel('Parent folder',{exact:true}).fill(cloneParent);
  await cloneDialog.getByRole('button',{name:'Review clone',exact:true}).click();
  await cloneDialog.locator('[data-clone-review]').getByText('Destination: '+cloned,{exact:true}).waitFor();
  assert.equal(cloneDownloads,0);
  cloneGate=gate();
  await cloneDialog.getByRole('button',{name:'Clone repository',exact:true}).click();
  await until(()=>cloneDownloads===1,'clone download started');
  const cloneDraft='\nExplore this repository.\nKeep this draft exactly as written.';
  const cloneDraftField=cloneDialog.getByRole('textbox',{name:'First message draft',exact:true});
  await cloneDraftField.fill(cloneDraft);
  await cloneDialog.getByRole('button',{name:'Hide',exact:true}).click();
  await cloneDialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>Helios.commands.run('clone-project')),true);
  assert.equal(await cloneDraftField.inputValue(),cloneDraft);
  await cloneDialog.getByRole('button',{name:'Hide',exact:true}).click();
  await cloneDialog.waitFor({state:'detached'});
  cloneGate.open();
  await page.getByRole('button',{name:'Set up project',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>Helios.commands.run('clone-project')),true);
  const cloneSetup=page.getByRole('dialog',{name:'New session',exact:true});
  assert.equal(await cloneSetup.getByLabel('Folder',{exact:true}).inputValue(),cloned);
  assert.equal(await cloneSetup.getByRole('textbox',{name:'First message draft',exact:true}).inputValue(),cloneDraft);
  assert.equal(await readFile(join(cloned,'README.md'),'utf8'),'Downloaded repository fixture\n');
  assert.equal(cloneDownloads,1);
  assert.deepEqual(cloneSources,['fixture/clone-source']);
  const beforeCloneSession=await page.evaluate(()=>Helios.current.page);
  await cloneSetup.getByRole('button',{name:'Create',exact:true}).click();
  await cloneSetup.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.section==='chats'&&Helios.current.page!==id,beforeCloneSession);
  const cloneId=await page.evaluate(()=>Helios.current.page);
  for(const [source,name,pagePath] of [['https://gitlab.com/fixture/group/gitlab-project','gitlab-project','/-/blob/main/README.md#L1'],
    ['https://bitbucket.org/fixture/bitbucket-project','bitbucket-project','/src/main']]){
    assert.equal(await page.evaluate(()=>Helios.commands.run('clone-project')),true);
    await cloneDialog.getByLabel('Repository',{exact:true}).fill(source+pagePath);
    await cloneDialog.getByLabel('Parent folder',{exact:true}).fill(cloneParent);
    await cloneDialog.getByRole('button',{name:'Review clone',exact:true}).click();
    await cloneDialog.locator('[data-clone-review]').getByText('Repository: '+source+'.git',{exact:true}).waitFor();
    await cloneDialog.getByRole('button',{name:'Clone repository',exact:true}).click();
    await cloneSetup.getByLabel('Folder',{exact:true}).waitFor();
    assert.equal(await cloneSetup.getByLabel('Folder',{exact:true}).inputValue(),join(cloneParent,name));
    assert.equal(cloneSources.at(-1),source+'.git');
    await cloneSetup.getByRole('button',{name:'Cancel',exact:true}).click();
    await cloneSetup.waitFor({state:'detached'});
  }
  assert.equal(await page.evaluate(()=>Helios.commands.run('clone-project')),true);
  await cloneDialog.getByLabel('Repository',{exact:true}).fill('fixture/cancel-project');
  await cloneDialog.getByLabel('Parent folder',{exact:true}).fill(cloneParent);
  await cloneDialog.getByRole('button',{name:'Review clone',exact:true}).click();
  await cloneDialog.getByRole('button',{name:'Clone repository',exact:true}).waitFor();
  cloneGate=gate();
  await cloneDialog.getByRole('button',{name:'Clone repository',exact:true}).click();
  await until(()=>cloneSources.at(-1)==='fixture/cancel-project','clone ready to cancel');
  await cloneDialog.getByRole('button',{name:'Cancel clone',exact:true}).click();
  await cloneDialog.getByRole('alert').getByText('Clone cancelled.',{exact:true}).waitFor();
  assert.deepEqual((await readdir(cloneParent)).sort(),['bitbucket-project','clone-source','gitlab-project']);
  cloneGate.open();
  await cloneDialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await cloneDialog.waitFor({state:'detached'});
  assert.equal(harness.get(cloneId).cwd,cloned);
  const cloneComposer=page.locator('.ws-win.focus').getByRole('textbox',{name:'Message',exact:true});
  assert.equal(await cloneComposer.inputValue(),cloneDraft);
  assert.deepEqual(harness.events(cloneId),[],'creating the session does not send the draft');
  await page.reload(); await signedIn();
  assert.equal(await cloneComposer.inputValue(),cloneDraft,'the project draft survives reloading');
  const clonePosted=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith(`/sessions/${cloneId}/messages`));
  await page.locator('.ws-win.focus').getByRole('button',{name:'Send',exact:true}).click();
  assert.equal((await clonePosted).postDataJSON().text,cloneDraft.trim());
  const cloneWin=page.locator('.ws-win.focus'), steer=cloneWin.getByRole('button',{name:'Steer',exact:true});
  const modifier=process.platform==='darwin'?'Meta':'Control';
  await page.evaluate(()=>Helios.prefs.set('sendShortcut','enter'));
  const sendClone=async text=>{
    const sent=page.waitForResponse(r=>r.request().method()==='POST'&&/\/(messages|steer\/[^/]+)$/.test(new URL(r.url()).pathname)&&r.url().includes(cloneId));
    await cloneComposer.fill(text);await cloneWin.getByRole('button',{name:'Send',exact:true}).click();
    const response=await sent;
    assert.match(new URL(response.url()).pathname,/\/messages$/,`"${text}" starts a turn instead of steering one`);
    assert.equal(response.status(),202);
  };
  // Live data re-renders the page: focus stays in this window, not on the same button in another one.
  assert.ok(await page.locator('.ws-win').count()>1);
  await cloneWin.getByRole('button',{name:'Attach image',exact:true}).focus();
  assert.equal(await page.evaluate(()=>{
    const button=document.activeElement;
    Helios.rerender();
    return document.activeElement===button&&!!button.closest('.ws-win.focus');
  }),true,'re-rendering keeps focus in its window');
  await sendClone('Steering fixture');
  await steer.waitFor();
  assert.equal(await steer.getAttribute('aria-keyshortcuts'),modifier+'+Enter');
  await cloneComposer.evaluate(async input=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=2;
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const clipboardData=new DataTransfer();
    clipboardData.items.add(new File([blob],'steering.png',{type:'image/png'}));
    input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  const steeringImage=cloneWin.getByRole('img',{name:'Attached image'});
  await steeringImage.waitFor();
  await cloneComposer.press(modifier+'+Enter');
  await page.getByText('Send the image as a separate message.',{exact:true}).waitFor();
  await cloneWin.getByRole('button',{name:'Remove attached image'}).click();
  await cloneComposer.fill('Use a different approach');
  await cloneComposer.press(modifier+'+Enter');
  await cloneWin.getByText('Applied direction: Use a different approach',{exact:true}).waitFor();
  assert.equal(await cloneComposer.inputValue(),'');
  const steered=harness.events(cloneId).find(e=>e.t==='steer');
  assert.equal(harness.events(cloneId).find(e=>e.t==='user' && e.v==='Steering fixture').turnId,steered.turnId);
  await steer.waitFor({state:'hidden'});
  steerGate=gate();
  await sendClone('Finish before steering fixture');
  await steer.waitFor();
  await page.evaluate(()=>Helios.prefs.set('sendShortcut','modifier'));
  assert.equal(await steer.getAttribute('aria-keyshortcuts'),modifier+'+Shift+Enter');
  await cloneComposer.fill('Keep this follow-up');
  const requested=page.waitForRequest(r=>r.method()==='POST' && r.url().includes(`/sessions/${cloneId}/steer/`));
  const steerRejected=page.waitForResponse(r=>r.status()===409 && r.url().includes(`/sessions/${cloneId}/steer/`));
  await cloneComposer.press(modifier+'+Shift+Enter'); await requested;
  assert.equal(await cloneComposer.inputValue(),'Keep this follow-up');
  steerGate.open();
  await steerRejected;
  await page.waitForFunction(()=>document.querySelector('.ws-win.focus .ws-dock textarea')?.value==='Keep this follow-up');
  // The refusal's toast lies over the composer, and stays while the pointer is on it.
  const refused=page.locator('.toast').filter({hasText:'This turn could not accept the follow-up'});
  await refused.waitFor();
  await page.mouse.move(0,0);
  await refused.waitFor({state:'detached'});
  await page.evaluate(()=>Helios.prefs.set('sendShortcut','enter'));
  console.log('workspace: steering stays in the active turn and unsuccessful follow-ups return to the composer');
  await steer.waitFor({state:'hidden'});
  // Slow Git must not use up the browser's six connections: the window asks for it one request at a time.
  let gitOpen=0, gitMost=0, gitAsked=0;
  const slowGit=async route=>{
    gitAsked++; gitMost=Math.max(gitMost,++gitOpen);
    await wait(300); gitOpen--;
    await route.continue();
  };
  const gitBarCall=url=>url.pathname.endsWith('/worktree-bases')||url.pathname.endsWith(`/${cloneId}/git`)&&url.searchParams.has('worktrees');
  await page.route(gitBarCall,slowGit);
  steerGate=gate();
  await sendClone('Finish before steering fixture');
  await steer.waitFor();
  await until(()=>gitAsked>=2,'Git refreshed');
  await page.unroute(gitBarCall,slowGit);
  assert.equal(gitMost,1);
  await cloneComposer.fill('/clear');
  await cloneComposer.press(modifier+'+Enter');
  await cloneWin.locator('.ws-context-reset').getByText('New agent session',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelector('.ws-win.focus .ws-dock textarea')?.value==='');
  await sendClone('After reset fixture');
  steerGate.open();
  await cloneWin.getByText('Provider history entries: 0',{exact:true}).waitFor();
  assert.ok(harness.events(cloneId).every(e=>e.t!=='user' || e.v!=='/clear'));

  // This turn must be a new one: wait for the last to be over, not just for its answer.
  await until(()=>harness.get(cloneId).state==='idle','the turn after the reset ended');
  await steer.waitFor({state:'hidden'});
  await page.evaluate(()=>Helios.prefs.set('projectFollowup','steer'));
  await sendClone('Steering fixture');
  const queueOverride=cloneWin.getByRole('button',{name:'Queue',exact:true});
  await queueOverride.waitFor();
  assert.equal(await queueOverride.getAttribute('aria-keyshortcuts'),modifier+'+Enter');
  await cloneComposer.fill('Follow-up while editing');
  await cloneComposer.press(modifier+'+Enter');
  await cloneWin.locator('.ws-turn[data-queue-turn]').getByText('Follow-up while editing',{exact:true}).waitFor();
  await cloneComposer.fill('Steer from the primary action');
  await cloneWin.getByRole('button',{name:'Steer follow-up',exact:true}).click();
  await cloneWin.getByText('Applied direction: Steer from the primary action',{exact:true}).waitFor();
  await cloneWin.getByText('Follow-up answer',{exact:true}).waitFor();
  await queueOverride.waitFor({state:'hidden'});
  await page.evaluate(()=>Helios.prefs.set('projectFollowup','queue'));
  await page.reload(); await signedIn();
  await cloneWin.locator('.ws-context-reset').getByText('New agent session',{exact:true}).waitFor();
  await cloneWin.getByText('Applied direction: Use a different approach',{exact:true}).waitFor();
  await cloneWin.getByText('Provider history entries: 0',{exact:true}).waitFor();

  const mainRepo = await realpath(await mkdtemp(join(dir,'main-repo-'))), companionRepo = await realpath(await mkdtemp(join(dir,'companion-repo-')));
  git(mainRepo, 'init', '-q', '-b', 'project-main');
  git(companionRepo, 'init', '-q', '-b', 'companion-main');
  await writeFile(join(mainRepo,'readme.txt'),'main changes\n');
  await writeFile(join(companionRepo,'readme.txt'),'companion changes\n');
  await page.evaluate(path=>Helios.workspace.newProject(path),mainRepo);
  const multiRepoSetup = page.getByRole('dialog',{name:'New session',exact:true});
  await multiRepoSetup.getByText('Additional repositories',{exact:true}).click();
  await multiRepoSetup.getByRole('textbox',{name:'Repository folders',exact:true}).fill(companionRepo);
  const multiRepoStarted = page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/api/harness/sessions' && r.ok());
  await multiRepoSetup.getByRole('button',{name:'Create',exact:true}).click();
  const {id:multiRepoId} = await (await multiRepoStarted).json();
  assert.deepEqual(harness.get(multiRepoId).dirs,[companionRepo]);
  await page.waitForFunction(id=>Helios.current.page===id,multiRepoId);
  await page.evaluate(({id,repo})=>Helios.call('POST','/api/harness/sessions/'+id+'/messages',{text:'repo-source '+repo}),{id:multiRepoId,repo:companionRepo});
  await page.locator('.ws-win.focus').getByRole('button',{name:'Read companion',exact:true}).click();
  const companionInspector=page.locator('.ws-win.focus').getByRole('complementary',{name:'Workspace inspector',exact:true});
  const companionFiles=companionInspector.getByRole('region',{name:'Project files',exact:true});
  const checkoutSelect=companionFiles.getByRole('combobox',{name:'Repository',exact:true});
  await companionFiles.locator('mark').waitFor({timeout:5000});
  assert.match(await checkoutSelect.textContent(),/companion-repo-/);
  assert.equal(await companionFiles.locator('mark').textContent(),'companion changes');
  await companionFiles.getByRole('combobox',{name:'Search in',exact:true}).selectOption('content');
  await companionFiles.getByRole('searchbox',{name:'Search project files'}).fill('companion changes');
  await companionFiles.getByRole('button',{name:/^readme\.txt:1/}).waitFor();
  await checkoutSelect.click();
  await page.getByRole('option',{name:'Main checkout',exact:true}).click();
  assert.equal(await companionFiles.locator('mark').count(),0);
  await companionFiles.getByRole('button',{name:'readme.txt',exact:true}).click();
  await companionFiles.getByText('main changes',{exact:true}).waitFor();
  await companionInspector.getByRole('button',{name:'Close side panel',exact:true}).click();
  await companionFiles.waitFor({state:'hidden'});
  await assert.rejects(page.evaluate(({id,root})=>Helios.call('GET','/api/harness/sessions/'+id+'/files?'+new URLSearchParams({
    kind:'file',path:'README.md',repository:root
  })),{id:multiRepoId,root:dir}),/saved additional directory/);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Git changes',exact:true}).click();
  const multiRepoReview = page.getByRole('dialog',{name:'Git changes',exact:true});
  const repository = multiRepoReview.getByRole('combobox',{name:'Repository',exact:true});
  await repository.selectOption(companionRepo);
  await multiRepoReview.getByText('readme.txt',{exact:true}).click();
  await multiRepoReview.getByText('+companion changes',{exact:true}).waitFor();
  assert.equal(await multiRepoReview.getByRole('button',{name:'Stage file',exact:true}).isVisible(),false);
  await repository.selectOption('');
  await multiRepoReview.getByRole('status').filter({hasText:/^project-main$/}).waitFor();
  await multiRepoReview.getByText('readme.txt',{exact:true}).click();
  await multiRepoReview.getByText('+main changes',{exact:true}).waitFor();
  await multiRepoReview.getByRole('button',{name:'Close',exact:true}).click();
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewChanges','1'));
  await page.evaluate(id=>Helios.call('POST','/api/harness/sessions/'+id+'/messages',{text:'Commit companion fixture'}),multiRepoId);
  const committing = page.locator('.ws-win.focus');
  const commitTurn = committing.locator('.ws-turn',{has:page.getByText('Commit companion fixture',{exact:true})});
  await commitTurn.getByRole('button',{name:'Allow',exact:true}).click();
  await commitTurn.getByText('Committed the companion fixture',{exact:true}).waitFor();
  const committedReview = committing.locator('.ws-side-panel');
  await committedReview.locator('.ws-patch-add',{hasText:'+companion changes'}).waitFor();
  await committedReview.getByRole('button',{name:'Close side panel',exact:true}).click();
  await page.evaluate(()=>Helios.prefs.set('gitAutoReviewChanges',''));
  console.log('workspace: one session reviews two repositories independently');
  await page.locator('#tree [data-add="ws-organize-projects"]').click();
  await organize.locator(`[data-project-folder="${mainRepo}"]`).getByRole('button',{name:'Repositories',exact:true}).click();
  const savedRepositoryDialog = page.getByRole('dialog',{name:'Repositories',exact:true});
  await savedRepositoryDialog.getByRole('textbox',{name:'Repository folders'}).fill(companionRepo);
  await savedRepositoryDialog.getByRole('button',{name:'Save',exact:true}).click();
  await savedRepositoryDialog.waitFor({state:'detached'});
  assert.deepEqual((await harness.projectOrganization()).find(row=>row.folder===mainRepo).repositories,[companionRepo]);
  await page.reload(); await signedIn();
  const archivedRoot=await realpath(await mkdtemp(join(dir,'archived-project-')));
  await page.evaluate(async cwd=>{
    await Helios.call('POST','/api/harness/sessions',{cwd,backend:'Local coder',mode:'plan'});
    await Helios.call('POST','/api/harness/projects/organization',{folder:cwd,archived:true});
  },archivedRoot);
  assert.equal(await page.evaluate(()=>Helios.commands.run('new-project-chat')),true);
  const projectsPicker=page.getByRole('dialog',{name:'Choose project',exact:true});
  const projectSearchBox=projectsPicker.getByRole('searchbox',{name:'Search saved projects',exact:true});
  await projectSearchBox.fill('archived-project');
  await projectsPicker.getByText('No matching projects',{exact:true}).waitFor();
  await projectSearchBox.fill(mainRepo.split('/').at(-1));
  const savedProject=projectsPicker.getByRole('option',{name:new RegExp('^'+mainRepo.split('/').at(-1))});
  await savedProject.press('Space');
  await projectsPicker.getByRole('button',{name:'Continue',exact:true}).click();
  await multiRepoSetup.getByRole('textbox',{name:'Repository folders',exact:true}).waitFor();
  assert.equal(await multiRepoSetup.getByLabel('Folder',{exact:true}).inputValue(),mainRepo);
  assert.equal(await multiRepoSetup.getByRole('textbox',{name:'Repository folders',exact:true}).inputValue(),companionRepo);
  await multiRepoSetup.getByRole('button',{name:'Cancel',exact:true}).click();
  await multiRepoSetup.waitFor({state:'detached'});
  await under(mainRepo).getByRole('button',{name:'New session'}).click();
  const proposedRepositories = multiRepoSetup.getByRole('textbox',{name:'Repository folders',exact:true});
  await proposedRepositories.waitFor();
  assert.equal(await proposedRepositories.inputValue(),companionRepo);
  await proposedRepositories.fill('');
  const singleRepoStarted = page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/api/harness/sessions' && r.ok());
  await multiRepoSetup.getByRole('button',{name:'Create',exact:true}).click();
  const {id:singleRepoId} = await (await singleRepoStarted).json();
  assert.deepEqual(harness.get(singleRepoId).dirs,[]);
  assert.deepEqual((await harness.projectOrganization()).find(row=>row.folder===mainRepo).repositories,[companionRepo]);
  console.log('workspace: saved repositories prefill a new session and allow a per-session override');
  await multiRepoSetup.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.page===id,singleRepoId);
  await writeGitHistory(mainRepo,'project-main',{'main.txt':'isolated main\n'});
  await writeGitHistory(companionRepo,'companion-main',{'companion.txt':'isolated companion\n'});
  await page.evaluate(path=>Helios.workspace.newProject(path),mainRepo);
  await multiRepoSetup.getByRole('combobox',{name:'Checkout',exact:true}).selectOption('worktree');
  await proposedRepositories.waitFor();
  assert.equal(await proposedRepositories.inputValue(),companionRepo);
  await multiRepoSetup.locator('[name="worktreeName"]').fill('isolated-project');
  const isolatedStarted = page.waitForResponse(r=>r.request().method()==='POST' && new URL(r.url()).pathname==='/api/harness/sessions' && r.ok());
  await multiRepoSetup.getByRole('button',{name:'Create',exact:true}).click();
  const {id:isolatedId}=await (await isolatedStarted).json();
  const isolatedSession=harness.get(isolatedId), groupPath=join(dirname(mainRepo),'isolated-project');
  assert.equal(dirname(isolatedSession.cwd),groupPath);
  assert.equal(dirname(isolatedSession.dirs[0]),groupPath);
  assert.equal(await readFile(join(isolatedSession.cwd,'main.txt'),'utf8'),'isolated main\n');
  assert.equal(await readFile(join(isolatedSession.dirs[0],'companion.txt'),'utf8'),'isolated companion\n');
  console.log('workspace: a single chat creates worktrees for its saved repositories');
  await multiRepoSetup.waitFor({state:'detached'});
  await page.waitForFunction(id=>Helios.current.page===id,isolatedId);
  const {id:pausedQueue}=await harness.create({cwd:backgroundRepo,backend:'Local coder',mode:'default'});
  await harness.send(pausedQueue,'edit');
  await until(()=>harness.get(pausedQueue).state==='waiting','project waiting before Stop');
  const firstPaused=await harness.send(pausedQueue,'Follow-up while editing');
  const secondPaused=await harness.send(pausedQueue,'plain');
  await page.evaluate(id=>Helios.navigate('chats',id),pausedQueue);
  await page.waitForFunction(id=>Helios.current.section==='chats'&&Helios.current.page===id,pausedQueue);
  const pausedWindow=page.locator('.ws-win.focus');
  const pausedComposer=pausedWindow.getByRole('textbox',{name:'Message',exact:true});
  await pausedComposer.fill('Preserve this unsent draft');
  await pausedWindow.getByRole('button',{name:'Stop',exact:true}).click();
  const resumePausedQueue=pausedWindow.getByRole('button',{name:'Resume queued messages',exact:true});
  await resumePausedQueue.waitFor();
  assert.equal(await pausedWindow.getByText('Queued · paused',{exact:true}).count(),2);
  assert.equal(harness.get(pausedQueue).queuePaused,true);
  await page.waitForFunction(id=>JSON.parse(localStorage.getItem('helios.workspace'))?.prefs?.['project:'+id]?.draft==='Preserve this unsent draft',pausedQueue);
  await page.reload();
  await signedIn();
  await resumePausedQueue.waitFor();
  assert.equal(await pausedComposer.inputValue(),'Preserve this unsent draft');
  await pausedWindow.getByRole('button',{name:'Send next',exact:true}).and(page.locator(':enabled')).waitFor();
  const sentNext=page.waitForResponse(response=>response.url().endsWith('/'+pausedQueue+'/send-next-queued/'+firstPaused.turnId)&&response.ok());
  await pausedComposer.press(modifier+'+Shift+Enter');
  await sentNext;
  await until(()=>harness.events(pausedQueue).some(e=>e.turnId===firstPaused.turnId&&e.t==='status'&&e.state==='idle'),'only the first paused turn runs');
  assert.equal(harness.get(pausedQueue).queuePaused,true);
  assert.equal(harness.events(pausedQueue).some(e=>e.turnId===secondPaused.turnId&&e.t==='status'),false);
  assert.equal(await pausedComposer.inputValue(),'Preserve this unsent draft');
  const resumed=page.waitForResponse(response=>response.url().endsWith('/'+pausedQueue+'/resume-queue')&&response.ok());
  await resumePausedQueue.press('Enter');
  await resumed;
  await resumePausedQueue.waitFor({state:'hidden'});
  await until(()=>harness.events(pausedQueue).some(e=>e.turnId===secondPaused.turnId&&e.t==='done'),'both queued turns run after Resume');
  assert.deepEqual(harness.events(pausedQueue).filter(e=>e.t==='done'&&e.outcome==='success').map(e=>e.turnId),[firstPaused.turnId,secondPaused.turnId]);
  assert.equal(await pausedComposer.inputValue(),'Preserve this unsent draft');
  console.log('workspace: Send next runs only the first paused message and Resume runs the rest');
  assert.deepEqual(errors, []); console.log('workspace: PASS');
} finally { steerGate?.open(); cloneGate?.open(); replyGate?.open(); hold?.open(); backgroundGate?.open(); await browser?.close(); await server.close(); await rm(dir, { recursive: true, force: true }); }
