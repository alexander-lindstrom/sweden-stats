import { useCallback, useEffect, useMemo } from 'react';
import type {
  AdminLevel, ChartType, DatasetDescriptor, ScalarDatasetResult, SelectedFeature,
} from '@/datasets/types';
import { narrowed, type Criterion } from '@/datasets/criteria';
import { DATASETS } from '@/datasets/registry';
import { prefetch, warmInBackground } from '@/datasets/cache';
import { ADMIN_LEVELS } from '@/datasets/adminLevels';
import { yearInUse, yearsAt, yearsBeside } from '@/datasets/years';
import { useDatasetFetch } from '@/hooks/useDatasetFetch';
import { useHierarchyFetch } from '@/hooks/useHierarchyFetch';
import { useTimeSeriesFetch } from '@/hooks/useTimeSeriesFetch';
import { useCriteria } from '@/hooks/useCriteria';
import { useAreaFilterDerivedData } from '@/hooks/useAreaFilterDerivedData';
import { AREA_STATS_YEAR } from '@/hooks/useAreaStats';
import { useElectionDerivedData } from '@/hooks/useElectionDerivedData';
import { stripLanSuffix } from '@/utils/labelFormatting';
import { buildBivariateColorFn } from '@/util/bivariate';

// Sub-level for tooltip value lookup — when a feature is selected, fetch data
// one level down so hovering sub-boundaries can show their own values.
const SUB_LEVEL_FOR_FETCH: Partial<Record<AdminLevel, AdminLevel>> = {
  Region:       'Municipality',
  Municipality: 'RegSO',
};

interface Params {
  allDatasets:         DatasetDescriptor[];
  selectedLevel:       AdminLevel;
  selectionLevel:      AdminLevel;
  selectedFeature:     SelectedFeature | null;
  selectedLan:         string | null;
  selectedMuni:        string | null;
  selectedDatasetId:   string | null;
  selectedYear:        number;
  /** The year the reader asked for, null for none: what another dataset or level will be shown for. */
  wishedYear:          number | null;
  activeParty:         string | null;
  activeDescriptor:    DatasetDescriptor | null;
  activeChartType:     ChartType;
  activeBreakdownId:   string | null;
  scatterYDatasetId:   string | null;
  bivariateMode:       boolean;
  bivariateYDatasetId: string | null;
  /** Urval: the ranges the areas are narrowed by, and whether they apply. */
  criteria:            Criterion[];
  urvalOn:             boolean;
}

/**
 * Everything the page shows that comes from data: the dataset on screen, what is
 * fetched beside it (the selected area's parts, the second variable of the scatter
 * plot and of the two-variable map, the urval's datasets, a hierarchy, a time
 * series) and what is derived from them. State in, data out: nothing here changes
 * what the user has chosen.
 */
export function usePageData({
  allDatasets, selectedLevel, selectionLevel, selectedFeature, selectedLan, selectedMuni,
  selectedDatasetId, selectedYear, wishedYear, activeParty, activeDescriptor, activeChartType, activeBreakdownId,
  scatterYDatasetId, bivariateMode, bivariateYDatasetId, criteria, urvalOn,
}: Params) {
  const { datasetResult, resultYear: dataYear, colorScale, colorLegend, mapColorFn, loading } = useDatasetFetch(
    selectedDatasetId, selectedLevel, selectedYear, activeParty, allDatasets, activeBreakdownId,
  );

  const scalarResult        = datasetResult?.kind === 'scalar'            ? datasetResult as ScalarDatasetResult : null;
  const electionResult      = datasetResult?.kind === 'election'          ? datasetResult : null;
  const categoricalResult   = datasetResult?.kind === 'categorical-share' ? datasetResult : null;
  const donutResult         = datasetResult?.kind === 'donut'             ? datasetResult : null;
  const resultLabels        = scalarResult?.labels ?? electionResult?.labels;

  // The selected area's parts, one level down, so hovering them shows their own values.
  // Only when the dataset exists at that level: asking for one that does not is an error
  // (and used to show as "Kunde inte hämta …" on every selection).
  const subLevel = SUB_LEVEL_FOR_FETCH[selectedLevel];
  const fetchParts = !!selectedFeature && !!subLevel && !!activeDescriptor?.supportedLevels.includes(subLevel);
  const { datasetResult: subDatasetResult } = useDatasetFetch(
    fetchParts ? selectedDatasetId : null,
    subLevel ?? selectedLevel,
    selectedYear,
    undefined,
    allDatasets,
  );
  const subScalarResult    = subDatasetResult?.kind === 'scalar'   ? subDatasetResult as ScalarDatasetResult : null;
  const subElectionResult  = subDatasetResult?.kind === 'election' ? subDatasetResult : null;

  const { datasetResult: scatterYResult, resultYear: scatterYYear } = useDatasetFetch(
    scatterYDatasetId,
    selectedLevel,
    selectedYear,
  );
  const scatterYScalar = scatterYResult?.kind === 'scalar' ? scatterYResult as ScalarDatasetResult : null;

  const { datasetResult: bivariateYResult, resultYear: bivariateYYear } = useDatasetFetch(
    bivariateMode ? bivariateYDatasetId : null,
    selectedLevel,
    selectedYear,
  );
  const bivariateYScalar = bivariateYResult?.kind === 'scalar' ? bivariateYResult as ScalarDatasetResult : null;

  // Urval: the areas inside every range. A single area (Nationell) has nothing to narrow.
  const urval = useCriteria(criteria, selectedLevel, selectedYear, urvalOn && selectedLevel !== 'Country', allDatasets);
  const matchingAreas = urval.matching?.areas ?? null;
  // What the charts draw: the urval's areas only. (The map greys the others out and the
  // table lists these; both keep the whole dataset, and so does the colour scale.)
  const chartScalar = useMemo(
    () => (scalarResult && matchingAreas ? narrowed(scalarResult, matchingAreas) : scalarResult),
    [scalarResult, matchingAreas],
  );

  // Once the dataset on screen has arrived, fetch what the user is likely to ask for
  // next, in the background: this dataset's years on either side of the one shown (one
  // step on the year control), the five key figures of the selection panel (the first
  // five of DATASETS), this dataset at the levels next to this one, then the rest of
  // what the urval and the scatter plot can pick at this level. Another dataset or level
  // is fetched for the year it would be shown for: the one asked for, or its latest.
  const datasetReady = !loading && datasetResult !== null;
  useEffect(() => {
    if (!datasetReady) { return; }
    const yearAt = (descriptor: DatasetDescriptor, level: AdminLevel) => yearInUse(yearsAt(descriptor, level), wishedYear);
    const here = DATASETS
      .filter(d => d.group !== 'val' && d.id !== activeDescriptor?.id)
      .map(descriptor => ({ descriptor, level: selectedLevel, year: yearAt(descriptor, selectedLevel) }));
    const breakdownId = activeBreakdownId ?? undefined;
    const idx        = ADMIN_LEVELS.indexOf(selectedLevel);
    const neighbours = activeDescriptor
      ? [ADMIN_LEVELS[idx - 1], ADMIN_LEVELS[idx + 1]]
        .filter((level): level is AdminLevel => level !== undefined)
        .map(level => ({ descriptor: activeDescriptor, level, year: yearAt(activeDescriptor, level), breakdownId }))
      : [];
    const steps = activeDescriptor
      ? yearsBeside(yearsAt(activeDescriptor, selectedLevel), selectedYear)
        .map(year => ({ descriptor: activeDescriptor, level: selectedLevel, year, breakdownId }))
      : [];
    // The panel always shows its figures for AREA_STATS_YEAR, whatever year the map is on.
    const panel = here.slice(0, 5).map(task => ({ ...task, year: AREA_STATS_YEAR }));
    warmInBackground([...steps, ...panel, ...neighbours, ...here]);
  }, [datasetReady, activeDescriptor, selectedLevel, selectedYear, wishedYear, activeBreakdownId]);

  // The pointer resting on a dataset in the sidebar: start fetching it, so the click
  // that usually follows finds it there or on its way.
  const handleDatasetIntent = useCallback((id: string) => {
    const descriptor = allDatasets.find(d => d.id === id);
    if (descriptor) { prefetch({ descriptor, level: selectedLevel, year: yearInUse(yearsAt(descriptor, selectedLevel), wishedYear) }); }
  }, [allDatasets, selectedLevel, wishedYear]);

  const { data: hierarchyData, year: hierarchyYear, loading: hierarchyLoading } = useHierarchyFetch(activeDescriptor, activeChartType, selectedYear);

  const searchItems = useMemo(() => {
    if (selectionLevel === selectedLevel || !hierarchyData || !activeDescriptor?.sunburstDepthToLevel) {
      return Object.entries(resultLabels ?? {}).map(([code, label]) => ({ code, label: stripLanSuffix(label) }));
    }
    // Sunburst drill mode — extract labels from the hierarchy at the target depth.
    const targetDepth = activeDescriptor.sunburstDepthToLevel.indexOf(selectionLevel);
    if (targetDepth < 0) { return []; }
    const items: { code: string; label: string }[] = [];
    const collect = (node: typeof hierarchyData, depth: number) => {
      if (depth === targetDepth) { items.push({ code: node.code, label: stripLanSuffix(node.name) }); return; }
      node.children?.forEach(c => collect(c, depth + 1));
    };
    collect(hierarchyData, 0);
    return items;
  }, [selectionLevel, selectedLevel, resultLabels, hierarchyData, activeDescriptor]);

  // ── Area filter + election derived data ──────────────────────────────────
  const areaFilter = useAreaFilterDerivedData({
    selectedLevel, activeChartType, activeDescriptor,
    scalarResult: chartScalar, electionResult,
    selectedLan, selectedMuni, selectedFeature,
  });

  const { data: timeSeriesData, loading: timeSeriesLoading } = useTimeSeriesFetch(
    activeDescriptor, activeChartType, selectedLevel, areaFilter.timeSeriesFeatureCode, activeBreakdownId,
  );

  const election = useElectionDerivedData({
    electionResult, filteredElectionResult: areaFilter.filteredElectionResult, subElectionResult,
    activeParty, activeChartType, selectedLevel, effectiveLan: areaFilter.effectiveLan,
    activeDescriptor, datasetResult,
  });

  // Color function for bivariate mode: maps (code) → 3×3 palette hex.
  const bivariateFn = useMemo(() => {
    if (!bivariateMode || !scalarResult || !bivariateYScalar) { return null; }
    return buildBivariateColorFn(scalarResult.values, bivariateYScalar.values);
  }, [bivariateMode, scalarResult, bivariateYScalar]);

  return {
    datasetResult, colorScale, colorLegend, mapColorFn, loading,
    // The year each result on screen is of. A chart states these, not the year asked for:
    // the old result stays up while a new year is fetched, and a second dataset may lack
    // the page's year and be of its nearest one.
    dataYear, scatterYYear, bivariateYYear, hierarchyYear,
    scalarResult, chartScalar, electionResult, categoricalResult, donutResult, resultLabels,
    subScalarResult,
    scatterYScalar, bivariateYScalar, bivariateFn,
    matchingAreas, urval,
    handleDatasetIntent,
    hierarchyData, hierarchyLoading,
    timeSeriesData, timeSeriesLoading,
    searchItems,
    areaFilter, election,
  };
}

export type PageData = ReturnType<typeof usePageData>;
