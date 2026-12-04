#!/bin/bash
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
out_dir="${1:-$script_dir/bin}"
if [[ -L "$out_dir" || -d "$out_dir/helios-pdf-preview" ]]; then
  echo 'Choose a build directory with a regular executable destination.' >&2
  exit 1
fi
mkdir -p "$out_dir"
tmp="$(mktemp "$out_dir/.helios-pdf-preview.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
/usr/bin/xcrun clang -std=c11 -O2 -Wall -Wextra -Werror "$script_dir/render.c" -framework CoreGraphics -framework ImageIO -framework CoreFoundation -o "$tmp"
chmod 755 "$tmp"
mv -f "$tmp" "$out_dir/helios-pdf-preview"
