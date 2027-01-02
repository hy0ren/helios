import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COLLECTIONS } from '../../brain/src/collections.ts';
import { Vault } from '../../brain/src/vault.ts';
import { Index } from '../../brain/src/index-db.ts';
import { EventLog } from '../../brain/src/log.ts';
import { createPolicy } from '../../brain/src/policy.ts';
import { startServer } from '../../brain/src/server.ts';
import { Client, Authenticator } from '../../brain/test/helpers/authenticator.ts';
import { loadChromium, launchChrome } from './lib.mjs';

const dir = await mkdtemp(join(tmpdir(),'helios-handoff-browser-'));
const route = '/api/continuity';
let browser, server;
try {
  const appDir = join(dir,'app');
  execFileSync('python3',['app/assemble.py','--out',join(appDir,'index.html')]);
  const vault = new Vault(join(dir,'vault'));
  await vault.ensureLayout();
  const index = new Index(':memory:'), log = new EventLog(vault);
  const chatId = 'chat-00000000-0000-0000-0000-000000000001';
  const chatPath = 'Chats/handoff-fixture.md';
  const transcript = Array.from({length:30},(_,n)=>'### Daniel · 2026-12-30T09:00:00Z\n\nReading position entry '+n+' with enough text to wrap at different widths.\n\n').join('');
  const note = await vault.write(chatPath,{id:chatId,type:'chat',title:'Reading position',sensitivity:'cloud',source:{kind:'user',ref:chatId}},transcript);
  index.upsert('chats',COLLECTIONS.chats.toRecord(note),note);
  server = await startServer({config:{vault:dir,root:vault.root,port:0,dataDir:dir,owner:'',hosts:[]},
    vault,index,log,policy:createPolicy(log),appDir,probe:async()=>true});
  const host = 'localhost:'+new URL(server.url).port;
  const mac = new Client(server.url,host), phone = new Client(server.url,host), passkey = new Authenticator();
  assert.equal((await mac.get(route)).status,401);
  assert.equal((await mac.register(passkey)).status,200);
  assert.equal((await phone.login(passkey)).status,200);
  assert.notEqual(mac.session,phone.session);
  assert.equal((await mac.post(route,{revision:null,target:null},{origin:'https://example.com'})).status,403);
  assert.equal((await mac.post(route,{revision:null,target:{section:'chats',page:'chat-00000000-0000-0000-0000-000000000000',position:0}})).status,403);

  browser = await launchChrome(await loadChromium());
  const errors = [];
  async function device(client,width,height) {
    const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce',hasTouch:width<500});
    await context.addCookies([{name:'helios_session',value:client.cookie.split('=')[1],url:server.url,httpOnly:true,sameSite:'Strict'}]);
    await context.addInitScript(token=>localStorage.setItem('helios.session',token),client.session);
    const page = await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.goto(server.url+'/#/chats/start');
    await page.locator('.ws-win.focus textarea').waitFor();
    return {page,context,field:page.locator('.ws-win.focus textarea'),launch:page.getByRole('button',{name:'Device handoff',exact:true}),
      dialog:page.getByRole('dialog',{name:'Device handoff',exact:true})};
  }
  const desktop = await device(mac,1440,900), mobile = await device(phone,320,700);
  const action = (device,name) => device.dialog.getByRole('button',{name,exact:true});
  const close = async device => {
    await device.page.keyboard.press('Escape');
    await device.dialog.waitFor({state:'hidden'});
  };
  const waitText = (device,value) => device.dialog.getByText(value,{exact:true}).waitFor();
  const read = async () => (await mac.get(route)).body;

  await desktop.field.fill('Draft started on Mac');
  await desktop.launch.focus();
  await desktop.page.keyboard.press('Enter');
  await waitText(desktop,'No handoff available.');
  await action(desktop,'Save this location').click();
  await waitText(desktop,'Saved for another device.');
  await close(desktop);
  assert(await desktop.launch.evaluate(el=>document.activeElement===el),'Escape returns focus to the launcher');

  await mobile.field.fill('Phone draft');
  await mobile.launch.click();
  await mobile.dialog.getByText('Review saved draft',{exact:true}).click();
  await waitText(mobile,'Draft started on Mac');
  if (process.env.HELIOS_SHOTS) await mobile.page.screenshot({path:join(process.env.HELIOS_SHOTS,'device-handoff-320.png')});
  assert(await mobile.dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'320px dialog fits without horizontal scrolling');
  await action(mobile,'Resume and add saved draft').click();
  await mobile.page.waitForFunction(()=>document.querySelector('.ws-win.focus textarea')?.value==='Phone draft\n\nDraft started on Mac');

  await desktop.field.fill('Offline desktop draft');
  await desktop.launch.click();
  await action(desktop,'Replace saved handoff').waitFor();
  await desktop.context.setOffline(true);
  await action(desktop,'Replace saved handoff').click();
  await waitText(desktop,'Waiting for the Mac. Keep Helios open to retry.');
  const prior = await read();
  assert.equal((await phone.post(route,{revision:prior.revision,target:{section:'chats',page:'start',draft:'Newer phone draft',position:0}})).status,200);
  await desktop.context.setOffline(false);
  await waitText(desktop,'Another device changed the saved handoff. Choose which version to keep.');
  assert.equal((await read()).target.draft,'Newer phone draft');
  await action(desktop,'Keep this device’s handoff').click();
  await waitText(desktop,'Saved for another device.');
  assert.equal((await read()).target.draft,'Offline desktop draft');
  await close(desktop);

  await desktop.page.evaluate(()=>Helios.commands.runMenu('new-invisible-chat'));
  await desktop.page.locator('.ws-win.focus .ws-invisible textarea').fill('Invisible text');
  await desktop.launch.click();
  await desktop.dialog.getByText('Review saved draft',{exact:true}).waitFor();
  assert.equal(await action(desktop,'Replace saved handoff').isDisabled(),true);
  assert.doesNotMatch(JSON.stringify(await read()),/Invisible text/);
  await close(desktop);

  const created = await mac.post('/api/missions',{action:'create',plan:true,title:'Prepare device launch'});
  assert.equal(created.status,200);
  const mission = created.body.id || created.body.mission?.id;
  assert.match(mission,/^[0-9a-f-]{36}$/);
  await desktop.page.goto(server.url+'/#/command/missions?mission='+mission);
  await desktop.page.getByRole('tab',{name:'Kanban'}).click();
  await desktop.launch.click();
  await action(desktop,'Replace saved handoff').click();
  await waitText(desktop,'Saved for another device.');
  const saved = await read();
  assert.deepEqual([saved.target.mission,saved.target.missionTab],[mission,'board']);
  await close(desktop);
  await mobile.launch.click();
  await action(mobile,'Resume saved handoff').click();
  await mobile.page.getByRole('tabpanel',{name:'Kanban'}).waitFor();
  assert.equal(mobile.page.url().split('mission=')[1],mission);

  await desktop.page.goto(server.url+'/#/chats/'+chatId);
  const chatLog = '.ws-win.focus .ws-log';
  await desktop.page.getByText('Reading position entry 29 with enough text to wrap at different widths.',{exact:true}).waitFor();
  await desktop.page.locator(chatLog).evaluate(log=>{ log.scrollTop = (log.scrollHeight-log.clientHeight)*0.35; });
  await desktop.launch.click();
  await action(desktop,'Replace saved handoff').click();
  await waitText(desktop,'Saved for another device.');
  assert.ok(Math.abs((await read()).target.position-0.35)<0.01);
  await mobile.launch.click();
  await action(mobile,'Resume saved handoff').click();
  await mobile.page.waitForURL('**/#/chats/'+chatId);
  await mobile.page.waitForFunction(selector=>{
    const log = document.querySelector(selector);
    return log && Math.abs(log.scrollTop/(log.scrollHeight-log.clientHeight)-0.35)<0.01;
  },chatLog);
  await vault.write(chatPath,{...note.fm,sensitivity:'local'},transcript);
  assert.equal((await read()).target,null,'even a stale cloud index cannot expose a chat that has become local');

  await close(desktop);
  for (const width of [320,390,430,768,1024,1440,1920]) {
    await mobile.page.setViewportSize({width,height:850});
    await mobile.launch.click();
    await waitText(mobile,'No handoff available.');
    assert(await mobile.dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'dialog fits at '+width+'px');
    await close(mobile);
  }
  assert.deepEqual(errors,[]);
  console.log('OK device handoff across signed-in desktop and 320px phone, offline conflict, invisible exclusion, mission resume and chat reading position');
} finally {
  await browser?.close();
  await server?.close();
  await rm(dir,{recursive:true,force:true});
}
