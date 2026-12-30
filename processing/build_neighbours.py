"""
Build the land around Sweden that the map draws behind the areas, so that the
country does not float in a sea-coloured void: frontend/public/neighbours.geojson.

Source: Natural Earth 5.1.2 (public domain), fetched from its tagged release and
checked against the fingerprints below.

  near Sweden   1:10m countries, every country but Sweden, inside NEAR
  elsewhere     1:50m land, outside NEAR

Natural Earth's border with Norway and Finland is not SCB's, so a strip of
Natural Earth's Sweden along those two countries is included as well. The map
draws Sweden's own areas on top of it, which closes the gap between the two
borders; nothing else of Sweden is included, so the Swedish coast stays the one
the boundaries were clipped to (build_geodata.py).

    python processing/build_neighbours.py
"""
from __future__ import annotations

import argparse
import hashlib
import json
import urllib.request
from pathlib import Path

import geopandas as gpd
import shapely
from shapely.geometry import box

RELEASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson'
SOURCES = {
    'ne_10m_admin_0_countries.geojson': '239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255',
    'ne_50m_land.geojson':              'e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b',
}

NEAR = box(0.0, 52.0, 36.0, 73.0)      # lon/lat: the detailed part
WORLD = box(-180.0, -60.0, 180.0, 85.0)  # Web Mercator stops at 85°; Antarctica is left out
BORDER_STRIP_M = 8_000                 # how far into Natural Earth's Sweden the strip reaches
NEAR_TOLERANCE = 0.005                 # degrees: about 550 m north-south, half that east-west
FAR_TOLERANCE = 0.05
NEAR_MIN_KM2 = 2                       # islands smaller than this are left out
FAR_MIN_KM2 = 300
DECIMALS = {'near': 4, 'far': 2}        # of a degree: about 10 m and 1 km

REPO = Path(__file__).resolve().parent.parent


def fetch(name: str, cache: Path) -> Path:
    path = cache / name
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(f'{RELEASE}/{name}', path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != SOURCES[name]:
        raise SystemExit(f'{name}: fingerprint {digest} is not the expected {SOURCES[name]}')
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--cache', type=Path, default=REPO / 'processing' / '.cache' / 'naturalearth')
    parser.add_argument('--out', type=Path, default=REPO / 'frontend' / 'public' / 'neighbours.geojson')
    args = parser.parse_args()

    countries = gpd.read_file(fetch('ne_10m_admin_0_countries.geojson', args.cache))[['ADM0_A3', 'geometry']]
    land = gpd.read_file(fetch('ne_50m_land.geojson', args.cache))

    sweden = countries[countries.ADM0_A3 == 'SWE'].geometry.union_all()
    others = countries[countries.ADM0_A3 != 'SWE'].clip(NEAR).geometry.union_all()

    # The strip: Natural Earth's Sweden within reach of Norway or Finland, measured in metres.
    borderers = countries[countries.ADM0_A3.isin(['NOR', 'FIN'])].to_crs(3006).geometry.union_all()
    reach = gpd.GeoSeries([borderers.buffer(BORDER_STRIP_M)], crs=3006).to_crs(4326).iloc[0]
    strip = sweden.intersection(reach)

    near = shapely.make_valid(shapely.union(others, strip).simplify(NEAR_TOLERANCE, preserve_topology=True))
    far = shapely.make_valid(
        land.geometry.union_all().intersection(WORLD).difference(NEAR).simplify(FAR_TOLERANCE, preserve_topology=True))

    parts = gpd.GeoDataFrame({'part': ['near', 'far']}, geometry=[near, far], crs=4326).explode(index_parts=False)
    parts = parts[parts.geometry.geom_type == 'Polygon']
    km2 = parts.geometry.to_crs(6933).area / 1e6   # equal-area
    parts = parts[km2 >= parts.part.map({'near': NEAR_MIN_KM2, 'far': FAR_MIN_KM2})]

    # One MultiPolygon per part, written by hand so that each part gets its own precision.
    features = []
    for part, group in parts.groupby('part', sort=False):
        polygons = [[ring(r, DECIMALS[part]) for r in (p.exterior, *p.interiors)] for p in group.geometry]
        polygons = [[r for r in rings if len(r) >= 4] for rings in polygons]
        features.append({
            'type': 'Feature', 'properties': {'part': part},
            'geometry': {'type': 'MultiPolygon', 'coordinates': [rings for rings in polygons if rings]},
        })
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({'type': 'FeatureCollection', 'features': features}, separators=(',', ':')))
    print(f'{args.out}: {len(parts)} polygons, {args.out.stat().st_size / 1024:.0f} kB')


def ring(line, decimals: int) -> list[list[float]]:
    """A ring's coordinates, rounded, without the repeats that rounding leaves."""
    out: list[list[float]] = []
    for x, y in line.coords:
        point = [round(x, decimals), round(y, decimals)]
        if not out or out[-1] != point:
            out.append(point)
    return out

if __name__ == '__main__':
    main()
