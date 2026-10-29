#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p bin/module-cache
xcrun swiftc -module-cache-path "$PWD/bin/module-cache" -parse-as-library -O context.swift -o bin/helios-context
