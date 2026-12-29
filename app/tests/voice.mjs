import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../shell/41-voice.js', import.meta.url), 'utf8');
let resolveMic, stopped = 0;
let resume = () => {};
const H = { holdCtrl() {}, auth: { headers: () => ({}) }, orb: { listen() {}, stop() {}, envelope() {} }, emit() {} };
const document = { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null };
const scope = { Helios: H, document, window: {}, navigator: { mediaDevices: { getUserMedia: () => new Promise(r => { resolveMic = r; }) } }, AudioContext: class { resume() { return resume(); } }, MediaRecorder: class {}, setTimeout, clearTimeout, setInterval, clearInterval, AbortController, URLSearchParams, Blob, console };
vm.runInNewContext(source, scope);
H.voice.studio({ state: 'listening', text: '' });
assert.equal(H.voice.displayState(), 'listening');
assert.equal(H.voice.state, 'standing-by', 'a remote microphone never starts capture on this device');
H.voice.studio({ state: 'speaking', text: 'Lunch at noon.' });
assert.equal(H.voice.displayState(), 'speaking');
H.voice.studio({ state: 'standing-by' });
assert.equal(H.voice.displayState(), 'standing-by');
const pending = H.voice.start();
H.voice.studio({ state: 'speaking' });
assert.equal(H.voice.displayState(), 'listening', 'push to talk takes precedence');
await Promise.resolve();
H.voice.stop();
resolveMic({ getTracks: () => [{ stop() { stopped++; } }] });
await pending;
assert.equal(stopped, 1, 'permission arriving after stop releases tracks');
assert.equal(H.voice.state, 'standing-by');
scope.navigator.mediaDevices.getUserMedia = async () => { throw new Error('denied'); };
await H.voice.start();
assert.equal(H.voice.state, 'blocked');
let resumeContext, requested = 0;
resume = () => new Promise(r => { resumeContext = r; });
scope.navigator.mediaDevices.getUserMedia = async () => { requested++; throw new Error('unexpected permission request'); };
const starting = H.voice.start();
H.voice.stop();
resumeContext();
await starting;
assert.equal(requested, 0, 'cancelled audio startup does not request microphone permission');
resume = async () => { throw new Error('Playback unavailable'); };
await H.voice.read('Briefings/Daily/today.md');
assert.equal(H.voice.state, 'blocked', 'audio setup failures end a read aloud');
console.log('voice lifecycle OK');
// Run the assembled UI with browser media APIs replaced, never granting real permissions.
const { spawnSync } = await import('node:child_process');
const { mkdtemp, rm } = await import('node:fs/promises');
const { sectionAsset } = await import('./fixtures/section-assets.mjs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
const { pathToFileURL } = await import('node:url');
const { loadChromium, launchChrome } = await import('./lib.mjs');
const chromium = await loadChromium();
const work = await mkdtemp(join(tmpdir(), 'helios-voice-'));
const html = join(work, 'index.html');
assert.equal(spawnSync('python3', ['app/assemble.py', '--out', html]).status, 0);
const browser = await launchChrome(chromium);
try {
  const fakes = () => {
    window.__tracksStopped = 0; window.__level = 0; window.__played = 0; window.__audioStopped = 0;
    window.EventSource = class extends EventTarget {
      constructor() {
        super(); this.readyState = 1;
        setTimeout(() => this.onopen?.(), 0);
      }
    };
    window.__mics = 0; Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => (window.__mics++, { getTracks: () => [{ stop() { window.__tracksStopped++; } }] }) } });
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['recording']) }); setTimeout(() => this.onstop?.(), 0); }
    };
    window.AudioContext = class {
      constructor() { this.currentTime = 0; this.destination = {}; }
      async resume() {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createAnalyser() { return { fftSize: 512, connect() {}, disconnect() {}, getFloatTimeDomainData(a) { a.fill(window.__level); } }; }
      async decodeAudioData() { return { duration: 3 }; }
      createBufferSource() { return { connect() {}, disconnect() {}, start() { window.__played++; window.__finishAudio = () => this.onended?.(); }, stop() { window.__audioStopped++; this.onended?.(); } }; }
    };
    const nativeFetch = window.fetch;
    window.fetch = (url, opts) => {
      if (String(url) === '/api/voice/read') {
        window.__readRequest = JSON.parse(opts.body);
        return Promise.resolve(new Response('event: audio\ndata: {"seq":0,"b64":"AAAA"}\n\nevent: done\ndata: {}\n\n'));
      }
      if (String(url).startsWith('/api/voice/turn')) {
        const multipart = opts.body instanceof FormData;
        window.__voiceRequest = { url, type: multipart ? opts.body.get('audio').type : opts.headers['content-type'], size: multipart ? opts.body.get('audio').size : opts.body.size,
          inline: multipart ? JSON.parse(opts.body.get('inlineContext')) : undefined };
        if (window.__streamVoice) return Promise.resolve(new Response(new ReadableStream({ start(controller) {
          window.__voiceSend = (event, data) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          window.__voiceDone = () => controller.close();
        } })));
        return Promise.resolve(new Response('event: heard\ndata: {"text":"' + (window.__heard || 'hello Helios') + '"}\n\nevent: meta\ndata: {"chatId":"voice-test"}\n\nevent: text\ndata: {"t":"Hello Daniel"}\n\nevent: audio\ndata: {"seq":0,"b64":"AAAA"}\n\nevent: done\ndata: {}\n\n'));
      }
      return nativeFetch(url, opts);
    };
  };
  const built = await readFile(html, 'utf8');
  // A stubbed brain on a live origin: voice is live-only.
  async function brainPage(asks = [], settings = {}, data = {}) {
    const brain = { posts: [] };
    const p = await browser.newPage({ reducedMotion: 'reduce' });
    await p.addInitScript(fakes);
    await p.route('http://helios.test/**', route => {
      const u = new URL(route.request().url()), json = b => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
      const asset = sectionAsset(html, u.pathname);
      if (asset) return route.fulfill(asset);
      if (!u.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'text/html', body: built });
      if (u.pathname === '/api/stream') return route.fulfill({ contentType: 'text/event-stream', body: '' });
      if (u.pathname === '/api/approvals') return json(asks);
      if (u.pathname === '/api/voice/settings') { if (route.request().method() === 'POST') Object.assign(settings, JSON.parse(route.request().postData())); return json({ ...settings }); }
      if (u.pathname.startsWith('/api/approvals/')) { brain.posts.push({ path: u.pathname, stepUp: route.request().headers()['x-helios-stepup'], remember: JSON.parse(route.request().postData()).remember }); return json({ ok: true }); }
      if (u.pathname.startsWith('/api/auth/stepup')) { brain.posts.push({ path: u.pathname }); return json({}); }
      if (u.pathname === '/api/health') return route.fulfill({ status: 503, body: '' });
      return json(data[u.pathname] || (u.pathname === '/api/auth/session' ? {} : []));
    });
    return { p, brain };
  }

  // Sample mode keeps the prototype's scripted exchange and never opens the microphone.
  {
    const mock = await browser.newPage();
    await mock.addInitScript(fakes);
    const errors = []; mock.on('pageerror', e => errors.push(e.message));
    await mock.goto(pathToFileURL(html).href + '#/command/overview?mock=1');
    // Measured in one go: the page may still be settling into place.
    const micTops = await mock.evaluate(() => ['', 'A reply long enough to show'].map(text => {
      document.querySelector('.ov-cap').textContent = text;
      return document.querySelector('.ov-mic').getBoundingClientRect().top;
    }));
    assert.equal(micTops[0], micTops[1], 'the mic stays put when the caption appears');
    await mock.locator('.ov-mic').click(); await mock.locator('.ov-mic').click(); await mock.keyboard.press('a');
    const ring = () => mock.evaluate(() => { const c = getComputedStyle(document.querySelector('.ov-mic')); return [c.outlineStyle, c.borderTopWidth, c.boxShadow].join(); });
    assert.equal(await ring(), 'none,0px,none', 'no ring on the mic after a click and a key');
    await mock.evaluate(() => document.querySelector('.ov-mic').focus());
    assert.equal(await ring(), 'none,0px,none', 'no ring on the mic with keyboard focus');
    await mock.reload();
    await mock.locator('.ov-mic').click();
    assert.equal(await mock.locator('.ov-mic').getAttribute('aria-pressed'), 'true', 'scripted listening');
    await mock.waitForTimeout(700);
    await mock.locator('.ov-mic').click();
    await mock.waitForFunction(() => !/^…?$/.test(document.querySelector('.ov-cap').textContent));
    await mock.keyboard.down('Control'); await mock.waitForTimeout(400); await mock.keyboard.up('Control');
    assert.equal(await mock.evaluate(() => window.__mics), 0, 'sample mode never grabs the mic');
    assert.equal(await mock.evaluate(() => Helios.voice.state), 'standing-by');
    const lateHold = await mock.evaluate(async () => {
      let starts = 0;
      const off = Helios.holdCtrl(() => true, () => { starts++; }, () => {});
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', code: 'ControlLeft' }));
      off();
      await new Promise(r => setTimeout(r, 250));
      return starts;
    });
    assert.equal(lateHold, 0, 'disposing a view cancels its scheduled hold');
    assert.deepEqual(errors, [], 'sample mode mic and Ctrl run without page errors');
    await mock.close();
    console.log('voice sample mode scripted exchange OK');
  }

  const { p: page } = await brainPage([]);
  await page.goto('http://helios.test/#/command/overview');
  await page.waitForFunction(() => Helios.live);
  await page.locator('.ov-mic').waitFor();
  assert.equal(await page.locator('[data-voice-wake], .ov-wake').count(), 0, 'no wake word controls');
  // On a touch screen starting to listen gives a tap you can feel: vibrate(), or iOS's native switch where there is none.
  assert.deepEqual(await page.evaluate(async () => {
    const real = window.matchMedia, buzz = [], bubbled = [], note = () => bubbled.push(1);
    const go = async () => { const s = Helios.voice.start(); Helios.voice.stop(); await s; };
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: p => buzz.push(p) });
    await go(); const mouse = buzz.length;
    window.matchMedia = q => q === '(hover:none)' ? { matches: true } : real.call(window, q);
    await go(); const touch = buzz.length;
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: undefined });
    document.addEventListener('click', note); await go(); document.removeEventListener('click', note);
    window.matchMedia = real;
    return [mouse, touch, document.querySelector('input[switch]').checked, bubbled.length];
  }), [0, 1, true, 0], 'haptics only on touch, and the iOS tick never reaches the page as a click');
  // Ctrl chords and taps never send a voice turn.
  await page.locator('#hp-input').focus();
  await page.keyboard.press('Control+c');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.keyboard.press('v');
  await page.keyboard.up('Control');
  assert.equal(await page.evaluate(() => Helios.voice.state), 'standing-by');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.keyboard.up('Control');
  assert.equal(await page.evaluate(() => Helios.voice.state), 'standing-by');
  assert.equal(await page.evaluate(() => window.__voiceRequest), undefined, 'chords and taps send nothing');
  // A held Ctrl records past a pause, then sends on release.
  await page.clock.install();
  await page.keyboard.down('Control');
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(() => Helios.voice.state), 'listening', 'silence doesn’t cut off a hold');
  await page.keyboard.up('Control');
  await page.waitForFunction(() => Helios.voice.state === 'speaking');
  assert.equal(await page.evaluate(() => window.__voiceRequest.type), 'audio/webm');
  assert.doesNotMatch(await page.evaluate(() => window.__voiceRequest.url), /forceLocal/);
  assert.ok(await page.evaluate(() => window.__voiceRequest.size > 0));
  // On the page's own clock, so a busy machine can't stretch the 300 ms.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
  await page.evaluate(() => { window.__level = .2; });
  assert.equal(await page.evaluate(() => window.__audioStopped), 0);
  await page.clock.runFor(300);
  assert.ok(await page.evaluate(() => window.__audioStopped > 0), 'barge-in stops within 300 ms');
  await page.clock.resume();
  assert.equal(await page.evaluate(() => Helios.voice.state), 'listening');
  await page.evaluate(() => Helios.voice.stop());
  assert.equal(await page.evaluate(() => Helios.voice.state), 'standing-by');
  // Releasing Ctrl after the recording limit must leave the submitted turn alone.
  await page.evaluate(() => { window.__level = 0; });
  await page.keyboard.down('Control');
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.waitForTimeout(300);
  await page.evaluate(() => Helios.voice.finish());
  await page.waitForFunction(() => Helios.voice.state === 'speaking');
  await page.keyboard.up('Control');
  assert.equal(await page.evaluate(() => Helios.voice.state), 'speaking');
  await page.evaluate(() => Helios.voice.stop());
  // Force local applies to spoken turns exactly as to typed ones.
  await page.evaluate(() => { Helios.panel.open(); document.querySelector('#hp-force-local').click(); });
  await page.keyboard.down('Control'); await page.waitForFunction(() => Helios.voice.state === 'listening'); await page.waitForTimeout(300); await page.keyboard.up('Control');
  await page.waitForFunction(() => /forceLocal=true/.test(window.__voiceRequest.url));
  await page.evaluate(() => { document.querySelector('#hp-force-local').click(); Helios.voice.stop(); });
  // Panel context stays in the upload body. Changing tabs while STT runs cannot move the reply or chat ID.
  const sourceTab = await page.evaluate(() => {
    window.__streamVoice = true;
    return Helios.panel.ask('', { title: 'Calendar context', section: 'calendar', context: 'Private attached context' });
  });
  await page.locator('#hp-mic').click();
  await page.waitForFunction(() => Helios.voice.state === 'listening');
  await page.locator('#hp-mic').click();
  await page.waitForFunction(() => window.__voiceSend);
  const upload = await page.evaluate(() => window.__voiceRequest);
  assert.doesNotMatch(upload.url, /inlineContext|Private/);
  assert.deepEqual(upload.inline, [{ text: 'Private attached context', section: 'calendar', sensitivity: 'summary' }]);
  await page.evaluate(() => {
    Helios.panel.tabs.open('Separate tab');
    window.__voiceSend('heard', { text: 'Spoken prompt' });
    window.__voiceSend('meta', { chatId: 'voice-original' });
    window.__voiceSend('text', { t: 'Spoken reply' });
    window.__voiceSend('done', {});
    window.__voiceSend('text', { t: 'Unexpected late reply' });
  });
  await page.waitForFunction(() => Helios.voice.state === 'standing-by');
  assert.doesNotMatch(await page.locator('#hp-thread').textContent(), /Spoken prompt|Spoken reply/);
  assert.equal(await page.evaluate(() => Helios.panel.selection().chatId), undefined);
  await page.evaluate(id => Helios.panel.tabs.select(id), sourceTab);
  assert.match(await page.locator('#hp-thread').textContent(), /Spoken prompt.*Spoken reply/s);
  assert.doesNotMatch(await page.locator('#hp-thread').textContent(), /Unexpected late reply/);
  assert.equal(await page.evaluate(() => Helios.panel.selection().chatId), 'voice-original');
  await page.evaluate(() => { window.__voiceSend = null; });
  await page.locator('#hp-mic').click();
  await page.locator('#hp-mic').click();
  await page.waitForFunction(() => window.__voiceSend);
  await page.evaluate(() => { window.__voiceDone(); window.__streamVoice = false; });
  await page.waitForFunction(() => Helios.voice.state === 'blocked');
  assert.match(await page.locator('.ov-cap').textContent(), /interrupted/i);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new Error('denied'); }; });
  await page.locator('.ov-mic').click();
  await page.waitForFunction(() => Helios.voice.state === 'blocked');
  assert.match(await page.locator('.ov-cap').textContent(), /Microphone blocked/);
  await page.evaluate(() => Helios.rerender());
  assert.match(await page.locator('.ov-cap').textContent(), /Microphone blocked/, 'rerender preserves microphone guidance');
  await page.locator('#hp-input').fill('Typed message still works');
  await page.locator('#hp-input').press('Enter');
  await page.locator('.entry.me').filter({ hasText: 'Typed message still works' }).waitFor();
  console.log('voice browser recording, playback, barge-in and denied-permission typing OK');

  const id = 'chat-11111111-1111-4111-8111-111111111111';
  const now = new Date();
  const day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const briefing = `Briefings/Daily/${day}.md`;
  const { p: surfaces } = await brainPage([], {}, {
    '/api/chats': [{ id, title: 'Saved chat', sub: '', messages: [], provenance: { kind: 'vault', ref: 'Chats/Saved chat.md' } }],
    '/api/notes': [{ date: day, headline: 'Fixture briefing', body: 'A fixture note.', path: briefing, mail: [], news: [], today: [], markets: [], people: [] }]
  });
  await surfaces.goto('http://helios.test/#/command/overview');
  await surfaces.waitForFunction(() => Helios.data.list('chats').length === 1);
  await surfaces.evaluate(chatId => Helios.navigate('chats', chatId), id);
  await surfaces.locator('[data-cx="local"]').click();
  await surfaces.locator('[data-cx="mic"]').click();
  await surfaces.waitForFunction(() => Helios.voice.state === 'listening');
  await surfaces.locator('[data-cx="mic"]').click();
  await surfaces.waitForFunction(() => Helios.voice.state === 'speaking');
  const saved = new URL((await surfaces.evaluate(() => window.__voiceRequest)).url, 'http://helios.test');
  assert.equal(saved.searchParams.get('chatId'), id);
  assert.equal(saved.searchParams.get('forceLocal'), 'true', 'saved-chat microphone respects its own Force local toggle');
  assert.match(await surfaces.locator('.cx-new').textContent(), /hello Helios.*Hello Daniel/s);
  await surfaces.evaluate(() => {
    const [chat] = Helios.data.list('chats');
    Helios.data.replace('chats', [{ ...chat, messages: [
      { role: 'user', text: 'hello Helios' },
      { role: 'assistant', text: 'Hello Daniel', target: 'local-general' },
      { role: 'user', text: 'Follow-up from another client' }
    ] }]);
  });
  assert.equal(await surfaces.locator('.cx-log').getByText('Hello Daniel', { exact: true }).count(), 1);
  await surfaces.locator('.cx-log').getByText('Follow-up from another client').waitFor({ timeout: 3000 });
  assert.equal(await surfaces.locator('.cx-new').textContent(), '', 'persisted turns no longer cover the saved transcript');
  await surfaces.evaluate(() => Helios.navigate('briefing', 'today'));
  const micsBeforeRead = await surfaces.evaluate(() => window.__mics);
  await surfaces.getByRole('button', { name: 'Read it to me' }).click();
  await surfaces.waitForFunction(() => Helios.voice.state === 'speaking');
  assert.deepEqual(await surfaces.evaluate(() => window.__readRequest), { noteId: briefing });
  assert.equal(await surfaces.evaluate(() => window.__mics), micsBeforeRead, 'reading a briefing never starts the mic');
  await surfaces.evaluate(() => Helios.rerender());
  await surfaces.getByRole('button', { name: 'Stop reading' }).click();
  assert.equal(await surfaces.evaluate(() => Helios.voice.state), 'standing-by');
  await surfaces.getByRole('button', { name: 'Read it to me' }).waitFor();
  await surfaces.close();

  // Spoken approval opens review for one exact request. A user gesture begins passkey verification.
  async function livePage(asks, heard) {
    const { p, brain } = await brainPage(asks);
    await p.addInitScript(t => { window.__heard = t; }, heard);
    await p.goto('http://helios.test/#/command/jobs');
    await p.waitForFunction(() => Helios.live && Helios.current.page === 'jobs');
    await p.waitForFunction(n => document.querySelectorAll('[data-act="approve-live"]').length === n, asks.length);
    await p.evaluate(() => { window.__stepUps = 0; Helios.auth.stepUp = () => { window.__stepUps++; return new Promise(r => { window.__passkey = r; }); }; });
    if (asks.length) await p.locator('.jb-ask [data-remember]').first().check();
    await p.keyboard.down('Control');
    await p.waitForFunction(() => Helios.voice.state === 'listening');
    await p.waitForTimeout(300);
    await p.keyboard.up('Control');
    await p.waitForFunction(() => window.__voiceRequest);
    await p.waitForTimeout(300);
    return { p, brain };
  }
  const ask = id => ({ id, by: 'Scout', action: 'calendar.write', detail: 'Email to Sam', why: 'You asked for it', rememberable: true });
  {
    const { p, brain } = await livePage([ask('a1')], 'yes, do it');
    assert.equal(await p.evaluate(() => window.__stepUps), 0, 'voice never starts the passkey without a tap');
    const review = p.getByRole('dialog', { name: 'Review approval' });
    assert.match(await review.textContent(), /Email to Sam/);
    await review.getByRole('button', { name: 'Continue with passkey' }).click();
    assert.equal(await p.evaluate(() => window.__stepUps), 1, 'passkey prompt opened by the tap');
    assert.deepEqual(brain.posts, [], 'nothing approved before the passkey resolves');
    await p.evaluate(() => window.__passkey('step-token'));
    for (let i = 0; i < 50 && !brain.posts.length; i++) await p.waitForTimeout(100);
    assert.deepEqual(brain.posts, [{ path: '/api/approvals/a1', stepUp: 'step-token', remember: false }], 'approved through the normal flow, never remembered by voice');
    await p.close();
  }
  for (const asks of [[], [ask('a1'), ask('a2')]]) {
    const { p, brain } = await livePage(asks, 'Helios, approve');
    assert.equal(await p.getByRole('dialog', { name: 'Review approval' }).count(), 0);
    assert.equal(await p.evaluate(() => window.__stepUps), 0, asks.length + ' requests: no passkey prompt');
    assert.deepEqual(brain.posts, [], asks.length + ' requests: nothing approved');
    await p.close();
  }
  console.log('voice approval review requires a passkey gesture OK');
} finally { await browser.close(); await rm(work, { recursive: true, force: true }); }
