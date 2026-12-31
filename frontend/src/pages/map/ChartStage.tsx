import { Suspense } from 'react';
import type { ChartType } from '@/datasets/types';
import { Spinner } from '@/components/ui/Spinner';
import { CHARTS, type ChartContext } from './charts';
import { StageLoading } from './StageLoading';
import { EmptyUrval } from './UrvalRow';

/** The chart view: the active chart type's entry in the registry, in its frame. */
export function ChartStage({ type, context }: { type: ChartType; context: ChartContext }) {
  const definition = CHARTS[type];
  const chart = definition.render(context);
  const { data, descriptor } = context;
  // Nothing to draw yet: the dataset itself, or what only this chart needs.
  const loading = !chart && ((data.loading && !data.datasetResult) || definition.loading?.(context));
  // An urval no area is in: said, where the chart would be an empty frame.
  if (definition.perArea && data.matchingAreas?.size === 0) { return <EmptyUrval />; }

  return (
    <Suspense fallback={<Spinner />}>
      {/* Keyed by type: two types that share a component are still two charts. */}
      {chart && <div key={type} className={definition.frame}>{chart}</div>}
      {loading && <StageLoading descriptor={descriptor} />}
      {definition.hintWithoutDataset && !data.datasetResult && !data.loading && (
        <div className="flex items-center justify-center h-full text-neutral-400 text-sm">
          Välj ett dataset för att visa diagram.
        </div>
      )}
    </Suspense>
  );
}
