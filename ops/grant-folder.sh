#!/bin/bash
# Folder grants for harness windows on Cursor, OpenCode, Hermes and Antigravity (spec 2026-11-16 "Folder grants").
# Daniel's step, outside the app: nothing running as him or as an agent can make a grant.
#
#   sudo bash ops/grant-folder.sh grant <folder>     read/write for helios-agent, search on parents up to your home
#   sudo bash ops/grant-folder.sh revoke <folder>    undo it
#   bash ops/grant-folder.sh list                    the granted folders
#   bash ops/grant-folder.sh check <folder>          validate and print the grant plan; changes nothing
#
# Refused: anything not a real folder of yours inside your home, your home itself, the vault, the brain's data folder,
# a folder inside either or one that contains either. Paths are resolved (realpath) before every comparison.
# HELIOS_HOME, HELIOS_VAULT and HELIOS_DATA are honoured by `check` only, for ops/test.sh.
set -euo pipefail
GRANTS=/Users/Shared/Helios/grants
AGENT=helios-agent
RW=list,add_file,search,delete,add_subdirectory,delete_child,readattr,writeattr,readextattr,writeextattr,readsecurity,file_inherit,directory_inherit

usage() { echo "usage: grant-folder.sh check|grant|revoke <folder> | list" >&2; exit 2; }
need_root() { [[ $(id -u) == 0 ]] || { echo "grant-folder.sh: run with sudo" >&2; exit 1; }; }
die() { echo "grant-folder.sh: $*" >&2; exit 1; }
# The resolved path, or for a missing path its resolved parent plus its name.
resolve() {
  if [[ -e $1 ]]; then realpath "$1"; return; fi
  local p; p=$(resolve "$(dirname "$1")")
  [[ $p == / ]] && p=
  printf '%s/%s\n' "$p" "$(basename "$1")"
}
inside() { [[ $1 == "$2"/* ]]; }   # $1 strictly under $2
DRY=false
# Shell-quoted for reading and pasting: plain words as is, anything else in single quotes.
q() { local sq="'\''"; if [[ $1 =~ ^[A-Za-z0-9_./:@,=+-]+$ ]]; then printf %s "$1"; else printf "'%s'" "${1//\'/$sq}"; fi; }
run() { if $DRY; then local a out=; for a in "$@"; do out+="${out:+ }$(q "$a")"; done; echo "$out"; else "$@"; fi; }

# Sets OWNER HOME_DIR FOLDER, or exits.
validate() {
  local arg=$1 vault data x
  [[ -n $arg && $arg != *$'\n'* ]] || die "give one folder path, without newlines"
  OWNER=${SUDO_USER:-$(id -un)}
  [[ $OWNER =~ ^[a-z_][a-z0-9_-]{0,31}$ && $OWNER != root ]] || die "run it with sudo from your own account"
  if $DRY; then
    HOME_DIR=${HELIOS_HOME:-$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')}
    vault=${HELIOS_VAULT:-$HOME_DIR/Helios}
    data=${HELIOS_DATA:-$HOME_DIR/Library/Application Support/Helios}
  else
    HOME_DIR=$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')
    vault="$HOME_DIR/Helios"
    data="$HOME_DIR/Library/Application Support/Helios"
  fi
  [[ -n $HOME_DIR && -d $HOME_DIR ]] || die "no home folder for $OWNER"
  HOME_DIR=$(realpath "$HOME_DIR")
  [[ -e $arg ]] || die "$arg doesn't exist"
  FOLDER=$(realpath "$arg") || die "$arg doesn't resolve"
  [[ $FOLDER != *$'\n'* ]] || die "$arg resolves to a path with a newline"
  [[ -d $FOLDER ]] || die "$FOLDER isn't a folder"
  [[ $FOLDER != "$HOME_DIR" ]] || die "won't grant your home folder"
  inside "$FOLDER" "$HOME_DIR" || die "$FOLDER isn't inside $HOME_DIR"
  [[ $(stat -f %Su "$FOLDER") == "$OWNER" ]] || die "$FOLDER isn't $OWNER's"
  # The default vault, the data folder, the Helios repo, ~/.ssh, LaunchAgents, and a pinned vault.
  local repo pinned=()
  repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  if ! $DRY && [[ -f $HOME_DIR/Library/LaunchAgents/com.helios.brain.plist ]]; then
    x=$(plutil -extract EnvironmentVariables.HELIOS_VAULT raw "$HOME_DIR/Library/LaunchAgents/com.helios.brain.plist" 2>/dev/null) && pinned=("$x")
  fi
  for x in "$vault" "$data" "$repo" "$HOME_DIR/.ssh" "$HOME_DIR/Library/LaunchAgents" ${pinned[@]+"${pinned[@]}"}; do
    x=$(resolve "$x")
    if [[ $FOLDER == "$x" ]] || inside "$FOLDER" "$x" || inside "$x" "$FOLDER"; then die "$FOLDER is, holds or is inside $x"; fi
  done
}

# Each folder from the granted one's parent up to and including home.
parents() { local p=$1; while [[ $p != "$HOME_DIR" ]]; do p=$(dirname "$p"); echo "$p"; done; }
has_search_ace() { local acl; acl=$(ls -lde "$1" 2>/dev/null || true); grep -E "^[[:space:]]*[0-9]+: user:${AGENT} allow search$" <<<"$acl" >/dev/null; }
strip_acl() { # $1 dir, $2 spec, $3 optional -R
  local before after
  while true; do
    before=$(ls -lde "$1" 2>/dev/null || true)
    if [[ -n ${3:-} ]]; then chmod -R -a "$2" "$1" 2>/dev/null || true
    else chmod -a "$2" "$1" 2>/dev/null || true; fi
    after=$(ls -lde "$1" 2>/dev/null || true)
    [[ $before != "$after" ]] || break
  done
}

grant() {
  validate "$1"
  local p safe=
  run chmod -R +a "user:$AGENT allow $RW" "$FOLDER"
  run chmod -R +a "user:$OWNER allow $RW" "$FOLDER"
  while IFS= read -r p; do
    has_search_ace "$p" || run chmod +a "user:$AGENT allow search" "$p"
  done < <(parents "$FOLDER")
  $DRY || safe=$(sudo -u "$AGENT" -H git config --global --get-all safe.directory || true)
  if ! grep -qxF -- "$FOLDER" <<<"$safe"; then
    run sudo -u "$AGENT" -H git config --global --add safe.directory "$FOLDER"
  fi
  if $DRY; then echo "add $(q "$FOLDER") to $GRANTS"; return; fi
  install -d -o root -g wheel -m 755 "$(dirname "$GRANTS")"
  [[ ! -L $GRANTS ]] || die "$GRANTS is a link"
  [[ -f $GRANTS ]] || install -o root -g wheel -m 644 /dev/null "$GRANTS"
  grep -qxF -- "$FOLDER" "$GRANTS" || printf '%s\n' "$FOLDER" >>"$GRANTS"
  chown root:wheel "$GRANTS"; chmod 644 "$GRANTS"
  echo "Granted $FOLDER to $AGENT."
}

revoke() {
  local p g keep
  [[ -f $GRANTS && ! -L $GRANTS ]] || die "no grants file"
  if [[ -e $1 ]]; then
    validate "$1"
  else
    OWNER=${SUDO_USER:-$(id -un)}
    [[ $OWNER =~ ^[a-z_][a-z0-9_-]{0,31}$ && $OWNER != root ]] || die "run it with sudo from your own account"
    HOME_DIR=$(dscl . -read "/Users/$OWNER" NFSHomeDirectory | awk '{print $2}')
    [[ -n $HOME_DIR && -d $HOME_DIR ]] || die "no home folder for $OWNER"
    HOME_DIR=$(realpath "$HOME_DIR")
    FOLDER=$(resolve "$1")
    [[ -n $FOLDER && $FOLDER != *$'\n'* ]] || die "give one folder path, without newlines"
    inside "$FOLDER" "$HOME_DIR" || die "$FOLDER isn't inside $HOME_DIR"
    grep -qxF -- "$FOLDER" "$GRANTS" || die "$1 doesn't exist and isn't in $GRANTS"
  fi
  TMP_GRANTS=$(mktemp)
  trap 'rm -f "${TMP_GRANTS:-}"' EXIT
  grep -vxF -- "$FOLDER" "$GRANTS" >"$TMP_GRANTS" || true
  if [[ -d $FOLDER ]]; then
    strip_acl "$FOLDER" "user:$AGENT allow $RW" -R
    strip_acl "$FOLDER" "user:$OWNER allow $RW" -R
  fi
  # A parent keeps its search entry while another grant still sits below it.
  while IFS= read -r p; do
    [[ -d $p ]] || continue
    keep=false
    while IFS= read -r g; do inside "$g" "$p" && keep=true; done <"$TMP_GRANTS"
    $keep || strip_acl "$p" "user:$AGENT allow search"
  done < <(parents "$FOLDER")
  sudo -u "$AGENT" -H git config --global --fixed-value --unset-all safe.directory "$FOLDER" || true
  install -o root -g wheel -m 644 "$TMP_GRANTS" "$GRANTS"
  rm -f "$TMP_GRANTS"
  echo "Revoked $FOLDER."
}

case "${1:-}" in
  check) [[ $# == 2 ]] || usage; DRY=true; grant "$2" ;;
  grant) [[ $# == 2 ]] || usage; need_root; id -u "$AGENT" >/dev/null 2>&1 || die "no $AGENT user (run ops/agent-user.sh setup)"; grant "$2" ;;
  revoke) [[ $# == 2 ]] || usage; need_root; revoke "$2" ;;
  list) [[ $# == 1 ]] || usage; [[ ! -f $GRANTS ]] || cat "$GRANTS" ;;
  *) usage ;;
esac
