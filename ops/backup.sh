#!/usr/bin/env bash
# Nightly encrypted backup of the vault with restic. --dry-run only prints.
# Off-site repos (anything but a local path) never get data derived from Messages: People notes, daily
# briefings (their reach-out list) and local-only chats and CLI sessions. Time Machine keeps those locally.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin # launchd's PATH lacks homebrew
VAULT=${HELIOS_VAULT:-$HOME/Helios/Vault}
# Secrets come from the repo's .env (Daniel's call Nov 19), read through the same helper the MCP servers use.
SECRET="$(cd "$(dirname "$0")/.." && pwd)/tools/secret-exec/helios-secret-exec.sh"
printf -v PW_CMD 'bash %q --get restic-password' "$SECRET"

# One exclude path per line, absolute. Chats and CLI sessions marked local-only may repeat what a local
# model saw about people, so they stay local too (with their session journals).
offsite_excludes() {
  local root="$VAULT/Helios" f id
  printf '%s\n' "$root/People" "$root/System/Memory" "$root/Briefings/Daily" "$root/.trash"
  [ -d "$root/Chats" ] || return 0
  while IFS= read -r -d '' f; do
    id=$(awk '
      { sub(/\r$/, "") }
      NR == 1 { if ($0 != "---") exit 1; next }
      $0 == "---" || $0 == "..." { exit }
      /^sensitivity:[[:space:]]*("local"|'\''local'\''|local)([[:space:]]*(#.*)?)?$/ { is_local = 1 }
      /^id:[[:space:]]*/ && !id {
        v = $0
        sub(/^id:[[:space:]]*/, "", v)
        sub(/[[:space:]]*(#.*)?$/, "", v)
        gsub(/^["'\'']|["'\'']$/, "", v)
        id = v
      }
      END { if (is_local) print id; else exit 1 }
    ' "$f") || continue
    echo "$f"
    if [[ $id =~ ^chat-[0-9a-f-]+$ ]]; then echo "$root/System/Harness/$id.jsonl"; fi
  done < <(find "$root/Chats" -type f -name '*.md' -print0)
}
offsite() { [[ $1 != /* && $1 != ~* && $1 != .* ]]; }   # b2:, s3:, sftp:, rest: ... are off-site

# launchd appends to ~/Library/Logs/Helios forever: past 10 MB a log keeps one older copy (.1) and is emptied
# in place, since launchd holds it open in append mode.
rotate_logs() {
  local f
  for f in "$HOME/Library/Logs/Helios"/*.log; do
    [ -f "$f" ] && [ "$(stat -f %z "$f")" -gt 10485760 ] || continue
    cp "$f" "$f.1" && : > "$f"
  done
}
if [ "${1:-}" = --rotate-logs ]; then rotate_logs; exit 0; fi

if [ "${1:-}" = --dry-run ]; then
  echo "PATH=$PATH"
  echo "RESTIC_REPOSITORY=\$(bash $SECRET --get restic-repo)"
  echo "RESTIC_PASSWORD_COMMAND='$PW_CMD'"
  echo "# if repo is b2:, also: B2_ACCOUNT_ID/B2_ACCOUNT_KEY from .env lines B2_ACCOUNT_ID / B2_ACCOUNT_KEY"
  echo "restic backup \"$VAULT\""
  echo "# off-site repos add --exclude-file listing:"
  offsite_excludes | sed 's/^/#   /'
  echo "restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune"
  echo "restic check --read-data-subset=2%"
  exit 0
fi

# stderr only: launchd (and the README) send it to ~/Library/Logs/Helios/backup.log
die() { echo "$(date -u +%FT%TZ) backup FAILED: $*" >&2; exit 1; }
kc() { bash "$SECRET" --get "$1" 2>/dev/null; }

status_dir="$HOME/Library/Application Support/Helios"
record_status() (
  umask 077
  mkdir -p "$status_dir" || exit 1
  tmp=$(mktemp "$status_dir/.backup-status.XXXXXX") || exit 1
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$1" > "$tmp" && mv -f "$tmp" "$status_dir/backup-status"
)
finish_backup() {
  local result=$?
  if [ -n "${list:-}" ]; then rm -f "$list"; fi
  if [ "$result" -eq 0 ]; then record_status ok; else record_status failed; fi
}
list=
trap finish_backup EXIT
record_status running || echo 'Could not record backup start' >&2
rotate_logs
command -v restic >/dev/null || die "restic not installed (brew install restic)"
RESTIC_REPOSITORY=$(kc restic-repo) || die ".env line RESTIC_REPO missing"
kc restic-password >/dev/null || die ".env line RESTIC_PASSWORD missing"
if B2_ACCOUNT_ID=$(kc b2-account-id) && B2_ACCOUNT_KEY=$(kc b2-account-key); then
  export B2_ACCOUNT_ID B2_ACCOUNT_KEY
elif [[ $RESTIC_REPOSITORY == b2:* ]]; then
  die "b2: repo needs .env lines B2_ACCOUNT_ID and B2_ACCOUNT_KEY"
fi
export RESTIC_REPOSITORY RESTIC_PASSWORD_COMMAND="$PW_CMD"

if offsite "$RESTIC_REPOSITORY"; then
  list=$(mktemp)
  offsite_excludes > "$list"
  restic backup "$VAULT" --exclude-file "$list" || die "restic backup failed"
else
  restic backup "$VAULT" || die "restic backup failed"
fi
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune || die "restic forget failed"
# A backup nobody reads back is a hope: check the repository and re-read a random 2% of its data each night.
restic check --read-data-subset=2% || die "restic check failed"
echo "$(date -u +%FT%TZ) backup ok"
