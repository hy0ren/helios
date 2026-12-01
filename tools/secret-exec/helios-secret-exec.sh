#!/usr/bin/env bash
# Usage: helios-secret-exec VAR=item... -- command [args...]
#        helios-secret-exec --get item        (prints one value; ops/backup.sh uses it)
# Synced MCP servers start through this: each secret is read from the repo's .env (Daniel's call Nov 19; item `mcp-x-KEY` is the
# line MCP_X_KEY=, as brain/src/secrets.ts writes it) at launch and handed to the server as an environment variable, so no tool
# config ever holds the value. Configs still say `keychain:<item>`: only the store behind the name changed.
set -euo pipefail
ENV_FILE="${HELIOS_ENV_FILE:-$(cd "$(dirname "$0")/../.." && pwd)/.env}"   # the override is for tests
read_item() {
  local name line value
  name=$(printf '%s' "$1" | tr '[:lower:]' '[:upper:]' | tr -c 'A-Z0-9\n' '_')
  line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${name}[[:space:]]*=" "$ENV_FILE" 2>/dev/null | tail -1) || return 1
  value=${line#*=}; value=${value#"${value%%[![:space:]]*}"}
  value=${value%"${value##*[![:space:]]}"}
  case $value in
    helios-secret:v1:*) printf '%s' "${value#helios-secret:v1:}" | base64 -D ;;
    \"*\") value=${value#\"}; printf '%s' "${value%\"}" ;;
    \'*\') value=${value#\'}; printf '%s' "${value%\'}" ;;
    *) printf '%s' "$value" ;;
  esac
}
if [ "${1:-}" = --get ] && [ $# -eq 2 ]; then
  [[ "$2" =~ ^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$ ]] && value=$(read_item "$2") && [ -n "$value" ] || { echo "helios-secret-exec: no .env line for $2" >&2; exit 69; }
  printf '%s\n' "$value"; exit 0
fi
while [ $# -gt 0 ] && [ "$1" != -- ]; do
  [[ "$1" =~ ^([A-Za-z_][A-Za-z0-9_]*)=([A-Za-z0-9][A-Za-z0-9._:-]{0,127})$ ]] || { echo "helios-secret-exec: expected VAR=item, got $1" >&2; exit 64; }
  value=$(read_item "${BASH_REMATCH[2]}") && [ -n "$value" ] || { echo "helios-secret-exec: no .env line for ${BASH_REMATCH[2]}" >&2; exit 69; }
  export "${BASH_REMATCH[1]}=$value"
  shift
done
[ "${1:-}" = -- ] && [ $# -ge 2 ] || { echo "usage: helios-secret-exec VAR=item... -- command [args...]" >&2; exit 64; }
shift
exec "$@"
