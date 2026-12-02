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

if [ "$w" -lt 500 ]; then
  # headless Chrome never opens a window under 500px wide (it lays out at 500 and crops), so a narrow shot emulates a phone
  # through Playwright, found the way the browser tests find it
  NODE=/opt/homebrew/opt/node@24/bin/node; [ -x "$NODE" ] || NODE=node
  "$NODE" --input-type=module - "$abs" "$hash" "$outabs" "$w" "$h" "$CHROME" "$(cd "$(dirname "$0")" && pwd)" <<'JS' || true
import { createRequire } from 'node:module'; import { homedir } from 'node:os'; import { join } from 'node:path'; import { pathToFileURL } from 'node:url';
const [file, hash, out, w, h, exe, dir] = process.argv.slice(-7), req = createRequire(join(dir, 'tests', 'x.mjs'));
let chromium;
for (const c of [process.env.PLAYWRIGHT_MODULE, ...['playwright', 'playwright-core'].map(n => { try { return req.resolve(n); } catch { return null; } }),
  join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')].filter(Boolean)) {
  try { ({ chromium } = await import(pathToFileURL(c).href)); if (chromium) break; } catch { /* next */ }
}
if (!chromium) { console.error('a shot under 500px wide needs Playwright'); process.exit(1); }
const b = await chromium.launch({ executablePath: exe });
const p = await b.newPage({ viewport: { width: +w, height: +h }, isMobile: true, hasTouch: true });
await p.goto(pathToFileURL(file).href + hash); await p.waitForTimeout(2500);
await p.screenshot({ path: out }); await b.close();
JS
else
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$prof" \
    --no-first-run --no-default-browser-check --virtual-time-budget=2500 \
    --window-size="$w,$h" --screenshot="$outabs" "file://${abs// /%20}$hash" >/dev/null 2>&1 || true
fi

[ -s "$outabs" ] || { echo "screenshot failed: $outabs" >&2; exit 1; }
echo "$outabs"
