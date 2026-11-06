/* Main-window and phone voice share one capture and playback queue. */
(function () {
  const H = Helios;
  let generation = 0, stream, recorder, context, input, meter, playbackMeter, timer, abort, sources = [], tail = 0, ended = false;
  let lastSpeech = 0, speechSince = 0, started = 0, chunks = [], message = '', holding = false;
  let turn, pointer, studioState = 'standing-by', studioText = '', studioReviewed = false, micLevel = 0, heardNothing = false;
  const approvalPhrase = /^(helios,?\s*)?(approve|yes,? do it|send it)\b/i;
  const selector = '.ov-mic, #hp-mic, [data-cx="mic"]';
  const bound = new WeakMap();
  const V = H.voice = { state: 'standing-by', start, stop, finish, read, paint, studio,
    bind(button, makeTurn) { bound.set(button, makeTurn); },
    displayState: () => V.state === 'standing-by' ? studioState : V.state,
    micLevel: () => micLevel };
  function paint() {
    const value = V.displayState(), caption = V.state === 'standing-by' ? studioText || message : message;
    const labels = { listening: 'Listening…', thinking: 'Working on it…', speaking: 'Helios', 'standing-by': 'Click or hold Ctrl to talk to Helios.' };
    document.querySelectorAll(selector).forEach(b => {
      b.setAttribute('aria-pressed', String(V.state === 'listening'));
      b.setAttribute('aria-label', V.state === 'listening' ? 'Stop talking' : 'Talk to Helios');
    });
    document.querySelectorAll('.ov-cap').forEach(n => { n.textContent = caption || labels[value]; });
    document.querySelectorAll('.ov-hint').forEach(n => {
      n.textContent = value === 'blocked' ? caption : V.state === 'listening' ? 'Release or click again to send' : 'Click or hold Ctrl to talk to Helios';
    });
  }
  function studio(data) {
    if (!['standing-by', 'listening', 'thinking', 'speaking'].includes(data?.state)) return;
    studioState = data.state; studioText = typeof data.text === 'string' ? data.text : '';
    if (studioState === 'standing-by' || studioState === 'listening') studioReviewed = false;
    if (V.state !== 'standing-by') return;
    showStudio();
    if (studioState === 'thinking' && !studioReviewed && window.heliosDesktop && approvalPhrase.test(studioText)) {
      studioReviewed = true;
      H.reviewSpokenApproval?.();
    }
  }
  function showStudio() {
    H.orb.listen(studioState === 'listening');
    if (studioState === 'speaking') H.orb.talk(300);
    else H.orb.stop();
    paint();
  }
  function state(value, text) {
    V.state = value; message = text || '';
    if (value === 'standing-by') showStudio();
    else { H.orb.listen(value === 'listening'); paint(); }
    H.emit('voice', { state: value, message });
  }
  function release() {
    clearInterval(timer); timer = null;
    if (recorder && recorder.state !== 'inactive') { recorder.onstop = null; recorder.stop(); }
    recorder = null; chunks = []; micLevel = 0;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null; input?.disconnect(); input = null; meter = null;
  }
  function silence() { sources.forEach(s => { try { s.stop(); } catch (_) {} }); sources = []; tail = 0; H.orb.stop(); H.orb.envelope?.(null); }
  function stop() { generation++; abort?.abort(); release(); silence(); holding = false; pointer = null; turn = null; state('standing-by'); }
  async function start(makeTurn) {
    stop(); const token = generation;
    turn = (makeTurn || H.panel?.voiceTurn)?.();
    heardNothing = false;
    state('listening');
    try {
      context = context || new AudioContext(); await context.resume();
      const captured = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (token !== generation) { captured.getTracks().forEach(t => t.stop()); return; }
      stream = captured; input = context.createMediaStreamSource(stream); meter = context.createAnalyser(); meter.fftSize = 512; input.connect(meter);
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); chunks = [];
      recorder.ondataavailable = e => { if (token === generation && e.data.size) chunks.push(e.data); };
      recorder.start(200); started = lastSpeech = Date.now(); speechSince = 0;
      timer = setInterval(() => {
        if (token !== generation || !meter) return;
        const a = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(a);
        const rms = Math.sqrt(a.reduce((s, n) => s + n * n, 0) / a.length), now = Date.now();
        micLevel = rms;
        if (rms > .035) { lastSpeech = now; speechSince = speechSince || now; } else speechSince = 0;
        if (V.state === 'speaking' && speechSince && now - speechSince >= 200) { start(makeTurn); return; }
        if (V.state === 'listening' && ((!holding && now - lastSpeech >= 900) || now - started >= 30000)) finish();
      }, 25);
    } catch (e) {
      if (token !== generation) return;
      release(); state('blocked', window.heliosDesktop ? 'Microphone blocked: allow it in Settings › Helios' : 'Microphone blocked: allow it in Safari site settings. You can still type in the chat.');
    }
  }
  function finish() {
    if (!recorder) { stop(); return; }
    if (V.state !== 'listening') return;
    const token = generation, r = recorder;
    state('thinking');
    r.onstop = () => {
      if (token !== generation) return;
      const blob = new Blob(chunks, { type: r.mimeType });
      recorder = null; chunks = [];
      const { inlineContext, ...request } = turn?.request || {};
      const query = new URLSearchParams();
      Object.entries(request).forEach(([k, v]) => { if (v != null) query.set(k, typeof v === 'object' ? JSON.stringify(v) : v); });
      if (inlineContext?.length) {
        const form = new FormData(); form.set('audio', blob, 'recording'); form.set('inlineContext', JSON.stringify(inlineContext));
        consume('/api/voice/turn?' + query, form, null, token, turn?.receive);
      } else consume('/api/voice/turn?' + query, blob, blob.type, token, turn?.receive);
    };
    r.stop();
  }
  async function consume(url, body, type, token, onEvent) {
    abort = new AbortController(); ended = false;
    try {
      if (window.heliosDesktop && (body instanceof Blob || body instanceof FormData)) {
        // Electron's custom protocol can forward bytes. Chromium-managed upload blobs can fail before reaching it.
        const upload = new Response(body);
        type = upload.headers.get('content-type') || type;
        body = await upload.arrayBuffer();
        if (token !== generation) return;
      }
      const headers = { ...H.auth.headers() }; if (type) headers['content-type'] = type;
      const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers, body, signal: abort.signal });
      if (!r.ok) throw new Error('Voice request failed (' + r.status + ')');
      const reader = r.body.getReader(), decoder = new TextDecoder(); let buffer = '';
      while (token === generation) {
        const chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done }); buffer = buffer.replace(/\r\n/g, '\n');
        let split;
        while ((split = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, split); buffer = buffer.slice(split + 2);
          const event = /^event: *(.+)$/m.exec(frame)?.[1], data = frame.split('\n').filter(s => s.startsWith('data:')).map(s => s.slice(5).trim()).join('\n');
          if (event && data && token === generation) await receive(event, JSON.parse(data), token, onEvent);
        }
        if (chunk.done) break;
      }
      if (token === generation) { ended = true; complete(token); }
    } catch (e) { if (token === generation) { stop(); state('blocked', e.message + '. You can still type in the chat.'); } }
  }
  async function receive(event, data, token, onEvent) {
    if (event === 'heard') {
      heardNothing = !data.text;
      state('thinking', data.text);
      if (approvalPhrase.test(data.text)) H.reviewSpokenApproval?.();
    }
    onEvent?.(event, data);
    if (event === 'text') state(V.state, data.t);
    if (event === 'error') throw new Error(data.message || 'Voice failed');
    if (event === 'audio') {
      const bytes = Uint8Array.from(atob(data.b64), c => c.charCodeAt(0));
      const audio = await context.decodeAudioData(bytes.buffer);
      if (token !== generation) return;
      if (!playbackMeter) { playbackMeter = context.createAnalyser(); playbackMeter.connect(context.destination); }
      const source = context.createBufferSource(); source.buffer = audio; source.connect(playbackMeter);
      sources.push(source); const when = Math.max(context.currentTime, tail); tail = when + audio.duration;
      source.onended = () => { sources = sources.filter(s => s !== source); source.disconnect(); complete(token); };
      if (V.state !== 'speaking') speechSince = 0;
      state('speaking'); H.orb.talk(Math.max(.3, tail - context.currentTime)); H.orb.envelope?.(playbackMeter); source.start(when);
    }
  }
  function complete(token) { if (token === generation && ended && !sources.length) { release(); H.orb.envelope?.(null); state('standing-by', heardNothing ? 'I didn’t catch that. Try again.' : ''); } }
  async function read(noteId) { stop(); const token = generation; heardNothing = false; context = context || new AudioContext(); await context.resume(); if (token !== generation) return; state('thinking'); return consume('/api/voice/read', JSON.stringify({ noteId }), 'application/json', token); }
  /* the Overview's wake-word button and its annotation follow the brain's saved setting */
  function wake(on) {
    document.querySelectorAll('[data-voice-wake]').forEach(b => { b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'Wake word on' : 'Wake word off'; });
    document.querySelectorAll('.ov-wake').forEach(n => { n.textContent = on ? 'On' : 'Off'; });
  }
  V.syncWake = async () => { try { const r = await fetch('/api/voice/settings', { credentials: 'same-origin', headers: H.auth.headers() }); if (r.ok) wake(!!(await r.json()).wakeWord); } catch (_) {} };
  document.addEventListener('click', async e => {
    const button = e.target.closest('[data-voice-wake]'); if (!button) return;
    try { const on = button.getAttribute('aria-pressed') !== 'true'; const r = await fetch('/api/voice/settings', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, H.auth.headers()), body: JSON.stringify({ wakeWord: on }) }); if (!r.ok) throw new Error('Couldn’t save wake word'); wake(!!(await r.json()).wakeWord); } catch (error) { H.toast(error.message); }
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-action="signout"], [data-act="signout"]')) stop(); });
  document.addEventListener('pointerdown', e => {
    const button = e.target.closest(selector);
    if (!H.live || !button || e.button !== 0 || pointer) return;
    const wasListening = V.state === 'listening';
    if (!wasListening) { start(bound.get(button)); holding = true; }
    pointer = { id: e.pointerId, at: Date.now(), wasListening };
    button.setPointerCapture?.(e.pointerId);
  });
  document.addEventListener('pointerup', e => {
    if (pointer?.id !== e.pointerId) return;
    const { at, wasListening } = pointer; pointer = null; holding = false;
    if (wasListening || Date.now() - at > 250) finish();
  });
  document.addEventListener('pointercancel', e => { if (pointer?.id === e.pointerId) stop(); });
  document.addEventListener('lostpointercapture', e => { if (pointer?.id === e.pointerId) stop(); });
  document.addEventListener('contextmenu', e => { if (H.live && e.target.closest(selector)) e.preventDefault(); });
  document.addEventListener('click', e => {
    const button = e.target.closest(selector);
    if (!H.live || !button || e.detail) return; // pointer gestures are handled on down/up; keyboard and AT click here
    V.state === 'listening' ? finish() : start(bound.get(button));
  });
  /* live only (sample mode keeps the prototype's scripted mic); hold Ctrl anywhere, the chat panel included; a tap or a chord sends nothing */
  H.holdCtrl(() => H.live && !document.querySelector('dialog[open]'), () => {
    start(!H.inPanel() ? bound.get(document.querySelector('[data-cx="mic"]')) : undefined); holding = true;
  },
    () => { holding = false; recorder && Date.now() - started >= 250 ? finish() : stop(); }, () => { holding = false; stop(); });
  window.addEventListener?.('hashchange', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
})();
