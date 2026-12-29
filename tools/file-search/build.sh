#!/bin/bash
# Build the agents' file search helper into tools/file-search/bin (or the folder given).
dir="$(dirname "$0")"
exec bash "$dir/../cargo-build.sh" "$dir" helios-file-search "$@"
