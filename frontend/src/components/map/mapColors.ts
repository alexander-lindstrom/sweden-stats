import { theme } from '@/theme';

// Fill colours the map and its legend share. They are the theme's (src/theme).

/** Areas when no dataset is shown. */
export const LAND = theme.map.land;
/** An area the dataset has no value for. */
export const NO_DATA = theme.map.noData;
/** An area the filter excludes. */
export const FILTERED_OUT = theme.map.filteredOut;
/** An area the filter keeps, when no dataset colours it. */
export const FILTER_MATCH = theme.map.filterMatch;
