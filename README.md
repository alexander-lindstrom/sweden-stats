# Rikskartan

Interactive explorer for official Swedish statistics (SCB, Kolada, ESV) mapped to
administrative boundaries: country, län, kommun, RegSO and DeSO. Pick a dataset,
switch level, and the map, charts and tables update in place. Live at
[datamedmera.se](https://datamedmera.se).

## Layout

| Directory     | What                                                        |
|---------------|-------------------------------------------------------------|
| `frontend/`   | React + Vite + OpenLayers + D3 app (the whole UI)           |
| `backend/`    | FastAPI service serving pre-processed ESV budget data       |
| `processing/` | Python scripts: ESV CSV exports to JSON, boundaries to tiles |
| `data/`       | Processed JSON served by the backend; boundary tiles        |
| `docs/`       | Design notes and dataset investigations                     |

## Running locally

```bash
# Frontend (http://localhost:5173) — Node >= 22
cd frontend && npm install && npm run dev

# Backend (http://localhost:3001) — needs fastapi, uvicorn, httpx
cd backend && bash start.sh
```

The map's boundary tiles are static files in `data/tiles/`, which the dev server
serves itself. Get them once with `scripts/restore_geodata.sh` (see Geodata).

## Geodata

The boundaries are vector tiles, cut ahead of time and served as plain files: there
is no map server. They are not in git. Each set is a GitHub release named
`geodata-<version>`, and `data/geodata.lock` pins the version in use. The version is
part of every tile URL (`/tiles/<version>/deso/{z}/{x}/{y}.pbf`), so a new release
needs no cache clearing anywhere.

```bash
# Put the pinned release in data/tiles/; every deploy runs this
scripts/restore_geodata.sh

# Or build from scratch (downloads from SCB, about two minutes).
# Needs tippecanoe 2.79 on the PATH: https://github.com/felt/tippecanoe
pip install -r processing/requirements.txt
python processing/build_geodata.py
```

### How the boundaries are made

`processing/build_geodata.py` runs the whole thing; the two steps are
`processing/boundaries.py` and `processing/tiles.py`, and their docstrings have the
detail.

1. **Source.** SCB's DeSO 2025 areas, from SCB's WFS. They cover the whole territory,
   sea and lakes included, and fit together without gaps or overlaps.
2. **Clip to land.** Each area is cut to a land mask, so that the map shows a coast
   rather than territorial water. The mask is SCB's generalised municipality map
   (`data/SCB boundaries/Kommun_Sweref99TM.zip`), which draws the coast and the four
   big lakes with a smooth line, **plus SCB's tätorter and småorter 2025**. The
   generalised coast alone runs through harbour towns: with it, 122 DeSO and 36 RegSO
   areas (207 000 residents, most of them in Helsingborg, Stockholm, Göteborg, Kalmar,
   Karlskrona and Malmö) fell wholly outside the land and were missing from the map,
   as they were in `geodata-2025.0`. Adding the built-up areas keeps every area.
   Slivers under 5 000 m² that the cut leaves are dropped, never an area's only part.
3. **The other levels are unions of DeSO.** RegSO, kommun and län are made by merging
   the clipped DeSO areas by code, so a coarser boundary is always made of finer
   ones. (Merging SCB's DeSO by RegSO code gives SCB's RegSO exactly.)
4. **Tiles.** tippecanoe cuts all four levels in one run, so that it simplifies a
   border shared by two levels the same way in both, then the result is split into
   one tile set per level. Each feature carries only the attributes the map reads.
   A table of area extents per level (`bbox/<level>.json`) lets the map zoom to an
   area without asking a server.

The build also writes `data/geopackage/` (the four levels as GeoPackages, for QGIS and
for `processing/process_election_geodata.py`) and the area names in
`data/elections/*_labels.json`.

`data/elections/*_2022_*.json`, the 2022 election results projected onto DeSO and
RegSO, were made from Valmyndigheten's files against the `geodata-2025.0` boundaries
and have no figures for the areas that set lacked. To fill them in, put
Valmyndigheten's files in `data/valmyndigheten/` and run
`processing/process_election_geodata.py`.

### Publishing a new version

The boundaries change when SCB redraws them, which it last did in 2018 and 2025, so
a release is built by hand, on any machine with the tools above:

```bash
python processing/build_geodata.py
processing/pack_geodata.sh 2025.2
```

`pack_geodata.sh` writes the release's two archives to `dist/` and prints the lines
for `data/geodata.lock` and the `gh release create` command. Publish the release
before the new lock reaches `main`: a deploy stops if the release it pins is not
there. If SCB has changed a source, the build stops with its new fingerprint: review
the change, then update `SCB_SOURCES` in `processing/build_geodata.py`.
`data/tiles/MANIFEST.json`, which goes into the release, records the sources and the
versions of the tools that built it.

`geodata-2025.0` is from before the tiles: GeoPackages for the GeoServer that served
them until then, clipped to the generalised coast alone.

## Deployment

The server runs this repository as one tenant of
[alexander-lindstrom/server](https://github.com/alexander-lindstrom/server), whose
Install workflow sets up a clean server or updates a running one. On the server,
`scripts/deploy.sh` brings a checkout up: the pinned boundary tiles, then
`docker compose up --build`. The Deploy workflow runs it after every push to main.

The web container (Caddy) serves the built frontend and, from `data/tiles/` on the
host, the boundary tiles; the backend container serves the JSON in `data/`. Nothing
on the server needs configuring by hand and there are no secrets.

## Conventions

See `CLAUDE.md` for architecture, UI patterns and the working rules that apply
to changes in this repository.
