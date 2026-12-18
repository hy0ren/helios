#!/bin/bash
# Build the activity log filter helper into tools/activity-filter/bin (or the folder given).
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
out_dir="${1:-$script_dir/bin}"
if [[ -L "$out_dir" || -d "$out_dir/helios-activity-filter" ]]; then
  echo 'Choose a build directory with a regular executable destination.' >&2
  exit 1
fi
cargo="$(command -v cargo || echo "$HOME/.cargo/bin/cargo")"
"$cargo" build --release --locked --quiet --manifest-path "$script_dir/Cargo.toml" --target-dir "$script_dir/target"
mkdir -p "$out_dir"
tmp="$(mktemp "$out_dir/.helios-activity-filter.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
cp "$script_dir/target/release/helios-activity-filter" "$tmp"
chmod 755 "$tmp"
mv -f "$tmp" "$out_dir/helios-activity-filter"
