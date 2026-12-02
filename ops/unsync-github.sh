#!/usr/bin/env bash
# Exclude ~/Documents/GitHub (or --dir <path>) from macOS iCloud Drive sync
# by moving it to <dir>.nosync and leaving a symlink at <dir> so all existing
# paths (launchd plists, IDE workspaces, git worktrees) keep working.
set -euo pipefail

DRY=false
DIR="${HOME}/Documents/GitHub"

usage() {
  cat <<'EOF'
usage: bash ops/unsync-github.sh [--dry-run] [--dir <path>]

Moves <path> (default: ~/Documents/GitHub) to <path>.nosync so macOS iCloud
Drive stops syncing or evicting your Git repos and .env, and leaves a symlink
at <path> -> <name>.nosync so existing paths keep working.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY=true; shift ;;
    --dir)
      [[ $# -ge 2 ]] || { echo "unsync-github.sh: --dir requires a path" >&2; exit 2; }
      DIR="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unsync-github.sh: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

DIR="${DIR%/}"
[[ -n "$DIR" ]] || { echo "unsync-github.sh: empty directory path" >&2; exit 2; }
[[ "$DIR" != *.nosync ]] || { echo "unsync-github.sh: $DIR already ends in .nosync" >&2; exit 0; }

TARGET="${DIR}.nosync"
BASE="$(basename "$TARGET")"

if [[ -L "$DIR" ]]; then
  link_dest="$(readlink "$DIR")"
  if [[ "$link_dest" == "$BASE" || "$link_dest" == "$TARGET" ]]; then
    echo "Already excluded from iCloud: $DIR -> $link_dest"
    exit 0
  fi
  echo "unsync-github.sh: $DIR is a symlink to $link_dest (not $BASE); refusing to touch it" >&2
  exit 1
fi

[[ -d "$DIR" ]] || { echo "unsync-github.sh: $DIR does not exist or is not a directory" >&2; exit 1; }
[[ ! -e "$TARGET" && ! -L "$TARGET" ]] || { echo "unsync-github.sh: $TARGET already exists; resolve it manually first" >&2; exit 1; }

# On macOS, check for iCloud-evicted (dataless) files so none are lost during rename.
if [[ "$(uname -s)" == "Darwin" ]]; then
  dataless="$(find "$DIR" -flags +dataless 2>/dev/null | head -n 5 || true)"
  if [[ -n "$dataless" ]]; then
    echo "unsync-github.sh: found iCloud-evicted (dataless) files in $DIR:" >&2
    printf '%s\n' "$dataless" >&2
    if $DRY; then
      echo "dry-run: would run: brctl download \"$DIR\""
    else
      echo "Run 'brctl download \"$DIR\"' and wait for downloads to finish, then re-run this script." >&2
      exit 1
    fi
  fi
fi

if $DRY; then
  printf 'mv -- %q %q\n' "$DIR" "$TARGET"
  printf 'ln -s -- %q %q\n' "$BASE" "$DIR"
  exit 0
fi

mv -- "$DIR" "$TARGET"
ln -s -- "$BASE" "$DIR"
echo "Excluded $DIR from iCloud Drive ($DIR -> $BASE)."
echo "Note: if macOS iCloud already uploaded an older copy of .env, delete any old cloud copy in iCloud.com / Finder."
