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
  # The default vault, the data folder, and a vault pinned in the brain's launchd plist (grant and revoke only).
  local pinned=()
  if ! $DRY && [[ -f $HOME_DIR/Library/LaunchAgents/com.helios.brain.plist ]]; then
    x=$(plutil -extract EnvironmentVariables.HELIOS_VAULT raw "$HOME_DIR/Library/LaunchAgents/com.helios.brain.plist" 2>/dev/null) && pinned=("$x")
  fi
  for x in "$vault" "$data" ${pinned[@]+"${pinned[@]}"}; do
    x=$(resolve "$x")
    if [[ $FOLDER == "$x" ]] || inside "$FOLDER" "$x" || inside "$x" "$FOLDER"; then die "$FOLDER is, holds or is inside $x"; fi
  done
}

# Each folder from the granted one's parent up to and including home.
parents() { local p=$1; while [[ $p != "$HOME_DIR" ]]; do p=$(dirname "$p"); echo "$p"; done; }

grant() {
  validate "$1"
  local p safe=
  run chmod -R +a "user:$AGENT allow $RW" "$FOLDER"
  run chmod -R +a "user:$OWNER allow $RW" "$FOLDER"
  while IFS= read -r p; do run chmod +a "user:$AGENT allow search" "$p"; done < <(parents "$FOLDER")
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
  validate "$1"
  local p g keep tmp
  [[ -f $GRANTS && ! -L $GRANTS ]] || die "no grants file"
  tmp=$(mktemp)
  grep -vxF -- "$FOLDER" "$GRANTS" >"$tmp" || true
  chmod -R -a "user:$AGENT allow $RW" "$FOLDER" 2>/dev/null || true
  chmod -R -a "user:$OWNER allow $RW" "$FOLDER" 2>/dev/null || true
  # A parent keeps its search entry while another grant still sits below it.
  while IFS= read -r p; do
    keep=false
    while IFS= read -r g; do inside "$g" "$p" && keep=true; done <"$tmp"
    $keep || chmod -a "user:$AGENT allow search" "$p" 2>/dev/null || true
  done < <(parents "$FOLDER")
  sudo -u "$AGENT" -H git config --global --fixed-value --unset-all safe.directory "$FOLDER" || true
  install -o root -g wheel -m 644 "$tmp" "$GRANTS"
  rm -f "$tmp"
  echo "Revoked $FOLDER."
}

case "${1:-}" in
  check) [[ $# == 2 ]] || usage; DRY=true; grant "$2" ;;
  grant) [[ $# == 2 ]] || usage; need_root; id -u "$AGENT" >/dev/null 2>&1 || die "no $AGENT user (run ops/agent-user.sh setup)"; grant "$2" ;;
  revoke) [[ $# == 2 ]] || usage; need_root; revoke "$2" ;;
  list) [[ $# == 1 ]] || usage; [[ ! -f $GRANTS ]] || cat "$GRANTS" ;;
  *) usage ;;
esac
