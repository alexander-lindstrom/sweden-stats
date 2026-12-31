# Rikskartan

Interactive explorer for official Swedish statistics (SCB, Kolada, Statskontoret) mapped to
administrative boundaries: country, län, kommun, RegSO and DeSO. Pick a dataset,
switch level, and the map, charts and tables update in place. Live at
[statistik.datamedmera.se](https://statistik.datamedmera.se).

## Layout

| Directory     | What                                                        |
|---------------|-------------------------------------------------------------|
| `frontend/`   | React + Vite + MapLibre + D3 app (the whole UI)             |
| `backend/`    | FastAPI service serving pre-processed state budget data     |
| `processing/` | Python scripts: budget CSV exports to JSON, boundaries to tiles |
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

### Land outside Sweden

The map draws Norway, Finland, Denmark and the rest as one quiet shape behind the
areas, so that Sweden does not float in a sea-coloured void. It is a single small
file in the repo, `frontend/public/neighbours.geojson` (about 150 kB compressed),
not part of the geodata release. `processing/build_neighbours.py` makes it from
Natural Earth 5.1.2 (public domain), which it downloads and checks against known
fingerprints: detailed outlines near Sweden, coarse ones for the rest of the world.

Natural Earth's border with Norway and Finland is not SCB's, so the file also holds
a strip of Natural Earth's Sweden along those two countries. Sweden's own areas are
drawn on top of it, which closes the gap between the two borders. Nothing else of
Sweden is in the file, so the Swedish coast stays the one the boundaries were
clipped to. Rerun the script only if that border or the look should change.

## Election data

At län and kommun level the election datasets come from SCB. SCB has no results
below the municipality, so `data/elections/<election>_<year>_<deso|regso>.json` hold
Valmyndigheten's results per polling district (valdistrikt), projected onto DeSO and
RegSO by `processing/process_election_geodata.py` for the 2022 and 2026 elections to
riksdag, region and kommun. The files are committed; the backend serves them.

The script's header describes the method. In short: a district's valid votes are
split between the DeSO areas it overlaps in proportion to the adults estimated to
live in each overlap (SCB's population per DeSO), within one municipality; votes
counted centrally after election day are first spread over their municipality's
districts; a RegSO is the sum of its DeSO areas. The shares are estimates: a
district and a DeSO rarely have the same outline.

To rebuild them, after `build_geodata.py` (the script reads `data/geopackage/`):

```bash
pip install -r processing/requirements.txt
python processing/process_election_geodata.py          # or one year: … 2026
```

It needs Valmyndigheten's files, which are not in the repository (139 MB), in
`data/valmyndigheten/<year>/`:

| Folder | Files |
|---|---|
| `valdistrikt/` | The district boundaries, zipped GeoJSON: the 21 zips named after a län (2022), or "Hela Sverige" (2026) |
| `valresultat/` | The final count's "Röster per distrikt" files, one `.xlsx` each for riksdag, region and kommun. The script tells them apart by those words in the file name |

Both are linked from Valmyndigheten's raw-data page for the election:

- 2022: <https://www.val.se/valresultat-och-statistik/statistik-och-data/radata-fran-val-2002-2022>
- 2026: <https://www.val.se/valresultat-och-statistik/statistik-och-data/radata-val-2026>

A new election needs its year in `YEARS` in the script and in `PROJECTED_YEARS` and
`ELECTION_YEARS` in the frontend (`datasets/scb/elections.ts`, `datasets/parties.ts`).

## State budget data

"Statens utgifter" shows the annual outcome of the state budget per utgiftsområde
and anslag. The figures are Statskontoret's open data (CC0), which
Ekonomistyrningsverket (ESV) published until it became part of Statskontoret; the
folders here keep the `esv` name. Both the source CSV files and the JSON built from
them are committed.

The files are on <https://www.statskontoret.se/analys-och-statistik/oppna-data/arsutfall/>,
as the "Csv" link (a zip with one CSV) under the latest year:

| File in `processing/data/esv/` | Download | Published |
|---|---|---|
| `utgifter_1997_<year>.csv` | Utgifter, "definitiv" | March, final for the year |
| `inkomster_2006_<year>.csv` | Inkomster, the latest "preliminär" | March and June; taxes for a year are final two years later |

```bash
python processing/parse_esv_utgifter.py    # → data/economy/state_expenses_1997_<year>.json
python processing/parse_esv_inkomster.py   # → data/economy/state_revenue_2006_<year>.json
```

Each file covers every year, in the budget structure of its latest one, so an
appropriation that was renamed carries its new name in all years. For a new year,
replace both CSV files and change the year in the file names: in the two scripts,
in `backend/state_expenses_api.py`, and `availableYears` in
`frontend/src/datasets/esv/stateExpenses.ts`. The revenue file is served at
`/api/revenue/` but no view uses it yet.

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
