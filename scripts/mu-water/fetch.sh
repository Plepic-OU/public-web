#!/bin/bash
# Downloads every raw input of build.py into $MU_WATER_RAW (default scripts/mu-water/raw). Files that exist are kept.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
RAW="${MU_WATER_RAW:-$HERE/raw}"
mkdir -p "$RAW"
RAW="$(cd "$RAW" && pwd)"
cd "$HERE"
# Overpass answers 406 without a User-Agent.
UA="mu-water-build/1.0 (open-data relief model)"

get() {
  [ -s "$RAW/$2" ] && return 0
  curl -fsSL -A "$UA" -o "$RAW/$2.part" "$1"
  mv "$RAW/$2.part" "$RAW/$2"
  echo "fetched $2 $(wc -c < "$RAW/$2") bytes"
}

get https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S20_00_E057_00_DEM/Copernicus_DSM_COG_10_S20_00_E057_00_DEM.tif dem_S20.tif
get https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_S21_00_E057_00_DEM/Copernicus_DSM_COG_10_S21_00_E057_00_DEM.tif dem_S21.tif
get https://data.humdata.org/dataset/30c13830-6f14-46db-acd9-29eae51c540a/resource/2832fe0a-e89e-44df-84e1-a2c12117cc60/download/mus_adm_2020_v2_shp.zip mus_adm.zip

for q in q_*.overpass; do
  f="osm_${q#q_}"
  f="${f%.overpass}.json"
  [ -s "$RAW/$f" ] && continue
  curl -fsS -A "$UA" --max-time 600 --data-urlencode "data@$q" -o "$RAW/$f.part" https://overpass-api.de/api/interpreter
  # A timed-out Overpass query still answers 200, with partial data and a "remark".
  if grep -q '"remark"' "$RAW/$f.part"; then grep -o '"remark".*' "$RAW/$f.part" >&2; exit 1; fi
  mv "$RAW/$f.part" "$RAW/$f"
  echo "fetched $f $(wc -c < "$RAW/$f") bytes"
done
