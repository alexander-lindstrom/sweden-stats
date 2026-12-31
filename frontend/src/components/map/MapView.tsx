import React, { useEffect, useRef, useState } from 'react';
import {
  AttributionControl,
  Map as GlMap,
  setWorkerUrl,
  type ExpressionSpecification,
  type FilterSpecification,
  type LayerSpecification,
  type MapMouseEvent,
  type PointLike,
  type StyleSpecification,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

import { baseMapTiles, ESRI_ATTRIBUTION, type BaseMapKey } from './BaseMaps';
import {
  isMapLevel,
  MAP_LEVELS,
  type MapLevel,
  SUB_LEVEL,
  SUB_LEVEL_FILTER_PROP,
  SUB_LEVEL_LABEL_PROP,
  TILE_ROOT,
  TILE_SETS,
} from './mapLevels';
import { getFeatureExtent, loadExtents } from './featureExtents';
import { FILTER_MATCH, FILTERED_OUT, LAND, NO_DATA } from './mapColors';
import type { AdminLevel } from '@/datasets/types';
import { Tooltip } from '@/components/ui/Tooltip';
import { cleanCountyLabel } from '@/utils/labelFormatting';
import { formatWithUnit } from '@/utils/format';
import { theme } from '@/theme';

// The worker ships as its own file; the library cannot find it once bundled.
setWorkerUrl(workerUrl);

// MapLibre counts zoom on 512 px tiles, one less than the 256 px convention the level
// limits below were tuned in.
const SWEDEN_CENTER: [number, number] = [15.0, 63.0];
const OVERVIEW_ZOOM = 4.5;
const SWEDEN_BOUNDS: [number, number, number, number] = [10.0, 55.0, 25.0, 70.5];

// How long the map takes to move to a selected area or back to the overview, in milliseconds.
const MOVE_MS = 800;
// How far outside an area a click may land and still select it, in pixels.
const CLICK_TOLERANCE = 5;
// How long the pointer rests on an area before the map outlines it, in milliseconds.
const OUTLINE_DELAY = 50;

// Deepest zoom when fitting an area into view, so a small DeSO does not fill the screen.
const LEVEL_MAX_ZOOM: Record<MapLevel, number> = {
  Region:       8,
  Municipality: 12,
  RegSO:        14,
  DeSO:         15,
};

// ── Colours ────────────────────────────────────────────────────────────────────
// Water. Light and low in saturation, so saturated party colours (Moderaterna's light
// blue in particular) stay distinct from the sea.
const SEA          = theme.map.sea;
const NEIGHBOUR    = theme.map.neighbour;
// Land outside Sweden (processing/build_neighbours.py), drawn under everything else.
const NEIGHBOURS_URL = `${import.meta.env.BASE_URL}neighbours.geojson`;
// Boundaries are one dark ink at low opacity: it darkens whatever colour is under it,
// so it reads on the palest and the darkest class alike.
const INK          = theme.map.ink;
const HALO         = theme.map.halo;
// The selected area wears the interface's accent, the compared one its counterpart; a
// white halo keeps both readable on any fill.
const SELECTED     = theme.map.selected;
const COMPARED     = theme.map.compared;

type Zoomed = ExpressionSpecification | number;
const byZoom = (...stops: number[]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;

// A border between two areas is drawn twice, once as each area's outline, so it shows
// about twice as strong as the opacities below; the coast, drawn once, stays lighter.
//
// A level's own boundaries. The two small-area levels fade in with zoom: at the national
// view their borders would be a grey mesh over the colours they separate.
const OWN_LINE: Record<MapLevel, { width: Zoomed; opacity: Zoomed }> = {
  Region:       { width: byZoom(4, 0.8, 9, 1.5),  opacity: 0.3 },
  Municipality: { width: byZoom(4, 0.5, 9, 1.1),  opacity: byZoom(4, 0.16, 7, 0.26) },
  RegSO:        { width: byZoom(5, 0.4, 10, 1.0), opacity: byZoom(5, 0, 7, 0.22) },
  DeSO:         { width: byZoom(6, 0.4, 11, 1.0), opacity: byZoom(5.25, 0, 8, 0.22) },
};
// Below this zoom those two levels have no borders at all, so their tiles carry none.
const LINE_MIN_ZOOM: Partial<Record<MapLevel, number>> = { RegSO: 5, DeSO: 5 };
// Coarser boundaries drawn over a finer level, for orientation.
const CONTEXT_LINE: Partial<Record<MapLevel, { width: Zoomed; opacity: Zoomed }>> = {
  Region:       { width: byZoom(4, 0.9, 9, 2.2), opacity: 0.3 },
  Municipality: { width: byZoom(4, 0.4, 9, 1.5), opacity: byZoom(4, 0.1, 7, 0.24) },
};
// The selected area's parts, one level down.
const SUB_LINE = { width: byZoom(4, 0.5, 9, 1.0), opacity: 0.28 };

const NOTHING: FilterSpecification = ['==', ['literal', 1], 0];
const whereProp = (prop: string, value: string): FilterSpecification => ['==', ['get', prop], value];
const fillColor = (fallback: string): ExpressionSpecification => [
  'case', ['!=', ['feature-state', 'c'], null], ['to-color', ['feature-state', 'c']], fallback,
];

const src = (level: MapLevel) => `areas-${level}`;
// The same tiles a second time, for the layers that pick single areas out by filter: the
// hovered, selected and compared outlines and the selected area's parts. Changing a filter
// makes the map lay out every layer of that source again, in a worker; on the areas source
// that is every polygon on screen, on this one a handful of outlines. The areas source is
// then only ever recoloured, and a frame draws no outline it does not show.
const marks = (level: MapLevel) => `marks-${level}`;
const id = (kind: string, level: MapLevel) => `${kind}-${level}`;

function buildStyle(): StyleSpecification {
  const sources: StyleSpecification['sources'] = {};
  const fills: LayerSpecification[] = [], subHits: LayerSpecification[] = [];
  const lines: LayerSpecification[] = [], subLines: LayerSpecification[] = [];
  const outlines: LayerSpecification[] = [];

  // Coarse on purpose, like Sweden's own coast: no detail beyond zoom 9.
  sources.neighbours = { type: 'geojson', data: new URL(NEIGHBOURS_URL, window.location.origin).href, maxzoom: 9 };

  for (const level of MAP_LEVELS) {
    const { name, maxZoom, codeProp } = TILE_SETS[level];
    for (const source of [src(level), marks(level)]) {
      sources[source] = {
        type:      'vector',
        tiles:     [`${window.location.origin}${TILE_ROOT}/${name}/{z}/{x}/{y}.pbf`],
        maxzoom:   maxZoom,
        bounds:    SWEDEN_BOUNDS,
        promoteId: codeProp,
      };
    }
    const hidden = { visibility: 'none' as const };
    const round  = { ...hidden, 'line-join': 'round' as const, 'line-cap': 'round' as const };
    const area   = { source: src(level),   'source-layer': name };
    const mark   = { source: marks(level), 'source-layer': name, filter: NOTHING };
    // Outlines of single areas, each pair a white halo under a coloured line.
    const outlinePair = (kind: string, color: string, width: number, halo: string, haloWidth: number, haloOpacity = 1): LayerSpecification[] => [
      { id: id(`${kind}-halo`, level), type: 'line', ...mark, layout: round,
        paint: { 'line-color': halo, 'line-width': haloWidth, 'line-opacity': haloOpacity } },
      { id: id(kind, level), type: 'line', ...mark, layout: round, paint: { 'line-color': color, 'line-width': width } },
    ];

    fills.push({ id: id('fill', level), type: 'fill', ...area, layout: hidden, paint: { 'fill-color': fillColor(LAND) } });
    // The selected area's parts: invisible, there to be hovered and double-clicked.
    subHits.push({
      id: id('subhit', level), type: 'fill', ...mark, layout: hidden,
      paint: { 'fill-color': HALO, 'fill-opacity': 0 },
    });
    // Finest level's lines at the bottom, so a län border covers the DeSO border under it.
    lines.unshift({
      id: id('line', level), type: 'line', ...area, layout: round,
      ...(LINE_MIN_ZOOM[level] ? { minzoom: LINE_MIN_ZOOM[level] } : {}),
      paint: { 'line-color': INK, 'line-width': OWN_LINE[level].width, 'line-opacity': OWN_LINE[level].opacity },
    });
    subLines.push({
      id: id('subline', level), type: 'line', ...mark, layout: round,
      paint: { 'line-color': INK, 'line-width': SUB_LINE.width, 'line-opacity': SUB_LINE.opacity },
    });
    outlines.push(
      ...outlinePair('hover', HALO, 2, INK, 4, 0.45),
      ...outlinePair('selected', SELECTED, 3, HALO, 5.5),
      ...outlinePair('compared', COMPARED, 3, HALO, 5.5),
    );
  }

  return {
    version: 8,
    sources,
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': SEA } },
      { id: 'neighbours', type: 'fill', source: 'neighbours', paint: { 'fill-color': NEIGHBOUR } },
      ...fills, ...subHits, ...lines, ...subLines, ...outlines,
    ],
  };
}

/** Moves the view to show an area's whole extent (EPSG:3857), with room around it. */
function fitToExtent(map: GlMap, level: MapLevel, extent: number[]): void {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const padH = Math.round(w * 0.22), padV = Math.round(h * 0.22);
  map.fitBounds(
    [toLngLat(extent[0], extent[1]), toLngLat(extent[2], extent[3])],
    { padding: { top: padV, bottom: padV, left: padH, right: padH }, maxZoom: LEVEL_MAX_ZOOM[level], duration: MOVE_MS, linear: true },
  );
}

function createMap(container: HTMLElement): GlMap {
  return new GlMap({
    container,
    style:              buildStyle(),
    center:             SWEDEN_CENTER,
    zoom:               OVERVIEW_ZOOM,
    minZoom:            2.5,
    maxZoom:            17,
    dragRotate:         false,
    boxZoom:            false,  // shift is for comparing: shift-click must reach onClick
    pitchWithRotate:    false,
    touchPitch:         false,
    renderWorldCopies:  false,
    attributionControl: false,
  });
}

const R = 6378137;
/** EPSG:3857 metres to [lng, lat]. */
const toLngLat = (x: number, y: number): [number, number] =>
  [(x / R) * 180 / Math.PI, Math.atan(Math.sinh(y / R)) * 180 / Math.PI];

interface Hover { level: MapLevel; code: string }

interface HoveredFeature {
  label:   string;
  value:   number | null;
  tooltip: string | null; // pre-formatted (categorical data like elections)
}

export interface MapViewProps {
  adminLevel: AdminLevel;
  selectedBase: BaseMapKey;
  choroplethData: Record<string, number> | null;
  colorScale: ((value: number) => string) | null;
  /** When set, overrides colorScale — colors features by category (e.g. election winner). */
  mapColorFn?: ((code: string) => string) | null;
  /** Pre-formatted tooltip strings keyed by geo code. Overrides the numeric choropleth display. */
  tooltipData?: Record<string, string> | null;
  /** Display name overrides keyed by geo code. Supplements missing or raw labels from the tiles. */
  featureLabels?: Record<string, string> | null;
  featureLabelProperty: string;
  featureParentProperty?: string;
  unit: string;
  /** Values keyed by sub-level codes (e.g. municipality codes when adminLevel=Region).
   *  Used to show data values when hovering sub-boundary features. */
  subChoroplethData?: Record<string, number> | null;
  /** Pre-formatted tooltip strings for sub-level features (used for categorical data like elections).
   *  Takes precedence over subChoroplethData when present. */
  subTooltipData?: Record<string, string> | null;
  selectedFeature: { code: string; label: string; parentCode?: string } | null;
  onFeatureSelect: (f: { code: string; label: string; parentCode?: string } | null) => void;
  onDrillDown: (level: AdminLevel, code: string, label: string, parentCode?: string) => void;
  /** Second selected area for comparison mode. Shift-click to set. */
  comparisonFeature?: { code: string; label: string; parentCode?: string } | null;
  onComparisonSelect?: (f: { code: string; label: string; parentCode?: string } | null) => void;
  /** Urval: when set, only these areas are coloured and the rest are greyed out. */
  matchingAreas?: Set<string> | null;
  /** Increment to trigger an animated reset of the map view to the initial Sweden overview. */
  resetToken?: number;
  /** Opacity of the data fill layer (0–1). The boundary layer is always fully opaque. */
  fillOpacity?: number;
}

const MapView: React.FC<MapViewProps> = (props) => {
  const {
    adminLevel, selectedBase, choroplethData, colorScale, mapColorFn, matchingAreas,
    selectedFeature, comparisonFeature, resetToken, fillOpacity = 1,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef   = useRef<HTMLDivElement | null>(null);
  const mapRef       = useRef<GlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [hoveredFeature, setHoveredFeature] = useState<HoveredFeature | null>(null);

  // The handlers are bound once; they read the current props from here.
  const propsRef = useRef(props);
  propsRef.current = props;

  const hoverRef   = useRef<Hover | null>(null);  // under the pointer, as the tooltip shows
  const outlinedRef = useRef<Hover | null>(null); // outlined on the map, which trails it
  // Colours last written to each level's features, so a change only touches what differs.
  const paintedRef = useRef<Partial<Record<MapLevel, { colors: Map<string, string>; fallback: string }>>>({});
  const levelRef   = useRef<MapLevel | null>(null);

  // --- Create the map once ---------------------------------------------------
  useEffect(() => {
    if (!containerRef.current) { return; }
    let map: GlMap;
    try {
      map = createMap(containerRef.current);
    } catch (error) {
      // No WebGL2 (old hardware, a blocked GPU, some remote desktops). Without this the
      // error would unmount the whole app; the other views work without the map.
      console.error(error);
      setUnsupported(true);
      return;
    }

    // The legend has the bottom right corner.
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // A double click drills into the selected area's part; it must not also zoom.
    map.doubleClickZoom.disable();
    mapRef.current = map;

    // The tooltip follows the pointer at once; the outline waits until the pointer rests.
    // Every change to the outline redraws the whole map, and a pointer crossing a city's
    // DeSO areas at the national view changes area many times a second.
    let outlineTimer = 0;
    const drawOutline = (next: Hover | null) => {
      const prev = outlinedRef.current;
      if (prev?.level === next?.level && prev?.code === next?.code) { return; }
      const outline = (level: MapLevel, filter: FilterSpecification) => {
        map.setFilter(id('hover-halo', level), filter);
        map.setFilter(id('hover', level), filter);
      };
      if (prev && prev.level !== next?.level) { outline(prev.level, NOTHING); }
      if (next) { outline(next.level, whereProp(TILE_SETS[next.level].codeProp, next.code)); }
      outlinedRef.current = next;
    };
    const setHover = (next: Hover | null) => {
      const prev = hoverRef.current;
      if (prev?.level === next?.level && prev?.code === next?.code) { return false; }
      hoverRef.current = next;
      // A second change before the first was drawn: the pointer is travelling, so the
      // outline it left behind goes, and none is drawn until it rests.
      if (outlineTimer) { window.clearTimeout(outlineTimer); drawOutline(null); }
      outlineTimer = window.setTimeout(() => { outlineTimer = 0; drawOutline(hoverRef.current); }, OUTLINE_DELAY);
      return true;
    };
    const clearHover = () => {
      window.clearTimeout(outlineTimer);
      outlineTimer = 0;
      drawOutline(null);
      if (hoverRef.current) { hoverRef.current = null; setHoveredFeature(null); }
      map.getCanvas().style.cursor = '';
    };

    /** The selected area's part under the pointer, when the level shows parts. */
    const subAt = (point: MapMouseEvent['point']) => {
      const p = propsRef.current;
      const subLevel = SUB_LEVEL[p.adminLevel];
      if (!subLevel || !p.selectedFeature) { return null; }
      const hit = map.queryRenderedFeatures(point, { layers: [id('subhit', subLevel)] })[0];
      if (!hit) { return null; }
      const code = String(hit.properties[TILE_SETS[subLevel].codeProp] ?? '');
      return { level: subLevel, code, label: String(hit.properties[SUB_LEVEL_LABEL_PROP[p.adminLevel]!] ?? code) };
    };
    const areaAt = (point: MapMouseEvent['point'], tolerance = 0) => {
      const p = propsRef.current;
      if (!isMapLevel(p.adminLevel)) { return null; }
      const layers = [id('fill', p.adminLevel)];
      // A click that just misses the coast or a small island still means the area beside it.
      const near: [PointLike, PointLike] = [[point.x - tolerance, point.y - tolerance], [point.x + tolerance, point.y + tolerance]];
      const hit = map.queryRenderedFeatures(point, { layers })[0]
        ?? (tolerance ? map.queryRenderedFeatures(near, { layers })[0] : undefined);
      if (!hit) { return null; }
      const code  = String(hit.properties[TILE_SETS[p.adminLevel].codeProp] ?? '');
      const raw   = p.featureLabels?.[code] ?? String(hit.properties[p.featureLabelProperty] ?? code);
      const label = p.adminLevel === 'Region' ? cleanCountyLabel(raw) : raw;
      const parent = p.featureParentProperty ? hit.properties[p.featureParentProperty] : undefined;
      return { level: p.adminLevel, code, label, parentCode: parent ? String(parent) : undefined };
    };

    let frame = 0;
    let lastPoint: MapMouseEvent['point'] | null = null;
    const onMove = (e: MapMouseEvent) => {
      if (tooltipRef.current) {
        tooltipRef.current.style.left = `${e.point.x + 14}px`;
        tooltipRef.current.style.top  = `${e.point.y + 14}px`;
      }
      lastPoint = e.point;
      // One hit test a frame, however fast the pointer moves.
      if (frame) { return; }
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!lastPoint || map.isMoving()) { return; }
        const p = propsRef.current;

        const sub = subAt(lastPoint);
        if (sub) {
          if (setHover(sub)) {
            const tip = p.subTooltipData?.[sub.code] ?? null;
            setHoveredFeature({
              label: sub.label, tooltip: tip,
              value: tip !== null ? null : (p.subChoroplethData?.[sub.code] ?? null),
            });
          }
          map.getCanvas().style.cursor = 'pointer';
          return;
        }

        const area = areaAt(lastPoint);
        if (!area) { clearHover(); return; }
        if (setHover(area)) {
          // tooltipData overrides the number for categorical data. With it present, an area
          // it has no entry for has no data (Gotland in regionval): say so.
          const tip = p.tooltipData != null ? (p.tooltipData[area.code] ?? 'Ingen data') : null;
          setHoveredFeature({
            label: area.label, tooltip: tip,
            value: tip !== null ? null : (p.choroplethData?.[area.code] ?? null),
          });
        }
        map.getCanvas().style.cursor = 'pointer';
      });
    };

    const onClick = (e: MapMouseEvent) => {
      const p = propsRef.current;
      // A click on one of the selected area's parts does nothing; a double click drills down.
      if (subAt(e.point)) { return; }
      const area  = areaAt(e.point, CLICK_TOLERANCE);
      const shift = e.originalEvent.shiftKey;
      if (!area) {
        if (shift) { p.onComparisonSelect?.(null); } else { p.onFeatureSelect(null); }
        return;
      }
      const picked = { code: area.code, label: area.label, parentCode: area.parentCode };
      if (shift) { p.onComparisonSelect?.(picked); return; }
      p.onFeatureSelect(picked);
      // Selecting an area moves the view to it (below). Clicking the one already selected
      // changes no selection, so the view is moved back to it here.
      if (area.code === p.selectedFeature?.code) {
        getFeatureExtent(area.level, area.code).then(extent => {
          if (extent && mapRef.current === map) { fitToExtent(map, area.level, extent); }
        });
      }
    };

    const onDblClick = (e: MapMouseEvent) => {
      const p = propsRef.current;
      const sub = subAt(e.point);
      if (sub) { p.onDrillDown(sub.level, sub.code, sub.label, p.selectedFeature?.code); }
    };

    // A lost GPU context (laptop sleep, a backgrounded phone tab) takes the style and the
    // feature state with it, and the style is only back a frame after the context. Until
    // then nothing may be written to the map; then every effect below runs again.
    map.on('webglcontextlost', () => { paintedRef.current = {}; setReady(false); });
    map.on('webglcontextrestored', () => { map.once('style.load', () => setReady(true)); });
    map.on('mousemove', onMove);
    map.on('movestart', clearHover);
    map.on('mouseout', clearHover);
    map.on('click', onClick);
    map.on('dblclick', onDblClick);
    map.once('load', () => setReady(true));

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(outlineTimer);
      mapRef.current = null;
      setReady(false);
      map.remove();
    };
  }, []);

  // --- Which layers show, and how --------------------------------------------
  // One level is active. Coarser levels draw their borders over it, and when an area is
  // selected its parts one level down are outlined inside it.
  const selectedCode = selectedFeature?.code ?? null;
  const comparedCode = comparisonFeature?.code ?? null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) { return; }
    const active   = isMapLevel(adminLevel) ? adminLevel : null;
    const subLevel = active && selectedCode ? SUB_LEVEL[active] ?? null : null;
    const previous = levelRef.current;
    levelRef.current = active;
    hoverRef.current = null;
    outlinedRef.current = null;
    setHoveredFeature(null);

    const show = (layer: string, on: boolean) =>
      map.setLayoutProperty(layer, 'visibility', on ? 'visible' : 'none');

    for (const level of MAP_LEVELS) {
      const isActive  = level === active;
      const isSub     = level === subLevel;
      const isContext = !!active && !!CONTEXT_LINE[level]
        && MAP_LEVELS.indexOf(level) < MAP_LEVELS.indexOf(active);
      const codeProp  = TILE_SETS[level].codeProp;

      // The level being left keeps its fill until the new one has drawn (below).
      show(id('fill', level), isActive || (level === previous && previous !== active && !!active));

      const line = isActive ? OWN_LINE[level] : isContext ? CONTEXT_LINE[level]! : null;
      show(id('line', level), !!line);
      if (line) {
        map.setPaintProperty(id('line', level), 'line-width', line.width);
        map.setPaintProperty(id('line', level), 'line-opacity', line.opacity);
      }
      // Everything below is on the marks source: only it is laid out again on a selection.
      const parts = isSub ? whereProp(SUB_LEVEL_FILTER_PROP[active!]!, selectedCode!) : NOTHING;
      for (const kind of ['subhit', 'subline']) {
        show(id(kind, level), isSub);
        map.setFilter(id(kind, level), parts);
      }
      // What was hovered may no longer be on the map; the next pointer move sets it again.
      for (const kind of ['hover-halo', 'hover']) {
        show(id(kind, level), isActive || isSub);
        map.setFilter(id(kind, level), NOTHING);
      }
      for (const kind of ['selected-halo', 'selected']) {
        show(id(kind, level), isActive && !!selectedCode);
        map.setFilter(id(kind, level), selectedCode ? whereProp(codeProp, selectedCode) : NOTHING);
      }
      for (const kind of ['compared-halo', 'compared']) {
        show(id(kind, level), isActive && !!comparedCode);
        map.setFilter(id(kind, level), comparedCode ? whereProp(codeProp, comparedCode) : NOTHING);
      }
    }

    if (active) { loadExtents(active).catch(() => {}); }  // ready by the first selection

    // Drop the fill of the level just left once the new level's tiles are on screen.
    if (!previous || previous === active || !active) { return; }
    const drop = () => { if (levelRef.current !== previous) { show(id('fill', previous), false); } };
    const timer = window.setTimeout(drop, 2500);
    const onIdle = () => { window.clearTimeout(timer); drop(); };
    map.once('idle', onIdle);
    return () => { window.clearTimeout(timer); map.off('idle', onIdle); };
  }, [ready, adminLevel, selectedCode, comparedCode]);

  // --- Zoom to the selected area ---------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !selectedCode || !isMapLevel(adminLevel)) { return; }
    // The extent table may still be loading; `stale` keeps a late answer from moving the
    // view after the selection has changed.
    let stale = false;
    getFeatureExtent(adminLevel, selectedCode).then(extent => {
      if (stale || !extent) { return; }
      fitToExtent(map, adminLevel, extent);
    });
    return () => { stale = true; };
  }, [ready, adminLevel, selectedCode]);

  // --- Back to the overview ---------------------------------------------------
  useEffect(() => {
    if (!resetToken) { return; }
    mapRef.current?.easeTo({ center: SWEDEN_CENTER, zoom: OVERVIEW_ZOOM, duration: MOVE_MS });
  }, [resetToken]);

  // --- Colour the areas -------------------------------------------------------
  // Each area's colour is feature state on its tile source: changing dataset, year or
  // filter recolours in place, with no tile reloaded or re-laid-out.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !isMapLevel(adminLevel)) { return; }
    const level = adminLevel;
    let stale = false;
    let retry = 0;

    const paint = (colors: Map<string, string>, fallback: string) => {
      if (stale) { return; }
      const before = paintedRef.current[level];
      const target = { source: src(level), sourceLayer: TILE_SETS[level].name };
      for (const code of before?.colors.keys() ?? []) {
        if (!colors.has(code)) { map.removeFeatureState({ ...target, id: code }, 'c'); }
      }
      for (const [code, c] of colors) {
        if (before?.colors.get(code) !== c) { map.setFeatureState({ ...target, id: code }, { c }); }
      }
      if (before?.fallback !== fallback) {
        map.setPaintProperty(id('fill', level), 'fill-color', fillColor(fallback));
      }
      paintedRef.current[level] = { colors, fallback };
    };
    const valueColor = (code: string): string => {
      const v = choroplethData![code];
      return v !== undefined && Number.isFinite(v) ? colorScale!(v) : NO_DATA;
    };

    if (matchingAreas) {
      // The urval's areas keep the colour they would have had; the others are greyed out.
      const colour = mapColorFn ?? (choroplethData && colorScale ? valueColor : () => FILTER_MATCH);
      paint(new Map([...matchingAreas].map(code => [code, colour(code)])), FILTERED_OUT);
    } else if (mapColorFn) {
      // A category colour exists for any code, so the codes come from the extent table.
      // A failed load is tried again: without it the map would keep its old colours
      // under the new legend.
      const colourAll = (attempt: number) => loadExtents(level).then(
        table => paint(new Map(Object.keys(table).map(code => [code, mapColorFn(code)])), NO_DATA),
        () => { if (!stale && attempt < 5) { retry = window.setTimeout(() => colourAll(attempt + 1), 500 * 2 ** attempt); } },
      );
      colourAll(0);
    } else if (choroplethData && colorScale) {
      paint(new Map(Object.keys(choroplethData).map(code => [code, valueColor(code)])), NO_DATA);
    } else {
      paint(new Map(), LAND);
    }
    return () => { stale = true; window.clearTimeout(retry); };
  }, [ready, adminLevel, choroplethData, colorScale, mapColorFn, matchingAreas]);

  // --- Fill opacity ------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) { return; }
    for (const level of MAP_LEVELS) { map.setPaintProperty(id('fill', level), 'fill-opacity', fillOpacity); }
  }, [ready, fillOpacity]);

  // --- Base map ------------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) { return; }
    // A style restored after a lost context brings its old base layers with it.
    for (const old of map.getLayersOrder().filter(l => l.startsWith('base-'))) { map.removeLayer(old); map.removeSource(old); }
    const stack = selectedBase === 'None' ? [] : baseMapTiles[selectedBase];
    const ids = stack.map((_, i) => `base-${selectedBase}-${i}`);
    stack.forEach(({ url, maxZoom }, i) => {
      map.addSource(ids[i], { type: 'raster', tiles: [url], tileSize: 256, maxzoom: maxZoom, attribution: ESRI_ATTRIBUTION });
      map.addLayer({ id: ids[i], type: 'raster', source: ids[i] }, id('fill', MAP_LEVELS[0]));
    });
  }, [ready, selectedBase]);

  return (
    <div className="relative w-full h-full" style={{ backgroundColor: SEA }}>
      <div ref={containerRef} className="w-full h-full" />

      {unsupported && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-lg bg-background/90 px-5 py-4 text-center shadow-sm">
            <p className="text-sm font-semibold text-neutral-800">Kartan kan inte visas</p>
            <p className="mt-1 text-sm text-neutral-600">
              Webbläsaren saknar stöd för WebGL 2, som kartan ritas med. Diagram, tabell och
              profil fungerar som vanligt.
            </p>
          </div>
        </div>
      )}

      <Tooltip ref={tooltipRef} visible={hoveredFeature !== null}>
        {hoveredFeature && (
          <>
            <div className="font-semibold">{hoveredFeature.label}</div>
            {hoveredFeature.tooltip !== null && (
              <div className="text-tooltip-muted">{hoveredFeature.tooltip}</div>
            )}
            {hoveredFeature.tooltip === null && hoveredFeature.value !== null && (
              <div className="text-tooltip-muted">
                {formatWithUnit(hoveredFeature.value, props.unit)}
              </div>
            )}
          </>
        )}
      </Tooltip>
    </div>
  );
};

export default MapView;
