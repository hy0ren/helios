#!/bin/bash
# CodeGraph for coding agents: a local index of this checkout, brought up to date before each query.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
bin="$here/node_modules/.bin/codegraph"
# No usage stats, no update check, no runtime download, no background process.
export DO_NOT_TRACK=1 CODEGRAPH_NO_DOWNLOAD=1 CODEGRAPH_NO_DAEMON=1
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
if [ ! -x "$bin" ]; then
  echo "CodeGraph isn't installed here. Run: npm ci --ignore-scripts --prefix tools/code-graph (about 300 MB)" >&2
  exit 1
fi
cd "$repo"
if [ -f .codegraph/codegraph.db ]; then
  # SQLite needs to write beside the database even to read it.
  if ! { : >> .codegraph/codegraph.db; } 2>/dev/null; then
    echo "The code graph can't run in a read-only sandbox. Use grep instead." >&2
    exit 1
  fi
  # Another agent may hold the index lock, so wait for it.
  for try in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if err="$("$bin" sync 2>&1 >/dev/null)"; then err=; break; fi
    case "$err" in *"locked by another process"*) sleep 1 ;; *) break ;; esac
  done
  if [ -n "$err" ]; then echo "Index not refreshed, so recent edits may be missing: $err" >&2; fi
else
  "$bin" init --yes --local-only >&2
fi
exec "$bin" "$@"
