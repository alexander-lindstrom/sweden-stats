import { lazy, type ReactNode } from 'react';
import type { AdminLevel, ChartType, DatasetDescriptor, SelectedFeature, ViewType } from '@/datasets/types';
import { COUNTY_NAMES } from '@/datasets/adminLevels';
import type { PageData } from '@/hooks/usePageData';

const RankedBarChart    = lazy(() => import('@/components/visualizations/RankedBarChart').then(m => ({ default: m.RankedBarChart })));
const Histogram         = lazy(() => import('@/components/visualizations/Histogram').then(m => ({ default: m.Histogram })));
const DivergingBarChart = lazy(() => import('@/components/visualizations/DivergingBarChart').then(m => ({ default: m.DivergingBarChart })));
const SunburstWithBar   = lazy(() => import('@/components/visualizations/SunburstWithBar').then(m => ({ default: m.SunburstWithBar })));
const MultiLineChart    = lazy(() => import('@/components/visualizations/MultiLineChart').then(m => ({ default: m.MultiLineChart })));
const ShareBarChart     = lazy(() => import('@/components/visualizations/ShareBarChart').then(m => ({ default: m.ShareBarChart })));
const DonutChart        = lazy(() => import('@/components/visualizations/DonutChart').then(m => ({ default: m.DonutChart })));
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
}

const PADDED      = 'w-full p-6';
const FILL        = 'w-full h-full p-4';

/**
 * Every chart type: what it needs and how it is drawn. A new ChartType does not
 * compile until it has an entry here.
 */
export const CHARTS: Record<ChartType, ChartDefinition> = {
  bar: {
    frame: PADDED, contentSized: true, hintWithoutDataset: true,
    render: ({ data, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.scalarResult && (
      <RankedBarChart data={data.scalarResult} colorScale={data.colorScale} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} matchingAreas={data.matchingAreas} />
    ),
  },
  histogram: {
    frame: 'w-full h-full p-6', hintWithoutDataset: true,
    render: ({ data }) => data.scalarResult && (
      <Histogram data={data.scalarResult} colorScale={data.colorScale} />
    ),
  },
  diverging: {
    frame: PADDED, contentSized: true,
    render: ({ data, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.areaFilter.filteredForDiverging && (
      <DivergingBarChart data={data.areaFilter.filteredForDiverging} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} />
    ),
  },
  'election-bar': {
    frame: PADDED, contentSized: true,
    render: ({ data, selectedFeature, onSelect }) => data.election.partyShareData && (
      <ShareBarChart
        data={data.election.partyShareData}
        sort="none"
        selectedCode={selectedFeature?.code ?? null}
        onSelect={onSelect}
      />
    ),
  },
  'share-bar': {
    frame: PADDED, hintWithoutDataset: true,
    render: ({ data }) => data.categoricalResult && (
      <ShareBarChart data={data.categoricalResult} />
    ),
  },
  donut: {
    frame: 'w-full p-4 flex justify-center', contentSized: true,
    render: ({ data }) => data.donutResult && (
      <DonutChart
        items={data.donutResult.items}
        size={160}
        holeRatio={22 / 48}
        legendPosition="right"
        showCount
      />
    ),
  },
  sunburst: {
    frame: FILL,
    loading: ({ data }) => data.hierarchyLoading,
    // Where the rings are geography, picking one moves the selection between levels.
    render: ({ data, descriptor, selectedFeature, onSelectDirect, onCompare, onSelectionLevel }) => data.hierarchyData && (
      <SunburstWithBar
        root={data.hierarchyData}
        unit={data.datasetResult?.unit ?? ''}
        label={descriptor?.label ?? ''}
        onFeatureSelect={descriptor?.sunburstDepthToLevel ? onSelectDirect : undefined}
        onComparisonSelect={descriptor?.sunburstDepthToLevel ? onCompare : undefined}
        depthToLevel={descriptor?.sunburstDepthToLevel}
        onSelectionLevelChange={descriptor?.sunburstDepthToLevel ? onSelectionLevel : undefined}
        initialCode={selectedFeature?.code ?? undefined}
      />
    ),
  },
  multiline: {
    frame: FILL,
    loading: ({ data }) => data.timeSeriesLoading,
    render: ({ data, descriptor, selectedFeature, activeBreakdownId }) => {
      const code = data.areaFilter.timeSeriesFeatureCode;
      return data.timeSeriesData && (
        <MultiLineChart
          data={data.timeSeriesData}
          label={code
            ? (COUNTY_NAMES[code] ?? data.electionResult?.labels[code] ?? selectedFeature?.label ?? descriptor?.label)
            : (descriptor?.breakdownOptions?.find(o => o.id === activeBreakdownId)?.timeSeriesLabel
                ?? descriptor?.timeSeriesLabel ?? descriptor?.label)}
          unit={descriptor?.timeSeriesUnit}
          colorOverrides={data.election.partyColorOverrides}
        />
      );
    },
  },
  'party-ranking': {
    frame: PADDED, contentSized: true,
    render: ({ data, activeParty, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.election.partyRankingResult && (
      <RankedBarChart
        data={data.election.partyRankingResult}
        colorScale={activeParty ? data.colorScale : null}
        colorFn={data.election.rankingColorFn}
        rowMeta={data.election.rankingRowMeta}
        selectedFeature={selectedFeature}
        onFeatureSelect={onSelect}
        comparisonFeature={comparisonFeature}
        onComparisonSelect={onCompare}
      />
    ),
  },
  scatter: {
    frame: FILL,
    render: ({ data, selectedFeature, comparisonFeature, onSelect, onCompare }) => data.scalarResult && data.scatterYScalar && (
      <ScatterPlot
        xData={data.scalarResult}
        yData={data.scatterYScalar}
        selectedFeature={selectedFeature}
        onFeatureSelect={onSelect}
        comparisonFeature={comparisonFeature}
        onComparisonSelect={onCompare}
      />
    ),
  },
  boxplot: {
    frame: PADDED, contentSized: true,
    render: ({ data, selectedFeature }) => data.scalarResult && (
      <BoxPlot
        data={data.scalarResult}
        colorScale={data.colorScale}
        selectedFeature={selectedFeature}
      />
    ),
  },
};

/** Whether what is on screen sizes itself, so the stage follows its height and the page scrolls. */
export function isContentSized(view: ViewType, chartType: ChartType): boolean {
  return view === 'profile' || (view === 'chart' && !!CHARTS[chartType].contentSized);
}
