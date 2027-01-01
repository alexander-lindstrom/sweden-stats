import { useEffect, useRef, useState } from 'react';
import type { ChartType, DatasetDescriptor, GeoHierarchyNode } from '@/datasets/types';
import { fetchHierarchyCached } from '@/datasets/cache';
import { describeFetchError } from '@/datasets/fetchErrors';
import { showToast } from '@/components/ui/toast';

interface HierarchyFetchResult {
  data:    GeoHierarchyNode | null;
  /** The year `data` is of: behind the year asked for while a new one is on its way. */
  year:    number | null;
  loading: boolean;
}

export function useHierarchyFetch(
  activeDescriptor: DatasetDescriptor | null,
  activeChartType:  ChartType,
  selectedYear:     number,
): HierarchyFetchResult {
  const [hierarchyData, setHierarchyData] = useState<GeoHierarchyNode | null>(null);
  const [hierarchyYear, setHierarchyYear] = useState<number | null>(null);
  const [loading,       setLoading]       = useState(false);
  const fetchGenRef = useRef(0);

  useEffect(() => {
    if (activeChartType !== 'sunburst' || !activeDescriptor?.fetchHierarchy) {
      setHierarchyData(null);
      setHierarchyYear(null);
      setLoading(false);
      return;
    }

    const gen = ++fetchGenRef.current;
    setLoading(true);
    fetchHierarchyCached(activeDescriptor, selectedYear)
      .then(result => {
        if (gen !== fetchGenRef.current) { return; }
        setHierarchyData(result);
        setHierarchyYear(selectedYear);
        setLoading(false);
      })
      .catch(err => {
        if (gen !== fetchGenRef.current) { return; }
        console.error('Hierarchy fetch failed:', err);
        setLoading(false);
        showToast(describeFetchError(activeDescriptor.label, activeDescriptor.source, err));
      });
  }, [activeChartType, activeDescriptor, selectedYear]);

  return { data: hierarchyData, year: hierarchyYear, loading };
}
