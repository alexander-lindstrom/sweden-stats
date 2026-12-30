"""
Cuts the four boundary levels into static vector tiles, and writes the extent of every
area, into data/tiles/. The site serves that directory as plain files.

  data/tiles/<level>/<z>/<x>/<y>.pbf   gzipped Mapbox vector tiles, layer name = level
  data/tiles/bbox/<level>.json         {code: [minx, miny, maxx, maxy]} in EPSG:3857,
                                       what the map zooms to when an area is selected

All four levels go through one tippecanoe run and are split per level afterwards.
tippecanoe simplifies a border the same way in every polygon that has it, and keeps
the points where borders meet, but only among the features of one run. Built one
level at a time, a quarter of a kommun's edges came out differently from the RegSO
edges under them; in one run the levels stay aligned, so a RegSO outline drawn inside
a kommun follows the kommun's border.

No feature is ever dropped or merged to save space: a choropleth needs every area.

Run by build_geodata.py, after boundaries.py. Needs tippecanoe and tile-join
(https://github.com/felt/tippecanoe) on the PATH.
"""

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import geopandas as gpd

ROOT     = Path(__file__).parent.parent
GPKG_DIR = ROOT / "data" / "geopackage"
OUT_DIR  = ROOT / "data" / "tiles"

# level: GeoPackage, attributes the frontend reads, the code attribute, deepest zoom.
# The map overzooms the deepest tiles, so a level needs them only as deep as its areas
# are small: at zoom 11 a tile unit is about 2.5 m, a pixel or two at street level, and
# one zoom more would quadruple the number of files for nothing one can see. Keep the
# zooms in step with TILE_SETS in frontend/src/components/map/VectorTiles.ts.
LEVELS = {
    "lan":      ("sveriges_lan_sf_simple.gpkg",
                 ["county_code", "county_name"], "county_code", 9),
    "kommuner": ("sveriges_kommuner_sf_simple.gpkg",
                 ["municipality_code", "municipality_name", "county_code"], "municipality_code", 10),
    "regso":    ("RegSO_2025_clipped.gpkg",
                 ["regsokod", "regsonamn", "kommunkod"], "regsokod", 11),
    "deso":     ("DeSO_2025_clipped.gpkg",
                 ["desokod", "regsokod"], "desokod", 11),
}

TIPPECANOE = [
    "tippecanoe", "--quiet", "--force",
    "--minimum-zoom=0", f"--maximum-zoom={max(z for *_, z in LEVELS.values())}",
    # Every area in every tile it touches, whatever the tile weighs.
    "--no-feature-limit", "--no-tile-size-limit",
    # Small areas stay their own shape instead of being lumped into placeholder squares.
    "--no-tiny-polygon-reduction",
    # Shared borders are simplified alike and the points where they meet are kept.
    "--no-simplification-of-shared-nodes",
    # Tolerance in tile units (4096 to a tile); the map draws a tile 512 px or more wide,
    # so this is about half a pixel.
    "--simplification=4",
    "--no-tile-stats",
]


def require_tippecanoe() -> None:
    for tool in ("tippecanoe", "tile-join"):
        if shutil.which(tool) is None:
            raise SystemExit(f"{tool} is not on the PATH; install tippecanoe "
                             "(https://github.com/felt/tippecanoe).")


def tippecanoe_version() -> str:
    out = subprocess.run(["tippecanoe", "--version"], capture_output=True, text=True)
    return (out.stderr or out.stdout).strip()


def read_level(level: str) -> gpd.GeoDataFrame:
    filename, attributes, _, _ = LEVELS[level]
    return gpd.read_file(GPKG_DIR / filename)[attributes + ["geometry"]]


def write_extents(level: str, gdf: gpd.GeoDataFrame, out: Path) -> None:
    code = LEVELS[level][2]
    bounds = gdf.to_crs(3857).bounds.round().astype(int)
    extents = {c: list(map(int, b)) for c, b in zip(gdf[code], bounds.values)}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(extents, separators=(",", ":"), sort_keys=True))


def main() -> None:
    require_tippecanoe()
    OUT_DIR.parent.mkdir(parents=True, exist_ok=True)
    # Built next to the destination, then swapped in whole.
    with tempfile.TemporaryDirectory(dir=OUT_DIR.parent, prefix=".tiles.") as tmp:
        work, stage = Path(tmp), Path(tmp) / "tiles"
        stage.mkdir()

        layers = []
        for level in LEVELS:
            print(f"Tiles: {level} ...")
            gdf = read_level(level)
            write_extents(level, gdf, stage / "bbox" / f"{level}.json")
            geojson = work / f"{level}.geojson"
            gdf.to_crs(4326).to_file(geojson, driver="GeoJSON", COORDINATE_PRECISION=7)
            layers += ["-L", f"{level}:{geojson}"]

        print("Tiles: tippecanoe ...")
        subprocess.run([*TIPPECANOE, "-o", str(work / "all.mbtiles"), *layers], check=True)

        for level, (*_, max_zoom) in LEVELS.items():
            subprocess.run(["tile-join", "-q", "-pk", "-l", level,
                            "-e", str(stage / level), str(work / "all.mbtiles")], check=True)
            (stage / level / "metadata.json").unlink()
            for zoom_dir in (stage / level).iterdir():
                if int(zoom_dir.name) > max_zoom:
                    shutil.rmtree(zoom_dir)

        if OUT_DIR.exists():
            shutil.rmtree(OUT_DIR)
        stage.rename(OUT_DIR)

    for level, info in summary().items():
        print(f"  {level}: {info['tiles']} tiles to zoom {info['max_zoom']}, "
              f"{info['bytes'] / 1e6:.1f} MB")


def summary() -> dict:
    result = {}
    for level, (*_, max_zoom) in LEVELS.items():
        files = list((OUT_DIR / level).glob("*/*/*.pbf"))
        result[level] = {"max_zoom": max_zoom, "tiles": len(files),
                         "bytes": sum(f.stat().st_size for f in files)}
    return result


if __name__ == "__main__":
    main()
