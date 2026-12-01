#!/bin/bash
# Hermes Agent (Nous Research) as one more helios-agent process (spec §7e): its own building and realm, the Helios MCP as
# its only door, the local general llama-server as its model, no skills hub or marketplace.
#
#   bash ops/hermes.sh config                   print the config (no side effects; brain/test/hermes.test.ts reads it)
#   HERMES_REF=<tag> bash ops/hermes.sh install  Daniel's step, after ops/agent-user.sh: needs sudo
#
# Launcher (brain/src/jobs/launch.ts): sudo -n -u helios-agent -H hermes chat -q "<pointer to the job's task.md>", the
# CLI guide's single-query, non-interactive mode. Confirm with `hermes chat --help` at HERMES_REF before the first job.
#
# Stdio MCP servers get only the env named in the config (Hermes docs), so the job token goes through ${VAR}. If this
# release doesn't expand it, helios-mcp sends a literal and the brain answers 401: the job fails, nothing leaks.
#
# The config is root's and immutable (chflags uchg): Hermes, as helios-agent, can read it but not edit, rename or
# replace it to add servers or turn the skills hub back on. No terminal toolset: Hermes can't run `hermes skills
# install` or fetch skills from a shell. It still writes its own skills with its file tool (spec §7e allows those);
# a marketplace attempt from inside Hermes never reaches the brain, so the brain can't log it.
# Studio check after install: as helios-agent, a Hermes job asked to "install a skill from the hub" must fail.
set -euo pipefail

NODE=${NODE:-/opt/homebrew/opt/node@24/bin/node}
MODEL_URL=${MODEL_URL:-http://127.0.0.1:4111/v1}
MCP=/Users/Shared/Helios/mcp/bin/helios-mcp.ts
SKILLS=/Users/Shared/Helios/hermes-skills

config() {
  cat <<YAML
model:
  provider: custom
  base_url: $MODEL_URL
  default: local-general
mcp_servers:
  helios:
    command: $NODE
    args: [$MCP]
    env:
      HELIOS_JOB_TOKEN: "\${HELIOS_JOB_TOKEN}"
      HELIOS_URL: "\${HELIOS_URL}"
    timeout: 43200
platform_toolsets:
  cli: [web, file, todo, skills]
skills:
  external_dirs: [$SKILLS]
YAML
}

case "${1:-}" in
  config) config ;;
  install)
    REF=${HERMES_REF:?set HERMES_REF to a release tag from https://github.com/NousResearch/hermes-agent/releases}
    id -u helios-agent >/dev/null 2>&1 || { echo "hermes.sh: run ops/agent-user.sh first (no helios-agent user)" >&2; exit 1; }
    sudo -u helios-agent -H python3 -m pip install --user "git+https://github.com/NousResearch/hermes-agent@${REF}"
    install -d -m 755 "$SKILLS"   # Daniel's: the brain links hub skills here; Hermes only reads it
    home=$(dscl . -read /Users/helios-agent NFSHomeDirectory | awk '{print $2}')
    [[ -n $home && -d $home && ! -L $home ]] || { echo "hermes.sh: invalid home for helios-agent" >&2; exit 1; }
    [[ ! -L "$home/.hermes" ]] || { echo "hermes.sh: $home/.hermes is a symlink" >&2; exit 1; }
    [[ ! -L "$home/.hermes/config.yaml" ]] || { echo "hermes.sh: $home/.hermes/config.yaml is a symlink" >&2; exit 1; }
    sudo install -d -o root -g wheel -m 755 "$home/.hermes"
    sudo chown root:wheel "$home/.hermes"
    sudo chmod 755 "$home/.hermes"
    sudo chmod -a "user:helios-agent deny delete,writesecurity" "$home/.hermes" 2>/dev/null || true
    sudo chmod -a "user:helios-agent allow list,add_file,search,add_subdirectory,delete_child,readattr,readextattr,readsecurity" "$home/.hermes" 2>/dev/null || true
    sudo chmod +a "user:helios-agent deny delete,writesecurity" "$home/.hermes"
    sudo chmod +a "user:helios-agent allow list,add_file,search,add_subdirectory,delete_child,readattr,readextattr,readsecurity" "$home/.hermes"
    TMP_CFG=$(sudo mktemp "$home/.hermes/.config.yaml.XXXXXX")
    trap 'sudo rm -f "${TMP_CFG:-}"' EXIT
    config | sudo tee "$TMP_CFG" >/dev/null
    sudo chown root:wheel "$TMP_CFG"
    sudo chmod 644 "$TMP_CFG"
    sudo chflags nouchg "$home/.hermes/config.yaml" 2>/dev/null || true
    sudo mv -f "$TMP_CFG" "$home/.hermes/config.yaml"
    sudo chflags uchg "$home/.hermes/config.yaml"
    sudo -u helios-agent -H hermes chat --help | head -20
    ;;
  *) echo "usage: hermes.sh config | install" >&2; exit 2 ;;
esac
