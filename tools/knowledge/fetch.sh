#!/bin/bash
set -euo pipefail
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
script_dir="$(cd "$(dirname "$0")" && pwd)"
exec node "$script_dir/fetch.mjs" "$@"
