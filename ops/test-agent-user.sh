#!/bin/bash
# Daniel runs this on the Studio after `sudo bash ops/agent-user.sh setup` (it needs the real users; ops/test.sh is the
# offline part). Every line is a boundary the agents must not cross.
set -uo pipefail
VAULT=${HELIOS_VAULT:-$HOME/Helios/Vault}
SOCK="$HOME/Library/Application Support/Helios/brain.sock"
shopt -s nullglob
fails=0
check() { local desc=$1; shift; if "$@" >/dev/null 2>&1; then echo "ok   $desc"; else echo "FAIL $desc"; fails=$((fails + 1)); fi; }
check_denied() { local desc=$1; shift; if ! "$@" >/dev/null 2>&1; then echo "ok   $desc"; else echo "FAIL $desc"; fails=$((fails + 1)); fi; }
as() { sudo -n -u "$1" -H "${@:2}"; }
is_root_755() { [ "$(stat -f %Su:%Lp /usr/local/libexec/helios/agent-user.sh)" = root:755 ]; }

people=("$VAULT/Helios/People/"*.md)
for u in helios-agent helios-agent-local; do
  check "$u exists" id -u "$u"
  if [ "${#people[@]}" -gt 0 ]; then
    check_denied "$u can't read the vault" as "$u" /bin/cat "${people[0]}"
  elif [ -d "$VAULT" ]; then
    check_denied "$u can't list the vault" as "$u" /bin/ls "$VAULT"
  else
    echo "FAIL $u can't read the vault (vault not found at $VAULT)"
    fails=$((fails + 1))
  fi
  check_denied "$u can't list Daniel's home" as "$u" /bin/ls "$HOME"
  if [ -S "$SOCK" ]; then
    check_denied "$u can't reach the brain's socket" as "$u" /usr/bin/nc -U -z "$SOCK"
  else
    echo "FAIL $u can't reach the brain's socket (socket not found at $SOCK)"
    fails=$((fails + 1))
  fi
  check_denied "$u can't use sudo itself" as "$u" /usr/bin/sudo -n /usr/bin/true
done
id=check-$$
sudo -n /usr/local/libexec/helios/agent-user.sh workspace "$id-a" "/Users/Shared/Helios/Workspaces/$id-a" helios-agent
sudo -n /usr/local/libexec/helios/agent-user.sh workspace "$id-b" "/Users/Shared/Helios/Workspaces/$id-b" helios-agent-local
check "helios-agent writes in its own workspace" as helios-agent /usr/bin/touch "/Users/Shared/Helios/Workspaces/$id-a/x"
check_denied "helios-agent can't write in a local agent's workspace" as helios-agent /usr/bin/touch "/Users/Shared/Helios/Workspaces/$id-b/x"
check_denied "helios-agent-local can't read a cloud agent's workspace" as helios-agent-local /bin/ls "/Users/Shared/Helios/Workspaces/$id-a"
check_denied "a workspace outside Workspaces is refused" sudo -n /usr/local/libexec/helios/agent-user.sh workspace x /tmp/x helios-agent
check "the root helper is root's and not writable by you" is_root_755
as helios-agent /bin/rm -rf "/Users/Shared/Helios/Workspaces/$id-a/x"
echo "Test workspaces $id-a and $id-b stay in /Users/Shared/Helios/Workspaces (root can remove them)."
if [ "$fails" = 0 ]; then echo "All agent boundaries hold."; else echo "$fails check(s) failed."; exit 1; fi
