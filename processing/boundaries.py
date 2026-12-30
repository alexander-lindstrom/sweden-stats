"""
Builds the four boundary levels the map draws (DeSO, RegSO, kommun, län) from SCB's
DeSO 2025, clipped to land.

SCB's DeSO polygons tile the whole country, sea and the large lakes included. On a
choropleth that paints open water with the colour of the nearest area, so the polygons
are cut to a land mask first.

The land mask is the union of
  - SCB's generalised kommun boundaries (Kommun_Sweref99TM.zip). They follow the coast
    and leave out the sea and seven large lakes (Vänern, Vättern, Mälaren, Hjälmaren,
    Siljan, Storsjön and the Hornavan group), with a smooth, simplified coastline:
    the look the map is after; and
  - SCB's built-up areas (tätorter and småorter 2025).

The second part is there because the generalised coastline is only some 10,000 points
for the whole country, and in coastal towns it runs inland of the real shore. With the
kommun boundaries alone, 122 DeSO and 36 RegSO areas with 207,000 residents (2024) lay
entirely in the "sea" and vanished from the map (central Kalmar and Helsingborg, parts
of Kungsholmen, Göteborg's southern archipelago), and 8 % of all built-up land was
trimmed away. Built-up land is land by definition, so adding it keeps every area and
leaves the uninhabited coast as smooth as before.

The generalised kommuner also fail to meet in three places, leaving slivers of "water"
between neighbours: 8 km long and up to 200 m wide between Bollebygd and Borås, 5 km
between Lekeberg and Örebro, 7 km (and a millimetre wide) between Håbo and Enköping.
Cut out of the map they were holes in their län, and a selected län drew its outline
along them. close_gaps() fills them; the file's real holes are the large lakes, the
narrowest several kilometres across.

Every other level is a union of DeSO areas: DeSO carries its RegSO, kommun and län
codes, and SCB's own RegSO polygons are exactly the union of their DeSO areas. So the
four levels share every edge they have in common, by construction.

Run by build_geodata.py; see there for the inputs.
"""

import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import shapely

ROOT       = Path(__file__).parent.parent
SCB_DIR    = ROOT / "data" / "SCB boundaries"
OUT_DIR    = ROOT / "data" / "geopackage"
LABELS_DIR = ROOT / "data" / "elections"
CRS        = "EPSG:3006"  # SWEREF 99 TM, metres

# Clipping leaves crumbs where the coastline grazes an area. Parts smaller than this
# are dropped, but never an area's largest part: no area may disappear.
MIN_PART_M2 = 5_000


# A hole in the generalised kommuner that is nowhere wider than this is a gap between
# two of them, not water. The widest gap is some 200 m, the narrowest lake several km.
MAX_GAP_M = 500


def close_gaps(land: shapely.Geometry) -> shapely.Geometry:
    """`land` without its holes that are narrower than MAX_GAP_M at their widest."""
    holes = [shapely.polygons(ring) for part in shapely.get_parts(land)
             for ring in shapely.get_rings(part)[1:]]
    # A hole that an inward buffer of half the width erases is no wider than that.
    gaps = [h for h in holes if shapely.is_empty(shapely.buffer(h, -MAX_GAP_M / 2))]
    for gap in gaps:
        x, y = shapely.get_coordinates(shapely.centroid(gap))[0]
        print(f"  closed a gap of {shapely.area(gap) / 1e4:.1f} ha between kommuner at {x:.0f}, {y:.0f}")
    return shapely.union_all([land, *gaps])


def land_mask() -> shapely.Geometry:
    kommuner = gpd.read_file(SCB_DIR / "Kommun_Sweref99TM.zip").set_crs(CRS, allow_override=True)
    built_up = [gpd.read_file(SCB_DIR / f"{name}.source.gpkg").geometry.values
                for name in ("Tatorter_2025", "Smaorter_2025")]
    generalised = close_gaps(shapely.union_all(kommuner.geometry.values))
    return shapely.union_all(np.concatenate([[generalised], *built_up]))


def polygons_only(geom: shapely.Geometry) -> shapely.Geometry:
    """The polygons of a clip result, without the lines and points a touching edge leaves."""
    parts = [p for p in shapely.get_parts(geom) if p.geom_type == "Polygon" and not p.is_empty]
    return shapely.multipolygons(parts) if parts else shapely.MultiPolygon()


def drop_crumbs(geom: shapely.Geometry) -> shapely.Geometry:
    parts = shapely.get_parts(geom)
    areas = shapely.area(parts)
    keep = (areas >= MIN_PART_M2) | (areas == areas.max())
    return shapely.multipolygons(parts[keep])


def clip_to_land(deso: gpd.GeoDataFrame, land: shapely.Geometry) -> gpd.GeoDataFrame:
    # No snapping to a grid, here or before: it moves SCB's corners apart in a dozen
    # places, and the areas then no longer fit their neighbours exactly.
    geoms = deso.geometry.values.copy()
    shapely.prepare(land)
    # Most areas lie wholly on land; only the rest need cutting.
    coastal = ~shapely.contains_properly(land, geoms)
    print(f"  {coastal.sum()} of {len(geoms)} DeSO areas touch the coast")
    geoms[coastal] = [polygons_only(g) for g in
                      shapely.intersection(geoms[coastal], land)]

    lost = deso.desokod[shapely.is_empty(geoms)].tolist()
    if lost:
        raise SystemExit(f"{len(lost)} DeSO areas are not on land at all: {lost[:10]} ...")

    geoms = np.array([drop_crumbs(g) for g in geoms])
    clipped = deso.copy()
    clipped.geometry = geoms
    if not shapely.coverage_is_valid(geoms):
        raise SystemExit("The clipped DeSO areas overlap or leave gaps between neighbours.")
    return clipped


def union_by(deso: gpd.GeoDataFrame, code: str) -> gpd.GeoDataFrame:
    """One polygon per value of `code`: the union of its DeSO areas."""
    merged = deso[[code, "geometry"]].dissolve(by=code, method="coverage").reset_index()
    merged.geometry = [shapely.multipolygons(shapely.get_parts(g)) for g in merged.geometry]
    return merged


def deso_labels(deso: gpd.GeoDataFrame, regso_names: dict[str, str]) -> dict[str, str]:
    """
    DeSO areas have no names. Each gets its RegSO's name, numbered in code order when
    the RegSO has more than one.
    """
    labels: dict[str, str] = {}
    for regsokod, codes in deso.groupby("regsokod")["desokod"]:
        codes = sorted(codes)
        name = regso_names[regsokod]
        if len(codes) == 1:
            labels[codes[0]] = name
        else:
            labels.update({code: f"{name} {i}" for i, code in enumerate(codes, 1)})
    return labels


def save(gdf: gpd.GeoDataFrame, filename: str, layer: str) -> None:
    path = OUT_DIR / filename
    path.unlink(missing_ok=True)  # one clean layer, not one more per run
    gdf.to_file(path, driver="GPKG", layer=layer)
    print(f"  {path.relative_to(ROOT)}: {len(gdf)} areas")


def write_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True),
                    encoding="utf-8")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print("Land mask ...")
    land = land_mask()

    print("DeSO ...")
    source = gpd.read_file(SCB_DIR / "DeSO_2025.source.gpkg")
    if not shapely.coverage_is_valid(source.geometry.values):
        raise SystemExit("SCB's DeSO areas overlap or leave gaps; the other levels "
                         "cannot be built as unions of them.")
    deso = clip_to_land(source[["desokod", "regsokod", "kommunkod", "lanskod", "geometry"]], land)

    regso_source = gpd.read_file(SCB_DIR / "RegSO_2025.source.gpkg", ignore_geometry=True)
    regso_names  = dict(zip(regso_source["regsokod"], regso_source["regsonamn"]))
    kommuner_scb = gpd.read_file(SCB_DIR / "Kommun_Sweref99TM.zip", ignore_geometry=True)
    kommun_names = dict(zip(kommuner_scb["KnKod"], kommuner_scb["KnNamn"]))
    lan_scb      = gpd.read_file(SCB_DIR / "LanSweref99TM.zip", ignore_geometry=True)
    lan_names    = dict(zip(lan_scb["LnKod"], lan_scb["LnNamn"]))

    deso["kommunnamn"] = deso["kommunkod"].map(kommun_names)

    regso = union_by(deso, "regsokod")
    regso["regsonamn"]  = regso["regsokod"].map(regso_names)
    regso["kommunkod"]  = regso["regsokod"].str[:4]
    regso["kommunnamn"] = regso["kommunkod"].map(kommun_names)

    kommuner = union_by(deso, "kommunkod").rename(columns={"kommunkod": "municipality_code"})
    kommuner["municipality_name"] = kommuner["municipality_code"].map(kommun_names)
    kommuner["county_code"]       = kommuner["municipality_code"].str[:2]

    lan = union_by(deso, "lanskod").rename(columns={"lanskod": "county_code"})
    lan["county_name"] = lan["county_code"].map(lan_names)

    for name, gdf in (("RegSO", regso), ("kommun", kommuner), ("län", lan)):
        unnamed = gdf.columns[gdf.isna().any()].tolist()
        if unnamed:
            raise SystemExit(f"{name}: missing values in {unnamed}")

    print("Writing ...")
    save(deso[["desokod", "regsokod", "kommunkod", "kommunnamn", "lanskod", "geometry"]],
         "DeSO_2025_clipped.gpkg", "DeSO_2025")
    save(regso[["regsokod", "regsonamn", "kommunkod", "kommunnamn", "geometry"]],
         "RegSO_2025_clipped.gpkg", "RegSO_2025")
    save(kommuner[["municipality_code", "municipality_name", "county_code", "geometry"]],
         "sveriges_kommuner_sf_simple.gpkg", "sveriges_kommuner_sf_simple")
    save(lan[["county_code", "county_name", "geometry"]],
         "sveriges_lan_sf_simple.gpkg", "sveriges_lan_sf_simple")

    # Display names for the areas, served by the backend and kept in git.
    write_json(LABELS_DIR / "deso_labels.json", deso_labels(deso, regso_names))
    write_json(LABELS_DIR / "regso_labels.json", regso_names)
    print(f"  {LABELS_DIR.relative_to(ROOT)}/deso_labels.json, regso_labels.json")


if __name__ == "__main__":
    main()
