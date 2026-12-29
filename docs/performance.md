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

## What remains

- **SCB is slow the first time it sees a query**: 3–8 s for a DeSO query it has not
  answered recently, 0.1–0.2 s after that. Nothing in the browser can change this. A
  scheduled job that keeps a snapshot of the latest year would; it was considered
  and left out to keep all data live from SCB.
- **Each result repeats the area names** (6 160 at DeSO), which is much of what
  IndexedDB has to copy. Keeping names apart from values would cut that.
- The backend serves only static JSON; Caddy could serve it and the container go.
