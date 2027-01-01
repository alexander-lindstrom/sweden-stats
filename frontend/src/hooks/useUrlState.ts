import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import type { AdminLevel, ChartType, ViewType } from '@/datasets/types';
import { ADMIN_LEVELS } from '@/datasets/adminLevels';
import { DATASETS } from '@/datasets/registry';
import { decodeCriteria, encodeCriteria, type Criterion } from '@/datasets/criteria';

const VALID_VIEWS:  readonly ViewType[]  = ['map', 'chart', 'table', 'profile'];
const VALID_CHARTS: readonly ChartType[] = [
  'bar', 'histogram', 'sunburst', 'diverging', 'multiline',
  'election-bar', 'party-ranking', 'scatter', 'boxplot', 'share-bar', 'donut',
];

export interface UrlInitialValues {
  selectedLevel:     AdminLevel | null;
  selectedFeature:   { code: string; label: string } | null;
  comparisonFeature: { code: string; label: string } | null;
  selectedDatasetId: string | null;
  selectedYear:      number | null;
  activeParty:       string | null;
  activeView:        ViewType | null;
  activeChartType:   ChartType | null;
  activeBreakdownId: string | null;
  /** The urval's ranges; none when the urval is off. */
  criteria:          Criterion[];
}

export interface UrlSyncState {
  selectedLevel:     AdminLevel;
  selectedFeature:   { code: string; label: string } | null;
  comparisonFeature: { code: string; label: string } | null;
  selectedDatasetId: string | null;
  /** The year a link carries (the year asked for, else the one shown); null for a dataset with no year. */
  selectedYear:      number | null;
  activeParty:       string | null;
  activeView:        ViewType;
  activeChartType:   ChartType;
  activeBreakdownId: string | null;
  criteria:          Criterion[];
}

// A Kolada indicator the reader has added is not in the registry: its id is let
// through, and the page falls back to what the level has if it is not added here.
const isDatasetId = (id: string) => DATASETS.some(d => d.id === id) || id.startsWith('kolada-');

function parseInitialValues(p: URLSearchParams): UrlInitialValues {
  const rawLevel = p.get('level');
  const selectedLevel = (ADMIN_LEVELS as string[]).includes(rawLevel ?? '')
    ? rawLevel as AdminLevel
    : null;

  const rawDataset = p.get('dataset');
  const selectedDatasetId = rawDataset && isDatasetId(rawDataset) ? rawDataset : null;

  const rawYear = p.get('year');
  const parsedYear = rawYear ? parseInt(rawYear, 10) : NaN;
  const selectedYear = Number.isInteger(parsedYear) && parsedYear > 1900 && parsedYear < 2100
    ? parsedYear
    : null;

  const rawView = p.get('view');
  const activeView = (VALID_VIEWS as string[]).includes(rawView ?? '')
    ? rawView as ViewType
    : null;

  const rawChart = p.get('chart');
  const activeChartType = (VALID_CHARTS as string[]).includes(rawChart ?? '')
    ? rawChart as ChartType
    : null;

  const featureCode  = p.get('feature');
  const featureLabel = p.get('featureLabel');
  const selectedFeature = featureCode && featureLabel
    ? { code: featureCode, label: featureLabel }
    : null;

  const compareCode  = p.get('compare');
  const compareLabel = p.get('compareLabel');
  const comparisonFeature = compareCode && compareLabel
    ? { code: compareCode, label: compareLabel }
    : null;

  const activeParty = p.get('party') || null;
  const activeBreakdownId = p.get('breakdown') || null;
  const criteria = decodeCriteria(p.get('urval'), isDatasetId);

  return {
    selectedLevel, selectedFeature, comparisonFeature,
    selectedDatasetId, selectedYear, activeParty,
    activeView, activeChartType, activeBreakdownId, criteria,
  };
}

/**
 * Bridges URL search params and the three MapPage state hooks.
 *
 * - `initialValues`: parsed once from the URL at mount time; never re-reads
 *   after that so that calling `setSearchParams` cannot feed back into init.
 * - `syncUrl`: serialises the current settled state to search params.
 *   Pushes a history entry when `selectedLevel` or `selectedDatasetId` changes
 *   (enabling back-button navigation between major views); replaces for all
 *   other updates so year/feature/view changes don't pollute history.
 * - `onHistoryNavigation`: called with the URL's values when the user goes Back or
 *   Forward, so the page can take that state on. Without it the sync above would
 *   write the current state straight back over the entry the user went to.
 */
export function useUrlState(
  onHistoryNavigation?: (values: UrlInitialValues) => void,
): { initialValues: UrlInitialValues; syncUrl: (state: UrlSyncState) => void } {
  // Snapshot params once at creation — never re-read from window.location.
  const initialParamsRef = useRef(new URLSearchParams(window.location.search));
  const initialValues    = useRef(parseInitialValues(initialParamsRef.current)).current;

  const [, setSearchParams] = useSearchParams();
  // syncUrl must keep its identity when the location changes: the page's sync effect
  // would otherwise run on Back, before the state has followed, and write the old state
  // over the entry the user went to.
  const setSearchParamsRef = useRef(setSearchParams);
  setSearchParamsRef.current = setSearchParams;

  // Track prev level/dataset so we know when to push vs. replace.
  const prevLevelRef   = useRef<AdminLevel | null>(null);
  const prevDatasetRef = useRef<string | null>(null);

  // Back / Forward. The router's location is the source: by the time a popstate listener
  // of our own ran, the page could already have written to the address bar.
  const location        = useLocation();
  const navigationType  = useNavigationType();
  const handledKeyRef   = useRef(location.key);
  const onNavigationRef = useRef(onHistoryNavigation);
  onNavigationRef.current = onHistoryNavigation;
  useEffect(() => {
    if (location.key === handledKeyRef.current) { return; }
    handledKeyRef.current = location.key;
    if (navigationType !== 'POP') { return; }  // our own push or replace
    const values = parseInitialValues(new URLSearchParams(location.search));
    // The state this brings is already a history entry: the sync that follows must
    // replace it, not push a new one on top (which would drop Forward).
    prevLevelRef.current   = values.selectedLevel;
    prevDatasetRef.current = values.selectedDatasetId;
    onNavigationRef.current?.(values);
  }, [location, navigationType]);

  const syncUrl = useCallback((state: UrlSyncState) => {
    const shouldPush =
      (prevLevelRef.current   !== null && prevLevelRef.current   !== state.selectedLevel) ||
      (prevDatasetRef.current !== null && prevDatasetRef.current !== state.selectedDatasetId);

    prevLevelRef.current   = state.selectedLevel;
    prevDatasetRef.current = state.selectedDatasetId;

    const params: Record<string, string> = {
      level: state.selectedLevel,
      view:  state.activeView,
    };

    if (state.selectedDatasetId) {
      params.dataset = state.selectedDatasetId;
      if (state.selectedYear !== null) { params.year = String(state.selectedYear); }
    }

    if (state.selectedFeature) {
      params.feature      = state.selectedFeature.code;
      params.featureLabel = state.selectedFeature.label;
    }

    if (state.comparisonFeature) {
      params.compare      = state.comparisonFeature.code;
      params.compareLabel = state.comparisonFeature.label;
    }

    if (state.activeParty) {
      params.party = state.activeParty;
    }

    if (state.activeBreakdownId) {
      params.breakdown = state.activeBreakdownId;
    }

    const urval = encodeCriteria(state.criteria);
    if (urval) {
      params.urval = urval;
    }

    // Chart type only matters in chart view; the snap-to-available effect would
    // otherwise write chart=diverging while the user is looking at the map.
    if (state.activeView === 'chart' && state.activeChartType !== 'bar') {
      params.chart = state.activeChartType;
    }

    setSearchParamsRef.current(params, { replace: !shouldPush });
  }, []);

  return { initialValues, syncUrl };
}
