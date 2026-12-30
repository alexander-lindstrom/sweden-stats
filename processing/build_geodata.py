"""
Build the boundary data the map draws, from scratch.

Steps:
  1. Download SCB's DeSO, RegSO, tätort and småort layers (2025) from SCB's WFS and
     check their content against the fingerprints recorded below. A source that has
     changed stops the build: review the change, then update its fingerprint here.
  2. boundaries.py: clip DeSO to land and derive RegSO, kommun and län from it.
  3. tiles.py: cut the four levels into static vector tiles (needs tippecanoe).
  4. Write MANIFEST.json: feature counts, source fingerprints and tool versions.

Outputs:
  data/tiles/                 what the site serves: <level>/<z>/<x>/<y>.pbf, the
                              extent of every area in bbox/<level>.json, MANIFEST.json
  data/geopackage/*.gpkg      the four levels as GeoPackages, to look at in QGIS and
                              as input to process_election_geodata.py
  data/elections/*_labels.json  display names of the RegSO and DeSO areas (in git)

Usage (from the repository root):
  pip install -r processing/requirements.txt
  python processing/build_geodata.py [--keep-sources]

--keep-sources reuses SCB downloads that are already in data/SCB boundaries/ (their
fingerprints are still checked). Package the result for a release with
processing/pack_geodata.sh.
"""

import hashlib
import json
import sys
import urllib.request
from pathlib import Path

import geopandas as gpd
import pyogrio
import shapely

sys.path.insert(0, str(Path(__file__).parent))
import boundaries  # noqa: E402
import tiles  # noqa: E402

ROOT    = Path(__file__).parent.parent
SCB_DIR = ROOT / "data" / "SCB boundaries"

SCB_WFS = (
    "https://geodata.scb.se/geoserver/stat/wfs?service=WFS&REQUEST=GetFeature"
    "&version=1.1.0&outputFormat=geopackage&TYPENAMES=stat:"
)

# SCB generates the GeoPackage per request, so its bytes differ between downloads.
# These fingerprints hash the content instead (see fingerprint()).
SCB_SOURCES = {
    "DeSO_2025":     "45f2a271b147e10d",
    "RegSO_2025":    "47905a5eb28f7bf8",
    "Tatorter_2025": "0f047da00e64028c",
    "Smaorter_2025": "be901907f63003f2",
}


def download(url: str, path: Path) -> None:
    print(f"  Downloading {path.name} ...")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    with urllib.request.urlopen(url, timeout=300) as response, open(tmp, "wb") as f:
        while chunk := response.read(1 << 20):
            f.write(chunk)
    tmp.replace(path)


def fingerprint(path: Path) -> str:
    """Hash of the features, sorted, attributes and geometry: stable across downloads."""
    gdf = gpd.read_file(path)
    attrs = [c for c in gdf.columns if c != "geometry"]
    gdf = gdf.sort_values(attrs).reset_index(drop=True)
    h = hashlib.sha256()
    h.update(gdf[attrs].to_csv(index=False).encode())
    for wkb in shapely.to_wkb(gdf.geometry.values, output_dimension=2, byte_order=1):
        h.update(wkb)
    return h.hexdigest()[:16]


def fetch_scb(layer: str, expected: str, keep: bool) -> None:
    path = SCB_DIR / f"{layer}.source.gpkg"
    if keep and path.exists():
        print(f"  Using the {path.name} already here")
    else:
        download(SCB_WFS + layer, path)
    actual = fingerprint(path)
    if actual != expected:
        sys.exit(f"{layer}: content fingerprint {actual}, expected {expected}. "
                 "SCB has changed the source; review it, then update SCB_SOURCES.")


def main() -> None:
    keep = "--keep-sources" in sys.argv[1:]
    tiles.require_tippecanoe()

    print("Fetching sources ...")
    for layer, expected in SCB_SOURCES.items():
        fetch_scb(layer, expected, keep)

    print()
    boundaries.main()
    print()
    tiles.main()

    manifest = {
        "sources": SCB_SOURCES,
        "features": {p.name: pyogrio.read_info(p)["features"]
                     for p in sorted(boundaries.OUT_DIR.glob("*.gpkg"))},
        "tiles": tiles.summary(),
        "tools": {"geopandas": gpd.__version__, "shapely": shapely.__version__,
                  "geos": shapely.geos_version_string,
                  "gdal": pyogrio.__gdal_version_string__,
                  "tippecanoe": tiles.tippecanoe_version()},
    }
    (tiles.OUT_DIR / "MANIFEST.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print()
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
