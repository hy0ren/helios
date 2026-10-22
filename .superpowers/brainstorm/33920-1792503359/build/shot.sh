#!/usr/bin/env bash
# Headless Chrome screenshot of a Helios build.
#   bash shot.sh <html-file> <hash> <out.png> [width] [height]
#   bash shot.sh dist/helios.html '#/pillars/social%3AFriendship?assist=1' shots/friends-menu.png 1280 800
set -euo pipefail
[ $# -ge 3 ] || { echo "usage: bash shot.sh <html-file> <hash> <out.png> [width] [height]" >&2; exit 2; }
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
file=$1 hash=$2 out=$3 w=${4:-1440} h=${5:-900}
[ -f "$file" ] || { echo "no such file: $file" >&2; exit 2; }
case $hash in ''|'#'*) ;; *) hash="#$hash" ;; esac

abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
mkdir -p "$(dirname "$out")"
outabs="$(cd "$(dirname "$out")" && pwd)/$(basename "$out")"
rm -f "$outabs"
prof=$(mktemp -d "${TMPDIR:-/tmp}/helios-shot.XXXXXX")   # own profile, so parallel runs never collide
trap 'rm -rf "$prof"' EXIT

"$CHROME" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$prof" \
  --no-first-run --no-default-browser-check --virtual-time-budget=2500 \
  --window-size="$w,$h" --screenshot="$outabs" "file://${abs// /%20}$hash" >/dev/null 2>&1 || true

[ -s "$outabs" ] || { echo "screenshot failed: $outabs" >&2; exit 1; }
echo "$outabs"
