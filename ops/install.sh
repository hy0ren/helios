#!/usr/bin/env bash
# Usage: install.sh            render plists into ~/Library/LaunchAgents and load them
#        install.sh --print DIR  render plists into DIR only (no system changes)
#        install.sh --print-voice DIR  render the optional voice service plists only
#        install.sh --mcp DIR    copy the agents' Helios MCP server into DIR only
set -euo pipefail
REPO=$(cd "$(dirname "$0")/.." && pwd)
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
sedesc() { sed -e 's/[\\&|]/\\&/g'; }
render() { # $1 label, $2 outdir
  local env repo home
  repo=$(xml "$REPO" | sedesc); home=$(xml "$HOME" | sedesc)
  # launchd's default PATH lacks Homebrew (llama-server) and ~/.local/bin (claude).
  env="<key>PATH</key><string>$(xml "/opt/homebrew/bin:$HOME/.local/bin:/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin")</string>"
  if [ -n "${HELIOS_VAULT:-}" ]; then
    env="$env<key>HELIOS_VAULT</key><string>$(xml "$HELIOS_VAULT")</string>"
  fi
  if [ "${HELIOS_STUDIO_LISTENER:-}" = 1 ]; then
    env="$env<key>HELIOS_STUDIO_LISTENER</key><string>1</string>"
  fi
  if [ -n "${HELIOS_VOICEBOX_PROFILE:-}" ]; then # speech through the local Voicebox app instead of whisper/tts
    env="$env<key>HELIOS_VOICEBOX_PROFILE</key><string>$(xml "$HELIOS_VOICEBOX_PROFILE")</string>"
  fi
  # Phone access: the brain answers only to this tailnet name and only for this Tailscale login.
  if [ -n "${HELIOS_TS_HOST:-}" ]; then
    env="$env<key>HELIOS_TS_HOST</key><string>$(xml "$HELIOS_TS_HOST")</string><key>HELIOS_OWNER</key><string>$(xml "${HELIOS_OWNER:?HELIOS_OWNER is your Tailscale login, needed with HELIOS_TS_HOST}")</string>"
  fi
  env=$(printf '  <key>EnvironmentVariables</key><dict>%s</dict>' "$env" | sedesc)
  sed -e "s|__REPO__|$repo|g" -e "s|__HOME__|$home|g" -e "s|__ENV__|$env|" \
    "$REPO/ops/$1.plist" > "$2/$1.plist"
}

# /Users/Shared is world-writable: refuse a Helios folder someone else made (an agent user could swap the gatekeeper).
# It is yours until ops/agent-user.sh makes it root's.
shared() { # $1 dir
  if [ -L "$1" ]; then
    echo "install.sh: $1 is not yours or root's alone; remove it and run again" >&2; exit 1
  fi
  mkdir -p "$1"
  if [ -O "$1" ] && [ ! -L "$1" ]; then chmod 755 "$1"; fi
  local owner; owner=$(stat -f %u "$1")
  if [ -L "$1" ] || { [ "$owner" != "$(id -u)" ] && [ "$owner" != 0 ]; } || [ -n "$(find "$1" -maxdepth 0 -perm +022)" ]; then
    echo "install.sh: $1 is not yours or root's alone; remove it and run again" >&2; exit 1
  fi
}

# Agents run as helios-agent, which can't read Daniel's 0700 home, so their MCP server is copied outside it:
# readable by everyone, writable only by Daniel (an agent must never edit its own gatekeeper).
mcp() { # $1 dir
  shared "$1"
  # Only what's inside: the folder's parent is root's after ops/agent-user.sh, so the folder itself can't be remade.
  rm -rf "${1:?}/bin" "${1:?}/src" "${1:?}/node_modules" "${1:?}/package.json"; mkdir -p "$1/bin" "$1/src/mcp"
  cp "$REPO/brain/bin/helios-mcp.ts" "$1/bin/"; cp "$REPO/brain/src/mcp/server.ts" "$1/src/mcp/"
  cp "$REPO/package.json" "$1/"; cp -R "$REPO/node_modules" "$1/node_modules"
  chmod -R u+rwX,go+rX,go-w "$1"
}

if [ "${1:-}" = --mcp ]; then mcp "${2:?--mcp needs a directory}"; exit 0; fi
if [ "${1:-}" = --shared ]; then shared "${2:?--shared needs a directory}"; exit 0; fi

if [ "${1:-}" = --print ] || [ "${1:-}" = --print-voice ]; then
  d=${2:?print mode needs a directory}
  mkdir -p "$d"
  labels=(com.helios.brain com.helios.backup)
  if [ "$1" = --print-voice ]; then labels=(com.helios.whisper com.helios.tts com.helios.listener); fi
  for l in "${labels[@]}"; do render "$l" "$d"; cat "$d/$l.plist"; done
  exit 0
fi

shared /Users/Shared/Helios
mcp /Users/Shared/Helios/mcp

mkdir -p "$HOME/.local/bin"
ln -sfn "$REPO/cli/bin/helios" "$HOME/.local/bin/helios"

mkdir -p "$HOME/Library/Logs/Helios" "$HOME/Library/LaunchAgents"
for l in com.helios.brain com.helios.backup; do
  render "$l" "$HOME/Library/LaunchAgents"
  launchctl bootout "gui/$(id -u)/$l" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do launchctl print "gui/$(id -u)/$l" >/dev/null 2>&1 || break; sleep 1; done # bootout returns before the unload ends
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/$l.plist"
done
# Phone access: tailscale serve terminates HTTPS on the tailnet and forwards to the TCP port only.
# Never the Unix socket: the socket trusts whoever connects, the TCP port needs a passkey.
if [ -n "${HELIOS_TS_HOST:-}" ]; then tailscale serve --bg --https=443 http://127.0.0.1:4100; fi

cat <<MSG
Installed. Next:
  1. Add RESTIC_REPO and RESTIC_PASSWORD lines to the repo's .env (see ops/README.md)
  2. restic init, then: bash ops/backup.sh
  3. Enable Time Machine (System Settings > General > Time Machine)
  4. curl -s 127.0.0.1:4100/api/health
MSG
