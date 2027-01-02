// A repeated navigation soak with a disposable brain and a single signed-in phone viewport.
import assert from 'node:assert/strict';
import {fixture} from '../../app/tests/support/fixture.mjs';

await fixture(async ({page,context})=>{
  await page.setViewportSize({width:390,height:844});
  const dev=await context.newCDPSession(page);
  await dev.send('Performance.enable');
  const pages=['about','missions','timeline','overview'];
  const samples=[];
  for(let i=1;i<=60;i++){
    for(const target of pages){
      await page.evaluate(p=>Helios.navigate('command',p),target);
      await page.waitForFunction(p=>Helios.current.page===p,target);
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
    }
    if(i%10) continue;
    await page.waitForTimeout(1200);
    await dev.send('HeapProfiler.collectGarbage');
    const {metrics}=await dev.send('Performance.getMetrics');
    const sample=Object.fromEntries(metrics.filter(m=>['JSHeapUsedSize','Nodes','JSEventListeners','Documents'].includes(m.name)).map(m=>[m.name,m.value]));
    samples.push(sample);
    console.log(i*pages.length,sample);
    assert.equal(await page.locator('.page-ghost').count(),0);
  }
  const first=samples[0], last=samples.at(-1);
  assert.ok(last.Nodes<first.Nodes*1.25,'retained DOM nodes grew by 25%');
  assert.ok(last.JSEventListeners<first.JSEventListeners*1.25,'retained event listeners grew by 25%');
  assert.ok(last.JSHeapUsedSize<first.JSHeapUsedSize*1.25,'retained JS heap grew by 25%');
});
