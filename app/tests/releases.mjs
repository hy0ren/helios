import assert from 'node:assert/strict';
import { fixture } from './support/fixture.mjs';

await fixture(async ({page,origin,main})=>{
  for(const path of ['releases','agent-control','missions']){
    const res=await fetch(origin+'/api/'+path);
    assert.equal(res.status,401,path+' requires a session');
  }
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
  await page.reload();
  await main.getByRole('switch',{name:'Automatic update checks',checked:true}).waitFor();
  await main.getByRole('button',{name:'Check for updates',exact:true}).press('Enter');
  await main.getByText('Running brain',{exact:true}).waitFor();
  assert.equal(await main.getByRole('button',{name:'Update and restart'}).count(),0);
  for(const width of [320,390,430,768,1024,1440,1920]) {
    await page.setViewportSize({width,height:820});
    assert(await main.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'About overflow at '+width);
  }
  console.log('Releases, authentication, search, preferences and responsive layout passed');
});
