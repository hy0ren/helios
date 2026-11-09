#!/usr/bin/env bash
# Gives helios-agent's Cursor the Helios MCP server, so agents on Cursor use the vault and approvals like every other agent.
# Run once after installing Cursor's CLI for helios-agent. Then sign in:  sudo -u helios-agent -H cursor-agent login
set -euo pipefail
NODE=${NODE:-/opt/homebrew/opt/node@24/bin/node}
MCP=/Users/Shared/Helios/mcp/bin/helios-mcp.ts
sudo -u helios-agent -H sh -c 'mkdir -p "$HOME/.cursor" && cat > "$HOME/.cursor/mcp.json"' <<JSON
{ "mcpServers": { "helios": { "command": "$NODE", "args": ["$MCP"],
  "env": { "HELIOS_JOB_TOKEN": "\${env:HELIOS_JOB_TOKEN}", "HELIOS_URL": "\${env:HELIOS_URL}" } } } }
JSON
echo "Cursor is set up for helios-agent."
