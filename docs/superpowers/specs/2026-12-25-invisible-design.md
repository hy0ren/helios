# Invisible chats and the hidden window

Daniel's call, Dec 25: chats that leave no record, and a Helios window that stays out of screen sharing, like Cluely.

## Invisible chats

- Open one from **New invisible chat** in the Chats list, the command palette or the Mac **Chats** menu, or pick **Invisible chat** in the desktop companion.
- The window holds the conversation. Each turn sends `invisible: true`, the `history` so far and the `level` it has reached to `POST /api/chat`; the brain answers on that same request and forgets it.
- The brain writes no note, index row, title, log line or chat folder. It keeps no copy to follow, reads no memories, and runs Claude with `--no-session-persistence` (Codex is always ephemeral). The scratch folder is deleted when the turn ends.
- Closing the window, reloading, or quitting ends it. It can't be renamed, pinned, linked, branched or reopened, and the saved layout, drafts and closed tabs leave it out. Losing the connection stops the reply.
- Sensitivity works as in any chat: attaching a `local` note keeps the rest of the conversation on local models. A history sent without its level counts as `local`.
- `history` and `level` are refused on a saved chat, whose past comes only from the vault. An invisible chat can't be a voice turn, take a `chatId`, or make Google Slides.
- The model still receives the text. Anthropic, OpenAI, Google and the free providers keep what their terms allow. **Force local** keeps it on the Mac.

## Hidden window

- **Hide from screen sharing** is in the View menu, the menu bar icon, the companion (eye button) and on Control + Option + Command + I. It's remembered in `invisible.json` in the desktop app's data, and off by default.
- On: every Helios window gets content protection and leaves Mission Control, the Dock icon goes, and the companion leaves no resting orb.
- Keys while on, all with Control + Option + Command: H shows or hides without taking focus, Return asks about the screen, the arrows move it, P lets clicks through. Keys another app holds are named in the companion.
- The companion is a panel, so typing in it doesn't deactivate the app underneath.

## What macOS allows

Electron's content protection sets `NSWindowSharingNone`. Apps that record through ScreenCaptureKit ignore it ([Electron 48258](https://github.com/electron/electron/issues/48258#issuecomment-3269893618)), and Apple offers no public way to prevent capture on macOS 15.4 and later ([Apple forums](https://developer.apple.com/forums/thread/792152)). So on a current Mac this can't be promised, and the companion says so. Sharing one window rather than the whole screen does keep Helios out.

Helios doesn't rename its process, disguise itself or evade monitoring or proctoring software.
