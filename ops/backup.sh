#!/usr/bin/env bash
# Nightly encrypted backup of the vault with restic. --dry-run only prints.
# Off-site repos (anything but a local path) never get data derived from Messages: People notes, daily
# briefings (their reach-out list) and local-only chats and CLI sessions. Time Machine keeps those locally.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin # launchd's PATH lacks homebrew
VAULT=${HELIOS_VAULT:-$HOME/Helios/Vault}
PW_CMD='security find-generic-password -s helios -a restic-password -w'

# One exclude path per line, absolute. Chats and CLI sessions marked local-only may repeat what a local
# model saw about people, so they stay local too (with their session journals).
offsite_excludes() {
  local root="$VAULT/Helios" f id
  printf '%s\n' "$root/People" "$root/Briefings/Daily" "$root/.trash"
  for f in "$root"/Chats/*.md; do
    [ -f "$f" ] || continue
    if sed -n '2,60p' "$f" | grep -q '^sensitivity: local'; then
      echo "$f"
      id=$(sed -n '2,60p' "$f" | sed -n 's/^id: //p' | head -1)
      if [[ $id =~ ^chat-[0-9a-f-]+$ ]]; then echo "$root/System/Harness/$id.jsonl"; fi
    fi
  done
}
offsite() { [[ $1 != /* && $1 != ~* && $1 != .* ]]; }   # b2:, s3:, sftp:, rest: ... are off-site

if [ "${1:-}" = --dry-run ]; then
  echo "PATH=$PATH"
  echo "RESTIC_REPOSITORY=\$(security find-generic-password -s helios -a restic-repo -w)"
  echo "RESTIC_PASSWORD_COMMAND='$PW_CMD'"
  echo "# if repo is b2:, also: B2_ACCOUNT_ID/B2_ACCOUNT_KEY from Keychain items b2-account-id / b2-account-key"
  echo "restic backup \"$VAULT\""
  echo "# off-site repos add --exclude-file listing:"
  offsite_excludes | sed 's/^/#   /'
  echo "restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune"
  exit 0
fi

# stderr only: launchd (and the README) send it to ~/Library/Logs/Helios/backup.log
die() { echo "$(date -u +%FT%TZ) backup FAILED: $*" >&2; exit 1; }
kc() { security find-generic-password -s helios -a "$1" -w 2>/dev/null; }

command -v restic >/dev/null || die "restic not installed (brew install restic)"
RESTIC_REPOSITORY=$(kc restic-repo) || die "Keychain item 'helios restic-repo' missing"
kc restic-password >/dev/null || die "Keychain item 'helios restic-password' missing"
if B2_ACCOUNT_ID=$(kc b2-account-id) && B2_ACCOUNT_KEY=$(kc b2-account-key); then
  export B2_ACCOUNT_ID B2_ACCOUNT_KEY
elif [[ $RESTIC_REPOSITORY == b2:* ]]; then
  die "b2: repo needs Keychain items 'helios b2-account-id' and 'helios b2-account-key'"
fi
export RESTIC_REPOSITORY RESTIC_PASSWORD_COMMAND="$PW_CMD"

if offsite "$RESTIC_REPOSITORY"; then
  list=$(mktemp); trap 'rm -f "$list"' EXIT
  offsite_excludes > "$list"
  restic backup "$VAULT" --exclude-file "$list" || die "restic backup failed"
else
  restic backup "$VAULT" || die "restic backup failed"
fi
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune || die "restic forget failed"
echo "$(date -u +%FT%TZ) backup ok"
