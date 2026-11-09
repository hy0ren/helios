# Desktop companion addition

## As built (checked Nov 9, 2026)

**Status: built,** with its own local log in `.superpowers/sdd/2026-10-30-desktop-companion/`. The Control + Shift + Space orb, foreground-window OCR and local dictation are in place. Installing the speech service and granting macOS permissions are Daniel's steps. Setup is in [desktop-companion.md](../../desktop-companion.md). It grants no tool execution or approvals.

User request: an orb across all Mac apps, with Control + Shift + Space opening a compact chat and voice dictation, continuing the selected project/chat or asking about foreground content. These platform and shortcut preferences were confirmed on October 30, 2026. This adds the dictation entry point ahead of Phase 7; the rest of that phase remains unchanged.

1. Preserve Phase 4 cleanup and its staged work. Verify its full suite and document remaining separate CLI/Plaid/calendar issues.
2. Add one persistent sandboxed Electron companion window with the existing locked orb renderer, a menu-bar recovery path, all-workspace visibility and global shortcut. Register owned windows explicitly for socket writes; retain frame/origin/ownership and approval checks.
3. Continue canonical ordinary chat IDs and attach selected project notes on every turn. Synchronize the main app selection through a narrow, top-level-only preload bridge. Hide/collapse preserves streaming and draft state.
4. Add explicit foreground capture through a built-in Swift helper: record window/process identity before focus, single-window ScreenCaptureKit image in memory, local Vision OCR, visible attachment preview and local-only inline context. Never request system permission during tests.
5. Add bounded microphone dictation through the planned loopback Whisper service, editable transcript, local-only routing and cancellation across every lifecycle boundary. No dependency additions, cloud speech, wake word or TTS.
6. Test native parsing/identity boundaries, local audio endpoint/input, cancellation races, actual Electron chat/project continuation and privacy routing. Review source, run full checks, stage only. Operator installs/configures services and grants OS permissions separately.

Implementation details and operator setup: `docs/desktop-companion.md`. The existing CLI harness remains a separate chat protocol; this companion does not grant tool execution or approvals.
