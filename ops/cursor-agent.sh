#!/usr/bin/env bash
# Gives helios-agent's Cursor the Helios MCP server, so agents on Cursor use the vault and approvals like every other agent.
# Run once after installing Cursor's CLI for helios-agent. Then sign in:  sudo -u helios-agent -H cursor-agent login
set -euo pipefail
NODE=${NODE:-/opt/homebrew/opt/node@24/bin/node}
MCP=/Users/Shared/Helios/mcp/bin/helios-mcp.ts
id -u helios-agent >/dev/null 2>&1 || { echo "cursor-agent.sh: run ops/agent-user.sh first (no helios-agent user)" >&2; exit 1; }
home=$(dscl . -read /Users/helios-agent NFSHomeDirectory | awk '{print $2}')
[[ -n $home && -d $home && ! -L $home ]] || { echo "cursor-agent.sh: invalid home for helios-agent" >&2; exit 1; }
[[ ! -L "$home/.cursor" ]] || { echo "cursor-agent.sh: $home/.cursor is a symlink" >&2; exit 1; }
[[ ! -L "$home/.cursor/mcp.json" ]] || { echo "cursor-agent.sh: $home/.cursor/mcp.json is a symlink" >&2; exit 1; }
# shellcheck disable=SC2016
json=$(python3 -c 'import json, sys; print(json.dumps({"mcpServers": {"helios": {"command": sys.argv[1], "args": [sys.argv[2]], "env": {"HELIOS_JOB_TOKEN": "${env:HELIOS_JOB_TOKEN}", "HELIOS_URL": "${env:HELIOS_URL}"}}}}, indent=2))' "$NODE" "$MCP")
sudo -u helios-agent mkdir -p "$home/.cursor"
TMP_MCP=$(sudo mktemp "$home/.cursor/.mcp.json.XXXXXX")
trap 'sudo rm -f "${TMP_MCP:-}"' EXIT
printf '%s\n' "$json" | sudo tee "$TMP_MCP" >/dev/null
sudo chown root:wheel "$TMP_MCP"
sudo chmod 644 "$TMP_MCP"
sudo chflags nouchg "$home/.cursor/mcp.json" 2>/dev/null || true
sudo mv -f "$TMP_MCP" "$home/.cursor/mcp.json"
sudo chflags uchg "$home/.cursor/mcp.json"
echo "Cursor is set up for helios-agent."
