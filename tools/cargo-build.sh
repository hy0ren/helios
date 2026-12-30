#!/bin/bash
# Build one Rust helper into <crate>/bin (or the folder given). Usage: cargo-build.sh <crate folder> <binary> [out folder]
set -euo pipefail
script_dir="$(cd "$1" && pwd)"
name="$2"
out_dir="${3:-$script_dir/bin}"
if [[ -L "$out_dir" || -d "$out_dir/$name" ]]; then
  echo 'Choose a build directory with a regular executable destination.' >&2
  exit 1
fi
cargo="$(command -v cargo || echo "$HOME/.cargo/bin/cargo")"
"$cargo" build --release --locked --quiet --manifest-path "$script_dir/Cargo.toml" --target-dir "$script_dir/target"
mkdir -p "$out_dir"
tmp="$(mktemp "$out_dir/.$name.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
cp "$script_dir/target/release/$name" "$tmp"
chmod 755 "$tmp"
mv -f "$tmp" "$out_dir/$name"
node_bin=/opt/homebrew/opt/node@24/bin/node
if [[ ! -x "$node_bin" ]]; then node_bin=node; fi
"$node_bin" "$script_dir/../release/status.mjs" "$(basename "$script_dir")" "$out_dir/$name"
