#!/usr/bin/env bash
# Usage: install.sh            render plists into ~/Library/LaunchAgents and load them
#        install.sh --print DIR  render plists into DIR only (no system changes)
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
sedesc() { sed -e 's/[\\&|]/\\&/g'; }
render() { # $1 label, $2 outdir
  local env repo home
  repo=$(xml "$REPO" | sedesc); home=$(xml "$HOME" | sedesc)
  # launchd's default PATH lacks Homebrew (llama-server) and ~/.local/bin (claude).
  env="<key>PATH</key><string>$(xml "/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin")</string>"
  if [ -n "${HELIOS_VAULT:-}" ]; then
    env="$env<key>HELIOS_VAULT</key><string>$(xml "$HELIOS_VAULT")</string>"
  fi
  env=$(printf '  <key>EnvironmentVariables</key><dict>%s</dict>' "$env" | sedesc)
  sed -e "s|__REPO__|$repo|g" -e "s|__HOME__|$home|g" -e "s|__ENV__|$env|" \
    "$REPO/ops/$1.plist" > "$2/$1.plist"
}

if [ "${1:-}" = --print ]; then
  d=${2:?--print needs a directory}
  mkdir -p "$d"
  for l in com.helios.brain com.helios.backup; do render "$l" "$d"; cat "$d/$l.plist"; done
  exit 0
fi

mkdir -p "$HOME/.local/bin"
ln -sfn "$REPO/cli/bin/helios" "$HOME/.local/bin/helios"

mkdir -p "$HOME/Library/Logs/Helios" "$HOME/Library/LaunchAgents"
for l in com.helios.brain com.helios.backup; do
  render "$l" "$HOME/Library/LaunchAgents"
  launchctl bootout "gui/$(id -u)/$l" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/$l.plist"
done
# No `tailscale serve` here: phone access over the tailnet is Phase 5. Helios stays on 127.0.0.1.

cat <<MSG
Installed. Next:
  1. Create Keychain items (see ops/README.md): restic-repo, restic-password
  2. restic init, then: bash ops/backup.sh
  3. Enable Time Machine (System Settings > General > Time Machine)
  4. curl -s 127.0.0.1:4100/api/health
MSG
