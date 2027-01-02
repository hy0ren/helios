import assert from 'node:assert/strict';
import { fixture } from './support/fixture.mjs';

await fixture(async ({page,origin,main})=>{
  for(const path of ['releases','agent-control','missions','decisions','continuity','meetings/transcribe']){
    const res=await fetch(origin+'/api/'+path);
    assert.equal(res.status,401,path+' requires a session');
  }
  const changes=await page.evaluate(()=>{
    const build=Helios.build;
    const report={pending:[],ui:build,available:build};
    const desktop={installed:build,running:build};
    const outdated={...build,components:{...build.components,desktop:'old'}};
    return [Helios.releaseChanges(report,{...desktop,canUpdate:true,candidate:build}),
      Helios.releaseChanges(report,{...desktop,canUpdate:true,candidate:{...build,artifact:'b'},installed:{...build,artifact:'a'}}),
      Helios.releaseChanges(report,{...desktop,running:outdated}),
      Helios.releaseChanges(report,{...desktop,installed:outdated})];
  });
  assert.deepEqual(changes,[[],['prepared'],['restart desktop'],['rebuild desktop']]);
  await page.evaluate(()=>Helios.navigate('command','about'));
  await main.getByRole('heading',{name:'About Helios',exact:true}).waitFor();
  await main.getByText('Release #1',{exact:false}).first().waitFor();
  const filter=main.getByRole('searchbox',{name:'Search release history'});
  await filter.fill('unlabeled');
  await main.getByText(/Unlabeled notes/).waitFor();
  await filter.fill('zzzz-no-result');
  await main.getByText('No releases match.').waitFor();
  const toggle=main.getByRole('switch',{name:'Automatic update checks'});
  await toggle.press('Space');
  await page.evaluate(()=>{
    const panel=Helios.panel;
    panel.open();
    document.querySelector('#hp-input').value='First unsent draft';
    panel.tabs.open('Second tab');
    document.querySelector('#hp-input').value='Second unsent draft';
    if(!panel.prepareRestart()) throw Error('Panel could not prepare for restart');
  });
  await page.reload();
  await main.getByRole('switch',{name:'Automatic update checks',checked:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>{
    const input=document.querySelector('#hp-input'), second=input.value;
    Helios.panel.tabs.prev();
    return [second,input.value,Helios.panel.tabs.list().length,sessionStorage.getItem('helios.panelRestart')];
  }),['Second unsent draft','First unsent draft',2,null]);
  assert(await page.evaluate(()=>{
    Helios.panel.ask('',{title:'Attached',context:'Sensitive context'});
    return !Helios.panel.prepareRestart() && !sessionStorage.getItem('helios.panelRestart');
  }));
  await page.evaluate(()=>document.querySelector('[aria-label="Remove Attached from context"]').click());
  assert(await page.evaluate(()=>{ const ready=Helios.panel.prepareRestart(); Helios.panel.cancelRestart(); return ready; }),'removing it allows a restart');
  await main.getByRole('button',{name:'Check for updates',exact:true}).press('Enter');
  await main.getByText('Running brain',{exact:true}).waitFor();
  assert.equal(await main.getByRole('button',{name:'Update and restart'}).count(),0);
  for(const width of [320,390,430,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:820});
    assert(await main.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'About overflow at '+width);
  }
  // Out-of-date builds, with a stand-in for the desktop app: each part says what it needs, and nothing restarts over unsaved work.
  await page.setViewportSize({width:1440,height:900});
  await page.route('**/api/releases',async route=>{
    const response=await route.fetch(), report=await response.json(), old=b=>({...b,components:{...b.components,brain:'0'.repeat(64),desktop:'0'.repeat(64)}});
    await route.fulfill({response,json:{...report,running:old(report.available),ui:report.available,pending:['brain'],
      helpers:[{name:'file-search',state:'stale',version:'0.1.0',builtAt:report.available.builtAt},{name:'folder-index',state:'changed',version:'0.1.0',builtAt:report.available.builtAt},{name:'activity-filter',state:'missing'}]}});
  });
  const open=async()=>{ await page.evaluate(()=>Helios.navigate('command','overview')); await page.evaluate(()=>Helios.navigate('command','about')); };
  await page.evaluate(()=>{
    const real=window.heliosDesktop;
    window.updateCalls=[];
    window.fakeDesktop=on=>{ window.heliosDesktop=on?{
      async releaseInfo(){ const {available}=await Helios.call('GET','/api/releases'), old={...available,version:'1.0.0',artifact:'a'.repeat(64),components:{...available.components,desktop:'0'.repeat(64)}};
        return {installed:old,running:old,candidate:{...available,artifact:'b'.repeat(64)},   // every signed build has its own artifact
         previous:old,canUpdate:true,canRollback:true,reason:''}; },
      updateRelease:action=>{ window.updateCalls.push(action); window.updateProgress('Verifying the application and the local build receipt…');
        return new Promise(done=>{ window.finishUpdate=message=>done({message}); }); },
      onUpdateProgress:fn=>{ window.updateProgress=fn; return ()=>{}; }
    }:real; };
    window.fakeDesktop(true);
  });
  await open();
  const row=(title,state)=>main.locator('.lrow').filter({has:page.getByText(title,{exact:true})}).filter({hasText:state}).waitFor();
  await main.getByText('Updates available on this Mac.').waitFor();
  const version = await page.evaluate(() => Helios.build.version);
  for(const [title,state] of [['Running brain','Restart brain'],['Installed desktop','Rebuild'],['Running desktop','Restart'],['Prepared update',version],['CLI source',version],['This interface',version],
    ['file-search','Rebuild'],['folder-index','Changed'],['activity-filter','Not installed']]) await row(title,state);
  const install=main.getByRole('button',{name:'Update and restart'}), says=main.locator('[data-release-status]'), calls=()=>page.evaluate(()=>window.updateCalls);
  await page.evaluate(()=>{ window.realPrepare=Helios.workspace.prepareRestart; Helios.workspace.prepareRestart=()=>false; });
  await install.click(); await says.getByText(/Close invisible conversations and check that your drafts can be saved/).waitFor();
  assert.deepEqual(await calls(),[],'nothing starts while work could be lost');
  await page.evaluate(()=>{ Helios.workspace.prepareRestart=window.realPrepare; });
  await install.click(); await says.getByText('Verifying the application and the local build receipt…').waitFor();
  assert.deepEqual(await calls(),['install']); assert(await install.isDisabled(),'one update at a time');
  await page.evaluate(()=>window.finishUpdate('Finish active jobs, chats and project work before updating.'));
  await says.getByText('Finish active jobs, chats and project work before updating.').waitFor(); assert(await install.isEnabled());
  // Settings says the same, by itself.
  await page.evaluate(()=>Helios.navigate('settings','studio'));
  await page.locator('[data-update-state]').filter({hasText:'Update available'}).waitFor();
  await page.evaluate(()=>window.fakeDesktop(false)); await page.unroute('**/api/releases');
  await page.route('**/api/releases',async route=>{ const response=await route.fetch(), r=await response.json(); await route.fulfill({response,json:{...r,pending:[],ui:null,available:{...r.available,latest:0}}}); });
  const again=async()=>{ await page.evaluate(()=>Helios.navigate('command','about')); await page.evaluate(()=>Helios.navigate('settings','studio')); };
  await again(); await page.locator('[data-update-state]').filter({hasText:'No updates waiting'}).waitFor(); await page.unroute('**/api/releases');
  await page.route('**/api/releases',route=>route.fulfill({status:503,json:{error:'x'}}));
  await again(); await page.locator('[data-update-state]').filter({hasText:'Could not check for updates'}).waitFor(); await page.unroute('**/api/releases');
  console.log('Releases, authentication, search, preferences and responsive layout passed');
});
