#!/bin/bash
# shellcheck disable=SC2016  # the dollar signs are meant literally: this script writes shell code
# Daniel's step, once: lets Helios show Claude's 5-hour and weekly limits. Claude Code only gives those to its status line,
# so this adds one line there that saves just the limits to ~/.claude/helios-usage.json. Run it again and nothing changes.
set -euo pipefail
script="${1:-$HOME/.claude/statusline-command.sh}"
[ -f "$script" ] || { echo "No status line script at $script" >&2; exit 1; }
grep -q helios-usage "$script" && { echo "Already linked"; exit 0; }
grep -q '^input=$(cat)$' "$script" || { echo "Expected a line reading input=\$(cat) in $script; add the usage line by hand" >&2; exit 1; }
tmp=$(mktemp)
trap 'rm -f "${tmp:-}"' EXIT
awk '{ print } /^input=\$\(cat\)$/ && !done { print "printf '"'"'%s'"'"' \"$input\" | jq -c '"'"'select(.rate_limits != null) | {rate_limits, at: now}'"'"' > \"$HOME/.claude/helios-usage.json.tmp\" 2>/dev/null && [ -s \"$HOME/.claude/helios-usage.json.tmp\" ] && mv \"$HOME/.claude/helios-usage.json.tmp\" \"$HOME/.claude/helios-usage.json\""; done=1 }' "$script" > "$tmp"
bash -n "$tmp"
cat "$tmp" > "$script"
echo "Linked. Claude's limits appear in Helios the next time a Claude Code session updates its status line."
