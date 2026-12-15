#!/usr/bin/env node
/* Project steering and rewind against a real Brain, a temp vault, and a fake model. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeGitHistory } from './fixtures/git-history.mjs';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { createHarness } from '../../brain/src/harness/session.ts';

const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE ||
  join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const dir = await realpath(await mkdtemp(join(tmpdir(),'helios-project-rewind-')));
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
let browser, server, harness;
try {
  const appDir=join(dir,'app'), dataDir=join(dir,'data'), folder=join(dir,'project');
  assert.equal(spawnSync('python3',['app/assemble.py','--out',join(appDir,'index.html')],{encoding:'utf8'}).status,0);
  const vault=new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  await mkdir(dataDir);
  await mkdir(folder);
  const index=new Index(':memory:'), log=new EventLog(vault);
  harness=await createHarness({vault,index,log,dataDir,homeDir:dir,backendFactory:()=>({
    steering:true,
    async *turn(_history,text,ctx) {
      if(text==='Steering fixture'){
        yield {t:'backend',target:'local-coder',reason:'Steering fixture'};
        for(let attempt=0; attempt<300 && !ctx.signal.aborted; attempt++){
          const direction=await ctx.takeSteering();
          if(direction){ yield {t:'text',v:'Applied direction: '+direction}; return; }
          await wait(50);
        }
      }else yield {t:'text',v:'Reply: '+text};
    },
    close(){},
  })});
  server=await startServer({config:{vault:dir,root:vault.root,port:0,dataDir,owner:'',hosts:[]},
    vault,index,log,policy:createPolicy(log),appDir,harness,probe:async()=>true});
  const {id}=await harness.create({cwd:folder,backend:'Local coder',mode:'plan'});
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BINARY ||
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const page=await context.newPage(), errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  const cdp=await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,
    hasUserVerification:true,isUserVerified:true}});
  const signIn=async()=>{
    await page.waitForFunction(()=>document.querySelector('.signin-go,.ws-win'));
    if(await page.locator('.signin-go').count()){
      await page.locator('.signin-go').click();
      await page.locator('.signin').waitFor({state:'detached'});
    }
  };
  await page.goto(server.url.replace('127.0.0.1','localhost')+'#/chats/start');
  await signIn();
  await page.locator('.ws-win.focus').waitFor();
  const openProject=id=>page.evaluate(id=>Helios.workspace.open({kind:'project',id},'tab'),id);
  await openProject(id);
  const active=page.locator('.ws-win.focus'), pane=active.locator('.ws-project-chat');
  const composer=pane.getByRole('textbox',{name:'Message',exact:true});
  const send=async text=>{
    await composer.fill(text);
    await pane.getByRole('button',{name:'Send',exact:true}).click();
  };
  const steer=pane.getByRole('button',{name:'Steer',exact:true});
  await send('Steering fixture');
  await steer.waitFor();
  await send('Queued direction');
  const queued=pane.locator('.ws-turn[data-queue-turn]',{hasText:'Queued direction'});
  await queued.getByRole('button',{name:'Steer now',exact:true}).click();
  await pane.getByText('Applied direction: Queued direction',{exact:true}).waitFor();
  await queued.waitFor({state:'detached'});
  await page.reload();
  await signIn();
  await pane.getByText('Applied direction: Queued direction',{exact:true}).waitFor();
  assert.equal(await pane.getByText('Queued direction',{exact:true}).count(),1);
  await steer.waitFor({state:'hidden'});

  await send('Steering fixture');
  await steer.waitFor();
  await send('Direction from the keyboard');
  await pane.getByRole('button',{name:'Steer now',exact:true}).waitFor();
  await composer.fill('Keep this draft');
  await composer.press((process.platform==='darwin'?'Meta':'Control')+'+Shift+Enter');
  await pane.getByText('Applied direction: Direction from the keyboard',{exact:true}).waitFor();
  assert.equal(await composer.inputValue(),'Keep this draft');
  await steer.waitFor({state:'hidden'});

  const rewindDialog=page.getByRole('dialog',{name:'Edit from here',exact:true});
  const oldTurn=pane.locator('.ws-turn',{hasText:'Applied direction: Queued direction'});
  await oldTurn.getByRole('button',{name:'Edit from here',exact:true}).click();
  const confirm=rewindDialog.getByRole('button',{name:'Return prompt to composer',exact:true});
  await confirm.click();
  await rewindDialog.waitFor({state:'detached'});
  assert.equal(await composer.inputValue(),'Keep this draft\n\nSteering fixture');
  await oldTurn.waitFor({state:'detached'});
  assert.equal(await pane.getByText('Applied direction: Direction from the keyboard',{exact:true}).count(),0);
  await page.reload();
  await signIn();
  assert.equal(await composer.inputValue(),'Keep this draft\n\nSteering fixture');
  await active.getByRole('button',{name:'More',exact:true}).click();
  await page.getByRole('menuitem',{name:'Conversation versions',exact:true}).click();
  const versions=page.getByRole('dialog',{name:'Conversation versions',exact:true});
  await versions.getByText('2 archived turns',{exact:true}).waitFor();
  await versions.getByRole('button',{name:'Open in new session',exact:true}).click();
  const recovered=page.locator('.ws-win',{has:page.locator('.ws-title',{hasText:/^Recovered: /})});
  await recovered.getByText('Applied direction: Direction from the keyboard',{exact:true}).waitFor();

  if(process.platform==='darwin'){
    const repo=await mkdtemp(join(dir,'rewind-source-'));
    assert.equal(spawnSync('/usr/bin/git',['-C',repo,'init','-q','-b','feature']).status,0);
    const history=await writeGitHistory(repo,'feature');
    assert.equal(spawnSync('/usr/bin/git',['-C',repo,'branch','switch-target',history.base]).status,0);
    const {id:project}=await harness.create({
      cwd:repo,backend:'Local coder',mode:'plan',worktree:{name:'rewind-fixture',start:'HEAD'},
    });
    const file=join(harness.get(project).cwd,'readme.txt');
    await writeFile(file,'Before the turn\n');
    await harness.setAutomaticCheckpoints(project,true);
    const {turnId}=await harness.send(project,'Edit the fixture');
    for(let attempt=0; attempt<240 && harness.get(project).state!=='idle'; attempt++)await wait(50);
    assert.equal(harness.get(project).state,'idle');
    await writeFile(file,'After the turn\n');
    await openProject(project);
    await pane.getByRole('button',{name:'Edit from here',exact:true}).click();
    await rewindDialog.getByRole('checkbox',{name:'Restore worktree files too'}).check({timeout:20000});
    await rewindDialog.getByText('readme.txt',{exact:true}).waitFor();
    const sequence=harness.events(project).length, preview=await harness.previewRewindRestore(project,turnId,sequence);
    await assert.rejects(page.evaluate(({project,turnId,sequence,revision})=>
      Helios.call('POST','/api/harness/sessions/'+project+'/git/submit-rewind',{turnId,sequence,revision}),
      {project,turnId,sequence,revision:preview.revision}),/step-up required/i);
    assert.equal(await readFile(file,'utf8'),'After the turn\n');
    await confirm.click();
    await rewindDialog.waitFor({state:'detached',timeout:20000});
    assert.equal(await readFile(file,'utf8'),'Before the turn\n');
    assert.equal(await composer.inputValue(),'Edit the fixture');
    assert.equal(harness.events(project).at(-1)?.t,'rewind');

    await writeFile(file,'branch-only version\n');
    assert.equal(await page.evaluate(()=>Helios.commands.run('switch-git-branch')),true);
    const switchDialog=page.getByRole('dialog',{name:'Switch Git branch',exact:true});
    await switchDialog.locator('select[name="branch"]').selectOption('refs/heads/switch-target');
    await switchDialog.getByRole('button',{name:'Review switch',exact:true}).click();
    await switchDialog.getByText('readme.txt',{exact:true}).waitFor();
    const ref='refs/heads/switch-target', switchPreview=await harness.previewBranchSwitch(project,ref);
    await assert.rejects(page.evaluate(({project,ref,revision})=>
      Helios.call('POST','/api/harness/sessions/'+project+'/git/submit-switch-branch',{ref,revision}),
      {project,ref,revision:switchPreview.revision}),/step-up required/i);
    assert.equal(await readFile(file,'utf8'),'branch-only version\n');
    await switchDialog.getByRole('button',{name:'Switch branch',exact:true}).click();
    await switchDialog.waitFor({state:'detached',timeout:20000});
    assert.equal(await readFile(file,'utf8'),'base-only version\n');
    assert.equal(spawnSync('/usr/bin/git',['-C',harness.get(project).cwd,'branch','--show-current'],{encoding:'utf8'}).stdout.trim(),'switch-target');

    const checkout=harness.get(project).cwd;
    const git=(...args)=>spawnSync('/usr/bin/git',['-C',checkout,...args],{encoding:'utf8'}).stdout.trim();
    const beforeHead=git('rev-parse','HEAD');
    await writeFile(file,'Uncommitted branch creation changes\n');
    await page.evaluate(()=>Helios.commands.run('switch-git-branch'));
    await switchDialog.locator('select[name="branch"]').selectOption('');
    await switchDialog.getByRole('textbox',{name:'Branch name',exact:true}).fill('created-from-browser');
    const previewResponse=page.waitForResponse(r=>r.url().endsWith('/git/preview-switch-branch') && r.request().method()==='POST');
    await switchDialog.getByRole('button',{name:'Review new branch',exact:true}).click();
    const createdPreview=await previewResponse;
    assert.deepEqual(createdPreview.request().postDataJSON(),{ref:'refs/heads/created-from-browser',create:true});
    const createdRevision=(await createdPreview.json()).revision;
    await switchDialog.getByRole('button',{name:'Create and switch',exact:true}).waitFor();
    await assert.rejects(page.evaluate(({project,revision})=>
      Helios.call('POST','/api/harness/sessions/'+project+'/git/submit-switch-branch',
        {ref:'refs/heads/created-from-browser',create:true,revision}),{project,revision:createdRevision}),/step-up required/i);
    assert.equal(git('branch','--show-current'),'switch-target');
    const submitResponse=page.waitForResponse(r=>r.url().endsWith('/git/submit-switch-branch') && r.request().method()==='POST');
    await switchDialog.getByRole('button',{name:'Create and switch',exact:true}).click();
    const createdSubmit=await submitResponse;
    assert.deepEqual(createdSubmit.request().postDataJSON(),{ref:'refs/heads/created-from-browser',create:true,revision:createdRevision});
    assert.equal(createdSubmit.ok(),true);
    await switchDialog.waitFor({state:'detached',timeout:20000});
    assert.equal(git('branch','--show-current'),'created-from-browser');
    assert.equal(git('rev-parse','HEAD'),beforeHead);
    assert.equal(await readFile(file,'utf8'),'Uncommitted branch creation changes\n');

    const companion=await mkdtemp(join(dir,'rewind-companion-'));
    assert.equal(spawnSync('/usr/bin/git',['-C',companion,'init','-q','-b','main']).status,0);
    await writeGitHistory(companion,'main');
    const {id:group}=await harness.create({cwd:repo,backend:'Local coder',mode:'plan',
      worktree:{name:'group-rewind-fixture',repositories:[companion]}});
    const grouped=harness.get(group), checkouts=[grouped.cwd,...grouped.dirs];
    for(const [i,path] of checkouts.entries())await writeFile(join(path,'readme.txt'),`Before in repo ${i}\n`);
    await harness.setAutomaticCheckpoints(group,true);
    await harness.send(group,'Edit the coordinated fixture');
    for(let attempt=0; attempt<240 && harness.get(group).state!=='idle'; attempt++)await wait(50);
    assert.equal(harness.get(group).state,'idle');
    for(const path of checkouts)await writeFile(join(path,'readme.txt'),'After the grouped turn\n');
    await openProject(group);
    await active.getByRole('button',{name:'More',exact:true}).click();
    await page.getByRole('menuitem',{name:'Checkpoints',exact:true}).click();
    const groupedCheckpoints=page.getByRole('dialog',{name:'Checkpoints',exact:true});
    const afterTurn=groupedCheckpoints.locator('.ws-checkpoint-row').filter({hasText:'After turn'})
      .filter({has:page.getByText('Edit the coordinated fixture',{exact:true})});
    await afterTurn.getByRole('button',{name:'Continue from checkpoint',exact:true}).click();
    const groupedFork=page.getByRole('dialog',{name:'Continue from checkpoint',exact:true});
    await groupedFork.locator('[name="name"]').fill('checkpoint-fork');
    const forkResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/sessions/'+group+'/fork'));
    await groupedFork.getByRole('button',{name:'Continue',exact:true}).click();
    const forked=await forkResponse;
    assert.equal(forked.ok(),true,await forked.text());
    const {id:forkedId}=await forked.json();
    await groupedFork.waitFor({state:'detached'});
    await page.waitForFunction(id=>Helios.current.page===id,forkedId);
    const newCheckouts=[harness.get(forkedId).cwd,...harness.get(forkedId).dirs];
    for(const [i,path] of newCheckouts.entries()){
      assert.equal(dirname(path),join(dir,'checkpoint-fork'));
      assert.equal(await readFile(join(path,'readme.txt'),'utf8'),`Before in repo ${i}\n`);
    }
    await openProject(group);
    await pane.getByRole('button',{name:'Edit from here',exact:true}).click();
    await rewindDialog.getByRole('checkbox',{name:'Restore worktree files too'}).check({timeout:20000});
    for(const path of checkouts)await rewindDialog.getByText(path,{exact:true}).waitFor();
    assert.equal(await rewindDialog.getByText('readme.txt',{exact:true}).count(),2);
    await confirm.click();
    await rewindDialog.waitFor({state:'detached',timeout:20000});
    for(const [i,path] of checkouts.entries())assert.equal(await readFile(join(path,'readme.txt'),'utf8'),`Before in repo ${i}\n`);
    assert.equal(await composer.inputValue(),'Edit the coordinated fixture');

    const {id:cleanupId}=await harness.create({cwd:repo,backend:'Local coder',mode:'plan',
      worktree:{name:'cleanup-browser-fixture',repositories:[companion]}});
    const clean=harness.get(cleanupId), cleanPaths=[clean.cwd,...clean.dirs];
    await openProject(cleanupId);
    await page.waitForFunction(id=>Helios.current.page===id,cleanupId);
    const cleanupPreview=await harness.previewWorktreeGroupRemoval(cleanupId);
    await assert.rejects(page.evaluate(({id,revision})=>Helios.call('POST','/api/harness/sessions/'+id+'/git/submit-remove-worktree-group',{revision}),
      {id:cleanupId,revision:cleanupPreview.revision}),/step-up required/i);
    await active.getByRole('button',{name:'More',exact:true}).click();
    await page.getByRole('menuitem',{name:'Clean up workspace…',exact:true}).click();
    const cleanup=page.getByRole('dialog',{name:'Clean up workspace',exact:true});
    for(const path of cleanPaths)await cleanup.locator('li').filter({hasText:path}).waitFor();
    const wideViewport=page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>{
      const root=document.querySelector('.ws-root'), active=root?.querySelector('.ws-win.focus');
      return active && Math.abs(active.clientWidth-root.clientWidth)<=1 && Math.abs(active.clientHeight-root.clientHeight)<=1;
    });
    assert.equal(await cleanup.evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth),true,'long paths fit the phone dialog');
    await cleanup.getByRole('button',{name:'Clean up workspace',exact:true}).click();
    await cleanup.waitFor({state:'detached',timeout:20000});
    await page.setViewportSize(wideViewport);
    assert.equal(harness.get(cleanupId).archived,true);
    assert.equal(harness.get(cleanupId).worktreeCleanup,'removed');
    await assert.rejects(stat(dirname(clean.cwd)),{code:'ENOENT'});
    await openProject(group);
    await page.waitForFunction(id=>Helios.current.page===id,group);
  }
  await composer.fill('Unsent project draft');
  await composer.evaluate(async input=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=4;
    const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const clipboardData=new DataTransfer();
    clipboardData.items.add(new File([image],'fixture.png',{type:'image/png'}));
    input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  });
  const attachment=pane.getByRole('img',{name:'Attached image',exact:true});
  await attachment.waitFor();
  const source=await attachment.getAttribute('src');
  await active.getByRole('button',{name:'Close window',exact:true}).click();
  assert.equal(await page.evaluate(()=>Helios.commands.run('reopen-closed-tab')),true);
  await attachment.waitFor();
  assert.equal(await attachment.getAttribute('src'),source);
  assert.equal(await composer.inputValue(),'Unsent project draft');
  await composer.fill('');
  await active.getByRole('button',{name:'Close window',exact:true}).click();
  assert.equal(await page.evaluate(()=>Helios.commands.run('reopen-closed-tab')),true);
  await attachment.waitFor();
  assert.equal(await attachment.getAttribute('src'),source,'an image-only draft also survives closing the tab');
  assert.deepEqual(errors,[]);
  console.log('project-rewind: PASS');
} finally {
  await browser?.close();
  await server?.close();
  await harness?.close();
  await rm(dir,{recursive:true,force:true});
}
