#!/bin/bash
# Test stand-in for macOS sandbox-exec (see mac-stand-in.mjs): runs the command with no confinement at all.
while [[ $1 == -p || $1 == -f || $1 == -D ]]; do shift 2; done
exec "$@"
