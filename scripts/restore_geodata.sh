#!/usr/bin/env bash
# Puts the boundary tiles pinned in data/geodata.lock into data/tiles/, from the GitHub
# release geodata-<version>. Does nothing when that version is already there, so every
# deploy runs it. Run from anywhere; it works on the checkout it lives in.
#
# The web container serves data/tiles as plain files (Caddyfile) and the frontend build
# puts the version into the tile URLs, so a new version is live once both are in place.
set -euo pipefail
cd "$(dirname "$0")/.."

source data/geodata.lock  # GEODATA_VERSION, GEODATA_SHA256
dest=data/tiles
marker=$dest/.geodata-version

if [[ -f $marker && $(<"$marker") == "$GEODATA_VERSION" ]]; then
  echo "geodata $GEODATA_VERSION already in place"
  exit 0
fi

# Staged next to the destination, so the tiles are swapped in by rename.
stage=$(mktemp -d data/.geodata.XXXXXX)
trap 'rm -rf "$stage"' EXIT

base=${GEODATA_BASE_URL:-https://github.com/alexander-lindstrom/sweden-stats/releases/download}
echo "Fetching geodata $GEODATA_VERSION ..."
curl -fsSL -o "$stage/geodata.tar.gz" \
  "$base/geodata-$GEODATA_VERSION/geodata-$GEODATA_VERSION.tar.gz"
echo "$GEODATA_SHA256  $stage/geodata.tar.gz" | sha256sum -c --quiet
mkdir "$stage/tiles"
tar -xzf "$stage/geodata.tar.gz" -C "$stage/tiles"
if [[ ! -d $stage/tiles/deso ]]; then
  echo "geodata-$GEODATA_VERSION holds no tiles; it predates them (2025.0 is GeoPackages only)" >&2
  exit 1
fi
echo "$GEODATA_VERSION" > "$stage/tiles/.geodata-version"

if [[ -e $dest ]]; then mv "$dest" "$stage/old"; fi
mv "$stage/tiles" "$dest"
echo "geodata $GEODATA_VERSION restored to $dest"
