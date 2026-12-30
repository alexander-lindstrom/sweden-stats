#!/usr/bin/env bash
# Packs what processing/build_geodata.py wrote into the assets of the GitHub release
# geodata-<version>, and prints the data/geodata.lock that pins it and the command
# that publishes it (README: Geodata):
#
#   dist/geodata-<version>.tar.gz     data/tiles: what the server restores and serves
#   dist/geopackage-<version>.tar.gz  data/geopackage: the same boundaries as
#                                     GeoPackages, for reference; nothing fetches it
#
#   processing/pack_geodata.sh 2025.1
set -euo pipefail

version=${1:?usage: pack_geodata.sh <version>}
[[ $version =~ ^[0-9]{4}\.[0-9]+$ ]] || { echo "version must look like 2025.1" >&2; exit 1; }
cd "$(dirname "$0")/.."
[[ -f data/tiles/MANIFEST.json ]] || { echo "data/tiles is not built; run build_geodata.py" >&2; exit 1; }

# Fixed order, times and owners, so the same files always give the same archive.
pack() {  # <directory> <archive>
  tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$1" -cf - . | gzip -n > "$2"
}

mkdir -p dist
out=dist/geodata-$version.tar.gz
pack data/tiles "$out"
pack data/geopackage "dist/geopackage-$version.tar.gz"

echo "$out"
echo "dist/geopackage-$version.tar.gz"
echo
echo "data/geodata.lock:"
printf 'GEODATA_VERSION=%s\nGEODATA_SHA256=%s\n' "$version" "$(sha256sum "$out" | cut -d' ' -f1)"
echo
echo "To publish, once the commit that built it is pushed:"
echo "  gh release create geodata-$version $out dist/geopackage-$version.tar.gz \\"
echo "    --target \"\$(git rev-parse HEAD)\" --title 'geodata $version' \\"
echo "    --notes-file data/tiles/MANIFEST.json --latest=false"
