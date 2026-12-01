#!/bin/bash
# The agent users (spec §7e, Phase 5 Task 1). helios-agent runs agents on Claude, Codex and Hermes; helios-agent-local
# runs agents on local models, whose workspaces can hold local-only data the cloud user must not read. Neither can read
# Daniel's home (it is made 0700), the vault or the brain's socket.
#
#   sudo bash ops/agent-user.sh setup         Daniel's step, once, on the Studio (then: bash ops/test-agent-user.sh)
#   bash ops/agent-user.sh sudoers <user>     print the sudoers file (no side effects; ops/test.sh checks it)
#   sudo -n /usr/local/libexec/helios/agent-user.sh workspace <id> <path> <user>     the brain, for each new workspace
#
# setup installs a root-owned copy of this script in /usr/local/libexec/helios. Sudoers lets Daniel's user run only that
# copy as root: a copy he could edit would hand root to anything running as him.
set -euo pipefail
SHARED=/Users/Shared/Helios
WORKSPACES=$SHARED/Workspaces
LIBEXEC=/usr/local/libexec/helios
USERS=(helios-agent helios-agent-local)

usage() { echo "usage: agent-user.sh setup | sudoers <user> | workspace <id> <path> <helios-agent|helios-agent-local>" >&2; exit 2; }
need_root() { [[ $(id -u) == 0 ]] || { echo "agent-user.sh: run with sudo" >&2; exit 1; }; }

sudoers() {
  local owner=$1
  [[ $owner =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || usage
  cat <<EOF
# Helios (ops/agent-user.sh), installed as /etc/sudoers.d/helios-agent.
# $owner may run commands as the two agent users: a step down, since they can read nothing of $owner's. The job token
# and URL travel in the environment, never in argv.
# OpenCode (a job or a project window) gets its config inline, with the folder's own opencode.json switched off.
Defaults>helios-agent env_keep += "HELIOS_JOB_TOKEN HELIOS_URL MCP_TOOL_TIMEOUT OPENCODE_CONFIG_CONTENT OPENCODE_DISABLE_PROJECT_CONFIG"
Defaults>helios-agent-local env_keep += "HELIOS_JOB_TOKEN HELIOS_URL MCP_TOOL_TIMEOUT OPENCODE_CONFIG_CONTENT OPENCODE_DISABLE_PROJECT_CONFIG"
# Claude jobs may be signed in by a token from Daniel's .env. Only the cloud user ever receives it.
Defaults>helios-agent env_keep += "CLAUDE_CODE_OAUTH_TOKEN"
Defaults>helios-agent secure_path="/Users/helios-agent/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
Defaults>helios-agent-local secure_path="/Users/helios-agent-local/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
$owner ALL=(helios-agent, helios-agent-local) NOPASSWD: ALL
# As root: only the installed copy of this script, which makes agent workspaces and checks its arguments itself.
$owner ALL=(root) NOPASSWD: $LIBEXEC/agent-user.sh workspace *
EOF
}

# One folder directly inside $WORKSPACES, owned by the agent user, mode 700. Workspaces is root's, so nothing else can
# put a link there first; an existing folder is reused only if it already belongs to that user.
workspace() {
  local id=$1 path=$2 user=$3
  [[ $id =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || usage
  [[ $user == helios-agent || $user == helios-agent-local ]] || usage
  [[ $path =~ ^$WORKSPACES/[A-Za-z0-9][A-Za-z0-9._-]{0,63}$ && $path != *..* ]] || usage
  need_root
  [[ $(stat -f %Su "$WORKSPACES") == root ]] || { echo "agent-user.sh: $WORKSPACES must be root's (run setup)" >&2; exit 1; }
  if [[ -e $path || -L $path ]]; then
    [[ -d $path && ! -L $path && $(stat -f %Su "$path") == "$user" ]] || { echo "agent-user.sh: $path exists and isn't $user's workspace" >&2; exit 1; }
  else
    mkdir -m 700 "$path"
    chown "$user":staff "$path"
  fi
}

setup() {
  need_root
  local owner=${SUDO_USER:-}
  [[ -n $owner && $owner != root ]] || { echo "agent-user.sh: run setup with sudo from your own account" >&2; exit 1; }
  local home
  home=$(dscl . -read "/Users/$owner" NFSHomeDirectory | awk '{print $2}')
  for u in "${USERS[@]}"; do
    if ! id -u "$u" >/dev/null 2>&1; then
      # A throwaway password, then login disabled: the user only ever runs commands through sudo.
      sysadminctl -addUser "$u" -fullName "Helios agent ($u)" -shell /usr/bin/false -password "$(openssl rand -base64 32)"
      pwpolicy -u "$u" -disableuser >/dev/null
      dscl . -create "/Users/$u" IsHidden 1
    fi
  done
  chmod 700 "$home"
  [[ ! -d "$home/Library/Application Support/Helios" ]] || chmod 700 "$home/Library/Application Support/Helios"
  install -d -o root -g wheel -m 755 "$SHARED" "$WORKSPACES" "$LIBEXEC"
  # Job configs, the MCP entry and Hermes's skills: Daniel's, readable by the agents, writable only by him (the runner
  # checks this). Made here because only root can add to $SHARED.
  install -d -o "$owner" -g staff -m 755 "$SHARED/Jobs" "$SHARED/mcp" "$SHARED/hermes-skills"
  install -o root -g wheel -m 755 "${BASH_SOURCE[0]}" "$LIBEXEC/agent-user.sh"
  TMP_SUDOERS=$(mktemp)
  trap 'rm -f "${TMP_SUDOERS:-}"' EXIT
  sudoers "$owner" >"$TMP_SUDOERS"
  visudo -cf "$TMP_SUDOERS" >/dev/null || { echo "agent-user.sh: sudoers check failed" >&2; exit 1; }
  install -o root -g wheel -m 440 "$TMP_SUDOERS" /etc/sudoers.d/helios-agent
  rm -f "$TMP_SUDOERS"
  echo "Agent users ready. Sign Claude Code and Codex in as helios-agent:"
  echo "  sudo -u helios-agent -H claude    and    sudo -u helios-agent -H codex login"
  echo "Optional: for agents on Cursor, install its CLI for helios-agent, then bash ops/cursor-agent.sh"
  echo "Then check: bash ops/test-agent-user.sh"
}

case "${1:-}" in
  setup) [[ $# == 1 ]] || usage; setup ;;
  sudoers) [[ $# == 2 ]] || usage; sudoers "$2" ;;
  workspace) [[ $# == 4 ]] || usage; workspace "$2" "$3" "$4" ;;
  *) usage ;;
esac
