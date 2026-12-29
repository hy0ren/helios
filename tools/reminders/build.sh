#!/bin/bash
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
out="${HELIOS_BIN_DIR:-$HOME/Helios/bin}"
mkdir -p "$out"
plist="$(mktemp -t helios-reminders-plist)"
trap 'rm -f "$plist"' EXIT
# Embedded so TCC can name the helper and show why it wants Reminders.
cat > "$plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.helios.reminders</string>
  <key>CFBundleName</key><string>helios-reminders</string>
  <key>NSRemindersUsageDescription</key><string>Helios reads your reminders to show your to-dos in the vault and briefing.</string>
  <key>NSRemindersFullAccessUsageDescription</key><string>Helios reads your reminders to show your to-dos in the vault and briefing.</string>
</dict></plist>
PLIST
swiftc -O "$script_dir/export.swift" -o "$out/helios-reminders" \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$plist"
echo "Built $out/helios-reminders"
