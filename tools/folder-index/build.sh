#!/bin/bash
# Build the folder picker's index helper into tools/folder-index/bin (or the folder given).
dir="$(dirname "$0")"
exec bash "$dir/../cargo-build.sh" "$dir" helios-folder-index "$@"
