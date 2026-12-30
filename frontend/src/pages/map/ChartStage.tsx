import { Suspense } from 'react';
import type { ChartType } from '@/datasets/types';
import { Spinner } from '@/components/ui/Spinner';
import { CHARTS, type ChartContext } from './charts';

/** The chart view: the active chart type's entry in the registry, in its frame. */
export function ChartStage({ type, context }: { type: ChartType; context: ChartContext }) {
  const definition = CHARTS[type];
  const chart = definition.render(context);

  return (
    <Suspense fallback={<Spinner />}>
      {/* Keyed by type: two types that share a component are still two charts. */}
      {chart && <div key={type} className={definition.frame}>{chart}</div>}
      {!chart && definition.loading?.(context) && <Spinner />}
      {definition.hintWithoutDataset && !context.data.datasetResult && (
        <div className="flex items-center justify-center h-full text-neutral-400 text-sm">
          Välj ett dataset för att visa diagram.
        </div>
      )}
    </Suspense>
  );
}
