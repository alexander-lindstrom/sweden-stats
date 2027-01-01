import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FeatureProfile } from '@/components/profile/FeatureProfile';
import { MapSidebar } from '@/components/map/MapSidebar';
import { KoladaBrowsePanel } from '@/components/map/KoladaBrowsePanel';
import { SelectionPanel, type ActiveStatSource } from '@/components/map/SelectionPanel';
import { type BaseMapKey, FILL_OVER_IMAGERY } from '@/components/map/BaseMaps';
import { TopLoadingBar } from '@/components/ui/TopLoadingBar';
import { Toaster } from '@/components/ui/Toaster';
import type { AdminLevel, SelectedFeature } from '@/datasets/types';
import { carryToLevel, criterionDatasets, placed, UPPER_HALF, type Criterion } from '@/datasets/criteria';
import { showToast } from '@/components/ui/toast';
import { DATASETS } from '@/datasets/registry';
import { isCached, isHierarchyCached } from '@/datasets/cache';
import { ADMIN_LEVELS, LEVEL_LABELS } from '@/datasets/adminLevels';
import { PARTY_LABELS } from '@/datasets/parties';
import { usePinnedKolada } from '@/hooks/usePinnedKolada';
import type { KoladaDescriptorConfig } from '@/datasets/kolada/factory';
import { useUrlState, type UrlInitialValues } from '@/hooks/useUrlState';
import { useNavigationState } from '@/hooks/useNavigationState';
import { useDatasetState } from '@/hooks/useDatasetState';
import { useViewState } from '@/hooks/useViewState';
import { useBreakdown } from '@/hooks/useBreakdown';
import { usePageData } from '@/hooks/usePageData';
import { useMapKeyboardNavigation } from '@/hooks/useMapKeyboardNavigation';
import { Toolbar } from './map/Toolbar';
import { ContextStrip } from './map/ContextStrip';
import { ViewControls } from './map/ViewControls';
import { MapStage } from './map/MapStage';
import { ChartStage } from './map/ChartStage';
import { TableStage } from './map/TableStage';
import { CHARTS, isContentSized, type ChartContext } from './map/charts';

const NO_CRITERIA: Criterion[] = [];
const NO_YEARS: number[] = [];

/**
 * The whole app: what the user has chosen (state, in the hooks below), what that
 * fetches (usePageData), and the parts that show it (the sidebar, and under pages/map/
 * the toolbar, the context strip, the view's controls and one stage per view).
 */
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
  const closeKoladaBrowse = useCallback(() => setKoladaBrowseOpen(false), []);
  const [mapResetToken,       setMapResetToken]       = useState(0);
  const [selectedBase,        setSelectedBase]        = useState<BaseMapKey>('None');
  const [fillOpacity,         setFillOpacity]         = useState(1.0);
  // The imagery has to show through the data; without it the colours are the legend's again.
  const changeBase = useCallback((base: BaseMapKey) => {
    setSelectedBase(base);
    setFillOpacity(base === 'None' ? 1 : FILL_OVER_IMAGERY);
  }, []);
  /** "Jämför" was pressed: the next selection anywhere becomes the comparison area. */
  const [comparePickMode,     setComparePickMode]     = useState(false);

  // ── Urval: the ranges the areas are narrowed by ────────────────────────
  // Off, the criteria are kept, so the toolbar's button brings the same urval back.
  const [criteria,         setCriteria]         = useState<Criterion[]>(initialValues.criteria);
  const [urvalOn,          setUrvalOn]          = useState(initialValues.criteria.length > 0);
  /** The dataset of the criterion whose range is open for editing. */
  const [editingCriterion, setEditingCriterion] = useState<string | null>(null);
  // The URL follows a moment behind: a handle being dragged is not written at every step.
  const [urlCriteria,      setUrlCriteria]      = useState(criteria);
  useEffect(() => {
    const timer = window.setTimeout(() => setUrlCriteria(criteria), 300);
    return () => window.clearTimeout(timer);
  }, [criteria]);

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

  // ── Dataset (year, party, descriptor) ─────────────────────────────────
  // Whether a year of the dataset on screen is here already, so that a picked year can
  // be shown without a rest. Filled in further down, once the breakdown and the chart
  // type exist.
  const yearCachedRef = useRef<(year: number) => boolean>(() => false);
  const isYearCached  = useCallback((year: number) => yearCachedRef.current(year), []);

  const ds = useDatasetState(
    {
      selectedDatasetId: initialValues.selectedDatasetId ?? undefined,
      selectedYear:      initialValues.selectedYear      ?? undefined,
      activeParty:       initialValues.activeParty       ?? undefined,
    },
    allDatasets,
    selectedLevel,
    isYearCached,
  );
  const {
    selectedDatasetId, setSelectedDatasetId,
    years, selectedYear, setYear,
    displayYear, snappedFrom, wishedYear, linkYear,
    handleYearChange,
    activeParty, setActiveParty,
    activeDescriptor,
    resetDatasetForLevel,
  } = ds;

  // ── View / chart type / bivariate / scatter ────────────────────────────
  // An election has no one figure per area to narrow: the urval steps aside, and is
  // back at a press of its button.
  const onElectionDataset = useCallback(() => {
    setUrvalOn(false);
    setEditingCriterion(null);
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
  const { activeView, setActiveView, activeChartType, setActiveChartType } = view;

  // The profile view relies on the panel for search and the numbers, so make
  // sure it is visible when the user switches there.
  useEffect(() => {
    if (activeView === 'profile') {
      userDismissedPanel.current = false;
      setIsPanelOpen(true);
    }
  }, [activeView, userDismissedPanel]);

  // ── Breakdown dimension (e.g. consumer category vs fuel type) ────────
  const [activeBreakdownId, setActiveBreakdownId] = useBreakdown(activeDescriptor, initialValues.activeBreakdownId ?? null);

  // The sunburst is drawn from the hierarchy, which is fetched and kept apart from the result.
  yearCachedRef.current = (year) =>
    !!activeDescriptor
    && isCached(activeDescriptor.id, selectedLevel, year, activeBreakdownId ?? undefined)
    && (activeChartType !== 'sunburst' || !activeDescriptor.fetchHierarchy || isHierarchyCached(activeDescriptor.id, year));

  // ── Data: what all of the above fetches, and what is derived from it ──
  const data = usePageData({
    allDatasets, selectedLevel, selectionLevel, selectedFeature, selectedLan, selectedMuni,
    selectedDatasetId, selectedYear, wishedYear, activeParty, activeDescriptor, activeChartType, activeBreakdownId,
    scatterYDatasetId:   view.scatterYDatasetId,
    bivariateMode:       view.bivariateMode,
    bivariateYDatasetId: view.bivariateYDatasetId,
    criteria, urvalOn,
  });
  const { scalarResult } = data;
  const { partyRankingResult } = data.election;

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
    setUrvalOn(false);
    setCriteria([]);
    setEditingCriterion(null);
    userDismissedPanel.current = false;
    setIsPanelOpen(false);
    setMobileSidebarOpen(false);
    setActiveParty(null);
    // No wish: every dataset is back at its latest year.
    setYear(null);
    setMapResetToken(t => t + 1);
  };

  // Breadcrumb root: deselect and zoom out, but keep dataset, view, level and urval.
  const handleClearSelection = () => {
    setDrillStack([]);
    setSelectedFeature(null);
    setComparisonFeature(null);
    userDismissedPanel.current = false;
    setMapResetToken(t => t + 1);
  };

  // Shows a dataset. If the level on screen does not have it, the page goes to the
  // nearest level that does (from Län to Kommun for an indicator only municipalities have).
  const showDataset = (id: string, levels?: AdminLevel[]) => {
    levels ??= allDatasets.find(d => d.id === id)?.supportedLevels;
    if (levels && levels.length > 0 && !levels.includes(selectedLevel)) {
      const distance = (level: AdminLevel) => Math.abs(ADMIN_LEVELS.indexOf(level) - ADMIN_LEVELS.indexOf(selectedLevel));
      setDrillStack([]);
      goToLevel([...levels].sort((a, b) => distance(a) - distance(b))[0]);
    }
    // After goToLevel, which picks the level's first dataset when it does not know this one yet.
    setSelectedDatasetId(id);
  };

  // An indicator added from the catalogue is shown at once, so the reader sees where
  // it went: on the map, and selected in the sidebar's Egna, which opens, at a level
  // it has. The catalogue stays open beside them for the next one.
  const addKolada = (cfg: KoladaDescriptorConfig) => {
    pinnedKolada.pin(cfg);
    showDataset(cfg.id, cfg.supportedLevels);
  };

  const togglePanel = () => {
    const opening = !isPanelOpen;
    userDismissedPanel.current = !opening;
    setIsPanelOpen(opening);
  };
  const dismissPanel = () => { userDismissedPanel.current = true; setIsPanelOpen(false); };

  // ── Urval: what the toolbar's button and the row do ───────────────────
  const urvalDatasets = useMemo(() => criterionDatasets(allDatasets, selectedLevel), [allDatasets, selectedLevel]);
  // Where there are areas to narrow: not for an election, the profile of one area, or a chart of something else.
  const urvalApplies  = urvalDatasets.length > 0 && activeDescriptor?.group !== 'val'
    && activeView !== 'profile' && (activeView !== 'chart' || !!CHARTS[activeChartType].perArea);

  // A new criterion is on the dataset on screen if it can be, and opens at once.
  const addCriterion = () => {
    const free = urvalDatasets.filter(d => !criteria.some(c => c.datasetId === d.id));
    const next = free.find(d => d.id === selectedDatasetId) ?? free[0];
    if (!next) { return; }
    setCriteria([...criteria.filter(c => urvalDatasets.some(d => d.id === c.datasetId)), { datasetId: next.id, min: null, max: null, place: UPPER_HALF }]);
    setEditingCriterion(next.id);
  };
  const changeCriteria = (next: Criterion[]) => {
    setCriteria(next);
    // Without a criterion there is no urval, and no row for it.
    if (next.length === 0) { setUrvalOn(false); setEditingCriterion(null); }
  };
  const toggleUrval = () => {
    setEditingCriterion(null);
    if (urvalOn) { setUrvalOn(false); return; }
    setUrvalOn(true);
    if (!criteria.some(c => urvalDatasets.some(d => d.id === c.datasetId))) { addCriterion(); }
  };

  // A criterion on a dataset the level does not have (a link from someone with another
  // Kolada indicator added, an indicator taken away) would wait for values for ever: it goes.
  useEffect(() => {
    if (selectedLevel === 'Country') { return; }
    const known = criteria.filter(c => urvalDatasets.some(d => d.id === c.datasetId));
    if (known.length === criteria.length) { return; }
    setCriteria(known);
    if (known.length === 0) { setUrvalOn(false); }
  }, [criteria, urvalDatasets, selectedLevel]);

  // A range that is still a share of the areas becomes bounds once its dataset's values are in.
  const urvalValues = data.urval.values;
  useEffect(() => {
    if (!criteria.some(c => c.place && urvalValues[c.datasetId])) { return; }
    setCriteria(criteria.map(c => (c.place && urvalValues[c.datasetId] ? placed(c, urvalValues[c.datasetId].sorted) : c)));
  }, [criteria, urvalValues]);

  // A level change replaces a dataset the new level does not have, and carries the
  // urval over: each range as the share of the areas it keeps, to be found again on the
  // new level's values. Both happen in the render that changes the level (goToLevel),
  // so no fetch is started for a pair that does not exist.
  levelChangeRef.current = (level) => {
    resetDatasetForLevel(level);
    if (level === selectedLevel) { return; }
    setEditingCriterion(null);
    // Off, the ranges are another level's values and nothing says what share they kept.
    if (!urvalOn) { setCriteria([]); return; }
    const { kept, dropped } = carryToLevel(
      criteria,
      Object.fromEntries(Object.entries(urvalValues).map(([id, v]) => [id, v.sorted])),
      // Nationell is one area: nothing is narrowed there, and nothing is lost on the way through.
      level === 'Country' ? allDatasets : criterionDatasets(allDatasets, level),
    );
    setCriteria(kept);
    if (kept.length === 0) { setUrvalOn(false); }
    if (dropped.length > 0) {
      const names = dropped.map(id => allDatasets.find(d => d.id === id)?.label ?? id).join(', ');
      showToast(`${names} finns inte på nivån ${LEVEL_LABELS[level]} och togs bort ur urvalet.`);
    }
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
    setEditingCriterion(null);
    setUrvalOn(values.criteria.length > 0);
    if (values.criteria.length > 0) { setCriteria(values.criteria); setUrlCriteria(values.criteria); }
  };

  // Browser tab reflects what is on screen — useful in history and when several tabs are open.
  useEffect(() => {
    // No year for a dataset that has none (KPI is every month there is).
    const year  = years.length > 0 ? String(selectedYear) : null;
    const parts = [selectedFeature?.label, activeDescriptor?.label, LEVEL_LABELS[selectedLevel], year]
      .filter((p): p is string => !!p);
    document.title = `${parts.join(' · ')} – Rikskartan`;
  }, [selectedFeature, activeDescriptor, selectedLevel, selectedYear, years]);

  // Sync settled state → URL after every relevant state change.
  useEffect(() => {
    syncUrl({
      selectedLevel, selectedFeature, comparisonFeature,
      // The year asked for, so that the link opens on it at a level or dataset that has it.
      selectedDatasetId, selectedYear: linkYear, activeParty,
      activeView, activeChartType, activeBreakdownId,
      criteria: urvalOn ? urlCriteria : NO_CRITERIA,
    });
  }, [
    syncUrl,
    selectedLevel, selectedFeature, comparisonFeature,
    selectedDatasetId, linkYear, activeParty,
    activeView, activeChartType, activeBreakdownId,
    urvalOn, urlCriteria,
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

  // A search hit says by its code which level it is at, so the panel fetches at the
  // right one (municipality codes appear in election results at Country level).
  const atLevelOfCode = (select: (item: SelectedFeature) => void) => (item: SelectedFeature) => {
    if (/^\d{4}$/.test(item.code))      { setSelectionLevel('Municipality'); }
    else if (/^\d{2}$/.test(item.code)) { setSelectionLevel('Region'); }
    select(item);
  };

  const chartContext: ChartContext = {
    data,
    descriptor:       activeDescriptor,
    selectedFeature,
    comparisonFeature,
    onSelect:         selectFeature,
    onSelectDirect:   handleFeatureSelect,
    onCompare:        handleComparisonSelect,
    onSelectionLevel: setSelectionLevel,
    activeParty,
    activeBreakdownId,
    year:             displayYear,
    onYearChange:     handleYearChange,
  };

  // A chart or profile that sizes itself gets a stage of its own height: the card ends
  // where the content does, and the page scrolls. The map and the charts that fill
  // their box need the full-height stage.
  const contentSized = isContentSized(activeView, activeChartType);

  return (
    <main className="flex h-screen overflow-hidden bg-background">
      <TopLoadingBar loading={data.loading || data.hierarchyLoading || data.timeSeriesLoading} />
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
        onDatasetIntent={data.handleDatasetIntent}
        selectedBase={selectedBase}
        onBaseChange={changeBase}
        onReset={handleReset}
        desktopOpen={desktopSidebarOpen}
        mobileOpen={mobileSidebarOpen}
        onMobileClose={() => setMobileSidebarOpen(false)}
        fillOpacity={fillOpacity}
        onFillOpacityChange={setFillOpacity}
        ownDatasets={pinnedKolada.descriptors}
        onRemoveOwn={(dataset) => { if (dataset.kpiId) { pinnedKolada.unpin(dataset.kpiId); } }}
        onAddOwn={() => { setKoladaBrowseOpen(open => !open); setMobileSidebarOpen(false); }}
        addOwnOpen={koladaBrowseOpen}
      />

      {/* The Kolada catalogue: a column beside the sidebar while it is open. */}
      <KoladaBrowsePanel
        open={koladaBrowseOpen}
        onClose={closeKoladaBrowse}
        pinnedConfigs={pinnedKolada.configs}
        selectedLevel={selectedLevel}
        selectedDatasetId={selectedDatasetId}
        onPin={addKolada}
        onUnpin={pinnedKolada.unpin}
        onShow={showDataset}
      />

      {/* ── Centre panel ─────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        <Toolbar
          level={selectedLevel}
          descriptor={activeDescriptor}
          view={view}
          data={data}
          activeParty={activeParty}
          onPartyChange={setActiveParty}
          desktopSidebarOpen={desktopSidebarOpen}
          onToggleDesktopSidebar={() => setDesktopSidebarOpen(o => !o)}
          onToggleMobileSidebar={() => setMobileSidebarOpen(o => !o)}
          isPanelOpen={isPanelOpen}
          onTogglePanel={togglePanel}
          selectedFeature={selectedFeature}
          comparisonFeature={comparisonFeature}
          urvalOn={urvalApplies ? urvalOn : null}
          onToggleUrval={toggleUrval}
        />

        <ContextStrip
          selectedFeature={selectedFeature}
          ancestors={breadcrumbAncestors}
          onClearSelection={handleClearSelection}
          onGoto={handleBreadcrumbGoto}
          descriptor={activeDescriptor}
          level={selectedLevel}
          years={activeView === 'profile' ? NO_YEARS : years}
          displayYear={displayYear}
          snappedFrom={snappedFrom}
          onYearChange={handleYearChange}
        />

        {/* Main view area. A view that sizes itself scrolls in its own column, so the panel beside it stays put. */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          <div className={`flex-1 flex flex-col min-h-0 min-w-0 ${contentSized ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'}`}>
            <ViewControls
              level={selectedLevel}
              descriptor={activeDescriptor}
              view={view}
              data={data}
              activeBreakdownId={activeBreakdownId}
              onBreakdownChange={setActiveBreakdownId}
              urval={urvalApplies && urvalOn ? {
                level: selectedLevel, criteria, datasets: urvalDatasets, onChange: changeCriteria, onAdd: addCriterion,
                editing: editingCriterion, onEditing: setEditingCriterion,
              } : null}
              onSelectFeature={setSelectedFeature}
              onLanChange={setSelectedLan}
              onMuniChange={setSelectedMuni}
            />

            {/* The stage: one view at a time. It fills the column even when its content is short. */}
            <div className={`relative min-w-0 bg-neutral-50 flex-1 ${contentSized ? '' : 'overflow-hidden'}`} style={{ isolation: 'isolate' }}>
              {activeView === 'map' && (
                <MapStage
                  data={data}
                  level={selectedLevel}
                  year={selectedYear}
                  descriptor={activeDescriptor}
                  bivariateYDescriptor={view.bivariateYDescriptor}
                  activeParty={activeParty}
                  selectedBase={selectedBase}
                  fillOpacity={fillOpacity}
                  resetToken={mapResetToken}
                  selectedFeature={selectedFeature}
                  comparisonFeature={comparisonFeature}
                  onSelect={selectFeature}
                  onCompare={handleComparisonSelect}
                  onDrillDown={handleDrillDown}
                />
              )}
              {activeView === 'chart' && <ChartStage type={activeChartType} context={chartContext} />}
              {activeView === 'table' && (
                <TableStage
                  data={data}
                  descriptor={activeDescriptor}
                  selectedFeature={selectedFeature}
                  comparisonFeature={comparisonFeature}
                  onSelect={selectFeature}
                  onCompare={handleComparisonSelect}
                />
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
              onClick={dismissPanel}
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
            onClose={dismissPanel}
            comparisonFeature={comparisonFeature}
            onClearComparison={() => { setComparisonFeature(null); setSelectedFeature(null); userDismissedPanel.current = false; setIsPanelOpen(false); }}
            searchItems={data.searchItems}
            onSearchSelect={atLevelOfCode(selectFeature)}
            onSearchComparisonSelect={atLevelOfCode(handleComparisonSelect)}
          />
        </div>
      </div>

    </main>
  );
}
