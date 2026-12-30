import { useEffect, useState } from 'react';

/** Nothing to say yet, loading, or loading for long enough to say so. */
export type LoadingPhase = 'idle' | 'loading' | 'slow';

// Most answers are in the cache and arrive at once: nothing is shown for those.
const SHOW_AFTER_MS = 150;
// A query SCB has not answered lately takes several seconds.
const SLOW_AFTER_MS = 4000;

/** How long something has been pending, as what the screen should say about it. */
export function useLoadingPhase(pending: boolean): LoadingPhase {
  const [phase, setPhase] = useState<LoadingPhase>('idle');
  useEffect(() => {
    if (!pending) { setPhase('idle'); return; }
    const show = window.setTimeout(() => setPhase('loading'), SHOW_AFTER_MS);
    const slow = window.setTimeout(() => setPhase('slow'), SLOW_AFTER_MS);
    return () => { window.clearTimeout(show); window.clearTimeout(slow); };
  }, [pending]);
  return pending ? phase : 'idle';
}

/** What is being waited for, in words: "Hämtar från SCB…", then "SCB svarar långsamt…". */
export function loadingText(phase: LoadingPhase, source: string | undefined): string {
  if (phase === 'slow') { return `${source ?? 'Källan'} svarar långsamt…`; }
  return source ? `Hämtar från ${source}…` : 'Hämtar…';
}
