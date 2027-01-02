#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness } from '../../brain/src/harness/session.ts';
import { until } from './lib.mjs';

if (process.platform!=='darwin') { console.log('remote-terminal: skipped, the PTY uses macOS'); process.exit(0); }
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const dir=await realpath(await mkdtemp(join(tmpdir(),'helios-remote-terminal-')));
let browser, server;
try {
  const appDir=join(dir,'app'), dataDir=join(dir,'data'), cwd=join(dir,'checkout');
  assert.equal(spawnSync('python3',['app/assemble.py','--out',join(appDir,'index.html')]).status,0);
  const vault=new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  await mkdir(dataDir); await mkdir(cwd);
  await writeFile(join(dataDir,'private-fixture'),'PROTECTED_DATA');
  const index=new Index(':memory:'), log=new EventLog(vault);
  const harness=await createHarness({vault,index,log,dataDir,homeDir:dir,backendFactory:()=>{throw Error('No model needed');}});
  server=await startServer({config:{vault:dir,root:vault.root,port:0,dataDir,owner:'',hosts:[]},
    vault,index,log,policy:createPolicy(log),appDir,harness,probe:async()=>true});
  const {id}=await harness.create({cwd,backend:'Local coder',mode:'plan'});
  const endpoint='/api/harness/sessions/'+id+'/terminal';
  const origin=server.url.replace('127.0.0.1','localhost');
  assert.equal((await fetch(origin+endpoint,{method:'POST',headers:{origin},body:'{}'})).status,401);
  browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-features=OverlayScrollbar'],
    executablePath:process.env.CHROME_BINARY ||
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  await context.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'Linux x86_64'}));
  const page=await context.newPage(), errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  const cdp=await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
    hasResidentKey:true,hasUserVerification:true,isUserVerified:true}});
  await page.goto(origin+'/#/chats/start');
  await page.locator('.signin-go').click();
  await page.locator('.signin').waitFor({state:'detached'});
  await page.locator('.ws-win.focus').waitFor();
  await page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),id);
  await assert.rejects(page.evaluate(path=>Helios.call('POST',path,{}),endpoint),/Step-up required/);
  await page.locator('.ws-win.focus').getByRole('button',{name:'Terminal',exact:true}).click();
  const dock=page.getByRole('region',{name:'Project terminal',exact:true});
  const status=dock.locator('[data-status]');
  async function startShell() {
    const opened=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint && r.request().method()==='POST');
    await dock.getByRole('button',{name:'Start shell',exact:true}).click();
    const response=await opened;
    const {id:result,error}=await response.json();
    assert.equal(response.status(),201,error);
    await status.filter({hasText:'Shell running'}).waitFor();
    await dock.locator('[data-terminal=screen-rows]>div').first().waitFor();
    return result;
  }
  async function command(text,output) {
    const keys=dock.getByRole('textbox',{name:'Terminal keyboard input',exact:true});
    await keys.focus();
    await page.keyboard.insertText(text);
    await keys.press('Enter');
    await page.waitForFunction(expected=>[...document.querySelectorAll('.ws-remote-terminal [data-terminal=screen-rows]>div')]
      .some(line=>line.textContent.trim()===expected),output);
  }
  const first=await startShell();
  await command('printf %s "project write" > result.txt; printf "one-screen\\n"','one-screen');
  assert.equal(await readFile(join(cwd,'result.txt'),'utf8'),'project write');
  await command(`cat '${join(dataDir,'private-fixture')}' && echo unexpectedly-readable || echo protected-path`, 'protected-path');
  assert.doesNotMatch(await dock.locator('[data-terminal=screen-rows]').innerText(),/PROTECTED_DATA/);
  await dock.getByRole('button',{name:'New shell tab'}).click();
  const second=await startShell();
  assert.notEqual(first,second);
  await command('printf "second-screen\\n"','second-screen');
  await dock.getByRole('tab',{name:'Shell 1'}).click();
  await dock.locator('[data-terminal=screen-rows]').getByText('protected-path',{exact:true}).waitFor();
  const shellTabs=dock.getByRole('tablist',{name:'Remote shells'}).getByRole('tab');
  await command('printf "active-tab\n"','active-tab');
  assert.equal(await shellTabs.first().getAttribute('data-fx'),null,'typing in a shell keeps the active tab label visible');
  await shellTabs.first().press('Alt+Shift+ArrowRight');
  assert.deepEqual(await shellTabs.allTextContents(),['Shell 2','Shell 1']);
  assert.equal(await shellTabs.last().getAttribute('aria-selected'),'true');
  assert.equal(await shellTabs.last().evaluate(button=>document.activeElement===button),true);
  await command('printf "reordered-first\\n"','reordered-first');
  const firstBounds=await shellTabs.last().boundingBox();
  await shellTabs.first().dragTo(shellTabs.last(),{targetPosition:{x:firstBounds.width-2,y:firstBounds.height/2}});
  assert.deepEqual(await shellTabs.allTextContents(),['Shell 1','Shell 2']);
  assert.equal(await shellTabs.first().getAttribute('aria-selected'),'true');
  await shellTabs.first().press('ArrowRight');
  await dock.locator('[data-terminal=screen-rows]').getByText('second-screen',{exact:true}).waitFor();
  await shellTabs.last().press('ArrowLeft');
  const terminalKeys=dock.getByRole('textbox',{name:'Terminal keyboard input',exact:true});
  await terminalKeys.press('Control+Alt+BracketLeft');
  assert.equal(await shellTabs.last().getAttribute('aria-selected'),'true');
  assert.equal(await terminalKeys.evaluate(input=>input===document.activeElement),true);
  await terminalKeys.press('Control+Alt+BracketRight');
  assert.equal(await shellTabs.first().getAttribute('aria-selected'),'true');
  await command('for i in {1..1200}; do echo "scrollback-$i"; done; echo done-scrolling','done-scrolling');
  const liveOutput=dock.getByRole('button',{name:'Live output',exact:true});
  const screen=dock.locator('[data-terminal=screen]');
  await terminalKeys.press('Shift+PageUp');
  await liveOutput.waitFor();
  await page.waitForFunction(()=>{
    const screen=document.querySelector('.ws-remote-terminal [data-terminal=screen]');
    const history=screen?.querySelector('[data-terminal=history-space]');
    return screen?.scrollTop>0 && screen.scrollTop<history.offsetHeight;
  });
  await terminalKeys.press('Shift+PageDown');
  await liveOutput.waitFor({state:'hidden'});
  assert.equal(await screen.evaluate(el=>el.scrollTop),await dock.locator('[data-terminal=history-space]').evaluate(el=>el.offsetHeight));
  await terminalKeys.press('Shift+PageUp');
  await liveOutput.waitFor();
  await terminalKeys.press('Control+Shift+Home');
  await dock.locator('[data-terminal=history-rows]').getByText('one-screen',{exact:true}).waitFor();
  assert.equal(await screen.evaluate(el=>el.scrollTop),0);
  await terminalKeys.press('Control+Shift+End');
  await liveOutput.waitFor({state:'hidden'});
  await page.evaluate(()=>{navigator.clipboard.write=async ([item])=>{
    window.copiedShell=await (await item.getType('text/plain')).text();
  };});
  await dock.getByRole('button',{name:'Copy terminal output',exact:true}).click();
  await page.waitForFunction(()=>typeof window.copiedShell==='string');
  const copiedShell=await page.evaluate(()=>window.copiedShell);
  assert.match(copiedShell,/\none-screen\n/);
  assert.match(copiedShell,/\nscrollback-1\n/);
  assert.match(copiedShell,/\nscrollback-1200\ndone-scrolling\n/);
  assert.doesNotMatch(copiedShell,/second-screen|\x1b/);
  await terminalKeys.press('Control+f');
  const terminalFind=dock.getByRole('search',{name:'Find in terminal',exact:true});
  const query=terminalFind.getByRole('searchbox',{name:'Find in terminal',exact:true});
  await query.and(page.locator(':focus')).waitFor();
  await query.fill('ONE-SCREEN');
  await terminalFind.getByText('1 of 2',{exact:true}).or(terminalFind.getByText('2 of 2',{exact:true})).waitFor();
  await page.waitForFunction(()=>[...CSS.highlights.get('terminal-match') || []].some(range=>range.toString()==='one-screen'));
  await query.press('Shift+Enter');
  await terminalFind.getByText('1 of 2',{exact:true}).waitFor();
  await shellTabs.last().click();
  await terminalFind.getByText('No matches',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>CSS.highlights.has('terminal-match')),false);
  await shellTabs.first().click();
  await query.press('Escape');
  await terminalFind.waitFor({state:'hidden'});
  await terminalKeys.and(page.locator(':focus')).waitFor();

  for (const viewport of [{width:1440,height:1000},{width:1024,height:640},{width:390,height:844}]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(compact => {
      const dock=document.querySelector('.ws-terminal-dock');
      const chat=dock.parentElement, log=chat.querySelector('.ws-log');
      const composer=chat.querySelector('.ws-dock');
      const leftGutter=(log.offsetWidth-log.clientWidth)/2+parseFloat(getComputedStyle(log).paddingLeft);
      const shell=dock.querySelector('[data-terminal=screen]').getBoundingClientRect();
      const bounds=dock.getBoundingClientRect(), available=chat.getBoundingClientRect();
      const left=available.left+leftGutter, right=available.right-leftGutter;
      const heading=dock.querySelector('.ws-terminal-head').firstElementChild.getBoundingClientRect();
      const actions=dock.querySelector('.ws-terminal-actions').getBoundingClientRect();
      const path=dock.querySelector('[data-path]').getBoundingClientRect();
      const status=dock.querySelector('[data-status]').getBoundingClientRect();
      const controls=['[data-interrupt]','[data-stop]','[data-terminal-find-open]','[data-copy]']
        .map(selector=>dock.querySelector(selector).getBoundingClientRect());
      const firstControl=controls[0];
      const toolbarFits=compact
        ? Math.max(path.bottom,status.bottom)<=firstControl.top && controls.every(rect=>rect.top===firstControl.top&&rect.right<=right+1)
        : firstControl.top<status.bottom&&firstControl.bottom>status.top;
      return Math.abs(leftGutter-parseFloat(getComputedStyle(composer).paddingLeft))<1 &&
        [heading.left,path.left,shell.left].every(edge=>Math.abs(edge-left)<1) && Math.abs(actions.right-right)<1 &&
        toolbarFits && bounds.bottom<=available.bottom+1 && shell.bottom<=bounds.bottom+1 && shell.height>=18 && shell.width>0;
    },viewport.width===390,{timeout:10_000});
  }
  await page.setViewportSize({width:1440,height:1000});

  const other=await browser.newContext();
  try {
    const visitor=await other.newPage(), connection=await other.newCDPSession(visitor);
    await connection.send('WebAuthn.enable');
    const device=await connection.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
      hasResidentKey:true,hasUserVerification:true,isUserVerified:true}});
    const {credentials}=await cdp.send('WebAuthn.getCredentials',{authenticatorId});
    await connection.send('WebAuthn.addCredential',{...device,credential:credentials[0]});
    await visitor.goto(origin+'/#/chats/start');
    await visitor.locator('.signin-go').click();
    await visitor.locator('.signin').waitFor({state:'detached'});
    assert.equal(await visitor.evaluate(async url=>(await fetch(url,{headers:Helios.auth.headers()})).status,endpoint+'/'+first),404);
  } finally { await other.close(); }

  await dock.getByRole('button',{name:'Close',exact:true}).click();
  await dock.waitFor({state:'detached'});
  for (const terminal of [first,second]) await until(page, async url=>(await fetch(url,{headers:Helios.auth.headers()})).status===404,endpoint+'/'+terminal);
  assert.deepEqual(errors,[]);
  console.log('remote-terminal: PASS');
} finally { await browser?.close(); await server?.close(); await rm(dir,{recursive:true,force:true}); }
