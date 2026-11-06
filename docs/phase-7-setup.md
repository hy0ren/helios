# Phase 7 operator setup and acceptance

Implementation and automated checks use temporary vaults, fake services and synthetic audio. They do not grant microphone permission, install models, read the real vault or Keychain, or load launchd services. Complete the Studio and iPhone checks below before treating Phase 7 as operational.

## Local speech services

Use Python 3.12 on Apple Silicon. Kokoro's pinned Misaki version requires Python below 3.13. Provision whisper.cpp's `whisper-server`, ffmpeg, the Whisper `large-v3-turbo` GGML model and a local `mlx-community/Kokoro-82M-bf16` snapshot including its `voices` directory. The adapters expect `/opt/homebrew/bin/ffmpeg` and speech ports 4120/4121 on `127.0.0.1` only. No provider API keys are used.

```sh
python3.12 -m venv tools/voice/.venv
tools/voice/.venv/bin/python -m pip install -r tools/voice/requirements.txt
tools/voice/.venv/bin/python -m spacy download en_core_web_sm
```

Kokoro also needs Misaki English phonemization and the spaCy `en_core_web_sm` asset. Install that asset during setup, before running private speech. The service checks for it and refuses to start if it is missing. Run with the desired local model directory in `HELIOS_TTS_MODEL`; its default is `~/Helios/Models/Kokoro-82M`. Hugging Face and Transformers offline modes are enabled by the TTS service. Provision all assets before starting it.

Render the three voice service plists with `bash ops/install.sh --print-voice /tmp/helios-voice-plists`. Inspect the generated files before copying them to your LaunchAgents directory. Test the speech services manually first.

```sh
whisper-server -m /path/to/ggml-large-v3-turbo.bin --host 127.0.0.1 --port 4120
HELIOS_TTS_MODEL=/path/to/Kokoro-82M tools/voice/.venv/bin/python tools/voice/tts_server.py
```

Settings are stored through the vault in `Helios/System/Voice.md`: `voice` (default `af_heart`), `speed` (0.5–2), `wakeWord` (default false) and `wakeThreshold` (default 0.5). The authenticated voice settings API reads and validates updates. Audio is converted, transcribed, synthesized and played in memory. Only the ordinary chat transcript is saved.

The [whisper.cpp server documentation](https://github.com/ggml-org/whisper.cpp/tree/master/examples/server), [Kokoro pipeline](https://github.com/Blaizzy/mlx-audio/blob/v0.6.4/mlx_audio/tts/models/kokoro/pipeline.py) and [Misaki English setup](https://github.com/hexgrad/misaki#english-usage) describe the upstream interfaces and language assets.

## Studio listener

`tools/voice/listener.py` listens on the Studio's default input for the custom "Helios" wake word (`tools/voice/helios.onnx`, Task 6), plays a short chime, records until 900 ms of silence after speech (at most 20 s; nothing is sent if no speech starts within 3 s) and posts the WAV from memory to `POST /api/voice/studio`. The brain runs the same voice turn as the app (same router and sensitivity), plays the reply sentence by sentence on the Studio speakers by piping each WAV to `tools/voice/play.py` (no audio files), and sends `voice` states (`listening`, `thinking`, `speaking`, `standing-by`) on `/api/stream` so an open app can animate. The listener refuses to start without `helios.onnx`; never substitute a stock model.

The listener authenticates with its own token, Keychain service `helios`, account `voice-listener`. Set `HELIOS_STUDIO_LISTENER=1` in the brain's environment to opt in. The brain then creates the token at startup if it is missing. It opens only `/api/voice/studio` and `/api/voice/listener-state` over direct loopback. The listener receives playback status, and signed-in app clients receive voice text through the authenticated event stream. The launch template pipes the token from the Keychain to the listener's stdin, keeping it out of process arguments and logs. To rotate it, delete that Keychain item, restart the brain, then restart the listener.

To enable the Studio listener, follow these steps.

1. Provision openWakeWord's feature and Silero VAD models using `tools/voice/.venv/bin/python -c 'import openwakeword.utils; openwakeword.utils.download_models()'`.
2. Train and evaluate `helios.onnx` (see Wake-word acceptance). Without it the listener exits.
3. Render an updated brain plist with `HELIOS_STUDIO_LISTENER=1 bash ops/install.sh --print /tmp/helios-brain-plists`. Preserve your existing vault and Tailscale environment settings when rendering. Inspect the generated brain plist and restart the brain with it. For a manually started brain, set `HELIOS_STUDIO_LISTENER=1` before startup. Wait for the brain to create the token before loading the listener.
4. Render the voice plists using `--print-voice` as shown above, inspect the listener plist, then load it yourself. On first run, allow microphone access for the venv's Python in Privacy & Security → Microphone. Allow `security` to read the `voice-listener` item if macOS prompts.
5. The listener polls `GET /api/voice/listener-state` every 5 s, including while it captures a request. It closes the microphone and drops the recording when `wakeWord` becomes false. Set `wakeWord: true` and the measured `wakeThreshold` only after acceptance passes.

Acceptance: say "Helios", hear the chime, ask a question, and confirm the reply plays in order on the Studio speakers while an open app shows the turn. With `wakeWord: false`, confirm the microphone indicator turns off within 5 s.

## Desk and phone acceptance

Grant microphone permission to Helios in macOS Settings → Privacy & Security → Microphone. For a phone, use the paired HTTPS home-screen app and allow its microphone in Safari's site settings. Typed chat must remain usable if permission is denied or either speech service is offline.

1. Record a sentence on the Mac and the iPhone. Confirm WebM/Opus and MP4/AAC both transcribe through the actual ffmpeg and Whisper services.
2. Ask a question through the Overview microphone. Confirm the saved chat and selected model/context match an equivalent typed request; private context must stay local.
3. Ask for a longer reply. Confirm speech starts with the first sentence, before generation finishes; measure the target of under 1.5 seconds after that sentence arrives.
4. Speak over playback. Confirm the reply stops within 300 ms of detected speech and the new recording begins. Cancel during capture, transcription and speech, then start another turn.
5. Deny microphone permission, then send a typed message. Confirm the error explains how to enable the mic and typing still works.
6. With one pending request visible, say “Helios, approve it.” On desktop, verify that the native confirmation shows the request. On the phone, review the request and tap **Continue with passkey**. Cancel the confirmation and verify nothing runs. With multiple requests visible, choose the exact request from Jobs.
7. Open today's briefing and use “Read it to me.” Confirm only its body is spoken, without frontmatter or URL destinations.

## Wake-word acceptance

Keep wake listening disabled until the custom model and held-out evaluation pass. Do not rename an unrelated stock model or use a placeholder ONNX file. The training/evaluation instructions under `tools/voice/` cover the required custom “Helios” model and private evaluation recordings. A usable trained model and measured results require Daniel's recordings and Studio noise; they are not generated by unit tests.

The acceptance bar is at least 90% true accepts on held-out recordings of Daniel and at most 0.5 false accepts per hour on at least three hours of Studio TV, music and room noise. Record the chosen threshold and measured results before enabling wake listening. Never commit private recordings or listener secrets.
