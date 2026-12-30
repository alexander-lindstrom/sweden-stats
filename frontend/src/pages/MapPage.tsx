import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, Moon, Sun } from 'lucide-react';
import { isDark, toggleDarkMode } from '@/theme';
import { FeatureProfile } from '@/components/profile/FeatureProfile';
import { MapLegend } from '@/components/map/MapLegend';
import { MapSidebar } from '@/components/map/MapSidebar';
import { KoladaBrowsePanel } from '@/components/map/KoladaBrowsePanel';
import { FilterBrowsePanel } from '@/components/map/FilterBrowsePanel';
import { usePinnedKolada } from '@/hooks/usePinnedKolada';
import { SelectionPanel, type ActiveStatSource } from '@/components/map/SelectionPanel';
import { DatasetTable } from '@/components/visualizations/DatasetTable';
import { ElectionTable } from '@/components/visualizations/ElectionTable';

const MapView        = lazy(() => import('@/components/map/MapView'));
const RankedBarChart = lazy(() => import('@/components/visualizations/RankedBarChart').then(m => ({ default: m.RankedBarChart })));
const Histogram      = lazy(() => import('@/components/visualizations/Histogram').then(m => ({ default: m.Histogram })));
const DivergingBarChart = lazy(() => import('@/components/visualizations/DivergingBarChart').then(m => ({ default: m.DivergingBarChart })));
const SunburstWithBar = lazy(() => import('@/components/visualizations/SunburstWithBar').then(m => ({ default: m.SunburstWithBar })));
const MultiLineChart = lazy(() => import('@/components/visualizations/MultiLineChart').then(m => ({ default: m.MultiLineChart })));
const ShareBarChart  = lazy(() => import('@/components/visualizations/ShareBarChart').then(m => ({ default: m.ShareBarChart })));
const DonutChart     = lazy(() => import('@/components/visualizations/DonutChart').then(m => ({ default: m.DonutChart })));
const ScatterPlot    = lazy(() => import('@/components/visualizations/ScatterPlot').then(m => ({ default: m.ScatterPlot })));
const BoxPlot        = lazy(() => import('@/components/visualizations/BoxPlot').then(m => ({ default: m.BoxPlot })));
import YearSlider from '@/components/common/YearSlider';
import {
  AdminLevel, ViewType, ScalarDatasetResult, FilterCriterion,
  CHART_TYPE_LABELS,
  type SelectedFeature,
} from '@/datasets/types';
import { DATASETS } from '@/datasets/registry';
import { prefetch, warmInBackground } from '@/datasets/cache';
import { ADMIN_LEVELS, COUNTY_NAMES, LEVEL_LABELS } from '@/datasets/adminLevels';
import { PARTY_CODES, PARTY_LABELS } from '@/datasets/parties';
import { type BaseMapKey, FILL_OVER_IMAGERY } from '@/components/map/BaseMaps';
import { isMapLevel, type MapLevel } from '@/components/map/mapLevels';
import { useDatasetFetch } from '@/hooks/useDatasetFetch';
import { useHierarchyFetch } from '@/hooks/useHierarchyFetch';
import { useTimeSeriesFetch } from '@/hooks/useTimeSeriesFetch';
import { useFilterMode } from '@/hooks/useFilterMode';
import { useMapKeyboardNavigation } from '@/hooks/useMapKeyboardNavigation';
import { useNavigationState } from '@/hooks/useNavigationState';
import { useDatasetState } from '@/hooks/useDatasetState';
import { yearsAt } from '@/datasets/years';
import { useViewState } from '@/hooks/useViewState';
import { useUrlState, type UrlInitialValues } from '@/hooks/useUrlState';
import { useAreaFilterDerivedData } from '@/hooks/useAreaFilterDerivedData';
import { AREA_STATS_YEAR } from '@/hooks/useAreaStats';
import { useElectionDerivedData } from '@/hooks/useElectionDerivedData';
import { stripLanSuffix } from '@/utils/labelFormatting';
import { TopLoadingBar } from '@/components/ui/TopLoadingBar';
import { Toaster } from '@/components/ui/Toaster';
import { Spinner } from '@/components/ui/Spinner';
import { Dropdown } from '@/components/ui/Dropdown';
import { SectionLabel } from '@/components/ui/SectionLabel';
import BivariateMapLegend from '@/components/map/BivariateMapLegend';
import { buildBivariateColorFn } from '@/util/bivariate';

// Sub-level for tooltip value lookup — when a feature is selected, fetch data
// one level down so hovering sub-boundaries can show their own values.
const SUB_LEVEL_FOR_FETCH: Partial<Record<AdminLevel, AdminLevel>> = {
  Region:       'Municipality',
  Municipality: 'RegSO',
};

const FEATURE_LABEL_PROP: Record<MapLevel, string> = {
  Region:       'county_name',
  Municipality: 'municipality_name',
  RegSO:        'regsonamn',
  DeSO:         'desokod',
};

// Property on sub-level features that holds the parent feature's code.
const FEATURE_PARENT_PROP: Partial<Record<AdminLevel, string>> = {
  RegSO: 'kommunkod',
  DeSO:  'regsokod',
};

const ALL_VIEWS: { key: ViewType; label: string }[] = [
  { key: 'map',     label: 'Karta'   },
  { key: 'chart',   label: 'Diagram' },
  { key: 'table',   label: 'Tabell'  },
  { key: 'profile', label: 'Profil'  },
];

export default function MapPage() {
  // ── URL state (parsed once on mount; drives initial values below) ──────
  // Back and Forward hand over the state of the entry they land on; applied further
  // down, once the setters exist.
  const applyUrlRef = useRef<(values: UrlInitialValues) => void>(() => {});
  const { initialValues, syncUrl } = useUrlState(useCallback((values: UrlInitialValues) => applyUrlRef.current(values), []));

  // What a level change does to the dataset and the filters. Filled in further down,
  // once those exist; the navigation hook calls it from goToLevel.
  const levelChangeRef = useRef<(level: AdminLevel) => void>(() => {});
  const onLevelChange  = useCallback((level: AdminLevel) => levelChangeRef.current(level), []);

  // ── Pinned Kolada KPIs ─────────────────────────────────────────────────
  const pinnedKolada = usePinnedKolada();
  // Merge once so every hook receives the same stable reference.
  const allDatasets = useMemo(
    () => pinnedKolada.descriptors.length > 0 ? [...DATASETS, ...pinnedKolada.descriptors] : DATASETS,
    [pinnedKolada.descriptors],
  );

  // ── UI layout state ────────────────────────────────────────────────────
  const [isPanelOpen,         setIsPanelOpen]         = useState(!!initialValues.selectedFeature);
  const [desktopSidebarOpen,  setDesktopSidebarOpen]  = useState(true);
  const [mobileSidebarOpen,   setMobileSidebarOpen]   = useState(false);
  const [koladaBrowseOpen,    setKoladaBrowseOpen]    = useState(false);
  const [filterPanelOpen,     setFilterPanelOpen]     = useState(false);
  const [mapResetToken,       setMapResetToken]       = useState(0);
  const [selectedBase,        setSelectedBase]        = useState<BaseMapKey>('None');
  const [fillOpacity,         setFillOpacity]         = useState(1.0);
  // The imagery has to show through the data; without it the colours are the legend's again.
  const changeBase = useCallback((base: BaseMapKey) => {
    setSelectedBase(base);
    setFillOpacity(base === 'None' ? 1 : FILL_OVER_IMAGERY);
  }, []);
  const [shortcutsOpen,       setShortcutsOpen]       = useState(false);
  /** "Jämför" was pressed: the next selection anywhere becomes the comparison area. */
  const [comparePickMode,     setComparePickMode]     = useState(false);

  // ── Filter state ───────────────────────────────────────────────────────
  /** Whether threshold filter mode is active. */
  const [filterEnabled,   setFilterEnabled]   = useState(false);
  const [filterCriteria,  setFilterCriteria]  = useState<FilterCriterion[]>([]);

  // ── Navigation (geo cursor) ────────────────────────────────────────────
  const onSelectionChange = useCallback((feature: SelectedFeature | null, dismissed: boolean) => {
    if (feature && !dismissed) { setIsPanelOpen(true); }
  }, []);

  const nav = useNavigationState(onSelectionChange, {
    selectedLevel:     initialValues.selectedLevel     ?? undefined,
    selectedFeature:   initialValues.selectedFeature   ?? undefined,
    comparisonFeature: initialValues.comparisonFeature ?? undefined,
  }, onLevelChange);
  const {
    selectedLevel, goToLevel,
    selectedFeature, setSelectedFeature,
    selectionLevel, setSelectionLevel,
    comparisonFeature, setComparisonFeature,
    drillStack, setDrillStack,
    selectedLan, setSelectedLan,
    selectedMuni, setSelectedMuni,
    userDismissedPanel,
    breadcrumbAncestors,
    handleFeatureSelect,
    handleComparisonSelect,
    handleDrillDown,
    handleBreadcrumbGoto,
  } = nav;

  // Comparison pick mode routes the next ordinary click to the comparison slot,
  // so mouse and touch users get the same result as shift-click.
  const pickComparison = useCallback((feature: SelectedFeature | null) => {
    handleComparisonSelect(feature);
    setComparePickMode(false);
  }, [handleComparisonSelect]);
  const selectFeature = comparePickMode ? pickComparison : handleFeatureSelect;

  useEffect(() => {
    if (!selectedFeature) { setComparePickMode(false); }
  }, [selectedFeature]);

  useEffect(() => {
    if (!shortcutsOpen) { return; }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setShortcutsOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcutsOpen]);

  // ── Dataset (year, party, descriptor) ─────────────────────────────────
  const ds = useDatasetState(
    {
      selectedDatasetId: initialValues.selectedDatasetId ?? undefined,
      selectedYear:      initialValues.selectedYear      ?? undefined,
      activeParty:       initialValues.activeParty       ?? undefined,
    },
    allDatasets,
    selectedLevel,
  );
  const {
    selectedDatasetId, setSelectedDatasetId,
    selectedYear, setYear,
    displayYear,
    handleYearChange,
    activeParty, setActiveParty,
    activeDescriptor,
    resetDatasetForLevel,
  } = ds;

  // ── View / chart type / bivariate / scatter ────────────────────────────
  const onElectionDataset = useCallback(() => {
    setFilterEnabled(false);
    setFilterCriteria([]);
  }, []);

  const view = useViewState(
    selectedLevel,
    selectedDatasetId,
    activeDescriptor,
    onElectionDataset,
    {
      activeView:      initialValues.activeView      ?? undefined,
      activeChartType: initialValues.activeChartType ?? undefined,
    },
    allDatasets,
  );
  const {
    activeView, setActiveView,
    activeChartType, setActiveChartType,
    availableViews, availableChartTypes,
    bivariateMode, setBivariateMode,
    bivariateYDatasetId, setBivariateYDatasetId,
    bivariateDatasets, bivariateYDescriptor,
    scatterYDatasetId, setScatterYDatasetId,
    scatterableDatasets,
  } = view;

  // The profile view relies on the panel for search and the numbers, so make
  // sure it is visible when the user switches there.
  useEffect(() => {
    if (activeView === 'profile') {
      userDismissedPanel.current = false;
      setIsPanelOpen(true);
    }
  }, [activeView, userDismissedPanel]);

  // ── Breakdown dimension (e.g. consumer category vs fuel type) ────────
  const [activeBreakdownId, setActiveBreakdownId] = useState<string | null>(
    initialValues.activeBreakdownId ?? null,
  );

  // Reset breakdown when dataset changes.
  useEffect(() => {
    if (!activeDescriptor) { setActiveBreakdownId(null); return; }
    const opts = activeDescriptor.breakdownOptions;
    if (!opts) { setActiveBreakdownId(null); return; }
    setActiveBreakdownId(prev => {
      if (prev && opts.some(o => o.id === prev)) { return prev; }
      return activeDescriptor.defaultBreakdownId ?? opts[0].id;
    });
  }, [activeDescriptor]);

  const { datasetResult, colorScale, colorLegend, mapColorFn, loading } = useDatasetFetch(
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

  const { datasetResult: scatterYResult } = useDatasetFetch(
    scatterYDatasetId,
    selectedLevel,
    selectedYear,
  );
  const scatterYScalar = scatterYResult?.kind === 'scalar' ? scatterYResult as ScalarDatasetResult : null;

  const { datasetResult: bivariateYResult } = useDatasetFetch(
    bivariateMode ? bivariateYDatasetId : null,
    selectedLevel,
    selectedYear,
  );
  const bivariateYScalar = bivariateYResult?.kind === 'scalar' ? bivariateYResult as ScalarDatasetResult : null;

  const {
    matchingAreas,
    sortedValues: filterSortedValues,
    loading: filterLoading,
  } = useFilterMode(filterCriteria, selectedLevel, selectedYear, filterEnabled);
  const filterMatchingCount = matchingAreas?.size ?? null;

  // Once the dataset on screen has arrived, fetch what the user is likely to ask for
  // next, in the background: the five key figures of the selection panel (the first
  // five of DATASETS), this dataset at the levels next to this one, then the rest of
  // what the filter and the scatter plot can pick at this level.
  const datasetReady = !loading && datasetResult !== null;
  useEffect(() => {
    if (!datasetReady) { return; }
    const here = DATASETS
      .filter(d => d.group !== 'val' && d.id !== activeDescriptor?.id)
      .map(descriptor => ({ descriptor, level: selectedLevel, year: selectedYear }));
    const idx        = ADMIN_LEVELS.indexOf(selectedLevel);
    const neighbours = activeDescriptor
      ? [ADMIN_LEVELS[idx - 1], ADMIN_LEVELS[idx + 1]]
        .filter((level): level is AdminLevel => level !== undefined)
        .map(level => ({ descriptor: activeDescriptor, level, year: selectedYear, breakdownId: activeBreakdownId ?? undefined }))
      : [];
    // The panel always shows its figures for AREA_STATS_YEAR, whatever year the map is on.
    const panel = here.slice(0, 5).map(task => ({ ...task, year: AREA_STATS_YEAR }));
    warmInBackground([...panel, ...neighbours, ...here]);
  }, [datasetReady, activeDescriptor, selectedLevel, selectedYear, activeBreakdownId]);

  // The pointer resting on a dataset in the sidebar: start fetching it, so the click
  // that usually follows finds it there or on its way.
  const handleDatasetIntent = useCallback((id: string) => {
    const descriptor = allDatasets.find(d => d.id === id);
    if (descriptor) { prefetch({ descriptor, level: selectedLevel, year: selectedYear }); }
  }, [allDatasets, selectedLevel, selectedYear]);

  const { data: hierarchyData,  loading: hierarchyLoading  } = useHierarchyFetch(activeDescriptor, activeChartType, selectedYear);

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
    scalarResult, electionResult,
    selectedLan, selectedMuni, selectedFeature,
  });
  const {
    needsLanFilter, needsMuniFilter,
    availableLans, effectiveLan,
    availableMunis, effectiveMuni,
    filteredForDiverging, filteredElectionResult,
    needsMultilineAreaFilter,
    availableMultilineLans, effectiveMultilineLan,
    availableMultilineMunis, effectiveMultilineMuni,
    timeSeriesFeatureCode,
  } = areaFilter;

  const { data: timeSeriesData, loading: timeSeriesLoading } = useTimeSeriesFetch(
    activeDescriptor, activeChartType, selectedLevel, timeSeriesFeatureCode, activeBreakdownId,
  );

  const election = useElectionDerivedData({
    electionResult, filteredElectionResult, subElectionResult,
    activeParty, activeChartType, selectedLevel, effectiveLan,
    activeDescriptor, datasetResult,
  });
  const {
    partyShareData, partyChoroplethValues, tooltipData, legendData,
    partyRankingResult, rankingColorFn, rankingRowMeta,
    subElectionTooltip, partyColorOverrides,
  } = election;

  useMapKeyboardNavigation(
    selectedFeature, selectedLevel, scalarResult,
    goToLevel, setSelectedFeature,
    drillStack, setDrillStack,
  );

  const handleReset = () => {
    setDrillStack([]);
    goToLevel('Region');
    setActiveView('map');
    setActiveChartType('bar');
    setFilterEnabled(false);
    setFilterCriteria([]);
    userDismissedPanel.current = false;
    setIsPanelOpen(false);
    setMobileSidebarOpen(false);
    setActiveParty(null);
    setMapResetToken(t => t + 1);
  };

  // Breadcrumb root: deselect and zoom out, but keep dataset, view, level and filters.
  const handleClearSelection = () => {
    setDrillStack([]);
    setSelectedFeature(null);
    setComparisonFeature(null);
    userDismissedPanel.current = false;
    setMapResetToken(t => t + 1);
  };

  // A level change replaces a dataset the new level does not have, and drops the filter
  // criteria, which are thresholds on that level's values. Both happen in the render that
  // changes the level (goToLevel), so no fetch is started for a pair that does not exist.
  levelChangeRef.current = (level) => {
    resetDatasetForLevel(level);
    setFilterCriteria([]);
  };
  // On mount, and when the list of datasets changes: make sure the dataset in use is one
  // the level has (a link without one, a Kolada figure that was unpinned).
  const selectedLevelRef = useRef(selectedLevel);
  selectedLevelRef.current = selectedLevel;
  useEffect(() => {
    resetDatasetForLevel(selectedLevelRef.current);
  }, [resetDatasetForLevel]);

  // Back / Forward: take on the state in the URL the browser went to.
  applyUrlRef.current = (values) => {
    const level = values.selectedLevel ?? 'Region';
    setDrillStack([]);
    goToLevel(level, values.selectedFeature, values.comparisonFeature);
    if (values.selectedDatasetId) { setSelectedDatasetId(values.selectedDatasetId); }
    if (values.selectedYear !== null) { setYear(values.selectedYear); }
    setActiveParty(values.activeParty);
    setActiveView(values.activeView ?? 'map');
    setActiveChartType(values.activeChartType ?? 'bar');
    setActiveBreakdownId(values.activeBreakdownId);
  };

  // Browser tab reflects what is on screen — useful in history and when several tabs are open.
  useEffect(() => {
    const parts = [selectedFeature?.label, activeDescriptor?.label, LEVEL_LABELS[selectedLevel], String(selectedYear)]
      .filter((p): p is string => !!p);
    document.title = `${parts.join(' · ')} – Rikskartan`;
  }, [selectedFeature, activeDescriptor, selectedLevel, selectedYear]);

  // Sync settled state → URL after every relevant state change.
  useEffect(() => {
    syncUrl({
      selectedLevel, selectedFeature, comparisonFeature,
      selectedDatasetId, selectedYear, activeParty,
      activeView, activeChartType, activeBreakdownId,
    });
  }, [
    syncUrl,
    selectedLevel, selectedFeature, comparisonFeature,
    selectedDatasetId, selectedYear, activeParty,
    activeView, activeChartType, activeBreakdownId,
  ]);

  // The dataset being explored, surfaced as the panel's first stat row. Only when
  // the panel's selection level matches the map level (sunburst drill can differ).
  const activeStatSource = useMemo((): ActiveStatSource | null => {
    if (!activeDescriptor || selectionLevel !== selectedLevel) { return null; }
    if (scalarResult) {
      return { datasetId: activeDescriptor.id, label: activeDescriptor.label, year: selectedYear, result: scalarResult };
    }
    // Party choropleth: the per-party share is the number on the map.
    if (activeParty && partyRankingResult && activeChartType !== 'party-ranking') {
      return { datasetId: activeDescriptor.id, label: PARTY_LABELS[activeParty] ?? activeParty, year: selectedYear, result: partyRankingResult };
    }
    return null;
  }, [activeDescriptor, selectionLevel, selectedLevel, scalarResult, activeParty, partyRankingResult, activeChartType, selectedYear]);

  // Color function for bivariate mode: maps (code) → 3×3 palette hex.
  const bivariateFn = useMemo(() => {
    if (!bivariateMode || !scalarResult || !bivariateYScalar) { return null; }
    return buildBivariateColorFn(scalarResult.values, bivariateYScalar.values);
  }, [bivariateMode, scalarResult, bivariateYScalar]);

  // Year slider lives in the context strip so it stays visible with the sidebar collapsed.
  // Most datasets have one year at RegSO/DeSO; one that says which years it has there gets the slider.
  const sliderYears = activeDescriptor ? yearsAt(activeDescriptor, selectedLevel) : [];
  const showYearSlider =
    sliderYears.length > 1 &&
    (!['RegSO', 'DeSO'].includes(selectedLevel) || !!activeDescriptor?.yearsByLevel?.[selectedLevel]);

  // Content-sized charts should shrink the render area to content height instead of filling.
  // Fill charts (sunburst, multiline, scatter) and the map still need the full-height flex container.
  // Charts whose SVG height is data-driven (not container-driven) get a content-sized render area —
  // the bg-neutral-50 card shrinks to content height and bg-background shows below as a clean terminus.
  // Only add a chart type here once it has been refactored to be truly content-sized.
  const isContentSized = activeView === 'profile' || (activeView === 'chart' && (
    activeChartType === 'diverging' ||
    activeChartType === 'bar' ||
    activeChartType === 'party-ranking' ||
    activeChartType === 'boxplot' ||
    activeChartType === 'election-bar' ||
    activeChartType === 'donut'
  ));

  return (
    <main className="flex h-screen overflow-hidden bg-background">
      <TopLoadingBar loading={loading || hierarchyLoading || timeSeriesLoading} />
      <Toaster />

      {/* Sidebar backdrop — visible below lg where sidebar is an overlay */}
      {mobileSidebarOpen && (
        <div
          className="md:hidden fixed top-11 inset-x-0 bottom-0 z-20 bg-black/30"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <MapSidebar
        selectedLevel={selectedLevel}
        onLevelChange={(l) => { if (l !== selectedLevel) { goToLevel(l); } setMobileSidebarOpen(false); }}
        selectedDatasetId={selectedDatasetId}
        onDatasetChange={(id) => { setSelectedDatasetId(id); setMobileSidebarOpen(false); }}
        onDatasetIntent={handleDatasetIntent}
        selectedBase={selectedBase}
        onBaseChange={changeBase}
        onReset={handleReset}
        desktopOpen={desktopSidebarOpen}
        mobileOpen={mobileSidebarOpen}
        onMobileClose={() => setMobileSidebarOpen(false)}
        filterEnabled={filterEnabled}
        filterCriteria={filterCriteria}
        fillOpacity={fillOpacity}
        onFillOpacityChange={setFillOpacity}
        extraDatasets={pinnedKolada.descriptors}
        onOpenKoladaBrowse={() => setKoladaBrowseOpen(true)}
        onOpenFilterPanel={() => setFilterPanelOpen(true)}
      />

      {/* ── Centre panel ─────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* View toggle bar */}
        <div className="flex items-stretch h-11 border-b border-neutral-200 px-3 bg-background flex-shrink-0">
          {/* Hamburger — below md only */}
          <button
            onClick={() => setMobileSidebarOpen(o => !o)}
            aria-label="Öppna meny"
            className="md:hidden flex items-center justify-center w-8 mr-1 text-neutral-500 hover:text-neutral-800 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {/* Sidebar toggle — md+ only */}
          <button
            onClick={() => setDesktopSidebarOpen(o => !o)}
            title={desktopSidebarOpen ? 'Dölj meny' : 'Visa meny'}
            className={[
              'hidden md:flex self-center mr-2 items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border',
              desktopSidebarOpen
                ? 'bg-brand-50 border-brand-200 text-brand-600'
                : 'bg-background border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700',
            ].join(' ')}
          >
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
              <line x1="5.5" y1="1.5" x2="5.5" y2="14.5" />
            </svg>
            <span className="hidden lg:inline">Meny</span>
          </button>

          {/* View tabs. The one part of the bar that gives way: on a narrow screen it
              scrolls sideways, and the controls to its right stay on screen. */}
          <div className="flex items-stretch min-w-0 overflow-x-auto overflow-y-hidden no-scrollbar">
          {ALL_VIEWS.map(({ key, label }, index) => {
            const supported = (key === 'profile' && selectedLevel !== 'Country') || availableViews.includes(key);
            return (
              <Fragment key={key}>
                {index > 0 && <span className="h-4 w-px bg-neutral-200 self-center flex-shrink-0" />}
                <button
                  onClick={() => { if (supported) { setActiveView(key); } }}
                  disabled={!supported}
                  className={[
                    'px-2 sm:px-3 text-sm font-medium transition-colors border-b-2 whitespace-nowrap',
                    !supported
                      ? 'text-neutral-300 border-transparent cursor-not-allowed'
                      : activeView === key
                        ? 'text-brand-600 border-brand-500'
                        : 'text-neutral-500 border-transparent hover:text-neutral-800 hover:border-neutral-300',
                  ].join(' ')}
                >
                  {label}
                </button>
              </Fragment>
            );
          })}
          </div>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Source attribution */}
          {activeDescriptor?.source && (
            <span className="hidden lg:flex flex-shrink-0 items-center self-center mr-2 px-2 py-0.5 rounded bg-neutral-100 text-2xs text-neutral-500 whitespace-nowrap">
              Källa: {activeDescriptor.sourceByLevel?.[selectedLevel] ?? activeDescriptor.source}
            </span>
          )}

          {/* Party selector */}
          {electionResult && (activeView === 'map' || activeChartType === 'party-ranking') && (
            <div className="flex flex-shrink-0 items-center gap-2 self-center pl-2 sm:pl-3 border-l border-neutral-200">
              <SectionLabel className="hidden lg:inline">Parti</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={activeParty ?? ''}
                onChange={val => setActiveParty(val || null)}
                options={[
                  { value: '', label: 'Vinnare' },
                  ...PARTY_CODES.map(p => ({ value: p, label: PARTY_LABELS[p] ?? p })),
                ]}
              />
            </div>
          )}

          {/* Bivariate toggle */}
          {activeView === 'map' && scalarResult && !electionResult && (
            <div className="hidden md:flex flex-shrink-0 items-center self-center pl-3 border-l border-neutral-200">
              <button
                onClick={() => setBivariateMode(m => !m)}
                title={bivariateMode ? 'Visa en variabel' : 'Visa två variabler på kartan (bivariat)'}
                className={[
                  'flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border',
                  bivariateMode
                    ? 'bg-alt-50 border-alt-200 text-alt-700'
                    : 'bg-background border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700',
                ].join(' ')}
              >
                Två variabler
              </button>
            </div>
          )}

          {/* Interaction help: mouse and keyboard gestures, so not on a phone */}
          <div className="relative hidden sm:block flex-shrink-0 self-center ml-3">
            <button
              onClick={() => setShortcutsOpen(o => !o)}
              aria-label="Så här navigerar du"
              aria-expanded={shortcutsOpen}
              title="Så här navigerar du"
              className={[
                'flex items-center justify-center w-7 h-7 rounded-lg transition-colors border',
                shortcutsOpen
                  ? 'bg-brand-50 border-brand-200 text-brand-600'
                  : 'bg-background border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700',
              ].join(' ')}
            >
              <CircleHelp className="w-4 h-4" strokeWidth={1.75} />
            </button>
            {shortcutsOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setShortcutsOpen(false)} />
                <div className="absolute right-0 top-full mt-2 z-40 w-72 bg-background rounded-xl shadow-xl border border-neutral-200 p-3">
                  <SectionLabel className="block mb-2">Så här navigerar du</SectionLabel>
                  <dl className="space-y-1.5 text-xs">
                    {[
                      ['Klick',                    'Välj område'],
                      ['Skift + klick',            'Jämför med det valda området'],
                      ['Dubbelklick på delområde', 'Gå ner en nivå'],
                      ['Esc',                      'Gå upp en nivå, eller avmarkera'],
                      ['Skift + Enter i sökfältet', 'Lägg till träffen som jämförelse'],
                      ['Reglaget År',              'Byt år utan att tappa urvalet'],
                    ].map(([key, what]) => (
                      <div key={key} className="flex items-baseline gap-2">
                        <dt className="flex-shrink-0 font-mono text-2xs text-neutral-700 bg-neutral-100 rounded px-1.5 py-0.5 whitespace-nowrap">{key}</dt>
                        <dd className="text-neutral-500">{what}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </>
            )}
          </div>

          {/* Light or dark */}
          <button
            onClick={toggleDarkMode}
            aria-label={isDark ? 'Byt till ljust läge' : 'Byt till mörkt läge'}
            title={isDark ? 'Ljust läge' : 'Mörkt läge'}
            className="self-center flex-shrink-0 ml-2 flex items-center justify-center w-7 h-7 rounded-lg transition-colors border bg-background border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700"
          >
            {isDark ? <Sun className="w-4 h-4" strokeWidth={1.75} /> : <Moon className="w-4 h-4" strokeWidth={1.75} />}
          </button>

          {/* Panel toggle */}
          <button
            onClick={() => {
              const opening = !isPanelOpen;
              userDismissedPanel.current = !opening;
              setIsPanelOpen(opening);
            }}
            title={isPanelOpen ? 'Dölj panel' : 'Visa panel'}
            className={[
              'self-center flex-shrink-0 ml-2 sm:ml-3 flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors border',
              isPanelOpen
                ? 'bg-brand-50 border-brand-200 text-brand-600'
                : 'bg-background border-neutral-200 text-neutral-500 hover:bg-neutral-50 hover:text-neutral-700',
            ].join(' ')}
          >
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
              <line x1="10.5" y1="1.5" x2="10.5" y2="14.5" />
            </svg>
            <span className="hidden sm:inline">
              {isPanelOpen
                ? 'Panel'
                : selectedFeature
                  ? comparisonFeature
                    ? `${selectedFeature.label} +1`
                    : selectedFeature.label
                  : 'Panel'}
            </span>
          </button>
        </div>

        {/* Context strip — always visible: where am I (breadcrumb) + what am I looking at (dataset · level · year) */}
        <div className="h-9 flex items-center px-3 border-b border-neutral-100 bg-background flex-shrink-0 text-xs gap-2">
          <div className="flex items-center gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar">
            {selectedFeature ? (
              <button onClick={handleClearSelection} className="text-brand-600 hover:text-brand-800 transition-colors whitespace-nowrap" title="Avmarkera och zooma ut">
                Sverige
              </button>
            ) : (
              <span className="text-neutral-700 font-medium whitespace-nowrap">Sverige</span>
            )}
            {selectedFeature && breadcrumbAncestors.map(entry => (
              <span key={`${entry.level}-${entry.code}`} className="hidden sm:flex items-center gap-1">
                <span className="text-neutral-300 mx-0.5">›</span>
                <button
                  onClick={() => handleBreadcrumbGoto(entry.code, entry.label, entry.level)}
                  className="text-brand-600 hover:text-brand-800 transition-colors whitespace-nowrap max-w-[9rem] truncate"
                  title={entry.label}
                >
                  {entry.label}
                </button>
              </span>
            ))}
            {selectedFeature && (
              <span className="flex items-center gap-1">
                <span className="text-neutral-300 mx-0.5">›</span>
                <span className="text-neutral-700 font-medium whitespace-nowrap max-w-[10rem] truncate" title={selectedFeature.label}>
                  {selectedFeature.label}
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            {activeDescriptor && (
              <span className="hidden sm:inline text-neutral-500 whitespace-nowrap">
                <span className="text-neutral-700 font-medium">{activeDescriptor.label}</span>
                {' · '}{LEVEL_LABELS[selectedLevel]}
                {!showYearSlider && ` · ${displayYear}`}
              </span>
            )}
            {showYearSlider && activeDescriptor && (
              <div className="flex items-center gap-2 sm:pl-3 sm:border-l sm:border-neutral-200">
                <SectionLabel className="hidden md:inline">År</SectionLabel>
                <div className="w-28 sm:w-40">
                  <YearSlider
                    compact
                    years={sliderYears.map(String)}
                    selectedYear={String(displayYear)}
                    onYearChange={y => handleYearChange(Number(y))}
                  />
                </div>
                <span className="text-xs font-semibold text-neutral-700 tabular-nums w-8 text-right">{displayYear}</span>
              </div>
            )}
          </div>
        </div>

        {/* Main view area */}
        <div className={`flex-1 flex min-h-0 relative ${isContentSized ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'}`}>
          <div className={`flex-1 flex flex-col min-h-0 min-w-0 ${isContentSized ? '' : 'overflow-hidden'}`}>
          {/* Chart type sub-selector */}
          {activeView === 'chart' && availableChartTypes.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-b border-neutral-100 flex-shrink-0">
              {availableChartTypes.map(ct => (
                <button
                  key={ct}
                  onClick={() => setActiveChartType(ct)}
                  className={[
                    'px-3 py-1 rounded-full text-xs font-medium transition-colors',
                    activeChartType === ct
                      ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200'
                      : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700',
                  ].join(' ')}
                >
                  {CHART_TYPE_LABELS[ct]}
                </button>
              ))}
              {activeDescriptor?.breakdownOptions && activeDescriptor.breakdownOptions.length > 1 && (activeChartType === 'donut' || activeChartType === 'multiline') && (
                <>
                  <span className="w-px h-4 bg-neutral-200 mx-1" />
                  <Dropdown
                    value={activeBreakdownId ?? activeDescriptor.defaultBreakdownId ?? activeDescriptor.breakdownOptions[0].id}
                    onChange={setActiveBreakdownId}
                    options={activeDescriptor.breakdownOptions.map(o => ({ value: o.id, label: o.label }))}
                    inputSize="sm"
                  />
                </>
              )}
            </div>
          )}

          {/* Area selector for multiline election time series at Region/Municipality level */}
          {activeView === 'chart' && needsMultilineAreaFilter && (
            <div className="flex items-center gap-3 px-4 py-2 border-b border-neutral-100 bg-neutral-50 flex-shrink-0">
              <SectionLabel className="whitespace-nowrap">Län</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={effectiveMultilineLan ?? ''}
                onChange={code => {
                  if (selectedLevel === 'Region') {
                    setSelectedFeature({ code, label: COUNTY_NAMES[code] ?? code });
                  } else {
                    setSelectedLan(code);
                  }
                }}
                options={availableMultilineLans.map(({ code, name }) => ({ value: code, label: name }))}
              />
              {selectedLevel === 'Municipality' && (
                <>
                  <SectionLabel className="whitespace-nowrap ml-2">Kommun</SectionLabel>
                  <Dropdown
                    inputSize="sm"
                    value={effectiveMultilineMuni ?? ''}
                    onChange={code => {
                      const name = electionResult?.labels[code] ?? code;
                      setSelectedFeature({ code, label: name });
                    }}
                    options={availableMultilineMunis.map(({ code, name }) => ({ value: code, label: name }))}
                  />
                </>
              )}
            </div>
          )}

          {/* Lan / Municipality filter */}
          {activeView === 'chart' && needsLanFilter && (
            <div className="flex items-center gap-3 px-4 py-2 border-b border-neutral-100 bg-neutral-50 flex-shrink-0">
              <SectionLabel className="whitespace-nowrap">Län</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={effectiveLan ?? ''}
                onChange={code => setSelectedLan(code || null)}
                options={availableLans.map(({ code, name }) => ({ value: code, label: name }))}
              />
              {needsMuniFilter && (
                <>
                  <SectionLabel className="whitespace-nowrap ml-2">Kommun</SectionLabel>
                  <Dropdown
                    inputSize="sm"
                    value={effectiveMuni ?? ''}
                    onChange={code => setSelectedMuni(code || null)}
                    options={availableMunis.map(({ code, name }) => ({ value: code, label: name }))}
                  />
                </>
              )}
            </div>
          )}

          {/* Y-axis dataset selector for bivariate map */}
          {activeView === 'map' && bivariateMode && bivariateDatasets.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2 border-b border-neutral-100 bg-alt-50/60 flex-shrink-0">
              <label className="text-xs font-semibold uppercase tracking-wider text-alt-500 whitespace-nowrap">Y-axel</label>
              <Dropdown
                inputSize="sm"
                value={bivariateYDatasetId ?? ''}
                onChange={val => setBivariateYDatasetId(val || null)}
                options={bivariateDatasets.map(d => ({ value: d.id, label: d.label }))}
              />
            </div>
          )}

          {/* Y-axis dataset selector for scatter chart */}
          {activeView === 'chart' && activeChartType === 'scatter' && scatterableDatasets.length > 0 && (
            <div className="flex items-center gap-3 px-4 py-2 border-b border-neutral-100 bg-neutral-50 flex-shrink-0">
              <SectionLabel className="whitespace-nowrap">Y-axel</SectionLabel>
              <Dropdown
                inputSize="sm"
                value={scatterYDatasetId ?? ''}
                onChange={val => setScatterYDatasetId(val || null)}
                options={scatterableDatasets.map(d => ({ value: d.id, label: d.label }))}
              />
            </div>
          )}

            <div className={`relative min-w-0 bg-neutral-50 ${isContentSized ? '' : 'flex-1 overflow-hidden'}`} style={{ isolation: 'isolate' }}>
              <Suspense fallback={<Spinner />}>
                {activeView === 'map' && (
                  <MapView
                    adminLevel={selectedLevel}
                    selectedBase={selectedBase}
                    choroplethData={partyChoroplethValues ?? scalarResult?.values ?? null}
                    colorScale={bivariateFn ? null : colorScale}
                    mapColorFn={bivariateFn ?? mapColorFn}
                    tooltipData={tooltipData}
                    featureLabels={resultLabels}
                    // Nationell draws no boundaries, so it has no label property.
                    featureLabelProperty={isMapLevel(selectedLevel) ? FEATURE_LABEL_PROP[selectedLevel] : ''}
                    featureParentProperty={FEATURE_PARENT_PROP[selectedLevel]}
                    unit={activeParty ? '%' : (datasetResult?.unit ?? '')}
                    subChoroplethData={subScalarResult?.values ?? null}
                    subTooltipData={subElectionTooltip}
                    resetToken={mapResetToken}
                    selectedFeature={selectedFeature}
                    onFeatureSelect={selectFeature}
                    onDrillDown={handleDrillDown}
                    comparisonFeature={comparisonFeature}
                    onComparisonSelect={handleComparisonSelect}
                    matchingAreas={matchingAreas}
                    fillOpacity={fillOpacity}
                  />
                )}
              </Suspense>

              {activeView === 'map' && bivariateFn && activeDescriptor && bivariateYDescriptor && (
                <div className="absolute bottom-4 right-4 z-10 bg-background/90 backdrop-blur-sm rounded-lg shadow-sm border border-neutral-200/60 p-2.5 pointer-events-none">
                  <BivariateMapLegend
                    xLabel={`${activeDescriptor.label}${scalarResult?.unit ? ` (${scalarResult.unit})` : ''}`}
                    yLabel={`${bivariateYDescriptor.label}${bivariateYScalar?.unit ? ` (${bivariateYScalar.unit})` : ''}`}
                  />
                </div>
              )}
              {activeView === 'map' && !bivariateFn && legendData && (
                <div className="absolute bottom-4 right-4 z-10 bg-background/90 backdrop-blur-sm rounded-lg shadow-sm border border-neutral-200/60 p-2.5 pointer-events-none">
                  <MapLegend data={legendData} legend={colorLegend} level={selectedLevel} year={selectedYear} />
                </div>
              )}

              <Suspense fallback={<Spinner />}>
                {activeView === 'chart' && activeChartType === 'bar' && scalarResult && (
                  <div className="w-full p-6">
                    <RankedBarChart data={scalarResult} colorScale={colorScale} selectedFeature={selectedFeature} onFeatureSelect={selectFeature} comparisonFeature={comparisonFeature} onComparisonSelect={handleComparisonSelect} matchingAreas={matchingAreas} />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'histogram' && scalarResult && (
                  <div className="w-full h-full p-6">
                    <Histogram data={scalarResult} colorScale={colorScale} />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'diverging' && filteredForDiverging && (
                  <div className="w-full p-6">
                    <DivergingBarChart data={filteredForDiverging} selectedFeature={selectedFeature} onFeatureSelect={selectFeature} comparisonFeature={comparisonFeature} onComparisonSelect={handleComparisonSelect} />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'election-bar' && partyShareData && (
                  <div className="w-full p-6">
                    <ShareBarChart
                      data={partyShareData}
                      sort="none"
                      selectedCode={selectedFeature?.code ?? null}
                      onSelect={selectFeature}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'share-bar' && categoricalResult && (
                  <div className="w-full p-6">
                    <ShareBarChart data={categoricalResult} />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'donut' && donutResult && (
                  <div className="w-full p-4 flex justify-center">
                    <DonutChart
                      items={donutResult.items}
                      size={160}
                      holeRatio={22 / 48}
                      legendPosition="right"
                      showCount
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'sunburst' && hierarchyData && (
                  <div className="w-full h-full p-4">
                    <SunburstWithBar
                      root={hierarchyData}
                      unit={datasetResult?.unit ?? ''}
                      label={activeDescriptor?.label ?? ''}
                      onFeatureSelect={activeDescriptor?.sunburstDepthToLevel ? handleFeatureSelect : undefined}
                      onComparisonSelect={activeDescriptor?.sunburstDepthToLevel ? handleComparisonSelect : undefined}
                      depthToLevel={activeDescriptor?.sunburstDepthToLevel}
                      onSelectionLevelChange={activeDescriptor?.sunburstDepthToLevel ? setSelectionLevel : undefined}
                      initialCode={selectedFeature?.code ?? undefined}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'sunburst' && !hierarchyData && hierarchyLoading && (
                  <Spinner />
                )}
                {activeView === 'chart' && activeChartType === 'multiline' && timeSeriesData && (
                  <div className="w-full h-full p-4">
                    <MultiLineChart
                      data={timeSeriesData}
                      label={timeSeriesFeatureCode
                        ? (COUNTY_NAMES[timeSeriesFeatureCode] ?? electionResult?.labels[timeSeriesFeatureCode] ?? selectedFeature?.label ?? activeDescriptor?.label)
                        : (activeDescriptor?.breakdownOptions?.find(o => o.id === activeBreakdownId)?.timeSeriesLabel
                            ?? activeDescriptor?.timeSeriesLabel ?? activeDescriptor?.label)}
                      unit={activeDescriptor?.timeSeriesUnit}
                      colorOverrides={partyColorOverrides}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'party-ranking' && partyRankingResult && (
                  <div className="w-full p-6">
                    <RankedBarChart
                      data={partyRankingResult}
                      colorScale={activeParty ? colorScale : null}
                      colorFn={rankingColorFn}
                      rowMeta={rankingRowMeta}
                      selectedFeature={selectedFeature}
                      onFeatureSelect={selectFeature}
                      comparisonFeature={comparisonFeature}
                      onComparisonSelect={handleComparisonSelect}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'scatter' && scalarResult && scatterYScalar && (
                  <div className="w-full h-full p-4">
                    <ScatterPlot
                      xData={scalarResult}
                      yData={scatterYScalar}
                      selectedFeature={selectedFeature}
                      onFeatureSelect={selectFeature}
                      comparisonFeature={comparisonFeature}
                      onComparisonSelect={handleComparisonSelect}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'boxplot' && scalarResult && (
                  <div className="w-full p-6">
                    <BoxPlot
                      data={scalarResult}
                      colorScale={colorScale}
                      selectedFeature={selectedFeature}
                    />
                  </div>
                )}
                {activeView === 'chart' && activeChartType === 'multiline' && !timeSeriesData && timeSeriesLoading && (
                  <Spinner />
                )}
                {activeView === 'chart' && activeChartType !== 'sunburst' && activeChartType !== 'diverging' && activeChartType !== 'multiline' && activeChartType !== 'election-bar' && activeChartType !== 'party-ranking' && activeChartType !== 'scatter' && activeChartType !== 'boxplot' && activeChartType !== 'donut' && !datasetResult && (
                  <div className="flex items-center justify-center h-full text-neutral-400 text-sm">
                    Välj ett dataset för att visa diagram.
                  </div>
                )}
              </Suspense>

              {activeView === 'table' && scalarResult && (
                <div className="w-full h-full p-6">
                  <DatasetTable data={scalarResult} selectedFeature={selectedFeature} onFeatureSelect={selectFeature} comparisonFeature={comparisonFeature} onComparisonSelect={handleComparisonSelect} matchingAreas={matchingAreas} />
                </div>
              )}
              {activeView === 'table' && electionResult && (
                <div className="w-full h-full p-6">
                  <ElectionTable data={electionResult} selectedFeature={selectedFeature} onFeatureSelect={selectFeature} />
                </div>
              )}
              {activeView === 'table' && !datasetResult && (
                <div className="flex items-center justify-center h-full text-neutral-400 text-sm">
                  Välj ett dataset för att visa tabell.
                </div>
              )}

              {activeView === 'profile' && (
                <FeatureProfile selectedFeature={selectedFeature} comparisonFeature={comparisonFeature} adminLevel={selectionLevel} />
              )}
            </div>
          </div>

          {/* Backdrop: dims map when panel overlays it at sm–lg */}
          {isPanelOpen && (
            <div
              className="hidden sm:block md:hidden absolute inset-0 z-10 bg-black/20 transition-opacity duration-300"
              onClick={() => { userDismissedPanel.current = true; setIsPanelOpen(false); }}
            />
          )}
          <SelectionPanel
            selectedFeature={selectedFeature}
            adminLevel={selectionLevel}
            activeStat={activeStatSource}
            onOpenProfile={selectedLevel !== 'Country' && activeView !== 'profile' ? () => setActiveView('profile') : undefined}
            comparePickMode={comparePickMode}
            onCompareRequest={() => setComparePickMode(true)}
            onCancelCompare={() => setComparePickMode(false)}
            isOpen={isPanelOpen}
            onClose={() => { userDismissedPanel.current = true; setIsPanelOpen(false); }}
            comparisonFeature={comparisonFeature}
            onClearComparison={() => { setComparisonFeature(null); setSelectedFeature(null); userDismissedPanel.current = false; setIsPanelOpen(false); }}
            searchItems={searchItems}
            onSearchSelect={(item) => {
              // Infer the correct selectionLevel from the code so the panel
              // fetches at the right admin level (e.g. municipality codes appear
              // in election results at Country level).
              if (/^\d{4}$/.test(item.code))      { setSelectionLevel('Municipality'); }
              else if (/^\d{2}$/.test(item.code)) { setSelectionLevel('Region'); }
              selectFeature(item);
            }}
            onSearchComparisonSelect={(item) => {
              if (/^\d{4}$/.test(item.code))      { setSelectionLevel('Municipality'); }
              else if (/^\d{2}$/.test(item.code)) { setSelectionLevel('Region'); }
              handleComparisonSelect(item);
            }}
          />
        </div>
      </div>

      <KoladaBrowsePanel
        open={koladaBrowseOpen}
        onClose={() => setKoladaBrowseOpen(false)}
        pinnedKpiIds={pinnedKolada.pinnedKpiIds}
        pinnedConfigs={pinnedKolada.configs}
        onPin={pinnedKolada.pin}
        onUnpin={pinnedKolada.unpin}
      />

      <FilterBrowsePanel
        open={filterPanelOpen}
        onClose={() => setFilterPanelOpen(false)}
        selectedLevel={selectedLevel}
        filterEnabled={filterEnabled}
        onFilterEnabledChange={setFilterEnabled}
        criteria={filterCriteria}
        onCriteriaChange={setFilterCriteria}
        sortedValues={filterSortedValues}
        matchingCount={filterMatchingCount}
        loading={filterLoading}
      />
    </main>
  );
}
