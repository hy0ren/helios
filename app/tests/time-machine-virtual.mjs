#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { addPasskey, launchChrome, loadChromium } from './lib.mjs';

const dir=await mkdtemp(join(tmpdir(),'helios-time-machine-virtual-'));
let browser, server;
try {
  const appDir=join(dir,'app');
  execFileSync('python3',['app/assemble.py','--out',join(appDir,'index.html')]);
  const vault=new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  const index=new Index(':memory:'), log=new EventLog(vault);
  const size=480, jobId='job-aaaaaaaa-0000-0000-0000-000000000001';
  for(let i=size-1;i>0;i--) await log.append({type:'action',title:'Fixture event '+i});
  await log.append({type:'run',title:'Fixture job review',agent:'reader',jobId,outcome:'run'});
  await log.append({type:'run',title:'Fixture job review',agent:'reader',jobId,outcome:'done'});
  server=await startServer({config:{vault:dir,root:vault.root,port:0,dataDir:dir,owner:'',hosts:[]},vault,index,log,
    policy:createPolicy(log),appDir,probe:async()=>true});
  browser=await launchChrome(await loadChromium());
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  await addPasskey(await context.newCDPSession(page));
  await page.goto(server.url.replace('127.0.0.1','localhost')+'/#/command/timeline');
  await page.locator('.signin-go').click();

  const feed=page.locator('[data-history-rows]'), articles=feed.locator('article');
  const more=page.getByRole('button',{name:'Show more',exact:true});
  const status=loaded=>page.getByText(`Showing ${loaded} of ${size} events.`,{exact:true});
  const viewTop=()=>page.locator('#main-scroll').evaluate(node=>{node.scrollTop=0;});
  const viewBottom=()=>page.locator('#main-scroll').evaluate(node=>{node.scrollTop=node.scrollHeight;});
  const waitFocus=text=>page.waitForFunction(title=>document.activeElement?.querySelector('.lrow-title')?.textContent===title,text);

  await status(80).waitFor();
  assert.equal(await articles.count(),80);
  const job=feed.getByText('Fixture job review',{exact:true}).locator('xpath=ancestor::article');
  await job.getByText('Review result',{exact:true}).click();
  await job.getByLabel('Correction or note').fill('A review draft survives windowing.');

  for(let loaded=80;loaded<size;loaded+=80) {
    const {[0]:first}=await page.evaluate(async offset=>(await Helios.call('POST','/api/activity',{offset})).rows,loaded);
    assert(first,'server returned the next page');
    await more.press('Enter');
    await status(loaded+80).waitFor();
    await waitFocus(first.title);
    assert((await articles.count())<=80,'only a bounded window of activity is mounted');
  }
  await more.waitFor({state:'detached'});
  await job.waitFor({state:'detached'});
  await viewTop();
  await job.getByLabel('Correction or note').waitFor();
  assert.equal(await job.getByLabel('Correction or note').inputValue(),'A review draft survives windowing.');

  const link=job.getByRole('link',{name:/Fixture job review/});
  await link.focus();
  await viewBottom();
  await feed.locator('[data-feed-block="29"]').waitFor();
  assert(await link.evaluate(node=>document.activeElement===node),'scrolling pins the focused block');
  assert((await articles.count())<=80,'pinning focus keeps the mounted window bounded');

  const lastOfFirstBlock=feed.locator('[data-feed-block="0"] article').last().getByRole('link');
  const firstOfSecondBlock=(await page.evaluate(async ()=>(await Helios.call('POST','/api/activity',{offset:16})).rows[0])).title;
  await lastOfFirstBlock.evaluate(node=>node.focus({preventScroll:true}));
  await feed.locator('[data-feed-block="1"]').waitFor({state:'detached'});
  await page.keyboard.press('Tab');
  await waitFocus(firstOfSecondBlock);

  const lastTitle=await lastOfFirstBlock.locator('.lrow-title').textContent();
  await viewBottom();
  await feed.locator('[data-feed-block="0"]').waitFor({state:'detached'});
  await page.keyboard.press('Shift+Tab');
  await waitFocus(lastTitle);

  await page.getByLabel('Search history',{exact:true}).fill('Fixture job review');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await page.getByText('Showing 1 of 1 event.',{exact:true}).waitFor();
  assert.equal(await articles.count(),1);
  assert.deepEqual(errors,[]);
  console.log('OK: virtual timeline pages 480 activity events, bounds the DOM, retains focused rows and review drafts, and supports Tab in both directions');
} finally {
  await browser?.close();
  await server?.close();
  await rm(dir,{recursive:true,force:true});
}
