import assert from 'node:assert/strict';
import { fixture } from './support/fixture.mjs';

await fixture(async ({page,main}) => {
  await page.evaluate(() => {
    window.MediaRecorder = class extends MediaRecorder {
      constructor(...args) {
        super(...args);
        window.capturedBytes = 0;
        this.addEventListener('dataavailable',e=>{ window.capturedBytes += e.data.size; });
      }
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext(), source = audio.createOscillator(), dest = audio.createMediaStreamDestination();
      source.connect(dest); source.start(); await audio.resume();
      dest.stream.oninactive=()=>audio.close();
      window.testMic = dest.stream.getTracks()[0];
      return dest.stream;
    };
    Helios.navigate('briefing','meetings');
  });
  await main.getByLabel('Another meeting').fill('Design review');
  await main.getByRole('button',{name:'Prepare',exact:true}).click();
  const button = name=>main.getByRole('button',{name,exact:true});
  const consent = main.getByRole('checkbox',{name:/everyone agreed/i});
  await consent.waitFor();
  assert.ok(await button('Start recording').isDisabled());
  let uploads = 0;
  await page.route('**/api/meetings/transcribe', async route=>{
    assert.equal(route.request().headers()['recording-consent'],'participants');
    assert.ok(route.request().postDataBuffer().length);
    uploads++;
    await route.fulfill({json:{text:'Action: review the launch'}});
  });
  await consent.press('Space');
  await button('Start recording').click();
  await button('Stop and transcribe').waitFor();
  await page.waitForFunction(()=>testMic.readyState==="live");
  await page.waitForFunction(()=>window.capturedBytes>0);
  await button('Stop and transcribe').click();
  await button('Add to notes').waitFor();
  assert.equal(await main.getByLabel('Notes',{exact:true}).inputValue(),'');
  await button('Add to notes').click();
  assert.equal(await main.getByLabel('Notes',{exact:true}).inputValue(),'Action: review the launch');
  assert.equal(await page.evaluate(()=>testMic.readyState),'ended');
  await consent.press('Space');
  await button('Start recording').click();
  await button('Stop and transcribe').waitFor();
  await page.evaluate(()=>Helios.navigate('command','overview'));
  await page.waitForFunction(()=>testMic.readyState==='ended');
  assert.equal(uploads,1);
  await page.evaluate(()=>{
    window.MediaRecorder=class {
      start(){this.state='recording';}
      stop(){this.state='inactive'; queueMicrotask(()=>this.onstop());}
    };
    Helios.navigate('briefing','meetings');
  });
  await main.getByLabel('Another meeting').fill('Empty recording');
  await button('Prepare').click();
  await consent.press('Space');
  await button('Start recording').click();
  await button('Stop and transcribe').click();
  await main.getByText(/No audio captured/).waitFor();
  assert.equal(uploads,1,'an empty clip stays on this device');
  assert.equal(await page.evaluate(()=>testMic.readyState),'ended');
});
