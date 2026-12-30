import { useEffect, useState } from 'react';
import type { DatasetDescriptor } from '@/datasets/types';

/**
 * The breakdown a dataset is shown by, where it has more than one (energy use by
 * consumer or by fuel). A change of dataset keeps the choice if the new one has it,
 * and otherwise takes that dataset's default.
 */
export function useBreakdown(activeDescriptor: DatasetDescriptor | null, initial: string | null) {
  const [activeBreakdownId, setActiveBreakdownId] = useState<string | null>(initial);

  useEffect(() => {
    if (!activeDescriptor) { setActiveBreakdownId(null); return; }
    const opts = activeDescriptor.breakdownOptions;
    if (!opts) { setActiveBreakdownId(null); return; }
    setActiveBreakdownId(prev => {
      if (prev && opts.some(o => o.id === prev)) { return prev; }
      return activeDescriptor.defaultBreakdownId ?? opts[0].id;
    });
  }, [activeDescriptor]);

  return [activeBreakdownId, setActiveBreakdownId] as const;
}
