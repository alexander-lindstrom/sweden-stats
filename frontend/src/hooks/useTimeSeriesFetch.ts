import { useEffect, useRef, useState } from 'react';
import type { AdminLevel, ChartType, DatasetDescriptor, TimeSeriesNode } from '@/datasets/types';
import { fetchTimeSeriesCached } from '@/datasets/cache';
import { describeFetchError } from '@/datasets/fetchErrors';
import { showToast } from '@/components/ui/toast';

interface TimeSeriesFetchResult {
  data:    TimeSeriesNode[] | null;
  loading: boolean;
}

export function useTimeSeriesFetch(
  activeDescriptor: DatasetDescriptor | null,
  activeChartType:  ChartType,
  selectedLevel:    AdminLevel,
  /** When set, fetches area-specific time series instead of national aggregate. */
  featureCode?:     string | null,
  /** Active breakdown dimension (e.g. consumer category vs fuel type). */
  activeBreakdownId?: string | null,
): TimeSeriesFetchResult {
  const [timeSeriesData, setTimeSeriesData] = useState<TimeSeriesNode[] | null>(null);
  const [loading,        setLoading]        = useState(false);
  const fetchGenRef = useRef(0);

  useEffect(() => {
    // The ring's page shows the time series of its parts beside it.
    if ((activeChartType !== 'multiline' && activeChartType !== 'donut') || !activeDescriptor?.fetchTimeSeries) {
      setTimeSeriesData(null);
      setLoading(false);
      return;
    }

    // Clear stale data immediately so callers show a spinner rather than the
    // previous dataset's chart while the new fetch is in-flight.
    setTimeSeriesData(null);
    const gen = ++fetchGenRef.current;
    setLoading(true);
    fetchTimeSeriesCached(activeDescriptor, selectedLevel, featureCode ?? undefined, activeBreakdownId ?? undefined)
      .then(result => {
        if (gen !== fetchGenRef.current) { return; }
        setTimeSeriesData(result);
        setLoading(false);
      })
      .catch(err => {
        if (gen !== fetchGenRef.current) { return; }
        console.error('Time series fetch failed:', err);
        setLoading(false);
        showToast(describeFetchError(`tidsserien för ${activeDescriptor.label}`, activeDescriptor.source, err));
      });
  }, [activeChartType, activeDescriptor, selectedLevel, featureCode, activeBreakdownId]);

  return { data: timeSeriesData, loading };
}
