#!/bin/bash
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
out="${HELIOS_BIN_DIR:-$HOME/Helios/bin}"
mkdir -p "$out"
plist="$(mktemp -t helios-contacts-plist)"
trap 'rm -f "$plist"' EXIT
# Embedded so TCC can name the helper and show why it wants Contacts.
cat > "$plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.helios.contacts</string>
  <key>CFBundleName</key><string>helios-contacts</string>
  <key>NSContactsUsageDescription</key><string>Helios reads your contacts to keep People notes up to date.</string>
</dict></plist>
PLIST
swiftc -O "$script_dir/export.swift" -o "$out/helios-contacts" \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker "$plist"
echo "Built $out/helios-contacts"
