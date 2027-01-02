/* A clip belongs to the open meeting only. Nothing enters the notes until reviewed. */
(function () {
  'use strict';
  const H = window.Helios;
  H.meetingAudio = (root, notes) => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      root.textContent = 'Recording needs microphone access in a supported browser.';
      return () => {};
    }
    root.innerHTML = `<label class="br-check"><ui-checkbox aria-label="Everyone agreed to recording"><ui-checkbox-indicator aria-hidden="true">✓</ui-checkbox-indicator></ui-checkbox>Everyone agreed to recording</label>
      <p class="set-empty">Record up to five minutes at a time. Audio goes only to local speech on your Mac. Leaving the page discards the clip.</p>
      <p role="status"></p>
      <label hidden data-review>Review transcript<textarea class="input" rows="4"></textarea></label>
      <div class="night-patch"><button type="button" class="btn" disabled>Start recording</button><button type="button" class="btn" hidden>Discard clip</button></div>`;
    const consent = root.querySelector('ui-checkbox'), status = root.querySelector('[role=status]');
    const [primary, discard] = root.querySelectorAll('button.btn');
    const review = root.querySelector('[data-review]'), text = review.querySelector('textarea');
    let active;
    function release(clip) {
      clearInterval(clip.timer);
      if (clip.recorder?.state === 'recording') clip.recorder.stop();
      clip.stream?.getTracks().forEach(track => track.stop());
    }
    function clear(message = '') {
      const clip = active;
      active = null;
      if (clip) { clip.abort.abort(); release(clip); }
      consent.checked = false;
      text.value = '';
      delete root.dataset.recording;
      status.textContent = message;
      primary.textContent = 'Start recording';
      primary.disabled = review.hidden = discard.hidden = true;
    }
    async function transcribe(clip) {
      if (active !== clip) return;
      release(clip);
      delete root.dataset.recording;
      primary.disabled = true;
      primary.textContent = 'Transcribing…';
      status.textContent = 'Microphone off. Transcribing on your Mac…';
      try {
        const audio = new Blob(clip.parts, {type:clip.recorder.mimeType});
        if (!audio.size) return clear('No audio captured. Check the microphone and try again.');
        const response = await fetch('/api/meetings/transcribe', {method:'POST', signal:clip.abort.signal,
          headers:{...H.auth.headers(), 'Content-Type':audio.type, 'Recording-Consent':'participants'}, body:await audio.arrayBuffer()});
        const result = await response.json();
        if (active !== clip) return;
        clip.parts.length = 0;
        if (!response.ok || !result.text) return clear(result.error || 'No speech detected.');
        text.value = result.text;
        primary.textContent = 'Add to notes';
        review.hidden = primary.disabled = false;
        status.textContent = 'Check names and dates before adding this transcript.';
        text.focus();
      } catch { if (active === clip) clear('Could not reach local speech. Check the connection to your Mac.'); }
    }
    async function start() {
      const clip = active = {abort:new AbortController(),parts:[]};
      discard.hidden = false;
      primary.disabled = true;
      status.textContent = 'Waiting for microphone access…';
      try {
        clip.stream = await navigator.mediaDevices.getUserMedia({audio:true});
        if (active !== clip) return release(clip);
        const recorder = clip.recorder = new MediaRecorder(clip.stream,{audioBitsPerSecond:64000});
        recorder.ondataavailable = e => { if (active === clip) clip.parts.push(e.data); };
        recorder.onerror = () => { if (active === clip) clear('Recording stopped. Check your microphone.'); };
        recorder.onstop = () => transcribe(clip);
        recorder.start(1000);
        const started = Date.now();
        root.dataset.recording = 'true';
        status.textContent = 'Recording · Microphone on';
        primary.textContent = 'Stop and transcribe';
        primary.disabled = false;
        clip.timer = setInterval(() => {
          if (Date.now() - started >= 300000) release(clip);
        },1000);
      } catch { if (active === clip) clear('Could not start recording. Check microphone permissions.'); }
    }
    consent.addEventListener('checkedchange', e => {
      if (!e.detail.value && active) clear('Clip discarded.');
      else if (!active) primary.disabled = !e.detail.value;
    });
    primary.onclick = () => {
      if (!consent.checked) return;
      if (!active) return void start();
      if (review.hidden) { primary.disabled = true; release(active); return; }
      const next = [notes.value,text.value.trim()].filter(Boolean).join('\n');
      if (next.length > notes.maxLength) { status.textContent = 'Shorten the transcript to fit the notes.'; return; }
      notes.value = next;
      notes.dispatchEvent(new Event('input',{bubbles:true}));
      clear('Added to meeting notes.');
      notes.focus();
    };
    discard.onclick = () => clear('Clip discarded.');
    const hide = () => { if (document.hidden && active && review.hidden) clear('Clip discarded when the page was hidden.'); };
    document.addEventListener('visibilitychange',hide);
    return () => { document.removeEventListener('visibilitychange',hide); clear(); };
  };
})();
