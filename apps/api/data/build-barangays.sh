#!/usr/bin/env bash
# Rebuilds barangays.geojson: Davao City's barangays from the PSGC boundary
# shapefile, simplified and in WGS84. See README.md in this folder.
# Usage: bash apps/api/data/build-barangays.sh [work-dir]. Downloads about 200 MB.
set -euo pipefail

release=v1.0.1
zip=PH_Adm4_BgySubMuns.shp.zip
sha=0c1627035e1bef618a7f57ca96bc93822710aef03aa0c273a922f3b7cd3b198a
out="$(cd "$(dirname "$0")" && pwd)/barangays.geojson"
work="${1:-$(mktemp -d)}"

mkdir -p "$work"
curl -fsSL -o "$work/$zip" "https://github.com/faeldon/philippines-psgc-shapefiles/releases/download/$release/$zip"
echo "$sha  $work/$zip" | sha256sum -c -
unzip -o -q "$work/$zip" -d "$work"

# Davao City (PSGC 1130700000) only. Douglas-Peucker with a 2 m interval in the
# source's UTM metres, so no line moves more than 2 m, and shared edges stay shared.
NODE_OPTIONS=--max-old-space-size=4096 npx -y mapshaper@0.7.101 \
  -i "$work/PH_Adm4_BgySubMuns.shp" \
  -filter 'adm3_psgc == 1130700000' \
  -simplify dp interval=2 keep-shapes \
  -proj wgs84 \
  -each 'psgc = String(adm4_psgc), name = adm4_en, city = "Davao City"' \
  -filter-fields psgc,name,city \
  -o format=geojson precision=0.000001 "$out"
