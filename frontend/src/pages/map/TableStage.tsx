import type { DatasetDescriptor, SelectedFeature } from '@/datasets/types';
import { DatasetTable } from '@/components/visualizations/DatasetTable';
import { ElectionTable } from '@/components/visualizations/ElectionTable';
import type { PageData } from '@/hooks/usePageData';
import { StageLoading } from './StageLoading';
import { EmptyUrval } from './UrvalRow';

interface Props {
  data:              PageData;
  descriptor:        DatasetDescriptor | null;
  selectedFeature:   SelectedFeature | null;
  comparisonFeature: SelectedFeature | null;
  /** A click on a row: selects it, or picks the comparison while "Jämför" is armed. */
  onSelect:          (feature: SelectedFeature | null) => void;
  onCompare:         (feature: SelectedFeature | null) => void;
}

/** The table view: one row per area, or per area and party for an election. */
export function TableStage({ data, descriptor, selectedFeature, comparisonFeature, onSelect, onCompare }: Props) {
  const { scalarResult, electionResult, datasetResult, matchingAreas } = data;
  return (
    <>
      {scalarResult && matchingAreas?.size === 0 && <EmptyUrval />}
      {scalarResult && matchingAreas?.size !== 0 && (
        <div className="w-full h-full p-6">
          <DatasetTable data={scalarResult} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} matchingAreas={matchingAreas} />
        </div>
      )}
      {electionResult && (
        <div className="w-full h-full p-6">
          <ElectionTable data={electionResult} selectedFeature={selectedFeature} onFeatureSelect={onSelect} comparisonFeature={comparisonFeature} onComparisonSelect={onCompare} />
        </div>
      )}
      {!datasetResult && data.loading && <StageLoading descriptor={descriptor} />}
      {!datasetResult && !data.loading && (
        <div className="flex items-center justify-center h-full text-neutral-400 text-sm">
          Välj ett dataset för att visa tabell.
        </div>
      )}
    </>
  );
}
