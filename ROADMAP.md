# Roadmap

Ideas for Rikskartan that are still open. Not a backlog: a place to think about direction. What is built is described in `README.md` and `CLAUDE.md`.

## Vision

Make the map the most compelling way to explore Swedish public data. The differentiator is **spatial-first exploration at DeSO/RegSO granularity**, a level of detail that SCB's own tools and most other Swedish statistics sites don't surface well. Every interaction should reward curiosity and reveal something non-obvious.

## Ideas

### "Find areas like this"

Given a selected area, surface the N most similar areas in the country by statistical profile (normalise the datasets, then Euclidean distance or cosine similarity) and highlight them on the map. "I live in X, where else in Sweden looks like X?" No existing Swedish statistics tool offers it, and it is the idea most likely to make someone share the site.

### Population change animation

Lean harder into the year slider: show which areas are growing or shrinking over time. Most interesting at municipality level, where rural depopulation and suburban growth are clearly visible. Could be exported as a GIF or video.

### Gender as a cross-cutting dimension

"Show men / show women / show the gap" for income, education, employment and elections, and the gap itself (or the share of men) as a map. SCB's tables often have the breakdown already; it is not being requested.

### Deviation from the mean in the selection panel

The panel shows rank (#5/21) and a percentile bar. It could also show the deviation from the peer mean ("+8.3 pp", "−12 tkr"), so that one sees not only where an area ranks but how different it is from the typical one. Most meaningful for income, foreign background and employment.

### Mobile

The layout holds on a phone, but the interface is not designed for one, and nothing has been tried on a real device.

## Data sources to explore

| Source               | What's interesting                 | Level           |
| -------------------- | ---------------------------------- | --------------- |
| SCB, housing         | Tenure type, housing stock         | DeSO / kommun   |
| Skolverket           | Pass rates, beyond what Kolada has | Kommun          |
| Folkhälsomyndigheten | Public health indicators           | Region / kommun |

### Municipal equalization (utjämningsbidrag)

Show what municipalities receive or pay net through the kommunal utjämning system, then surface why the formula doesn't fully reflect structural fiscal reality. The interesting story: some municipalities in the north receive large transfers but host state-owned enterprises (LKAB in Gällivare and Kiruna) whose taxes flow to the state rather than the municipality, while government agencies are concentrated around Stockholm and inflate the tax base there.

1. Start with Kolada's equalization data: net transfer per capita is a clean, comparable metric across all municipalities (indicators: kommunalekonomisk utjämning, LSS-utjämning, skatteunderlag).
2. Get it on the map as a first dataset.
3. The context (LKAB's tax flows, where government employment sits) would have to be assembled from several sources and is original analysis: better as annotations or a second layer than baked into the metric.

## Known limits

### Years at RegSO and DeSO

SCB reports the 2025 areas for 2024 and 2025 only, and does not update earlier years to a new division, so those are the years the two levels have (`SMALL_AREA_YEARS`). Earlier years exist under the old area codes (DeSO 2018, RegSO 2020) in older tables. Showing them would take a correspondence table between the old and the new areas (by intersection area, or better by population), a preprocessing step that moves the old figures onto the 2025 areas, and static files served in place of live SCB calls. High effort; worth it only if time series at DeSO level becomes a core feature.

### Elections

- **Övriga.** In a municipality a local party is sometimes the largest block inside "Övriga", which SCB hands over already summed (the nine main party codes are requested, the rest folded). Showing the largest party within it means fetching every party code, summing the rest on the client while tracking the leader per area, and showing it where Övriga wins.
- **Earlier elections at RegSO and DeSO.** 2022 and 2026 are there. 2018 and earlier need Valmyndigheten's files for those years; the method is in the README (Election data).
- **Polling districts.** Valmyndigheten's districts are finer than DeSO in dense cities. They would be a fifth tile set, redrawn before every election.

### Tests

The SCB datasets are tested on recorded answers (`npm test`). Nothing else is: the Kolada datasets and the election files' reader would be next, for the same reason, that an error there puts wrong numbers on the map without anything looking broken. The charts, the map and the page's state have no tests.
