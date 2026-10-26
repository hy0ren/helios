#!/usr/bin/env bash
# Offline checks for ops/: never installs or touches launchd, Keychain, restic.
set -euo pipefail
cd "$(dirname "$0")"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

for f in install.sh backup.sh test.sh; do bash -n "$f" || fail "syntax $f"; done
if command -v shellcheck >/dev/null; then shellcheck install.sh backup.sh test.sh || fail shellcheck; else echo "skip shellcheck"; fi

bash install.sh --print "$T" >/dev/null || fail "install.sh --print"
for p in com.helios.brain com.helios.backup; do
  plutil -lint "$T/$p.plist" >/dev/null || fail "plutil $p"
  ! grep -q '__[A-Z]*__' "$T/$p.plist" || fail "unrendered placeholder in $p"
done
grep -q 'node@24/bin/node' "$T/com.helios.brain.plist" || fail "brain node path"
grep -q 'KeepAlive' "$T/com.helios.brain.plist" || fail "KeepAlive"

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
grep -q 'b2-account-key' <<<"$out" || fail "dry-run b2"
! grep -v "^ *#" install.sh | grep -q "tailscale serve" || fail "install.sh must not run tailscale serve (Phase 5)"
echo "ops tests passed"
