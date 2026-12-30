# Performance notes

What the app does to load fast, and what it cost before. Measured 2026-12-29 in
Chromium with the CPU slowed 4× as a stand-in for a phone, on a first visit to
`/map?level=DeSO&dataset=population` (the heaviest page), unless it says otherwise.

## Boundary tiles are static files

The four boundary levels are vector tiles cut ahead of time (`processing/tiles.py`)
and served by Caddy from disk, immutable under a versioned URL. Until `geodata-2025.1`
a GeoServer made them on request: about 30 ms for a tile it had cached and about 3 s
for a whole-country RegSO or DeSO tile it had not, which on a site with few visitors
was nearly every tile.

|                              | GeoServer | Static |
|------------------------------|-----------|--------|
| Whole-country DeSO tile, gz  | 454 kB    | 153 kB |
| Whole-country RegSO tile, gz | 336 kB    | 138 kB |

The tiles are smaller because each zoom is simplified to what a screen can show and
because a feature carries only the attributes the map reads. Drawing them costs about
0.4 s of main-thread time on the slowed CPU; panning and hovering cause no long tasks.

## SCB data: fetch what is on screen, warm the rest when idle

The data comes from SCB's API in the browser, and at RegSO and DeSO it is the larger
cost: a result is 100–300 kB compressed and has to be parsed, aggregated and stored.

- **Only the dataset on screen is fetched at once.** The others at that level, which
  the selection panel and the filter read, and the same dataset at the neighbouring
  levels are fetched afterwards, one at a time, each when the browser is idle
  (`warmInBackground` in `datasets/cache.ts`).
- **The pointer resting on a dataset in the sidebar starts its fetch** (`prefetch`),
  so the click usually finds it there or on its way.
- **Areas are selected with wildcards** (`*_DeSO2025`, `????`; `datasets/scb/areas.ts`).
  The app used to download each table's metadata document, about 280 kB, to list
  the area codes, and then send all 6 160 of them back, 130 kB, with every query.
- **Results persist in IndexedDB** for 30 days (`datasets/idbCache.ts`). Reading one
  does not rewrite it, and eviction never loads the stored results.

| First visit, DeSO            | Before          | After           |
|------------------------------|-----------------|-----------------|
| SCB requests                 | 26–27           | 9               |
| Downloaded from SCB          | 3.6 MB          | 1.1 MB          |
| Uploaded to SCB              | 957 kB          | 2 kB            |
| Long tasks, total            | 3.7–4.1 s       | 1.7–2.1 s       |
| Longest task                 | 250–380 ms      | 170–250 ms      |

Of the 1.7–2.1 s, about 0.4 s is the app and the tiles, 0.6 s the dataset on screen,
and the rest the background results, each a task of 100–150 ms with a pause before
the next.

## The map is drawn on the GPU

The map was OpenLayers until December 2026. It drew each layer on its own full-screen
canvas and composited them every frame, so the cost was in drawing, not in script: with
the CPU slowed 4×, panning the län level (21 areas) blocked the main thread for some 3 s
in a ten-second test, and every interaction dropped frames at every level.

It is now MapLibre GL (`components/map/MapView.tsx`). Main thread blocked, in ms, on a
production build with the CPU slowed 4×, measured 2026-12-30:

| Interaction          | OpenLayers | MapLibre |
|----------------------|-----------:|---------:|
| Pan, kommun          |      2 685 |      157 |
| Wheel zoom in, DeSO  |        904 |      122 |
| Wheel zoom out, DeSO |      1 454 | 529–1 266 |
| Hover sweep, kommun  |        376 |    0–127 |
| Click to zoom, DeSO  |        573 |      873 |
| Whole test, 4 levels |     16 485 | 4 703–6 781 |

The test browser has no GPU and drew MapLibre in software, its worst case, and the
figures vary between runs (ranges are two runs). Smoothness on a real GPU was judged
by eye.

Three things in the component are there for speed:

- **Colours are feature state.** A dataset, year or filter change writes each area's
  colour to its feature; no tile is parsed again.
- **Outlines sit on a second copy of each tile source.** The hovered, selected and
  compared outlines and a selected area's parts are picked by filter. A filter change
  makes MapLibre lay out every layer of that source again, in a worker: on the areas'
  own source that is every polygon on screen (440–500 ms to settle at DeSO), on the
  copy a handful of outlines (100–180 ms).
- **The hover outline waits for the pointer to rest** (50 ms); the tooltip does not.
  Sweeping the pointer over the national DeSO view, a pointer move was handled within
  50–57 ms at the 95th percentile, against 125 ms when every area crossed was outlined.

The selection panel's ranks are a binary search in a sorted array kept per dataset
result (`useAreaStats.ts`); they were a scan of every area on each render.

The cost is download size: the map chunk is 270 kB gzipped against 93 kB, plus a
507 kB worker file, both fetched once and cached for good.

## What remains

- **Click to zoom at RegSO and DeSO is no better than before** on a slow CPU: the
  selection panel renders in the same frames as the map starts to move.
- **SCB is slow the first time it sees a query**: 3–8 s for a DeSO query it has not
  answered recently, 0.1–0.2 s after that. Nothing in the browser can change this. A
  scheduled job that keeps a snapshot of the latest year would; it was considered
  and left out to keep all data live from SCB.
- **Each result repeats the area names** (6 160 at DeSO), which is much of what
  IndexedDB has to copy. Keeping names apart from values would cut that.
- The backend serves only static JSON; Caddy could serve it and the container go.
