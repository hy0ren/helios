#!/usr/bin/env bash
# Offline checks for ops/: never installs or touches launchd, Keychain, restic.
set -euo pipefail
cd "$(dirname "$0")"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
# Never the real home or vault: backup.sh --dry-run reads the vault's Chats frontmatter to build off-site excludes.
mkdir -p "$T/home"; export HOME="$T/home" HELIOS_VAULT="$T/vault"

for f in install.sh backup.sh test.sh; do bash -n "$f" || fail "syntax $f"; done
if command -v shellcheck >/dev/null; then shellcheck install.sh backup.sh test.sh || fail shellcheck; else echo "skip shellcheck"; fi

# Agent users (Phase 5 Task 1): only syntax, the rendered sudoers and argument checks here; ops/test-agent-user.sh is the
# Studio part. Nothing below runs as root or creates a user.
for f in agent-user.sh test-agent-user.sh; do bash -n "$f" || fail "syntax $f"; done
if command -v shellcheck >/dev/null; then shellcheck agent-user.sh test-agent-user.sh || fail "shellcheck agent-user"; fi
bash agent-user.sh sudoers daniel >"$T/sudoers" || fail "sudoers render"
visudo -cf "$T/sudoers" >/dev/null || fail "sudoers syntax"
grep -qF 'daniel ALL=(root) NOPASSWD: /usr/local/libexec/helios/agent-user.sh workspace *' "$T/sudoers" || fail "root only through the installed helper"
# OpenCode gets its config inline with the project's own opencode.json switched off, as either agent user (local-model jobs run as helios-agent-local).
for u in helios-agent helios-agent-local; do
  grep -qF "Defaults>$u env_keep += \"HELIOS_JOB_TOKEN HELIOS_URL MCP_TOOL_TIMEOUT OPENCODE_CONFIG_CONTENT OPENCODE_DISABLE_PROJECT_CONFIG\"" "$T/sudoers" || fail "job env kept for $u"
done
if grep -qE 'OPENCODE_CONFIG[ "]' "$T/sudoers"; then fail "OPENCODE_CONFIG is no longer kept"; fi
! bash agent-user.sh sudoers 'x ALL=(ALL) ALL' >/dev/null 2>&1 || fail "sudoers user name not checked"
for bad in "x /tmp/x helios-agent" "x /Users/Shared/Helios/Workspaces/../x helios-agent" "x /Users/Shared/Helios/Workspaces/a/b helios-agent" "X /Users/Shared/Helios/Workspaces/x helios-agent" "x /Users/Shared/Helios/Workspaces/x root"; do
  read -r -a args <<<"$bad"
  set +e; bash agent-user.sh workspace "${args[@]}" >/dev/null 2>&1; code=$?; set -e
  [ "$code" = 2 ] || fail "workspace accepted: $bad"
done
set +e; out=$(bash agent-user.sh workspace scout /Users/Shared/Helios/Workspaces/scout helios-agent 2>&1); code=$?; set -e
if [ "$code" != 1 ] || ! grep -q 'run with sudo' <<<"$out"; then fail "a valid workspace call must still need root"; fi
grep -qF "'/usr/local/libexec/helios/agent-user.sh'" ../brain/src/main.ts || fail "the brain must call the installed helper, not the repo copy"

# Folder grants (harness windows Task 1): only `check`, on temp folders; it validates and prints, never changes.
bash -n grant-folder.sh || fail "syntax grant-folder.sh"
if command -v shellcheck >/dev/null; then shellcheck grant-folder.sh || fail "shellcheck grant-folder"; fi
G=$(cd "$T" && pwd -P)/g; mkdir -p "$G/home/notes/vault" "$G/home/Library/Application Support/Helios" "$G/home/code/proj/sub" "$G/home/notes/vault2" "$G/outside"
touch "$G/home/code/file"; ln -s "$G/home/notes/vault" "$G/home/code/link"
gcheck() { HELIOS_HOME="$G/home" HELIOS_VAULT="$G/home/notes/vault" HELIOS_DATA="$G/home/Library/Application Support/Helios" bash grant-folder.sh check "$1"; }
for bad in "$G/home" "$G/home/notes/vault" "$G/home/notes" "$G/home/notes/vault/x" "$G/home/Library/Application Support/Helios" \
  "$G/home/Library" "$G/home/code/file" "$G/home/code/missing" "$G/home/code/link" "$G/outside" "$G/home/code/proj/../../notes" "$G/home/code/a
b" ""; do
  [ "$bad" = "$G/home/notes/vault/x" ] && mkdir -p "$bad"
  if gcheck "$bad" >/dev/null 2>&1; then fail "grant check accepted: $bad"; fi
done
gout=$(gcheck "$G/home/code/proj/sub/..") || fail "grant check refused a good folder"
P="$G/home/code/proj"
for want in "chmod -R +a 'user:helios-agent allow list," "chmod -R +a 'user:$(id -un) allow list," "file_inherit,directory_inherit' $P" \
  "chmod +a 'user:helios-agent allow search' $G/home/code" "chmod +a 'user:helios-agent allow search' $G/home" \
  "safe.directory $P" "add $P to /Users/Shared/Helios/grants"; do
  grep -qF -- "$want" <<<"$gout" || fail "grant plan missing: $want"
done
[ "$(grep -c 'allow search' <<<"$gout")" = 2 ] || fail "grant plan: search on each parent up to home only"
gcheck "$G/home/notes/vault2" >/dev/null || fail "vault2 only shares a prefix with the vault"
set +e; out=$(bash grant-folder.sh grant "$P" 2>&1); code=$?; set -e
if [ "$code" != 1 ] || ! grep -q 'run with sudo' <<<"$out"; then fail "grant must need root"; fi

mkdir -p "$T/home"
HOME="$T/home" bash install.sh --print "$T/render" >/dev/null || fail "install.sh --print isolated HOME"
[ ! -e "$T/home/.local" ] || fail "print must not install CLI"
[ ! -e "$T/home/Library" ] || fail "print must not change system directories"
bash -n ../cli/bin/helios || fail "CLI shim syntax"
[ -x ../cli/bin/helios ] || fail "CLI shim executable"
grep -qF '/opt/homebrew/opt/node@24/bin/node' ../cli/bin/helios || fail "CLI Node24"
# Match the literal installation command, without expanding its variables.
# shellcheck disable=SC2016
grep -qF 'ln -sfn "$REPO/cli/bin/helios" "$HOME/.local/bin/helios"' install.sh || fail "CLI installation link"
bash install.sh --print "$T" >/dev/null || fail "install.sh --print"
for p in com.helios.brain com.helios.backup; do
  plutil -lint "$T/$p.plist" >/dev/null || fail "plutil $p"
  ! grep -q '__[A-Z]*__' "$T/$p.plist" || fail "unrendered placeholder in $p"
done
grep -q 'node@24/bin/node' "$T/com.helios.brain.plist" || fail "brain node path"
grep -q 'KeepAlive' "$T/com.helios.brain.plist" || fail "KeepAlive"
# launchd-run brain finds llama-server (Homebrew) and claude (~/.local/bin)
grep -qF "<string>/opt/homebrew/bin:$HOME/.local/bin:" "$T/com.helios.brain.plist" || fail "brain PATH"

out=$(bash backup.sh --dry-run) || fail "backup --dry-run exit"
for s in 'restic backup' 'restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune' RESTIC_PASSWORD_COMMAND; do
  grep -q -- "$s" <<<"$out" || fail "dry-run missing: $s"
done
# 1: launchd-like minimal env still gets homebrew on PATH
pout=$(env -i HOME="$HOME" PATH=/usr/bin:/bin /bin/bash backup.sh --dry-run)
grep -q '^PATH=/opt/homebrew/bin' <<<"$pout" || fail "backup PATH"
# 2+4: vault pin lands in both plists; hostile chars are escaped and plists stay valid
HELIOS_VAULT='/x/V&<A|B\C' bash install.sh --print "$T/v" >/dev/null || fail "print with vault"
for p in com.helios.brain com.helios.backup; do
  plutil -lint "$T/v/$p.plist" >/dev/null || fail "plutil vault $p"
  grep -qF '/x/V&amp;&lt;A|B\C' "$T/v/$p.plist" || fail "vault env in $p"
done
# 3: b2 keys documented in dry-run
grep -q 'B2_ACCOUNT_KEY' <<<"$out" || fail "dry-run b2"
# tailscale serve only ever targets the passkey-guarded TCP port, never the owner-only socket.
[ "$(grep -v '^ *#' install.sh | grep -c 'tailscale serve')" = 1 ] || fail "one tailscale serve line"
grep -v '^ *#' install.sh | grep 'tailscale serve' | grep -q -- '--https=443 http://127.0.0.1:4100;' || fail "tailscale serve must target 127.0.0.1:4100"
! grep -v '^ *#' install.sh | grep 'tailscale serve' | grep -qi 'sock' || fail "tailscale serve must never target the socket"
HELIOS_TS_HOST=studio.tail1.ts.net HELIOS_OWNER=me@example.com bash install.sh --print "$T/ts" >/dev/null || fail "print with tailnet"
grep -qF '<key>HELIOS_TS_HOST</key><string>studio.tail1.ts.net</string>' "$T/ts/com.helios.brain.plist" || fail "tailnet host in plist"
plutil -lint "$T/ts/com.helios.brain.plist" >/dev/null || fail "plutil tailnet plist"
# Off-site backups never include Messages-derived notes: People, daily briefings, local-only chats and their journals
V=$T/vault/Helios; mkdir -p "$V/People" "$V/Briefings/Daily" "$V/Briefings/Weekly" "$V/Chats" "$V/System/Harness"
printf -- '---\nid: chat-1111\ntype: chat\nsensitivity: local\n---\n' > "$V/Chats/private.md"
printf -- '---\nid: chat-2222\ntype: chat\nsensitivity: cloud\n---\n' > "$V/Chats/public.md"
printf -- '---\ntype: chat\nsensitivity: local\n---\n' > "$V/Chats/zz-no-id.md"
# A long local chat: its sensitivity line must still be found (grep -q here once SIGPIPEd sed and dropped it).
{ printf -- '---\nsensitivity: local\nid: chat-0123abcd\n'; for _ in $(seq 1 56); do head -c 4000 /dev/zero | tr '\0' 'x'; echo; done; } > "$V/Chats/zz-big.md"
dout=$(HELIOS_VAULT="$T/vault" bash backup.sh --dry-run)
for want in "$V/People" "$V/Briefings/Daily" "$V/.trash" "$V/Chats/private.md" "$V/System/Harness/chat-1111.jsonl" "$V/Chats/zz-no-id.md" "$V/Chats/zz-big.md" "$V/System/Harness/chat-0123abcd.jsonl"; do
  grep -qF "#   $want" <<<"$dout" || fail "off-site exclude missing: $want"
done
! grep -qF "public.md" <<<"$dout" || fail "cloud chat must still be backed up"
! grep -qF "Briefings/Weekly" <<<"$dout" || fail "weekly reviews must still be backed up"
# The agents' MCP server copy: complete, and writable by no one but its owner.
bash install.sh --mcp "$T/mcp" || fail "install.sh --mcp"
for f in bin/helios-mcp.ts src/mcp/server.ts node_modules/@modelcontextprotocol/sdk/package.json; do [ -f "$T/mcp/$f" ] || fail "mcp copy missing $f"; done
[ -z "$(find "$T/mcp" -perm -g+w -o -perm -o+w | head -1)" ] || fail "mcp copy must not be group/world writable"
# Optional voice plists render without installation.
bash install.sh --print-voice "$T/voice" >/dev/null || fail "voice template render"
for service in whisper tts; do
  p="$T/voice/com.helios.$service.plist"
  plutil -lint "$p" >/dev/null || fail "plutil $service"
  ! grep -q '__[A-Z]*__' "$p" || fail "unrendered voice placeholder in $service"
done
grep -qF '127.0.0.1' "$T/voice/com.helios.whisper.plist" || fail "Whisper must bind loopback"
# The Claude usage link edits one status line once, and the script still runs.
printf "#!/bin/bash\ninput=\$(cat)\necho ok\n" > "$T/status.sh"
bash claude-usage-link.sh "$T/status.sh" >/dev/null || fail "usage link"
bash claude-usage-link.sh "$T/status.sh" >/dev/null || fail "usage link twice"
[ "$(grep -c helios-usage "$T/status.sh")" = 1 ] || fail "usage link must add one line"
bash -n "$T/status.sh" || fail "usage link broke the script"
echo "ops tests passed"
