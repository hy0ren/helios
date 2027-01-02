import assert from 'node:assert/strict';
import { fixture } from './support/fixture.mjs';

await fixture(async ({page,main})=>{
  await page.evaluate(()=>Helios.source.poll()); // Finish the first startup health request before counting.
  let polls=0;
  await page.route('**/api/health',async route=>{
    polls++;
    await route.continue();
  });
  await page.evaluate(()=>Promise.all(Array.from({length:12},()=>Helios.source.poll())));
  assert.equal(polls,1,'simultaneous polls share one response');
  await page.unroute('**/api/health');
  await page.evaluate(()=>Helios.navigate('command','missions'));
  const primary=main.locator('.btn-primary').first();
  await primary.waitFor();
  for(const theme of ['apollo','helios','luna','amoled']) {
    await page.evaluate(id=>HeliosTheme.set(id),theme);
    await page.waitForFunction(()=>!document.documentElement.classList.contains('theme-fade'));
    await primary.hover();
    const ratio=await primary.evaluate(button=>{
      const style=getComputedStyle(button);
      if (!button.matches(':hover') || !style.backgroundColor.startsWith('rgb(')) throw Error('Expected opaque hovered button');
      const brightness=Number(style.filter.match(/brightness\(([.0-9]+)/)?.[1] || 1);
      function luminance(color) {
        const c=color.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>Math.min(1,n*brightness/255))
          .map(n=>n<=.04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
        return .2126*c[0]+.7152*c[1]+.0722*c[2];
      }
      return (luminance(style.color)+.05)/(luminance(style.backgroundColor)+.05);
    });
    assert.ok(ratio>=4.5,theme+' primary hover contrast '+ratio);
  }
  await page.evaluate(()=>{HeliosTheme.set('helios');Helios.navigate('command','overview');});
  await main.locator('.ov-stage').waitFor();
  // The test intercepts this on demand so no real speech service receives a probe.
  await page.route('**/api/diagnostics/local',route=>route.fulfill({json:{
    speech:{input:true,output:false,converter:true},models:{total:3,loaded:1,unavailable:1}
  }}));
  await page.evaluate(()=>Helios.openSettings('studio'));
  await page.getByRole('button',{name:'Check services'}).press('Enter');
  await page.getByText(/Speech input reachable, output unreachable.*1 of 3 local models loaded/).waitFor();
  await page.keyboard.press('Escape');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:390,height:844});
  const result=await page.evaluate(async()=>{
    const frames=[];
    let raf;
    function frame(now) { frames.push(now); raf=requestAnimationFrame(frame); }
    raf=requestAnimationFrame(frame);
    const baseline=document.querySelectorAll('*').length;
    for (const target of ['missions','about','overview','missions','about','overview']) {
      Helios.navigate('command',target);
      const start=performance.now();
      while (Helios.current.page!==target && performance.now()-start<4000) await new Promise(ok=>requestAnimationFrame(ok));
      if (Helios.current.page!==target) throw Error('Failed navigation '+target);
      await new Promise(ok=>setTimeout(ok,400));
    }
    cancelAnimationFrame(raf);
    const gaps=frames.slice(1).map((time,i)=>time-frames[i]).sort((a,b)=>a-b);
    return {frames:frames.length,p95:gaps[Math.floor(gaps.length*.95)],over50:gaps.filter(n=>n>50).length,
      nodesBefore:baseline,nodesAfter:document.querySelectorAll('*').length,ghosts:document.querySelectorAll('.page-ghost').length};
  });
  console.log('390px live page transitions',JSON.stringify(result));
  assert.ok(result.frames>12 && Number.isFinite(result.p95));
  assert.equal(result.ghosts,0);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.evaluate(()=>Helios.motion.reduced()),true);
  await page.evaluate(()=>Helios.navigate('pillars','social:Family'));
  await main.getByRole('heading',{name:'Family',exact:true}).first().waitFor();
  assert.equal(await main.getByRole('button',{name:'Add a family member'}).count(),1);
  await page.setViewportSize({width:768,height:900});
  await page.evaluate(()=>{document.body.style.zoom='1.25';Helios.navigate('command','about');});
  await main.locator('[data-build-label] strong').waitFor();
  assert.ok(await main.evaluate(el=>el.scrollWidth <= el.clientWidth+1),'zoomed release page fits');
});
