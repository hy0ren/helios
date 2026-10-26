#!/usr/bin/env bash
# Nightly encrypted off-site backup of the vault with restic. --dry-run only prints.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin # launchd's PATH lacks homebrew
VAULT=${HELIOS_VAULT:-$HOME/Helios/Vault}
PW_CMD='security find-generic-password -s helios -a restic-password -w'

if [ "${1:-}" = --dry-run ]; then
  echo "PATH=$PATH"
  echo "RESTIC_REPOSITORY=\$(security find-generic-password -s helios -a restic-repo -w)"
  echo "RESTIC_PASSWORD_COMMAND='$PW_CMD'"
  echo "# if repo is b2:, also: B2_ACCOUNT_ID/B2_ACCOUNT_KEY from Keychain items b2-account-id / b2-account-key"
  echo "restic backup \"$VAULT\""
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

restic backup "$VAULT" || die "restic backup failed"
restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune || die "restic forget failed"
echo "$(date -u +%FT%TZ) backup ok"
