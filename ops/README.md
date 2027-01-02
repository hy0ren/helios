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
Secrets live in the repo's gitignored `.env` (mode 0600; Daniel's call Nov 19). Add these lines:

    RESTIC_REPO=b2:bucket:path
    RESTIC_PASSWORD=<long random passphrase>
    # B2 repos only (required when the repo starts with b2:):
    B2_ACCOUNT_ID=…
    B2_ACCOUNT_KEY=…
The repo sits in ~/Documents, which iCloud syncs, so `.env` is uploaded to iCloud as plain text unless you exclude the folder from iCloud Drive:

    bash ops/unsync-github.sh --dry-run
    bash ops/unsync-github.sh

That moves `~/Documents/GitHub` to `~/Documents/GitHub.nosync` (stopping iCloud sync and `dataless` evictions) and leaves a `~/Documents/GitHub -> GitHub.nosync` symlink so existing paths and launchd plists keep working.
Keep the passphrase somewhere only you hold: without it the backup is unrecoverable.

Initialise once, then test:

    export RESTIC_REPOSITORY=$(bash tools/secret-exec/helios-secret-exec.sh --get restic-repo)
    export RESTIC_PASSWORD_COMMAND='bash tools/secret-exec/helios-secret-exec.sh --get restic-password'
    restic init
    bash ops/backup.sh

Runs nightly at 03:00 (keep 7 daily / 4 weekly / 12 monthly).

Nothing derived from Messages ever goes to an outside provider. Everything stays in the vault on the Mac and in Time Machine, but an off-site repo (any repo that isn't a local path, such as `b2:`) skips `People/`, `Briefings/Daily/`, and chats and CLI sessions marked local-only; a restic repo on a local disk gets everything. The dry run lists the exact skipped files. If the vault itself is ever synced by a cloud service (iCloud Drive, Obsidian Sync, Dropbox), the same notes would leave the Mac that way, so keep the vault out of those. Failures go to stderr, which launchd writes to `backup.log`.
`bash ops/backup.sh --dry-run` prints the commands without touching anything.
Each night it also runs `restic check --read-data-subset=2%`, so a damaged repository fails loudly instead of at restore time, and trims any log in `~/Library/Logs/Helios/` past 10 MB, keeping one older copy as `.log.1` (`bash ops/backup.sh --rotate-logs` does only that).

## Restore drill
`restic check` proves the repository is readable, not that a restore gives back the right notes. Once a month, and
after any change to `ops/backup.sh`, restore one snapshot into a temp folder and compare a sample of notes with the vault:

    bash ops/restore-drill.sh                   # newest snapshot
    bash ops/restore-drill.sh --snapshot <id>   # one snapshot (`restic snapshots` lists them)
    bash ops/restore-drill.sh --dry-run         # print the steps without touching anything

For the newest snapshot, the drill uses Python 3 to compare timestamps and selects one ID for both restore and verification.
It reads `.env` like the backup does, runs `restic restore --target <temp> --verify`, then compares 8 notes
(`--sample <n>` for more) spread across the vault, frontmatter and body, byte for byte. The vault is only read: nothing
is written there and nothing is restored over it. The whole snapshot is restored, so it needs a copy's worth of free
disk under `$TMPDIR` for a minute; the temp folder is deleted afterwards (`--keep` keeps it under the printed directory’s `restore/` subfolder). The comparison rejects symbolic links along
a restored note’s path so a link to the original cannot count as a restored copy.
The last line says what happened:

    restore drill PASS: 8 of 8 sampled notes identical, 0 skipped (not in this snapshot)

"skipped" counts sampled notes the snapshot does not hold: written since the backup, or left out of an off-site repo
(`People/`, daily briefings, local-only chats). A note that differs or is missing from the restore prints its path and
the run exits 1 with `restore drill FAILED`, which is the point: a backup you have not read back is a hope. On FAIL,
read the paths, then check `~/Library/Logs/Helios/backup.log` and whether the snapshot was made with a different
`HELIOS_VAULT`. `bash ops/test.sh` runs the drill against a stub `restic` on temp folders, so it never needs the repo.

## Time Machine
Enable in System Settings > General > Time Machine and include the vault. Complements restic (local vs off-site).

## Folder search index
    bash tools/folder-index/build.sh    # needs Rust (rustup); builds tools/folder-index/bin/helios-folder-index
The folder picker's search reads an index of every folder in home that this Rust helper builds in about a second,
refreshed in the background once it is a minute old. Without it, search walks a few levels and stops after 2.5 seconds.
Rebuild after pulling changes to `tools/folder-index/`; the brain picks up the new binary on its next index.

## File search
    bash tools/file-search/build.sh    # needs Rust (rustup); builds tools/file-search/bin/helios-file-search
Agents' grep and glob, and the project view's file and content search, run through this Rust helper, inside the same
read-only sandbox as before. A regex or glob it can't match exactly, or a missing binary, falls back to the Node worker.
Rebuild after pulling changes to `tools/file-search/`.

## Code graph
    npm ci --ignore-scripts --prefix tools/code-graph    # about 300 MB, once per checkout
Coding agents run `tools/code-graph/graph.sh` to look up symbols, callers and impact before they grep. The brain doesn't use it.

## Event history filter
    bash tools/activity-filter/build.sh    # needs Rust (rustup); builds tools/activity-filter/bin/helios-activity-filter
Large event logs can be filtered by this helper for activity, job, schedule, and team history. If the binary is
missing or fails, the brain reads the logs with Node instead. Rebuild after pulling changes to `tools/activity-filter/`.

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
  `{"client_id":"…","client_secret":"…"}` in `.env` as `STRAVA_CLIENT='…'`. Connect from Connectors
  (`GET /api/strava/connect`); allow "View data about your private activities". Tokens land in `.env` as `STRAVA_TOKENS`.
- Live market charts: `python3 -m venv tools/markets/.venv && tools/markets/.venv/bin/pip install -r tools/markets/requirements.txt`.
- Garmin: `python3 -m venv tools/garmin/.venv && tools/garmin/.venv/bin/pip install -r tools/garmin/requirements.txt`,
  then store `{"email":"…","password":"…"}` in `.env` as `GARMIN='…'`. If Garmin asks for MFA, run
  `tools/garmin/.venv/bin/python tools/garmin/export.py` once in Terminal (login JSON on stdin) to cache a session in ~/.garminconnect.
- Etsy: create an app at etsy.com/developers with callback `http://127.0.0.1:4100/oauth/etsy/callback`, store
  `{"keystring":"…"}` in `.env` as `ETSY_CLIENT='…'`, then connect from Connectors (`GET /api/etsy/connect`). Orders and
  revenue land on projects whose Project.md has `metrics: { source: etsy }` (Photography Business to start).
- YouTube Analytics: reconnect Google from Connectors once and allow the YouTube read-only permissions; figures land on
  projects with `metrics: { source: youtube }` (Personal Brand to start).
- Training plan: `Pillars/Wellness/Training/Plan.md` with `race`, `start` (YYYY-MM-DD, a Monday) and `weeks: [{miles, long}, …]`.

## Uninstall
    for l in brain backup; do launchctl bootout gui/$(id -u)/com.helios.$l; rm ~/Library/LaunchAgents/com.helios.$l.plist; done

## Tests
`bash ops/test.sh` (offline; never touches launchd, `.env` or restic).

## Models from chat
In the chat panel's model menu (or the CLI's `/model`) you choose the Claude model (Opus, Sonnet, Haiku or a full
name), the Codex model, and the local model. Choices are saved in `System/Models.md`. Qwen3.8 Flash Next is the default
llama.cpp model and serves the coder role when there is no separate coder. **Add a local model…** (or `/model add <repo> <file> <general|coder> [name]`) pins the Hugging Face
commit and downloads the GGUF to `~/Helios/Models` in the background. It needs the Hugging Face CLI (`hf`) on the
brain's PATH (Homebrew's bin or `~/.local/bin`), and enough disk for the weights; gated repos also need `hf auth login`.
Check on the Studio: Codex accepts `-m <model>` and `-c model_reasoning_effort="high"` (not verified on the MacBook).

For oMLX, open **Command → Local models → Add oMLX model**. Enter the running server's HTTP loopback address, find its models, choose the reported ID, then set a name, role and context size. Use **Connect** and **Disconnect** to enable routing in Helios. A ready row means the server's catalog lists the model. oMLX controls its process, model downloads, weights in memory and disk cache. In the model picker or **Settings → Models**, select the entry for its general or coder role.

In the CLI, use `/model omlx list [address]` to discover models and `/model omlx add <address|default> <model-id> <general|coder> <context> [name]` to register one. Use `/model local <id>` with the Helios ID printed by the add command to select and connect it.

For an authenticated server at `http://127.0.0.1:8000`, put `OMLX_API_KEY=<key>` in Helios's `.env`. Other loopback origins use `OMLX_API_KEY_IPV4_<port>` or `OMLX_API_KEY_IPV6_<port>`. The brain reads the key for the exact origin and only sends it in the Bearer header.

oMLX can answer regular chat and project windows with shareable context. Private notes, raw Gmail and calendar data, the daily briefing and local background jobs require llama.cpp. Invisible chats are blocked on oMLX because its per-request native cache control leaves other potential server-side writes outside its scope. [oMLX cache controls](https://github.com/jundot/omlx/blob/v0.8.9/docs/admin-api.md#status-and-logs)

## Agent users (before any agent or background team run)
Agents never run as you. Once, on the Studio, from your own account:

    sudo bash ops/agent-user.sh setup

It creates `helios-agent` (agents on Claude, Codex and Hermes) and `helios-agent-local` (agents on local models), both
hidden and unable to log in; makes your home folder 0700; creates `/Users/Shared/Helios` (root's, holding Workspaces
and your Jobs, mcp and hermes-skills); installs a root-owned copy of the script in `/usr/local/libexec/helios` (the only
thing Helios may run as root); and installs `/etc/sudoers.d/helios-agent` after `visudo` checks it. If you haven't run
`ops/install.sh`, copy the agents' MCP server there: `bash ops/install.sh --mcp /Users/Shared/Helios/mcp`. Then sign the
CLIs in as the agent user: `sudo -u helios-agent -H claude` and `sudo -u helios-agent -H codex login`. Check every
boundary with `bash ops/test-agent-user.sh` (the agents can't read your vault or home, reach the brain's socket, use
sudo, or touch each other's workspaces). Restart the brain afterwards so it sees the agent users
and makes each agent's workspace.

If `claude` can't save a login for `helios-agent` ("Couldn't save your login"), sign agents in with a token instead:
run `claude setup-token` from your own account and add the result to the repo's `.env` as one line,
`CLAUDE_CODE_OAUTH_TOKEN=<token>`. It lasts a year and uses your Claude subscription. Helios passes it only to
`helios-agent`'s Claude jobs, in their environment; those agents can read it. Run setup again if you set the users up
before Dec 1, then restart Helios.

## The crew, Muse and Dot
After updating to a version with the crew, refresh the agents' MCP copy (it gained `comms_crew`, and long waits no longer
fail after five minutes): `bash ops/install.sh --mcp /Users/Shared/Helios/mcp`. Then restart the brain, which makes the
orchestrator's and lead's workspaces.

**Muse** goes through useapi.net, a paid third party that isn't connected to Meta. It needs your muse.ai email and password
to sign in as you, and it can see your Muse chats. Use a password you use nowhere else. Add your account there, then add
`USEAPI_TOKEN=<token>` and `MUSE_EMAIL=<your muse.ai email>` to the repo's `.env`.

**Dot** goes through Slack. Make a Slack app in your workspace with these *user* token permissions, and install it:
`chat:write`, `im:write`, `im:history`, plus `channels:history` (or `groups:history` for a private channel) if you use a
channel. Add `DOT_SLACK_TOKEN=<xoxp-...>` and `DOT_SLACK_USER=<Dot's member ID, U...>` to `.env`. Helios sends Dot a direct
message; to use a channel instead, invite Dot to it and add `DOT_SLACK_CHANNEL=<C...>`. Messages go out as you.

## Folder grants (project windows on Cursor, OpenCode, Hermes, Antigravity)
These four tools work on their own: in a granted folder their edits and commands run as `helios-agent` without asking.
Only you can grant a folder, from your own account:

    bash ops/grant-folder.sh check ~/code/site          # what it would do; changes nothing
    sudo bash ops/grant-folder.sh grant ~/code/site
    sudo bash ops/grant-folder.sh revoke ~/code/site
    bash ops/grant-folder.sh list

`grant` gives `helios-agent` (and you, so its files stay editable) an inheritable read/write ACL on the folder,
search-only on each parent up to your home, marks it a git `safe.directory` for `helios-agent`, and adds the resolved
path to `/Users/Shared/Helios/grants` (root's, 644), which the brain reads. It refuses your home, the vault, the brain's
data folder, anything inside or containing those, and anything outside your home or not yours. Don't grant a folder that
holds secrets (`.env` files included): the tools can read and send anything in it. `revoke` removes the ACLs and the
line; a parent keeps its search entry while another grant below it needs it.

## Background team runs
`helios run --bg --team web-build "add a booking form"` in a git repository: the team works as an agent user in
`/Users/Shared/Helios/Workspaces/team-<id>` on a copy of what git would commit (ignored files, like secrets, stay
behind). Your folder is never written. Questions and risky steps arrive as "Needs you" approvals on the Mac and the
phone; `helios jobs` lists runs and `helios attach <job-id>` follows one. When it ends, the changes are a patch in
`~/Library/Application Support/Helios/team-runs/`, and the notice gives the `git apply` command. After updating Helios,
refresh the agents' MCP copy (it gained `delegate`): `bash ops/install.sh --mcp /Users/Shared/Helios/mcp`.

### Floating companion

The Helios menu-bar icon has a **Floating companion** submenu. Choose a screen
corner or top centre, a size, or turn off the resting companion. **Ask Helios**
can still open it when the resting companion is off; closing it hides it again.
The companion's close control minimizes the conversation to the orb, and Hide
orb removes it until restored from the menu bar. These device-local choices are
stored in Electron's user-data directory as `companion-preferences.json`.
