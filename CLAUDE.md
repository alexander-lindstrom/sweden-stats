# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Vision

A sleek, interactive data explorer for Sweden. Users browse official public datasets (SCB, Statskontoret, and other government sources) mapped to Swedish administrative boundaries at five levels: country, region (län), municipality (kommun), RegSO, and DeSO.

The core UX goal is frictionless navigation: switch datasets, switch boundary levels, see the data update — without losing your place or fighting the interface. Design should be clean and purposeful, letting the data speak rather than the chrome. The map is the primary shell; admin boundaries are the lens through which datasets are explored.

The project is currently in a learning/exploratory phase (MapLibre, React patterns). New work should push toward this vision.

## Project Overview

Rikskartan (repo: sweden-stats, live at statistik.datamedmera.se) — interactive visualizations of public Swedish data (SCB, Kolada, Statskontoret) using a React frontend and a FastAPI backend. Use the name "Rikskartan" in UI copy and docs.

## Development Commands

### Frontend (`frontend/`)
```bash
npm run dev       # Start dev server at http://localhost:5173
npm run build     # Type-check + Vite build
npm run lint      # ESLint
npm test          # Vitest: the SCB datasets on recorded answers
npm run preview   # Preview production build
```
Node >=22 required. Both `npm` and `pnpm` lock files exist; either works.

### Backend (`backend/`)
```bash
bash start.sh     # uvicorn main:app --reload --port 3001
```
Requires Python with `fastapi`, `uvicorn`, `httpx` installed.

### Data Processing (`processing/`)
```bash
python parse_esv_utgifter.py   # State expenses CSV → data/economy/state_expenses_<years>.json
python parse_esv_inkomster.py  # State revenue CSV → data/economy/state_revenue_<years>.json
python build_geodata.py        # Build the boundaries and their vector tiles into data/tiles/ (README: Geodata)
python build_neighbours.py     # Land outside Sweden, from Natural Earth → frontend/public/neighbours.geojson
```
The budget scripts write straight into `data/economy/`, which the backend serves (README: State budget data).

### Map Tiles
Vector tile layers (Region, Municipality, RegSO, DeSO) are static files in `data/tiles/`, cut ahead of time by `processing/build_geodata.py` and published as a `geodata-<version>` release; `scripts/restore_geodata.sh` fetches the version pinned in `data/geodata.lock`. The Vite dev server serves them at `/tiles/<version>/…`, Caddy does in production. There is no map server (README: Geodata).

## Architecture

### Service Ports
| Service | Port |
|---|---|
| Frontend (Vite) | 5173 |
| Backend (FastAPI) | 3001 |

### Frontend Structure

**Routing** (`frontend/src/App.tsx`):
- `/` → redirects to `/map`
- `/map` → `MapPage` — the whole app: sidebar, map / chart / table / profile views, selection panel. State is mirrored to the URL (`hooks/useUrlState.ts`), which pushes a history entry on a level or dataset change and applies the URL back to the state on Back / Forward. `year` in the URL is the year the reader asked for, else the one shown; a dataset without years has none.

**Data layer** (`frontend/src/datasets/`): one descriptor per dataset (`registry.ts` lists them, `types.ts` defines `DatasetDescriptor`). A descriptor declares supported levels, views and chart types and fetches its own data — SCB (PxWebApi v2) and Kolada directly from the browser, the state budget via the FastAPI backend. Results are cached in memory and IndexedDB (`datasets/cache.ts`); only the dataset on screen is fetched at once, the rest are warmed one at a time when the browser is idle (`warmInBackground`, the years beside the one on screen first) or when the pointer rests on a dataset in the sidebar (`prefetch`). SCB area selections use wildcards from `datasets/scb/areas.ts`, never a table's metadata document. A descriptor lists the years it has (`availableYears`, and `yearsByLevel` where a level has fewer; RegSO and DeSO mostly have only the years SCB reports on the 2025 areas, `SMALL_AREA_YEARS`); `yearsAt` is the one answer to which years a level has, and an empty list means the dataset has no year (KPI). A year a dataset lacks is never fetched: `datasets/years.ts` resolves it to the nearest one, in `useDatasetState` for the map's dataset and in `fetchCached` for the datasets fetched beside it. There is no Redux or RTK Query.

**Year**: the reader's wish is kept apart from the year in use (`useDatasetState`). With no wish every dataset shows its latest year; a wish resolves to the nearest year the dataset has at the level, and survives a visit to a level or dataset that lacks it. The year control (`components/common/YearControl.tsx`, in `ContextStrip`) is a stepper between the years there are, with a track from `lg` up that has a tick per year and the first and last year at its ends; one year is plain text, and a dataset without years and the Profil view get nothing. The strip does not name the dataset or the level: the view does (chart title, table heading, map legend), and the sidebar marks both. When the year shown is not the one asked for the strip says so ("2020 saknas", the reason in its title). A picked year is shown at once; the data follows at once if it is cached and otherwise after a 250 ms rest. Every view states the year of the result it shows, not the year asked for (`PageData.dataYear`, `scatterYYear`, `bivariateYYear`, `hierarchyYear`, through `pages/map/statedYear.ts`): the old result stays up while a new year is fetched, and a second dataset may be of its own nearest year. Where time is the axis the chart is the year control: a time series marks the page's year and a click on a year picks it.

**Kolada datasets** (`frontend/src/datasets/kolada/`): the presets are a descriptor each with their years written out. An indicator the reader adds from the catalogue (`usePinnedKolada`, kept in localStorage) starts with a default range, because the catalogue does not say which years an indicator has; `fetchKoladaYears` then asks for every year's value in a sample of areas, and `withKoladaYears` gives the descriptor those years per level and drops a level with none. Their ids are `kolada-<kpi>`, which the URL lets through although they are not in the registry. They are the reader's own datasets: the sidebar's last section, Egna, is there at every level, lists those the level has, each with a button that takes it away, and holds the button that opens the catalogue. Egna is where own datasets are managed, whatever source they come from; a catalogue only adds. The catalogue (`KoladaBrowsePanel`) is a column beside the sidebar, not a dialog, so the map stays in view (below `xl` it lies over the page): search by words in an indicator's name or description, or go into one of Kolada's subject areas (a step down with a breadcrumb back, which the search then stays inside). It lists what the level on screen has, with no filter to set; what only the other level has comes after the list, closed unless the list is empty. Picking a row adds the indicator and shows it at once, at the nearest level that has it (`showDataset` in `MapPage`), and the column stays open for the next.

**SCB datasets** (`frontend/src/datasets/scb/`): `table.ts` is the one place that asks a table for figures and reads the JSON-stat2 answer (`queryTable`, `sumBy`, `forEachCell`, `labelsOf`, `scalarResult`); no descriptor walks an answer itself. A dataset that is one figure per area is a declaration passed to `scalarDataset` (`scalar.ts`): the table and selection per level and year, and a formula if the figure has to be worked out (`medianinkomst.ts` is the shortest, `utbildningsniva.ts` shows two tables and a formula). The three energy datasets share `energy.ts`. Population, elections, university students, grades and KPI have shapes of their own and keep their own code, on the same helpers.

**Tests** (`npm test`, also run by the PR check and before a deploy): `table.test.ts` for the helpers, and `datasets.test.ts`, which runs every SCB dataset on answers recorded from SCB (`scb/recorded/answers/`) and holds each to a recorded result (`scb/recorded/results/`). A request with no recorded answer fails the test. A new dataset or path gets a case there; `npm run test:record` fetches the answers it needs and writes its result, which is to be read before it is committed (`recorded/replay.ts` explains).

Path alias `@/` resolves to `frontend/src/`.

**State management**: React state in `MapPage`, split across hooks — `useNavigationState` (level, selection, drill stack; a level change is one call, `goToLevel`), `useDatasetState` (dataset, year, party), `useViewState` (view, chart type, bivariate/scatter), `useBreakdown`. `usePageData` takes that state and returns everything fetched and derived from it (`useDatasetFetch` for the dataset and its colour scale, the fetches beside it, the election and area-filter derivations); it changes no state.

**Page** (`frontend/src/pages/`): `MapPage.tsx` holds the state and lays out the parts, which are in `pages/map/` and used nowhere else — `Toolbar`, `ContextStrip` (breadcrumb, year control), `ViewControls` (the urval row, chart type and the filter rows) and one stage per view (`MapStage`, `ChartStage`, `TableStage`). Chart types are a registry, `pages/map/charts.tsx`: one entry per `ChartType` with its frame, whether it sizes itself, and how it is drawn from the page's data. A new chart type is an entry there (plus the `ChartType` union and its label in `datasets/types.ts`), not a branch in the page.

**Urval** (`datasets/criteria.ts`, `hooks/useCriteria.ts`, `pages/map/UrvalRow.tsx`, `CriterionEditor.tsx`): the reader narrows the areas to those inside a range in one or more datasets. The toolbar's Urval button turns it on and off (off, the criteria are kept); while it is on, a row under the context strip shows one chip per criterion and how many areas are left, in every view that has areas to narrow. A chip opens its range: the areas in a row from lowest to highest with two handles, and two fields to type in. The map greys out the areas outside (the legend says so), the table lists the areas inside, and the per-area charts (`perArea` in `charts.tsx`) draw them alone, from `chartScalar`. The ranges are values and live in the URL (`urval=`); on a level change each is carried as the share of the areas it keeps (`carryToLevel`, then `placed` once the new level's values are in).

**Charts** (`frontend/src/components/visualizations/`): D3 charts — ranked bar, histogram, diverging, box plot, scatter, multi-line time series, sunburst + bar (state expenses), share bar, donut, population pyramid. A dataset that has both a donut result and a time series of the same parts gets them on one page (`PartsOverTime`: the ring for the year beside the lines, hover linked, a click on a year picks it), so such a dataset lists `donut` alone as its chart type. A part that has a figure in other years and none in this one (SCB withholds some energy figures, `..`) is listed under the ring as "Uppgift saknas i källan" with the years it lacks, and the ring's total says how many parts are missing; this is worked out from the series, not fetched. Colours come from `CT` in `chartTokens.ts` (the theme's chart colours; `LINE_COLORS` there is the eight series colours and five more hues, for a chart with up to thirteen lines), sizes from `TEXT`. What the charts share is in four places, and a chart uses them rather than its own version: `ChartHeader` (above every chart: the title with the year of the data and the legend on one line, the unit and how to read the figures on the next), `ChartTooltip` (the one tooltip, kept inside the window), `listChart.ts` (the list charts' row geometry, bar shape, name column, and the hovered / selected / compared row) and `chartFrame.ts` (frame, row bands and hit areas, the figures at the bar tips). Bars have no outline; a fill close to the stage's own colour gets a thin edge from `barEdge`. Marks are separated by gaps in the stage colour (`CT.surface`), not by strokes. Hover never fades the mark under the pointer. The figures at the bar tips and beside the sunburst's list are one constant per chart, `SHOW_VALUES`; with it off the chart draws an axis instead.

**Map** (`frontend/src/components/map/`): MapLibre GL map (WebGL) with a flat background (sea, neighbouring land), an optional satellite image (Esri) and Swedish administrative boundary overlays as static MVT vector tiles. Admin levels: Region (län), Municipality (kommuner), RegSO, DeSO; their tile sets and properties are in `mapLevels.ts`, the map's fixed colours in `mapColors.ts` (the theme's). `MapView` renders the map: one style built once, levels switched by layer visibility, area colours written as feature state, and the hovered, selected and compared outlines and a selected area's parts filtered on a second copy of each tile source (the header comments explain why). `MapSidebar` is the level/dataset nav, `MapLegend` the classed or gradient legend, `SelectionPanel` the detail panel. Zooming to an area uses the extent tables shipped with the tiles (`featureExtents.ts`). Land outside Sweden is one quiet shape under everything (`public/neighbours.geojson`, built by `processing/build_neighbours.py`; the script's header explains the strip along the Norwegian and Finnish border). MapLibre counts zoom on 512 px tiles, one less than the tile zoom in the URLs.

**KPI**: `datasets/scb/kpi.ts` fetches CPI per COICOP division (TAB6597, 2020 = 100) from SCB and renders it through the multi-line chart.

### Backend Structure

`backend/main.py` — FastAPI app serving static pre-processed data (via `state_expenses_api.py`) from `data/economy/` at `/api/expenses/` and `/api/revenue/`. All SCB data is fetched directly from SCB in the frontend — no proxy.

### Data Pipeline

Statskontoret's annual outcome CSV files (published by ESV, Ekonomistyrningsverket, until it became part of Statskontoret; the folders keep the `esv` name) in `processing/data/esv/` → Python parsing scripts → hierarchical JSON structured for D3 sunburst (name/children/value tree) → stored in `data/economy/` → served by backend.

The processed JSON files (`state_expenses_1997_2025.json`, `state_revenue_2006_2025.json`) are keyed by year. A new year means new CSV files, and the year in the file names (both scripts, `backend/state_expenses_api.py`) and in `datasets/esv/stateExpenses.ts`; the README lists the steps.

## UI Patterns

These patterns are established and must be followed consistently. Full rationale in `docs/ui-design-system.md`.

### Colours and the theme
Every colour, the font and the radius are values in a theme file: `src/theme/ink.ts` (Bläck, light, the default) and `src/theme/night.ts` (Natt, dark), both of the shape in `src/theme/types.ts` and listed in `themes.ts`. The toolbar's light/dark button stores the choice and reloads the page, since charts and map read the theme once. Never write a hex colour anywhere else; ESLint refuses it (the parties' colours in `datasets/parties.ts` are the exception).
- **Markup**: theme classes only — `neutral-*` (text, borders, quiet fills), `brand-*` (accent, selected), `compare-*` (compared area), `danger-*`, `alt-*` (second variable), `positive` / `negative`, `tooltip*`, `level-*`, and the shadcn names (`background`, `border`, `primary`, …). Tailwind's own families (`slate`, `gray`, `blue`, …) are removed from the palette, so such a class produces no CSS. Page and panel backgrounds are `bg-background`, not `bg-white`. `text-2xs` is the 11 px size.
- **D3 charts**: `CT.*` from `chartTokens.ts`, the scales (`theme.neutral[400]`), and `TEXT.fine / tick / label` for font sizes.
- **Map**: `theme.map.*`.
- A new kind of colour is a new field in `types.ts` and in both theme files (and in `cssVariables.ts` plus `tailwind.config.ts` if markup needs it as a class).

### Section / eyebrow labels
Use `<SectionLabel>` (`src/components/ui/SectionLabel.tsx`) for every small-caps label that appears above a control, stat, or section of content. Never write ad-hoc strings like `text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400` inline. Use the `className` prop to layer dynamic styles (e.g. `group-hover`).

### Select / dropdown controls
`Dropdown` (`src/components/ui/Dropdown.tsx`, wraps Radix Select) is the only select pattern. Do not use native `<select>` elements or `SelectInput` (deleted). `Dropdown` supports `inputSize="sm"` for tight contexts.

### Tooltips
- **Charts**: `ChartTooltip` (`components/visualizations/ChartTooltip.tsx`), given the pointer's window coordinates. A chart that moves its tooltip itself (the time series) uses `UI.tooltip` and `placeTooltip`.
- **Absolute-positioned tooltips** (within a `relative` container): write the classes inline but always use `bg-tooltip text-tooltip-foreground`, with `text-tooltip-muted` and `text-tooltip-faint` for lesser lines.
- The `Tooltip` component (`src/components/ui/Tooltip.tsx`, forwardRef) is the map's, which needs a permanently-mounted ref target.

### Loading
While a dataset is being fetched and there is nothing of it to show, the place it will appear says what is coming and from where: `StageLoading` (`pages/map/StageLoading.tsx`) in the chart and table stages, a note in the legend's place on the map. Both take their wording and timing from `useLoadingPhase` (nothing for the first 150 ms, so an answer from the cache does not flash; "… svarar långsamt" after 4 s). A change of year keeps the old data on screen instead. The thin bar at the top (`TopLoadingBar`) is the secondary sign. `Spinner` is for a small part of a panel.

### Number formatting
Every number that reaches the screen goes through `src/utils/format.ts` (`formatNumber`, `formatCompact`, `formatWithUnit`, `formatPercent`, `formatSigned`), which is sv-SE only. Do not call `toLocaleString`, `toFixed` or `d3.format` for display text or axis ticks.

### Buttons
`Button` (`src/components/ui/button.tsx`) is the button for every action: `variant="outline"` (the toolbar's bordered button) or `variant="ghost"` (anything quieter), `size` `xs` / `sm` / `md` for text and `icon` / `icon-sm` for a lone icon. `active` marks one that is on (a pressed toggle, an open popover); add `aria-pressed` or `aria-expanded` to say which. A tone other than neutral is classes on top (`hover:text-danger-400 hover:bg-danger-50`). Do not write a raw `<button>` for an action. Navigation stays bespoke: the sidebar's levels and datasets, view tabs, chart-type pills, breadcrumbs, list rows and legend toggles.

---

## Working Preferences

- **Never commit without explicit user approval.** Always show what you plan to commit and wait for an "ok", "go ahead", or equivalent before running `git commit`.

### SCB API Notes
- **PxWebApi v2** (`statistikdatabasen.scb.se/api/v2/tables`, `SCB_TABLES` in `frontend/src/util/scb.ts`): All SCB data is fetched directly from it in the frontend — no backend proxy.
- SCB responses use JSON-stat2 format; types are defined in `frontend/src/util/scb.ts`, and `frontend/src/datasets/scb/table.ts` reads them.
