#!/usr/bin/env bash
# Restore drill: restore one snapshot into a temp folder and compare a sample of notes with the vault.
# The nightly `restic check` proves the repository is readable, not that a restore gives back the right files.
# Read-only on the vault: nothing is written there, and nothing is restored over it.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin # launchd's PATH lacks homebrew
VAULT=${HELIOS_VAULT:-$HOME/Helios/Vault}
ROOT="$VAULT/Helios"                 # what `restic backup "$VAULT"` puts in the snapshot
RESTIC=${HELIOS_RESTIC:-restic}      # the override is for ops/test.sh, which uses a stub restic
# Secrets come from the repo's .env (Daniel's call Nov 19), read through the same helper the MCP servers use.
SECRET="$(cd "$(dirname "$0")/.." && pwd)/tools/secret-exec/helios-secret-exec.sh"
printf -v PW_CMD 'bash %q --get restic-password' "$SECRET"

SNAPSHOT='' SAMPLE=8 KEEP=0 DRY=0
usage() {
  cat <<'EOF'
usage: bash ops/restore-drill.sh [--snapshot <id>] [--sample <n>] [--keep] [--dry-run]

Restores one snapshot (the newest by default) into a temp folder, compares <n> notes with the
live vault and prints PASS or FAIL with counts. The vault is only read, never written.
  --snapshot <id>  restic snapshot id (or latest) instead of the newest
  --sample <n>     how many notes to compare (1-100, default 8)
  --keep           keep the temp folder after the run
  --dry-run        print the restic commands without touching anything
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --snapshot) [ $# -ge 2 ] || { usage >&2; exit 2; }; SNAPSHOT=$2; shift 2 ;;
    --sample) [ $# -ge 2 ] || { usage >&2; exit 2; }; SAMPLE=$2; shift 2 ;;
    --keep) KEEP=1; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "restore-drill.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done
if ! [[ $SAMPLE =~ ^[0-9]+$ ]] || [ "$SAMPLE" -lt 1 ] || [ "$SAMPLE" -gt 100 ]; then
  echo "restore-drill.sh: --sample must be 1-100" >&2; exit 2
fi
if [ -n "$SNAPSHOT" ] && [ "$SNAPSHOT" != latest ] && ! [[ $SNAPSHOT =~ ^[0-9a-f]{4,64}$ ]]; then
  echo "restore-drill.sh: --snapshot must be a restic snapshot id or latest" >&2; exit 2
fi

die() { echo "$(date -u +%FT%TZ) restore drill FAILED: $*" >&2; exit 1; }

if [ "$DRY" = 1 ]; then
  echo "PATH=$PATH"
  echo "RESTIC_REPOSITORY=\$(bash $SECRET --get restic-repo)"
  echo "RESTIC_PASSWORD_COMMAND='$PW_CMD'"
  echo "restic snapshots --json          # newest snapshot${SNAPSHOT:+, or $SNAPSHOT}"
  echo "restic restore ${SNAPSHOT:-<snapshot>} --target <temp dir> --verify"
  echo "restic ls ${SNAPSHOT:-<snapshot>}                 # what the snapshot should hold"
  echo "# compare $SAMPLE notes from $ROOT with <temp dir>$ROOT, then delete the temp dir"
  exit 0
fi

[ -d "$ROOT" ] || die "vault not found at $ROOT (set HELIOS_VAULT)"
[[ $ROOT == /* && $ROOT != */../* && $ROOT != */./* ]] || die "vault path must be absolute: $ROOT"
command -v "$RESTIC" >/dev/null || die "restic not installed (brew install restic)"

kc() { bash "$SECRET" --get "$1" 2>/dev/null; }
RESTIC_REPOSITORY=$(kc restic-repo) || die ".env line RESTIC_REPO missing"
kc restic-password >/dev/null || die ".env line RESTIC_PASSWORD missing"
if B2_ACCOUNT_ID=$(kc b2-account-id) && B2_ACCOUNT_KEY=$(kc b2-account-key); then
  export B2_ACCOUNT_ID B2_ACCOUNT_KEY
elif [[ $RESTIC_REPOSITORY == b2:* ]]; then
  die "b2: repo needs .env lines B2_ACCOUNT_ID and B2_ACCOUNT_KEY"
fi
export RESTIC_REPOSITORY RESTIC_PASSWORD_COMMAND="$PW_CMD"

TARGET=
cleanup() {
  [ -n "$TARGET" ] || return 0
  if [ "$KEEP" = 1 ]; then echo "restore drill: kept $TARGET"; else rm -rf "$TARGET"; fi
}
trap cleanup EXIT

TARGET=$(mktemp -d "${TMPDIR:-/tmp}/helios-restore-drill.XXXXXX") || die "could not make a temp folder"
if [ -z "$SNAPSHOT" ] || [ "$SNAPSHOT" = latest ]; then
  # Snapshot listings need not be chronological. Resolve a concrete id once
  # so restore and ls still agree if the nightly job runs during the drill.
  SNAPSHOT=$("$RESTIC" snapshots --json | python3 -c '
import datetime, json, re, sys
def timestamp(row):
    # Python 3.9 needs a six-digit fraction and a numeric timezone.
    stamp = re.sub(r"\.(\d+)", lambda m: "." + (m[1]+"000000")[:6], row["time"])
    return datetime.datetime.fromisoformat(stamp.replace("Z","+00:00"))
rows = json.load(sys.stdin)
if rows:
    latest = max(rows, key=timestamp)
    print(latest.get("id") or latest["short_id"])
' 2>/dev/null) || die "restic snapshots failed"
  [ -n "$SNAPSHOT" ] || die "no snapshots in the repository"
  [[ $SNAPSHOT =~ ^[0-9a-f]{4,64}$ ]] || die "invalid snapshot id in listing"
fi

# Keep the manifest outside the restored tree. Reject links before checking
# for a file, so a link back to the vault cannot validate its own contents.
safe_path() {
  local dir=$1 rest=$2 part
  while [ -n "$rest" ]; do
    part=${rest%%/*}
    dir="$dir/$part"
    [ ! -L "$dir" ] || return 1
    [ "$rest" != "$part" ] || break
    rest=${rest#*/}
  done
}

TREE="$TARGET/restore"
mkdir "$TREE"
"$RESTIC" restore "$SNAPSHOT" --target "$TREE" --verify || die "restic restore failed for snapshot $SNAPSHOT"
RESTORED="$TREE$ROOT"
safe_path "$TREE" "${ROOT#/}" || die "unsafe restore path for vault"
[ -d "$RESTORED" ] || die "snapshot $SNAPSHOT restored nothing at $ROOT (was it made with a different HELIOS_VAULT?)"
LIST="$TARGET/.snapshot-files"
"$RESTIC" ls "$SNAPSHOT" > "$LIST" || die "restic ls failed for snapshot $SNAPSHOT"

# An even spread through the sorted notes: a sample that all came from one folder would miss a whole tree.
sample=$(find "$ROOT" -type f -name '*.md' ! -path '*/.trash/*' 2>/dev/null | sort | awk -v n="$SAMPLE" '
  { p[NR] = $0 }
  END {
    if (!NR) exit
    step = int(NR / n); if (step < 1) step = 1
    for (i = 1; i <= NR && c < n; i += step) { print p[i]; c++ }
  }' || true)
[ -n "$sample" ] || die "no notes to compare under $ROOT"

total=0 ok=0 differ=0 missing=0 skipped=0
bad=()
while IFS= read -r path; do
  total=$((total + 1))
  rel=${path#"$ROOT"/}
  if ! grep -Fxq -- "$path" "$LIST"; then
    skipped=$((skipped + 1))   # not in the snapshot: an off-site backup leaves out People, local chats, ...
  elif ! safe_path "$RESTORED" "$rel"; then
    missing=$((missing + 1)); bad+=("$rel: unsafe restore path")
  elif [ ! -f "$RESTORED/$rel" ]; then
    missing=$((missing + 1)); bad+=("$rel: missing from the restore")
  elif cmp -s "$path" "$RESTORED/$rel"; then
    ok=$((ok + 1))
  else
    differ=$((differ + 1)); bad+=("$rel: differs from the vault")
  fi
done <<< "$sample"

echo "restore drill: snapshot $SNAPSHOT restored into $TREE"
echo "compared $total notes under $ROOT: $ok identical, $differ different, $missing missing, $skipped not in this snapshot"
if [ "$((ok + differ + missing))" -eq 0 ]; then
  die "snapshot $SNAPSHOT holds none of the vault's notes (was it made with a different HELIOS_VAULT?)"
fi
if [ "$differ" -gt 0 ] || [ "$missing" -gt 0 ]; then
  for b in "${bad[@]}"; do echo "  $b" >&2; done
  die "$differ different and $missing missing of $total sampled notes (snapshot $SNAPSHOT); rerun with --keep to inspect the restore"
fi
echo "restore drill PASS: $ok of $total sampled notes identical, $skipped skipped (not in this snapshot)"
