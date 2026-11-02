# Helios ops: always on, backed up

## Install (on the Mac Studio)
    brew install node@24 restic
    bash ops/install.sh        # optionally prefix HELIOS_VAULT=/path to pin the vault
Renders `com.helios.*.plist` into `~/Library/LaunchAgents` and loads them. Logs: `~/Library/Logs/Helios/`.
Helios listens on 127.0.0.1 only. For phone access, install with your tailnet name and Tailscale login:

    HELIOS_TS_HOST=studio.<tailnet>.ts.net HELIOS_OWNER=you@example.com bash ops/install.sh

That runs `tailscale serve --bg --https=443 http://127.0.0.1:4100` (HTTPS on your tailnet only, never the
public internet, never the socket). Then pair the iPhone: in Helios on the Mac open Settings and choose
**Add phone** (confirm in the dialog), open the one-time link on the iPhone with Tailscale on within 10 minutes, choose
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

## Passkeys
The desktop app needs no passkey: it talks to the brain over an owner-only Unix socket
(`~/Library/Application Support/Helios/brain.sock`), so macOS itself proves it's you. Passkeys are for
browsers and the phone: the first one is registered at http://localhost:4100 in a browser on the Mac; the phone pairs
with a one-time link from Settings › Add phone. Once the helios-agent user exists, the first passkey also needs the
setup code the brain prints in `~/Library/Logs/Helios/` at start.

## Apple Health (Health Auto Export)
Health data reaches the Studio by push from the phone; it stays local-only (Pillars/Wellness).
1. Mint an ingest token: signed in to Helios on the phone or in a browser, `POST /api/ingest-tokens` with
   `{"scope":"health"}` and a passkey step-up. The token is shown once; it opens only `POST /api/ingest/health`.
   (`GET /api/ingest-tokens` lists tokens, `DELETE /api/ingest-tokens/<id>` revokes one.)
2. In Health Auto Export, add a REST API automation: URL `https://<HELIOS_TS_HOST>/api/ingest/health`, format JSON,
   header `Authorization: Bearer <token>`, metrics step count, resting heart rate, heart rate variability, sleep
   analysis and weight, plus workouts, sync daily. Re-sending a day changes nothing.

## Strava and Garmin
- Strava: create an API app at strava.com/settings/api with Authorization Callback Domain `127.0.0.1`, then store
  `{"client_id":"…","client_secret":"…"}` in the Keychain as `strava-client` (service `helios`). Connect from Connectors
  (`GET /api/strava/connect`); allow "View data about your private activities". Tokens land in the Keychain as `strava-tokens`.
- Garmin: `python3 -m venv tools/garmin/.venv && tools/garmin/.venv/bin/pip install -r tools/garmin/requirements.txt`,
  then store `{"email":"…","password":"…"}` in the Keychain as `garmin`. If Garmin asks for MFA, run
  `tools/garmin/.venv/bin/python tools/garmin/export.py` once in Terminal (login JSON on stdin) to cache a session in ~/.garminconnect.
- Etsy: create an app at etsy.com/developers with callback `http://127.0.0.1:4100/oauth/etsy/callback`, store
  `{"keystring":"…"}` in the Keychain as `etsy-client`, then connect from Connectors (`GET /api/etsy/connect`). Orders and
  revenue land on projects whose Project.md has `metrics: { source: etsy }` (Photography Business to start).
- YouTube Analytics: reconnect Google from Connectors once and allow the YouTube read-only permissions; figures land on
  projects with `metrics: { source: youtube }` (Personal Brand to start).
- Training plan: `Pillars/Wellness/Training/Plan.md` with `race`, `start` (YYYY-MM-DD, a Monday) and `weeks: [{miles, long}, …]`.

## Uninstall
    for l in brain backup; do launchctl bootout gui/$(id -u)/com.helios.$l; rm ~/Library/LaunchAgents/com.helios.$l.plist; done

## Tests
`bash ops/test.sh` (offline; never touches launchd, Keychain or restic).
