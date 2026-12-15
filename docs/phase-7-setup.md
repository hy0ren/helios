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

Settings are stored through the vault in `Helios/System/Voice.md`: `voice` (default `af_heart`), and `speed` (0.5–2). The authenticated voice settings API reads and validates updates. Audio is converted, transcribed, synthesized and played in memory. Only the ordinary chat transcript is saved.

The [whisper.cpp server documentation](https://github.com/ggml-org/whisper.cpp/tree/master/examples/server), [Kokoro pipeline](https://github.com/Blaizzy/mlx-audio/blob/v0.6.4/mlx_audio/tts/models/kokoro/pipeline.py) and [Misaki English setup](https://github.com/hexgrad/misaki#english-usage) describe the upstream interfaces and language assets.

### Or: Voicebox

[Voicebox](https://github.com/jamiepine/voicebox) (MIT, local) replaces both services. Install its Mac app, download a Whisper model and a TTS engine in it, and create a voice profile (a Kokoro preset works). Then start the brain with `HELIOS_VOICEBOX_PROFILE=<profile id>` from `curl -s 127.0.0.1:17493/profiles` (optionally `HELIOS_VOICEBOX_ENGINE` to override the profile's own engine). The brain uses its `/transcribe` and `/generate/stream` on `127.0.0.1:17493`, which listen only while the Voicebox app is open. ffmpeg is still needed: `brew install ffmpeg`.

## Desk and phone acceptance

Grant microphone permission to Helios in macOS Settings → Privacy & Security → Microphone. For a phone, use the paired HTTPS home-screen app and allow its microphone in Safari's site settings. Typed chat must remain usable if permission is denied or either speech service is offline.

1. Record a sentence on the Mac and the iPhone. Confirm WebM/Opus and MP4/AAC both transcribe through the actual ffmpeg and Whisper services.
2. Ask a question through the Overview microphone. Confirm the saved chat and selected model/context match an equivalent typed request; private context must stay local.
3. Ask for a longer reply. Confirm speech starts with the first sentence, before generation finishes; measure the target of under 1.5 seconds after that sentence arrives.
4. Speak over playback. Confirm the reply stops within 300 ms of detected speech and the new recording begins. Cancel during capture, transcription and speech, then start another turn.
5. Deny microphone permission, then send a typed message. Confirm the error explains how to enable the mic and typing still works.
6. With one pending request visible, say “Helios, approve it.” On desktop, verify that the native confirmation shows the request. On the phone, review the request and tap **Continue with passkey**. Cancel the confirmation and verify nothing runs. With multiple requests visible, choose the exact request from Jobs.
7. Open today's briefing and use “Read it to me.” Confirm only its body is spoken, without frontmatter or URL destinations.

## Optional Studio wake word

Push to talk works independently. The Studio listener is off by default. Its microphone opens only when the listener is running, the brain accepts its token, and **Settings → Voice → Studio wake word** is on. People near the Studio can request spoken replies, including today's briefing. Leave it off in shared spaces. Voice cannot grant approval.

1. In the voice virtual environment, install `tools/voice/requirements-listener.txt` and provision openWakeWord's ONNX feature models with `python -c "import openwakeword.utils as u; u.download_models()"`. Follow the [training and acceptance guide](../tools/voice/train_wakeword.md). Keep recordings and the validated `tools/voice/helios.onnx` local.
2. Store a unique random token (32 random bytes encoded as hex) under `VOICE_LISTENER` in the repository's private, mode 0600 `.env`. The optional listener plist reads it through the secret helper on stdin. Restart the listener after rotating it. Never put the value in a plist, URL or shell command.
3. Render the brain plist with `HELIOS_STUDIO_LISTENER=1` in the operator's environment. Apply that brain configuration, then load the optional `com.helios.listener.plist` rendered by `--print-voice` and grant microphone access. The listener expects the default brain port, 4100. Its only token routes are `GET /voice/listener-state` and `POST /voice/studio` directly on 127.0.0.1. The regular voice API keeps its session gate.
4. Set the calibrated `wakeThreshold` in the frontmatter of `System/Voice.md` (default 0.5, range above 0 through 1). Enable Studio wake word. Say “Helios”, wait for the chime and say “brief me”. Confirm a single ordered reply, the open app's listening, thinking and speaking states, and no self-trigger. After 900 ms of silence the listener sends one utterance, capped at 20 seconds. Audio stays in memory.
5. Switch it off during playback. Confirm playback stops and the mic closes by the next five-second poll. A failed poll also pauses capture. Verify push to talk still works with the listener disabled.

Offline checks use `python3 -m unittest discover -s tools/voice` and `PATH=/opt/homebrew/opt/node@24/bin:$PATH HELIOS_TEST_FFMPEG=/opt/homebrew/bin/ffmpeg node --test brain/test/{speech,voice-turn,studio-voice,sentences}.test.ts`. The microphone, trained model, actual latency and iPhone checks require the operator.
