import type { AdminLevel } from '@/datasets/types';

// Levels with a boundary layer. Nationell is one area, shown in charts only, so the
// map draws no boundaries for it.
export type MapLevel = Exclude<AdminLevel, 'Country'>;

export function isMapLevel(level: AdminLevel): level is MapLevel {
  return level !== 'Country';
}

/** Coarsest first. */
export const MAP_LEVELS: MapLevel[] = ['Region', 'Municipality', 'RegSO', 'DeSO'];

// Static tiles, cut by processing/tiles.py and served as plain files. The version in
// the path is the geodata release (data/geodata.lock), so a tile can be cached for good.
export const TILE_ROOT = `/tiles/${__GEODATA_VERSION__}`;

/**
 * name is the tile set's folder and the layer inside its tiles; maxZoom the deepest
 * zoom the build cuts for the level (LEVELS in tiles.py), past which the map overzooms;
 * codeProp the feature property holding the area's code.
 */
export const TILE_SETS: Record<MapLevel, { name: string; maxZoom: number; codeProp: string }> = {
  Region:       { name: 'lan',      maxZoom: 9,  codeProp: 'county_code' },
  Municipality: { name: 'kommuner', maxZoom: 10, codeProp: 'municipality_code' },
  RegSO:        { name: 'regso',    maxZoom: 11, codeProp: 'regsokod' },
  DeSO:         { name: 'deso',     maxZoom: 11, codeProp: 'desokod' },
};

/** URL of the table of every area's extent at a level, in EPSG:3857. */
export function extentTableUrl(level: MapLevel): string {
  return `${TILE_ROOT}/bbox/${TILE_SETS[level].name}.json`;
}

// Administrative hierarchy for sub-boundary rendering.
// Conceptual nesting is Region → Municipality → RegSO → DeSO, but the
// RegSO→DeSO sub-boundary preview is intentionally omitted: urban RegSO
// enclaves inside rural RegSOs make the overlay unreadably cluttered.
// DeSO is reached by switching level explicitly, not as a passive overlay.
export const SUB_LEVEL: Partial<Record<AdminLevel, MapLevel>> = {
  Region:       'Municipality',
  Municipality: 'RegSO',
};

/** Property on sub-level features that holds the parent area's code. */
export const SUB_LEVEL_FILTER_PROP: Partial<Record<AdminLevel, string>> = {
  Region:       'county_code',
  Municipality: 'kommunkod',
};

/** Property on sub-level features that holds their display name. */
export const SUB_LEVEL_LABEL_PROP: Partial<Record<AdminLevel, string>> = {
  Region:       'municipality_name',
  Municipality: 'regsonamn',
};
