import { lazy, Suspense } from 'react';
import type { AdminLevel, DatasetDescriptor, SelectedFeature } from '@/datasets/types';
import type { BaseMapKey } from '@/components/map/BaseMaps';
import { isMapLevel, type MapLevel } from '@/components/map/mapLevels';
import { MapLegend } from '@/components/map/MapLegend';
import BivariateMapLegend from '@/components/map/BivariateMapLegend';
import { Spinner } from '@/components/ui/Spinner';
import type { PageData } from '@/hooks/usePageData';
import type { NavigationState } from '@/hooks/useNavigationState';
import { loadingText, useLoadingPhase } from '@/hooks/useLoadingPhase';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { statedYear } from './statedYear';

const MapView = lazy(() => import('@/components/map/MapView'));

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

const LEGEND_BOX = 'absolute bottom-4 right-4 z-10 bg-background rounded-lg shadow-sm border border-neutral-200/60 p-2.5 pointer-events-none';

interface Props {
  data:                 PageData;
  level:                AdminLevel;
  /** The year asked for. What the map states is the year of the result it is coloured by. */
  year:                 number;
  descriptor:           DatasetDescriptor | null;
  /** The second variable of the two-variable map, when that is on. */
  bivariateYDescriptor: DatasetDescriptor | null;
  activeParty:          string | null;
  selectedBase:         BaseMapKey;
  fillOpacity:          number;
  resetToken:           number;
  selectedFeature:      SelectedFeature | null;
  comparisonFeature:    SelectedFeature | null;
  /** A click on an area: selects it, or picks the comparison while "Jämför" is armed. */
  onSelect:             (feature: SelectedFeature | null) => void;
  onCompare:            NavigationState['handleComparisonSelect'];
  onDrillDown:          NavigationState['handleDrillDown'];
}

/** The map view: the map itself and the legend in its corner. */
export function MapStage({
  data, level, year, descriptor, bivariateYDescriptor, activeParty,
  selectedBase, fillOpacity, resetToken,
  selectedFeature, comparisonFeature, onSelect, onCompare, onDrillDown,
}: Props) {
  const { scalarResult, bivariateFn, bivariateYScalar, election } = data;
  // Nothing to colour the areas by yet: said in the legend's place, so the bare map is
  // not taken for one without data. (A change of year keeps the old colours until the
  // new are in, and is not this.)
  const loading = useLoadingPhase(data.loading && !data.datasetResult);
  // An answer with no value in it (a year the source has nothing for at this level):
  // said in the legend's place, so the empty map is not taken for one still loading.
  const empty = !data.loading && !bivariateFn && scalarResult !== null && Object.keys(scalarResult.values).length === 0;
  // The year of what is coloured: the old colours stay up while another year is fetched,
  // and the second variable may lack the first's year and be of its nearest one.
  const dataYear = statedYear(descriptor, data.dataYear ?? year);
  const yYear    = statedYear(bivariateYDescriptor, data.bivariateYYear);
  // "Medianinkomst 2020 (tkr)": each variable with its own year, so two that differ show.
  const variable = (label: string, itsYear: number | null, unit?: string) =>
    `${label}${itsYear === null ? '' : ` ${itsYear}`}${unit ? ` (${unit})` : ''}`;

  return (
    <>
      <Suspense fallback={<Spinner />}>
        <MapView
          adminLevel={level}
          selectedBase={selectedBase}
          choroplethData={election.partyChoroplethValues ?? scalarResult?.values ?? null}
          colorScale={bivariateFn ? null : data.colorScale}
          mapColorFn={bivariateFn ?? data.mapColorFn}
          tooltipData={election.tooltipData}
          featureLabels={data.resultLabels}
          // Nationell draws no boundaries, so it has no label property.
          featureLabelProperty={isMapLevel(level) ? FEATURE_LABEL_PROP[level] : ''}
          featureParentProperty={FEATURE_PARENT_PROP[level]}
          unit={activeParty ? '%' : (data.datasetResult?.unit ?? '')}
          subChoroplethData={data.subScalarResult?.values ?? null}
          subTooltipData={election.subElectionTooltip}
          resetToken={resetToken}
          selectedFeature={selectedFeature}
          onFeatureSelect={onSelect}
          onDrillDown={onDrillDown}
          comparisonFeature={comparisonFeature}
          onComparisonSelect={onCompare}
          matchingAreas={data.matchingAreas}
          fillOpacity={fillOpacity}
        />
      </Suspense>

      {bivariateFn && descriptor && bivariateYDescriptor && (
        <div className={LEGEND_BOX}>
          <BivariateMapLegend
            xLabel={variable(descriptor.label, dataYear, scalarResult?.unit)}
            yLabel={variable(bivariateYDescriptor.label, yYear, bivariateYScalar?.unit)}
          />
        </div>
      )}
      {loading !== 'idle' && descriptor && (
        <div className={LEGEND_BOX} role="status">
          <SectionLabel className="leading-tight whitespace-normal">{descriptor.label}</SectionLabel>
          <p className="text-2xs text-neutral-500">{loadingText(loading, descriptor.source)}</p>
        </div>
      )}
      {empty && descriptor && (
        <div className={LEGEND_BOX}>
          <p className="text-xs text-neutral-600 max-w-[13rem]">
            {descriptor.source} har inga värden för {descriptor.label}{dataYear !== null && ` ${dataYear}`} på den här nivån.
          </p>
        </div>
      )}
      {!bivariateFn && !empty && election.legendData && (
        <div className={LEGEND_BOX}>
          <MapLegend data={election.legendData} legend={data.colorLegend} level={level} year={dataYear} narrowed={data.matchingAreas !== null} />
        </div>
      )}
    </>
  );
}
