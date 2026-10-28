#!/bin/bash
set -euo pipefail
if [ "$#" -ne 2 ]; then echo 'Usage: build-places.sh input.osm.pbf out.db' >&2; exit 2; fi
export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
script_dir="$(cd "$(dirname "$0")" && pwd)"
temp="$(mktemp -d "${TMPDIR:-/tmp}/helios-places.XXXXXXXX")"
trap 'rm -rf "$temp"' EXIT
"${OSMIUM:-osmium}" tags-filter "$1" n/place -R -o "$temp/places.osm.pbf"
"${OSMIUM:-osmium}" export "$temp/places.osm.pbf" -f geojsonseq -a type,id > "$temp/places.geojsonseq"
node "$script_dir/build-papers.mjs" --places "$temp/places.geojsonseq" --out "$2"
echo 'Coverage: named place nodes only; polygons/relations omitted. © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright'
