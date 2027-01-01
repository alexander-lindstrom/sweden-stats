import { lazy, type ReactNode } from 'react';
import type { AdminLevel, ChartType, DatasetDescriptor, SelectedFeature, ViewType } from '@/datasets/types';
import { COUNTY_NAMES } from '@/datasets/adminLevels';
import type { PageData } from '@/hooks/usePageData';
import { statedYear } from './statedYear';

const RankedBarChart    = lazy(() => import('@/components/visualizations/RankedBarChart').then(m => ({ default: m.RankedBarChart })));
const Histogram         = lazy(() => import('@/components/visualizations/Histogram').then(m => ({ default: m.Histogram })));
const DivergingBarChart = lazy(() => import('@/components/visualizations/DivergingBarChart').then(m => ({ default: m.DivergingBarChart })));
const SunburstWithBar   = lazy(() => import('@/components/visualizations/SunburstWithBar').then(m => ({ default: m.SunburstWithBar })));
const MultiLineChart    = lazy(() => import('@/components/visualizations/MultiLineChart').then(m => ({ default: m.MultiLineChart })));
const ShareBarChart     = lazy(() => import('@/components/visualizations/ShareBarChart').then(m => ({ default: m.ShareBarChart })));
const DonutChart        = lazy(() => import('@/components/visualizations/DonutChart').then(m => ({ default: m.DonutChart })));
const PartsOverTime     = lazy(() => import('@/components/visualizations/PartsOverTime').then(m => ({ default: m.PartsOverTime })));
const ScatterPlot       = lazy(() => import('@/components/visualizations/ScatterPlot').then(m => ({ default: m.ScatterPlot })));
const BoxPlot           = lazy(() => import('@/components/visualizations/BoxPlot').then(m => ({ default: m.BoxPlot })));

/** What a chart can draw from: the page's data and the selection it reads and changes. */
export interface ChartContext {
  data:              PageData;
  descriptor:        DatasetDescriptor | null;
  selectedFeature:   SelectedFeature | null;
  comparisonFeature: SelectedFeature | null;
  /** A click on an area: selects it, or picks the comparison while "Jämför" is armed. */
  onSelect:          (feature: SelectedFeature | null) => void;
  /** Selects whatever "Jämför" says (the sunburst, which moves between levels itself). */
  onSelectDirect:    (feature: SelectedFeature | null) => void;
  onCompare:         (feature: SelectedFeature | null) => void;
  onSelectionLevel:  (level: AdminLevel) => void;
  activeParty:       string | null;
  activeBreakdownId: string | null;
  /** The page's year, and a chart's way to change it (a click on a year in a time series). */
  year:              number;
  onYearChange:      (year: number) => void;
}

interface ChartDefinition {
  /** The box the chart is drawn in: padding, and `h-full` if the chart fills the stage. */
  frame: string;
  /**
   * Its height follows its content, so the stage shrinks to fit and the page scrolls
   * past it. Only for a chart that really sizes itself; the others fill the stage.
   */
  contentSized?: boolean;
  /** The chart, or null while what it draws is not there. */
  render: (c: ChartContext) => ReactNode;
  /** Still fetching what only this chart needs: a spinner in its place. */
  loading?: (c: ChartContext) => boolean;
  /** Says "choose a dataset" while there is none. */
  hintWithoutDataset?: boolean;
  /** Draws the level's areas, one mark each: what an urval narrows. */
  perArea?: boolean;
}

const PADDED      = 'w-full p-6';
const FILL        = 'w-full h-full p-6';

/**
 * Every chart type: what it needs and how it is drawn. A new ChartType does not
 * compile until it has an entry here.
 */
export const CHARTS: Record<ChartType, ChartDefinition> = {
  bar: {
    frame: PADDED, contentSized: true, hintWithoutDataset: true, perArea: true,
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.chartScalar && (
      <RankedBarChart data={data.chartScalar} year={statedYear(descriptor, data.dataYear)} colorScale={data.colorScale} reference={descriptor?.divergingCenter} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} />
    ),
  },
  histogram: {
    frame: FILL, hintWithoutDataset: true, perArea: true,
    render: ({ data, descriptor, selectedFeature, comparisonFeature }) => data.chartScalar && (
      <Histogram
        data={data.chartScalar}
        year={statedYear(descriptor, data.dataYear)}
        colorScale={data.colorScale}
        classBreaks={data.colorLegend?.kind === 'classes' ? data.colorLegend.breaks : null}
        selectedFeature={selectedFeature}
        comparisonFeature={comparisonFeature}
      />
    ),
  },
  diverging: {
    frame: PADDED, contentSized: true, perArea: true,
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.areaFilter.filteredForDiverging && (
      <DivergingBarChart data={data.areaFilter.filteredForDiverging} year={statedYear(descriptor, data.dataYear)} center={descriptor?.divergingCenter} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} />
    ),
  },
  'election-bar': {
    frame: PADDED, contentSized: true,
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.election.partyShareData && (
      <ShareBarChart
        data={data.election.partyShareData}
        year={statedYear(descriptor, data.dataYear)}
        sort="none"
        note="grupperat efter största parti"
        selectedCode={selectedFeature?.code ?? null}
        comparedCode={comparisonFeature?.code ?? null}
        onSelect={onSelect}
        onCompare={onCompare}
      />
    ),
  },
  'share-bar': {
    frame: PADDED, hintWithoutDataset: true,
    render: ({ data, descriptor }) => data.categoricalResult && (
      <ShareBarChart data={data.categoricalResult} year={statedYear(descriptor, data.dataYear)} />
    ),
  },
  donut: {
    frame: FILL,
    // With a time series of the same parts, the two share the page.
    render: ({ data, descriptor, year, onYearChange }) => data.donutResult && (descriptor?.fetchTimeSeries
      ? (
        <PartsOverTime
          items={data.donutResult.items}
          title={data.donutResult.label}
          unit={data.donutResult.unit}
          // The ring is of the year its result is of; the time series marks the one the control shows.
          year={statedYear(descriptor, data.dataYear)}
          markYear={year}
          series={data.timeSeriesData}
          seriesUnit={descriptor.timeSeriesUnit}
          colors={data.election.partyColorOverrides}
          onYearChange={onYearChange}
        />
      )
      : (
        <DonutChart
          items={data.donutResult.items}
          title={data.donutResult.label}
          year={statedYear(descriptor, data.dataYear)}
          unit={data.donutResult.unit}
          detailed
        />
      )),
  },
  sunburst: {
    frame: FILL,
    loading: ({ data }) => data.hierarchyLoading,
    // Where the rings are geography, picking one moves the selection between levels.
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelectDirect, onCompare, onSelectionLevel }) => data.hierarchyData && (
      <SunburstWithBar
        root={data.hierarchyData}
        year={statedYear(descriptor, data.hierarchyYear)}
        unit={data.datasetResult?.unit ?? ''}
        onFeatureSelect={descriptor?.sunburstDepthToLevel ? onSelectDirect : undefined}
        onComparisonSelect={descriptor?.sunburstDepthToLevel ? onCompare : undefined}
        depthToLevel={descriptor?.sunburstDepthToLevel}
        onSelectionLevelChange={descriptor?.sunburstDepthToLevel ? onSelectionLevel : undefined}
        initialCode={selectedFeature?.code ?? undefined}
        selectedCode={descriptor?.sunburstDepthToLevel ? selectedFeature?.code : undefined}
        comparedCode={descriptor?.sunburstDepthToLevel ? comparisonFeature?.code : undefined}
      />
    ),
  },
  multiline: {
    frame: FILL,
    loading: ({ data }) => data.timeSeriesLoading,
    render: ({ data, descriptor, selectedFeature, activeBreakdownId, year, onYearChange }) => {
      // The area the lines are of, by its full name where one is at hand.
      const code = data.areaFilter.timeSeriesFeatureCode;
      const area = code
        ? ((selectedFeature?.code === code ? selectedFeature.label : undefined)
            ?? data.electionResult?.labels[code] ?? COUNTY_NAMES[code])
        : undefined;
      const measure = descriptor?.breakdownOptions?.find(o => o.id === activeBreakdownId)?.timeSeriesLabel
        ?? descriptor?.timeSeriesLabel ?? descriptor?.label;
      // The chart is also a way to choose the year: the page's is marked (the control's,
      // so the mark moves with it) and a click on another makes that the page's. Not
      // for a dataset without years, which has no year to mark or choose.
      const hasYears = !!descriptor && descriptor.availableYears.length > 0;
      return data.timeSeriesData && (
        <MultiLineChart
          data={data.timeSeriesData}
          title={area && descriptor ? `${descriptor.label} · ${area}` : measure}
          unit={descriptor?.timeSeriesUnit}
          colorOverrides={data.election.partyColorOverrides}
          markYear={hasYears ? year : undefined}
          onPickYear={hasYears ? onYearChange : undefined}
        />
      );
    },
  },
  'party-ranking': {
    frame: PADDED, contentSized: true,
    render: ({ data, descriptor, activeParty, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.election.partyRankingResult && (
      <RankedBarChart
        data={data.election.partyRankingResult}
        year={statedYear(descriptor, data.dataYear)}
        colorScale={activeParty ? data.colorScale : null}
        colorFn={data.election.rankingColorFn}
        rowMeta={data.election.rankingRowMeta}
        rowGroup={activeParty ? null : data.electionResult?.winnerByGeo}
        selectedFeature={selectedFeature}
        onFeatureSelect={onSelect}
        comparisonFeature={comparisonFeature}
        onComparisonSelect={onCompare}
      />
    ),
  },
  scatter: {
    frame: FILL, perArea: true,
    // Each axis says its own year: the second dataset may be of another than the first.
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.chartScalar && data.scatterYScalar && (
      <ScatterPlot
        xData={data.chartScalar}
        yData={data.scatterYScalar}
        xYear={statedYear(descriptor, data.dataYear)}
        yYear={data.scatterYYear}
        selectedFeature={selectedFeature}
        onFeatureSelect={onSelect}
        comparisonFeature={comparisonFeature}
        onComparisonSelect={onCompare}
      />
    ),
  },
  boxplot: {
    frame: PADDED, contentSized: true, perArea: true,
    render: ({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.chartScalar && (
      <BoxPlot
        data={data.chartScalar}
        year={statedYear(descriptor, data.dataYear)}
        colorScale={data.colorScale}
        selectedFeature={selectedFeature}
        comparisonFeature={comparisonFeature}
        onSelect={onSelect}
        onCompare={onCompare}
      />
    ),
  },
};

/** Whether what is on screen sizes itself, so the stage follows its height and the page scrolls. */
export function isContentSized(view: ViewType, chartType: ChartType): boolean {
  return view === 'profile' || (view === 'chart' && !!CHARTS[chartType].contentSized);
}
