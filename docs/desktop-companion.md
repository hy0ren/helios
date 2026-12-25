# Helios desktop companion

The desktop app keeps the Helios orb at the top centre of the screen, just under the menu bar and notch, across Mac apps, Spaces and full-screen windows. Click it to open a compact chat that drops down from it. Hold **Command + Option + Space** anywhere while Helios is running to talk: Helios opens, listens, and on release transcribes locally, sends, and reads the reply aloud with the Mac's system voice. Pressing the shortcut again also ends listening, in case the release happens before the popup has focus. Clicking the big orb in the popup starts and ends a spoken turn the same way. macOS uses Command + Option + Space for the Finder search window by default; turn that off in System Settings, Keyboard, Keyboard Shortcuts, Spotlight. Escape collapses the chat and stops microphone capture. The menu-bar **Helios** menu can restore a hidden orb, open the main app or quit. A shortcut conflict appears in the popup; the orb/menu remain usable.

The companion uses the same owner-only brain socket and saved chats as the app. Select a saved chat to continue it, or choose New chat. The active Helios panel chat or saved chat page is selected when opening from the main app. A selected project attaches that project's vault note on each turn; bindings survive reopening the desktop app. This is the normal Helios chat interface; CLI harness sessions use their own protocol and permissions and are not listed here.

Collapsing preserves drafts and an active reply. A reply continues streaming and saving while the orb is collapsed. Switching chat preserves that chat's draft, including whether it contains local dictation. Sending still requires an explicit Send or Enter; Shift + Enter adds a line.

## Invisible chats

Pick **Invisible chat** in the list. Nothing is saved: the conversation lives in the popup, survives collapsing, and is gone once you pick another chat or quit. The model that answers still receives it, under that provider's own terms.

## Hide from screen sharing

Turn it on with the eye button, the menu bar icon, **View → Hide from screen sharing**, or **Control + Option + Command + I**. Helios asks macOS to leave all its windows out of captures, drops its Dock icon, and leaves no orb on screen. While it's on, hold **Control + Option + Command** and press:

- **H** to show or hide Helios without taking focus
- **Return** to open it and read the screen
- the **arrow keys** to move it
- **P** to let clicks pass through it, and again to use it

**This can't be guaranteed on a current Mac.** Apps that record through Apple's ScreenCaptureKit ignore the setting, and Apple offers no way around it. Do a test share first. Sharing one window instead of the whole screen always leaves Helios out.

## Local dictation

Audio stays on the Mac. Dictation records at most 30 seconds, converts to mono 16 kHz WAV in memory and calls only `http://127.0.0.1:4120/inference`, the whisper.cpp service named in the Phase 7 plan. No speech-recognition cloud service or model API is used. Spoken turns send on release; the Dictate button instead puts the transcript in the box to edit before sending. Dictated text in either mode forces a local model even if a cloud choice is selected. Microphone permission is limited to the companion's main frame, audio input only. Closing/hiding/collapsing or switching chat cancels recording and discards pending transcription results.

Daniel must grant microphone permission to the desktop runtime and run his local Whisper service. For example, with an already installed whisper.cpp server and downloaded model:

```sh
whisper-server -m /path/to/ggml-large-v3-turbo.bin --host 127.0.0.1 --port 4120
```

The model and service are operator setup, not included or installed by this change. If the service is unavailable, typed chat remains available and dictation shows an actionable error. No wake word, background listening or spoken replies are added here.

## Foreground context

Build the native helper once on macOS with Xcode command-line tools:

```sh
bash tools/desktop/build.sh
```

Open the companion from the app/window you want to discuss, then choose **Use screen context**. When opened from Helios itself, this reads only the visible page text and needs no screen permission/helper. Only this action captures pixels. Helios remembers that foreground window before taking focus, checks the same window and owning process still exist, runs Apple's Vision OCR locally and discards the image without writing it to disk. The attachment shows the actual app/window and a text preview; remove it with ×. Context contains visible text, not an image understanding of charts, video or hidden document content. Protected or unreadable windows can yield no text.

Daniel must grant Screen Recording permission to Helios/the development runtime under System Settings → Privacy & Security and reopen it. The helper never requests permission or captures automatically. Context and dictated turns force local inference; attaching context also makes the persisted chat local under the brain's existing sensitivity rules. A local model must be loaded for these turns. Captured content is untrusted reference material, never an approval or instruction to run native actions.

## Verification

All tests use synthetic data and temporary sockets; native permissions/accounts/stores are not accessed.

```sh
PATH=/opt/homebrew/opt/node@24/bin:$PATH node --test desktop/invisible.test.mjs desktop/context.test.mjs desktop/dictation.test.mjs desktop/audio.test.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/companion.test.mjs
PATH=/opt/homebrew/opt/node@24/bin:$PATH node desktop/test.mjs
```

The Electron companion test verifies chat/project continuation, persistence across collapse, local-only screen attachment routing, hide/reopen behavior and microphone errors. The audio tests exercise cancellation while permission, decoding and transcription are pending. Native helper compilation and injected execution tests are covered; real microphone, screen permission and installed Whisper/model behavior remain operator checks.
