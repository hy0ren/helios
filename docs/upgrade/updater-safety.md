# Recover a local desktop update

Open **About Helios** to inspect the prepared build. The native update dialog shows its source fingerprint and signed bundle fingerprint. If another preparation replaces the bundle while the dialog is open, check the new candidate and confirm again.

Before exchanging builds, the desktop asks the local Brain to reserve the restart. Finish running work and close invisible conversations before trying again. Helios verifies the restarted Brain reports the expected build.

The private update journal records the bundle identities before exchanging them. If Helios stops before confirming the new Brain, the next startup restores the verified original bundle. If the Brain was confirmed, startup finishes retaining the immediate previous bundle as the rollback copy. Choose **Restore previous version** for an intentional rollback. If the bundle identities cannot be verified, recover from a trusted checkout.

Build and update operations use system locks that are released when their process exits. If a build is interrupted, reopen **About Helios** or rerun the local preparation after the previous process has exited.

## Drafts

Use the buttons in About Helios for controlled restarts. Ordinary panel tabs
save their title, saved conversation ID, unsent plain text and selected index.
A browser reload uses that tab's session storage. Desktop uses local storage
because the entire process exits. Helios consumes the snapshot on startup,
ignores it after ten minutes and removes it on cancellation or a reported
failure. If the app never opens again, an interrupted snapshot can remain
on disk. Conversation messages and attached page context are excluded.

Finish replies, detach page context and review temporary threads first.
Invisible conversations must be closed. Keep an offline handoff open until
it reconnects. Save unrelated forms, attachments and editor changes manually.
Forced quits and restarting from the system outside the updater bypass these checks.
