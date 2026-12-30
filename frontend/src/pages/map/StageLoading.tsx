import type { DatasetDescriptor } from '@/datasets/types';
import { loadingText, useLoadingPhase } from '@/hooks/useLoadingPhase';

/**
 * In place of a chart or a table that is being fetched: what is coming and from
 * where. Shows nothing for the first moment, so an answer from the cache does not
 * flash a spinner.
 */
export function StageLoading({ descriptor }: { descriptor: DatasetDescriptor | null }) {
  const phase = useLoadingPhase(true);
  if (phase === 'idle') { return null; }
  return (
    <div className="flex flex-col items-center justify-center gap-3 w-full h-full min-h-[240px]" role="status">
      <div className="w-6 h-6 rounded-full border-2 border-neutral-200 border-t-brand-500 animate-spin" />
      <div className="text-center">
        {descriptor && <p className="text-sm text-neutral-700">{descriptor.label}</p>}
        <p className="text-xs text-neutral-500">{loadingText(phase, descriptor?.source)}</p>
      </div>
    </div>
  );
}
