import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGithubPublish, githubPublishName } from '../src/harness/github-publish.ts';

test('repository names are canonical and safe', () => {
  for (const name of ['hello', 'a-b_c.d', 'a'.repeat(100)]) assert.equal(githubPublishName(name), true);
  for (const name of ['', '.', '..', 'foo.git', 'Foo', 'a/b', 'a'.repeat(101), null]) assert.equal(githubPublishName(name), false);
});

test('reads authenticated owner and creates the exact empty repository', async () => {
  const calls: {url:string; opts:RequestInit}[] = [];
  const request:typeof fetch = async (url, opts = {}) => {
    calls.push({url:String(url), opts});
    return calls.length === 1 ? Response.json({login:'Fixture-Owner'}) : Response.json({full_name:'Fixture-Owner/example', private:true}, {status:201});
  };
  const client = await createGithubPublish({token:async () => 'secret', fetch:request})();
  assert.equal(client.owner, 'fixture-owner');
  await client.create('example', true);
  assert.deepEqual(calls.map(c => c.url), ['https://api.github.com/user', 'https://api.github.com/user/repos']);
  assert.equal(calls[1].opts.method, 'POST');
  assert.deepEqual(JSON.parse(String(calls[1].opts.body)), {name:'example', private:true, auto_init:false});
  for (const {opts} of calls) {
    assert.equal(opts.redirect, 'error');
    assert.equal((opts.headers as Record<string,string>).authorization, 'Bearer secret');
  }
});

test('rejects invalid owners and names without creating a repository', async () => {
  for (const login of ['-bad', 'bad-', 'bad--name', 'a'.repeat(40), 'a/b', null]) {
    await assert.rejects(createGithubPublish({token:async () => 'secret', fetch:async () => Response.json({login})})());
  }
  let calls = 0;
  const client = await createGithubPublish({token:async () => 'secret', fetch:async () => { calls++; return Response.json({login:'fixture'}); }})();
  await assert.rejects(client.create('../repo', false));
  assert.equal(calls, 1);
});

test('does not trust creation responses or disclose response and network details', async () => {
  for (const response of [
    Response.json({full_name:'other/example', private:true}, {status:201}),
    Response.json({full_name:'fixture/example', private:false}, {status:201}),
    Response.json({message:'secret'}, {status:422}),
    new Response('x'.repeat(70_000), {status:201}),
  ]) {
    let calls = 0;
    const client = await createGithubPublish({token:async () => 'secret', fetch:async () => ++calls === 1 ? Response.json({login:'fixture'}) : response})();
    await assert.rejects(client.create('example', true), (e:Error) => !e.message.includes('secret'));
  }
  let calls = 0;
  const client = await createGithubPublish({token:async () => 'secret', fetch:async () => { if (++calls === 1) return Response.json({login:'fixture'}); throw Error('secret'); }})();
  await assert.rejects(client.create('example', true), (e:Error) => /may have/.test(e.message) && !e.message.includes('secret'));
});
