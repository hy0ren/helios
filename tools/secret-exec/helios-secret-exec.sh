#!/usr/bin/env bash
# Usage: helios-secret-exec VAR=keychain-item... -- command [args...]
# Synced MCP servers start through this: each secret is read from the Keychain (service helios) at launch and handed
# to the server as an environment variable, so no tool config ever holds the value.
set -euo pipefail
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  [[ "$1" =~ ^([A-Za-z_][A-Za-z0-9_]*)=([A-Za-z0-9._-]+)$ ]] || { echo "helios-secret-exec: expected VAR=item, got $1" >&2; exit 64; }
  value=$(security find-generic-password -s helios -a "${BASH_REMATCH[2]}" -w) || { echo "helios-secret-exec: no Keychain item ${BASH_REMATCH[2]}" >&2; exit 69; }
  export "${BASH_REMATCH[1]}=$value"
  shift
done
[ "${1:-}" = -- ] && [ $# -ge 2 ] || { echo "usage: helios-secret-exec VAR=item... -- command [args...]" >&2; exit 64; }
shift
exec "$@"
