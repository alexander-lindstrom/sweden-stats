export type AdminLevel = 'Country' | 'Region' | 'Municipality' | 'RegSO' | 'DeSO';
export type DatasetCategory = 'befolkning' | 'utbildning' | 'val' | 'ekonomi' | 'energi' | 'valfard' | 'kolada';

export const DATASET_CATEGORY_LABELS: Record<DatasetCategory, string> = {
  befolkning: 'Befolkning',
  utbildning: 'Utbildning',
  val:        'Val',
  ekonomi:    'Ekonomi',
  energi:     'Energi',
  valfard:    'Välfärd',
  /** Only user-pinned KPIs from the Kolada catalogue land here; presets are filed by topic. */
  kolada:     'Egna (Kolada)',
};

export const DATASET_CATEGORY_ORDER: DatasetCategory[] = [
  'befolkning', 'utbildning', 'val', 'ekonomi', 'energi', 'valfard', 'kolada',
];
export type ViewType = 'map' | 'chart' | 'table' | 'profile';
export type ChartType = 'bar' | 'histogram' | 'sunburst' | 'diverging' | 'multiline' | 'election-bar' | 'party-ranking' | 'scatter' | 'boxplot' | 'share-bar' | 'donut';

export interface SelectedFeature {
  code:        string;
  label:       string;
  parentCode?: string;
}

export const CHART_TYPE_LABELS: Record<ChartType, string> = {
  bar:             'Rankningslista',
  histogram:       'Fördelning',
  sunburst:        'Soldiagram',
  diverging:       'Avvikelse',
  multiline:       'Tidsserie',
  'election-bar':  'Partier',
  'party-ranking': 'Rankningslista',
  scatter:         'Spridningsdiagram',
  boxplot:         'Lådagram',
  'share-bar':     'Könsfördelning',
  donut:           'Cirkeldiagram',
};

export interface TimeSeriesPoint {
  date: string;   // ISO date: YYYY-MM-DD
  value: number;
}

export interface TimeSeriesNode {
  id: string;
  label: string;
  points: TimeSeriesPoint[];
}

export interface CategoryShare {
  code:         string;
  label:        string;        // shown in legend
  tooltipLabel?: string;       // shown in hover tooltip; falls back to label
  color:        string;
}

export interface CategoricalShareResult {
  kind:       'categorical-share';
  /** Ordered segment definitions — one per stacked column (e.g. [{men}, {women}]). */
  categories: CategoryShare[];
  /** One row per item (e.g. field of study). shares values should sum to ~100 per row. */
  rows: Array<{
    code:   string;
    label:  string;
    shares: Record<string, number>; // categoryCode → share %
  }>;
  label: string;
  unit:  string;
}

export interface ScalarDatasetResult {
  kind: 'scalar';
  values: Record<string, number>; // boundary code → value
  labels: Record<string, string>; // boundary code → display name
  label: string;                  // e.g. "Folkmängd"
  unit: string;                   // e.g. "persons"
  /** Parent-level labels (municipality code → name) included at RegSO/DeSO levels. */
  parentLabels?: Record<string, string>;
}

export interface ElectionDatasetResult {
  kind: 'election';
  /** geoCode → { partyCode → vote share 0–100 } */
  partyVotes:  Record<string, Record<string, number>>;
  /** geoCode → winning party code */
  winnerByGeo: Record<string, string>;
  /** geoCode → display name */
  labels:      Record<string, string>;
  label:       string;
  unit:        string;
  electionType: 'riksdag' | 'region' | 'municipality';
}

export interface DonutDatasetResult {
  kind:  'donut';
  items: { code: string; label: string; value: number; color: string }[];
  label: string;
  unit:  string;
}

export type DatasetResult = ScalarDatasetResult | ElectionDatasetResult | CategoricalShareResult | DonutDatasetResult;

export interface GeoHierarchyNode {
  code: string;
  name: string;
  value: number;
  children?: GeoHierarchyNode[];
}

export interface DatasetDescriptor {
  id: string;
  label: string;
  category?: DatasetCategory;
  /** Kolada KPI identifier (e.g. 'N00901'). Set on Kolada descriptors; used to detect presets. */
  kpiId?: string;
  /** Short label for use in segmented controls (e.g. inside a group). Falls back to label. */
  shortLabel?: string;
  /** Group key — datasets sharing a group are rendered as one item with a sub-selector. */
  group?: string;
  /** Display name for the group header. Only needed on one descriptor in the group. */
  groupLabel?: string;
  source: string;
  /** Where the figures come from at a level, where that is not `source`. */
  sourceByLevel?: Partial<Record<AdminLevel, string>>;
  /** The unit of a time series, beside the chart's title and in its tooltip (e.g. 'poäng', '%'). */
  timeSeriesUnit?: string;
  /** The title of the time series chart. Defaults to the descriptor's label. */
  timeSeriesLabel?: string;
  /** Color overrides for time series lines (id → hex color). */
  lineColors?: Record<string, string>;
  /**
   * The series a time series chart opens with when it has more series than the
   * theme has series colours (KPI's thirteen divisions); the reader switches the
   * others on in the legend. Without it the chart opens with the five whose last
   * value is highest.
   */
  timeSeriesDefaultIds?: string[];
  /** When set, builds a diverging colour scale centred on divergingCenter instead of the default sequential scale. */
  colorScaleType?:  'diverging';
  divergingCenter?: number;
  availableYears: number[];
  /** Years offered at a level, where they are fewer than availableYears. */
  yearsByLevel?: Partial<Record<AdminLevel, number[]>>;
  supportedLevels: AdminLevel[];
  supportedViews: ViewType[];
  supportedViewsByLevel?: Partial<Record<AdminLevel, ViewType[]>>;
  chartTypes?: Partial<Record<AdminLevel, ChartType[]>>;
  /** Maps sunburst drill depth to AdminLevel for geographic navigation.
   *  Omit for non-geographic datasets (e.g. state expenses). */
  sunburstDepthToLevel?: AdminLevel[];
  /** Switchable breakdown dimensions (e.g. consumer category vs fuel type). Shown as a Dropdown when present. */
  breakdownOptions?: { id: string; label: string; timeSeriesLabel?: string }[];
  defaultBreakdownId?: string;
  fetch: (level: AdminLevel, year: number, breakdownId?: string) => Promise<DatasetResult>;
  fetchHierarchy?: (year: number) => Promise<GeoHierarchyNode>;
  /** Pass featureCode to get area-specific time series (e.g. a county or municipality).
   *  Omit for national/global aggregate. */
  fetchTimeSeries?: (level: AdminLevel, featureCode?: string, breakdownId?: string) => Promise<TimeSeriesNode[]>;
}

export interface FilterCriterion {
  datasetId: string;
  /** Absolute threshold value. NaN = not yet set (criterion is inactive — no filtering). */
  absoluteThreshold: number;
  direction: 'above' | 'below';
  /** Set on a fresh criterion; the panel fills in the median once values arrive, then clears it. */
  defaultPending?: boolean;
}

/** Returns which views are available for a descriptor at a given level. */
export function viewsForLevel(d: DatasetDescriptor, level: AdminLevel): ViewType[] {
  return d.supportedViewsByLevel?.[level] ?? d.supportedViews;
}

/** Returns which chart types are available for a descriptor at a given level. */
export function chartTypesForLevel(d: DatasetDescriptor, level: AdminLevel): ChartType[] {
  return d.chartTypes?.[level] ?? ['bar'];
}
