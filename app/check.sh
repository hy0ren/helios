#!/usr/bin/env bash
# Load a Helios build headlessly and print what the shell's error trap caught, or OK.
#   bash check.sh <html-file> <hash>
#   bash check.sh dist/helios.html '#/agents/city'
# Exit 0 = OK, 1 = errors caught, 2 = page did not load or render.
set -euo pipefail
[ $# -ge 1 ] || { echo "usage: bash check.sh <html-file> <hash>" >&2; exit 2; }
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
file=$1 hash=${2:-}
[ -f "$file" ] || { echo "no such file: $file" >&2; exit 2; }
case $hash in ''|'#'*) ;; *) hash="#$hash" ;; esac

abs="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"
url=$(python3 -I -c 'import pathlib,sys;print(pathlib.Path(sys.argv[1]).as_uri())' "$abs")
prof=$(mktemp -d "${TMPDIR:-/tmp}/helios-check.XXXXXX")
trap 'rm -rf "$prof"' EXIT

# Fonts are cosmetic: keep this offline smoke check independent of external CSS/DNS.
"$CHROME" --disable-background-networking --use-mock-keychain \
  --host-resolver-rules="MAP fonts.googleapis.com ~NOTFOUND, MAP fonts.gstatic.com ~NOTFOUND" \
  --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$prof" \
  --no-first-run --no-default-browser-check --virtual-time-budget=2500 \
  --window-size=1440,900 --dump-dom "$url$hash" > "$prof/dom.html" 2>/dev/null || true

python3 - "$prof/dom.html" <<'PY'
import html, re, sys
dom = open(sys.argv[1], encoding="utf-8", errors="replace").read()
if not dom.strip():
    print("ERROR: Chrome returned an empty DOM"); sys.exit(2)
m = re.search(r'<div id="helios-errors"[^>]*>(.*?)</div>', dom, re.S)
if m is None:
    print("ERROR: #helios-errors is missing, so the shell did not load"); sys.exit(2)
errors = html.unescape(m.group(1)).strip()
if errors:
    print(errors); sys.exit(1)
if not re.search(r'<div class="page sec-', dom):
    print("ERROR: no page was rendered into the main sheet"); sys.exit(2)
print("OK")
PY
