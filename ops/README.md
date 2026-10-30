# Helios ops: always on, backed up

## Install (on the Mac Studio)
    brew install node@24 restic
    bash ops/install.sh        # optionally prefix HELIOS_VAULT=/path to pin the vault
Renders `com.helios.*.plist` into `~/Library/LaunchAgents` and loads them. Logs: `~/Library/Logs/Helios/`.
Helios listens on 127.0.0.1 only. For phone access, install with your tailnet name and Tailscale login:

    HELIOS_TS_HOST=studio.<tailnet>.ts.net HELIOS_OWNER=you@example.com bash ops/install.sh

That runs `tailscale serve --bg --https=443 http://127.0.0.1:4100` (HTTPS on your tailnet only, never the
public internet, never the socket). Then pair the iPhone: in Helios on the Mac open Settings and choose
**Add phone** (Touch ID), open the one-time link on the iPhone with Tailscale on within 10 minutes, choose
**Set up Face ID**, then Share › Add to Home Screen.
Verify (also after a reboot): `curl -s 127.0.0.1:4100/api/health`

## Backup (restic, encrypted before it leaves the Studio)
Secrets live only in the Keychain:

    security add-generic-password -s helios -a restic-repo -w        # prompts; enter b2:bucket:path
    security add-generic-password -s helios -a restic-password -w    # prompts; long random passphrase
    # B2 repos only (required when the repo starts with b2:):
    security add-generic-password -s helios -a b2-account-id -w
    security add-generic-password -s helios -a b2-account-key -w
`-w` last with no value makes `security` prompt, so secrets stay out of argv and shell history.
Keep the passphrase somewhere only you hold: without it the backup is unrecoverable.

Initialise once, then test:

    export RESTIC_REPOSITORY=$(security find-generic-password -s helios -a restic-repo -w)
    export RESTIC_PASSWORD_COMMAND='security find-generic-password -s helios -a restic-password -w'
    restic init
    bash ops/backup.sh

Runs nightly at 03:00 (keep 7 daily / 4 weekly / 12 monthly).

Nothing derived from Messages ever goes to an outside provider. Everything stays in the vault on the Mac and in Time Machine, but an off-site repo (any repo that isn't a local path, such as `b2:`) skips `People/`, `Briefings/Daily/`, and chats and CLI sessions marked local-only; a restic repo on a local disk gets everything. The dry run lists the exact skipped files. If the vault itself is ever synced by a cloud service (iCloud Drive, Obsidian Sync, Dropbox), the same notes would leave the Mac that way, so keep the vault out of those. Failures go to stderr, which launchd writes to `backup.log`.
`bash ops/backup.sh --dry-run` prints the commands without touching anything.

## Time Machine
Enable in System Settings > General > Time Machine and include the vault. Complements restic (local vs off-site).

## Contacts
    bash tools/contacts/build.sh    # builds ~/Helios/bin/helios-contacts
    ~/Helios/bin/helios-contacts > /dev/null
The first run asks for Contacts access: allow it (System Settings › Privacy & Security › Contacts ›
helios-contacts). Without it the Contacts connector shows "Needs Contacts access".
Known risk, check on the Studio: run from Terminal, macOS may credit the grant to Terminal rather
than the helper. The grant must hold when the brain (node under launchd) runs it, so after the
brain's first Contacts sync confirm the connector is not showing "Needs Contacts access"; if it is,
allow the entry macOS lists for the brain (node or helios-contacts) in the same Contacts pane.

## Touch ID
The desktop app needs no passkey: it talks to the brain over an owner-only Unix socket
(`~/Library/Application Support/Helios/brain.sock`), so macOS itself proves it's you. Passkeys are for
browsers and the phone: the first one is registered at http://localhost:4100 in a browser on the Mac; the phone pairs
with a one-time link from Settings › Add phone. Once the helios-agent user exists, the first passkey also needs the
setup code the brain prints in `~/Library/Logs/Helios/` at start.

## Uninstall
    for l in brain backup; do launchctl bootout gui/$(id -u)/com.helios.$l; rm ~/Library/LaunchAgents/com.helios.$l.plist; done

## Tests
`bash ops/test.sh` (offline; never touches launchd, Keychain or restic).
