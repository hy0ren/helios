# Helios ops: always on, backed up

## Install (on the Mac Studio)
    brew install node@24 restic
    bash ops/install.sh        # optionally prefix HELIOS_VAULT=/path to pin the vault
Renders `com.helios.*.plist` into `~/Library/LaunchAgents` and loads them. Logs: `~/Library/Logs/Helios/`.
Helios listens on 127.0.0.1 only; the installer does not run `tailscale serve`. Phone access over the
tailnet comes in Phase 5.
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

Runs nightly at 03:00 (keep 7 daily / 4 weekly / 12 monthly). Failures go to stderr, which launchd writes to `backup.log`.
`bash ops/backup.sh --dry-run` prints the commands without touching anything.

## Time Machine
Enable in System Settings > General > Time Machine and include the vault. Complements restic (local vs off-site).

## Touch ID
The desktop app needs no passkey: it talks to the brain over an owner-only Unix socket
(`~/Library/Application Support/Helios/brain.sock`), so macOS itself proves it's you. Passkeys are for
browsers and (from Phase 5) the phone: the first one is registered at http://localhost:4100 in a browser on the Mac.

## Uninstall
    for l in brain backup; do launchctl bootout gui/$(id -u)/com.helios.$l; rm ~/Library/LaunchAgents/com.helios.$l.plist; done

## Tests
`bash ops/test.sh` (offline; never touches launchd, Keychain or restic).
