#!/bin/bash
# Build the activity log filter helper into tools/activity-filter/bin (or the folder given).
dir="$(dirname "$0")"
exec bash "$dir/../cargo-build.sh" "$dir" helios-activity-filter "$@"
