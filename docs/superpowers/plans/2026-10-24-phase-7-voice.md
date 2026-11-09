# Phase 7: Voice Implementation Plan

## As built (checked Nov 9, 2026)

**Status: built for push to talk. The wake word was dropped by Daniel on Nov 9.** Setup is in [phase-7-setup.md](../../phase-7-setup.md).

- **Removed (staged):** the Studio microphone listener, Studio speaker playback, wake-word training and evaluation, `brain/src/voice/studio.ts` and its plist. Task 5, Task 6 and every wake-word mention below are out of date.
- **Kept:** local Whisper and Kokoro, voice turns through the normal chat router, sentence-by-sentence speech, interruption, and "Read it to me" for briefings.
- "Approve" by voice only opens the existing confirmation: the native dialog on the desktop, or a passkey tap on the phone.
- Desktop dictation arrived earlier, through the [desktop companion](2026-10-30-desktop-companion.md).

**Tested** with synthetic audio, real ffmpeg decoding and fake speech services. **Not verified:** real Whisper and Kokoro, a real microphone, the iPhone, and the 1.5 s and 300 ms targets.

This note is the status record; the step checkboxes below were never ticked. Full log, local and not in git: `.superpowers/sdd/2026-10-24-phase-7-voice/progress.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A spoken back-and-forth with Helios through the orb: hold or click to talk on the desk and the phone, "Helios" as a wake word on the Studio's own microphone, replies spoken back as they're written.

**Architecture:** Speech-to-text (whisper.cpp) and text-to-speech (Kokoro on MLX) run as local HTTP services on the Studio; audio never leaves it. A voice turn is a normal Phase 2 chat turn with audio on both ends: the brain transcribes, routes the text exactly like a typed message, splits the streamed reply into sentences and streams synthesized audio back. A Python listener on the Studio microphone handles the wake word. Voice can do anything typing can, and nothing more: approvals still need the passkey.

**Tech Stack:** whisper.cpp `whisper-server` (model `large-v3-turbo`), `mlx-audio` with Kokoro-82M, openWakeWord (custom "Helios" model), `sounddevice` + Silero VAD (Python, `tools/voice`), ffmpeg, MediaRecorder + Web Audio in the app.

**Spec:** `docs/superpowers/specs/2026-10-22-helios-design.md` (§1 job 1 "voice back-and-forth", §4 voice, §5.1 Overview orb, §7 step 7). Shared decisions: `2026-10-24-phases-overview.md`. Builds on Phases 1–6.

## Global Constraints

All of the overview's Global constraints, plus:
- Audio is processed only on the Studio and is not stored; transcripts are saved in the chat note like typed messages.
- Voice turns follow the same router and sensitivity rules as typed ones (§7b).
- Speaking can't approve anything; "approve" by voice opens the passkey prompt on the device that heard it.
- The orb stays locked visually (§6); voice only drives its existing states and envelope.

## Review Focus

- Saying "Helios, approve it" must never approve; it brings up the passkey prompt. (Task 4)
- A denied microphone permission must show "Microphone blocked" with how to allow it, and typing keeps working. (Task 4)
- A long answer must start speaking on its first sentence (target under 1.5 s after the first sentence arrives), not after the whole reply. (Task 3)
- Talking while Helios is speaking must stop playback within 300 ms and start listening. (Task 4)
- TV or music near the Studio must not trigger the wake word above the tuned false-accept rate, and the wake word can be turned off from the console. (Task 6)

---

### Task 1: Speech services

**Files:**
- Create: `tools/voice/tts_server.py`, `tools/voice/requirements.txt`, `ops/com.helios.whisper.plist`, `ops/com.helios.tts.plist`, `brain/src/voice/speech.ts`, `brain/test/speech.test.ts`

**Interfaces:**
- Produces:
  - `whisper-server -m ~/Helios/Models/ggml-large-v3-turbo.bin --port 4120` and `tts_server.py` on port 4121 (`POST /speak {text, voice}` → `audio/wav`, 24 kHz mono). Voice and speed in `Helios/System/Voice.md` (`voice`, `speed`, `wakeWord: true|false`).
  - `stt(audio: Buffer, mime: string): Promise<string>`: ffmpeg to 16 kHz mono WAV, then `POST /inference`.
  - `tts(text: string): Promise<Buffer>`.

- [ ] **Step 1:** Tests with fake servers: `stt` converts a WebM/Opus fixture and an MP4/AAC fixture (iPhone) before posting; an empty transcript returns `''`; `tts` of an empty string doesn't call the server.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. On the Studio: transcribe a recorded sentence and speak it back.
- [ ] **Step 5: Stage** the files.

### Task 2: Sentence chunking

**Files:**
- Create: `brain/src/voice/sentences.ts`, `brain/test/sentences.test.ts`

**Interfaces:**
- Produces: `class SentenceSplitter { push(text: string): string[]; flush(): string[] }`: emits whole sentences as they complete; strips markdown (links → their text, code blocks → "I put the code in the chat", lists → sentences); never splits "Dr. Reyes", "9:41 a.m.", "3.81" or "e.g.".

- [ ] **Step 1:** Tests: streaming "Hi. Dr. Reyes is at 10:00 in Lab 214. Ready?" in 3-character pieces yields exactly three sentences; a fenced code block becomes the placeholder sentence; `flush` returns a trailing fragment.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** both files.

### Task 3: Voice turn API

**Files:**
- Create: `brain/src/voice/turn.ts`, `brain/test/voice-turn.test.ts`
- Modify: `brain/src/server.ts`, `brain/src/chat.ts` (accepts `via: 'voice'`)

**Interfaces:**
- Consumes: `stt`, `tts`, `SentenceSplitter`, Phase 2 chat service.
- Produces: `POST /api/voice/turn` (session; body = audio, `Content-Type` = its MIME, query `chatId?`, `choice`) → SSE: `heard {text}`, then the chat events (`meta`, `text`), interleaved with `audio {seq, b64}` per sentence, then `done`. An empty transcript → `heard {text:''}` and `done` ("I didn't catch that"). Messages saved with `via: voice` in the chat note.

- [ ] **Step 1:** Tests (fake STT/TTS/chat): the first `audio` event is sent right after the first sentence's text, before the reply finishes; `seq` is ordered; an STT failure → `error {message:'Speech recognition is offline'}` and no chat call; the routed target matches a typed request with the same text.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. TTS calls run one sentence ahead, never more than 2 in flight.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 4: The orb console

**Files:**
- Create: `app/shell/41-voice.js`, `app/tests/voice.mjs`
- Modify: `app/sections/command.js` (Overview mic button, hint text, mic input meter and states), `app/shell/20-orb.js` (feed the existing speaking envelope from playback amplitude)

**Interfaces:**
- Consumes: `/api/voice/turn`, `H.orb.listen(on)`, the reactor's existing voice-envelope API, `H.auth.stepUp()`.
- Produces:
  - `H.voice = { start(), stop(), state: 'standing-by'|'listening'|'thinking'|'speaking'|'blocked' }`. Hold Ctrl (desk) or press-and-hold the mic (phone), or click to toggle; Silero-style end-of-speech is done by a 900 ms silence timeout in the browser.
  - Playback through one `AudioContext` queue; speaking while playback runs (input level above the noise floor for 200 ms) stops playback and starts listening.
  - If the heard text matches `/^(helios,?\s*)?(approve|yes,? do it|send it)\b/i` while a "Needs you" item is on screen, call `H.auth.stepUp()` and the normal approve flow; never approve from the transcript alone.
  - Mic permission denied → `blocked` state with "Microphone blocked: allow it in Settings › Helios" (desk) or the Safari site setting (phone).

- [ ] **Step 1:** Write the Playwright test with a fake media stream and a stubbed brain: holding Ctrl records and sends; states move standing-by → listening → thinking → speaking → standing-by; simulated speech during playback stops it within 300 ms; a "yes, do it" transcript with a pending approval opens the stubbed passkey prompt and doesn't call the approval API before it resolves; denied permission shows the blocked message and the panel input still sends.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. On the iPhone home-screen app: hold the mic, ask "what's on today?", hear the answer.
- [ ] **Step 5: Stage** the files.

### Task 5: Studio microphone listener

**Files:**
- Create: `tools/voice/listener.py`, `ops/com.helios.listener.plist`, `brain/src/voice/studio.ts`, `brain/test/studio-voice.test.ts`

**Interfaces:**
- Produces:
  - `listener.py`: reads the Studio's default input with `sounddevice`, runs openWakeWord with `tools/voice/helios.onnx` (Task 6) and Silero VAD; on wake, plays a short chime, records until 900 ms of silence (max 20 s), and `POST`s the WAV to `http://127.0.0.1:4100/api/voice/studio` with a listener token from Keychain `voice-listener`.
  - `POST /api/voice/studio` (listener token, scope `voice`): runs a voice turn, plays the reply on the Studio's speakers (`afplay` per sentence), and emits SSE `voice {state, text}` so an open app shows the turn and animates the orb.
  - `wakeWord: false` in `Voice.md` → the brain tells the listener to pause (`GET /api/voice/listener-state` polled every 5 s).

- [ ] **Step 1:** Tests: the listener token is refused on every other endpoint; a studio turn emits `voice` states in order; `wakeWord: false` makes `listener-state` return `paused`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Stage** the files.

### Task 6: The "Helios" wake word

**Files:**
- Create: `tools/voice/train_wakeword.md`, `tools/voice/eval_wakeword.py`, `tools/voice/helios.onnx` (artifact, not code)

**Interfaces:**
- Produces: a custom openWakeWord model for "Helios" trained with openWakeWord's synthetic-speech training notebook (steps written down in `train_wakeword.md`), plus 30 recordings of Daniel saying it. `eval_wakeword.py <model> <positives_dir> <negatives_dir>` prints the true-accept rate and false accepts per hour.
- Pass bar: true accepts ≥ 90% on Daniel's held-out recordings; ≤ 0.5 false accepts per hour on 3 hours of TV, music and room noise recorded at the Studio. The threshold chosen goes in `Voice.md` (`wakeThreshold`).

- [ ] **Step 1:** Record the evaluation sets (held-out positives, 3 h negatives).
- [ ] **Step 2:** Run `eval_wakeword.py` with openWakeWord's stock "hey jarvis" model as a baseline to confirm the harness works (expect a low true-accept rate on "Helios").
- [ ] **Step 3:** Train the "Helios" model per `train_wakeword.md`.
- [ ] **Step 4:** Run `eval_wakeword.py tools/voice/helios.onnx ...` → meets the pass bar; otherwise raise the threshold or add negatives and retrain.
- [ ] **Step 5: Stage** the three files.

### Task 7: Briefing out loud

**Files:**
- Modify: `app/sections/briefing.js` ("Read it to me" on Today), `brain/src/voice/turn.ts` (`POST /api/voice/read {noteId}` speaks a note's body without a chat turn)

- [ ] **Step 1:** Extend `brain/test/voice-turn.test.ts`: reading a briefing note streams audio for its body only (no frontmatter, no links read as URLs).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. Saying "Helios, brief me" at the Studio reads today's briefing.
- [ ] **Step 5: Stage** the files.
