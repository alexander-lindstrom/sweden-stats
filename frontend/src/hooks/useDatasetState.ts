import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminLevel, DatasetDescriptor } from '@/datasets/types';
import { DATASETS, getDatasetsForLevel } from '@/datasets/registry';

/** The years a dataset offers at a level. */
export function yearsAt(descriptor: DatasetDescriptor, level?: AdminLevel): number[] {
  return (level && descriptor.yearsByLevel?.[level]) ?? descriptor.availableYears;
}

export interface DatasetState {
  selectedDatasetId: string | null;
  setSelectedDatasetId: (id: string | null) => void;
  selectedYear: number;
  setSelectedYear: (y: number) => void;
  displayYear: number;
  setDisplayYear: (y: number) => void;
  handleYearChange: (y: number) => void;
  activeParty: string | null;
  setActiveParty: (p: string | null) => void;
  activeDescriptor: DatasetDescriptor | null;
  /** Call when the admin level changes to keep or reset the dataset. */
  resetDatasetForLevel: (level: AdminLevel) => void;
}

/**
 * Manages dataset selection, year (with debounce), active party, and
 * the constraint effect that clamps year to available range and clears
 * the party filter when leaving election datasets.
 *
 * @param initialValues Optional initial state (e.g. parsed from URL search params).
 * @param allDatasets   Complete merged dataset list (static registry + any extras).
 *                      Defaults to the static DATASETS registry when omitted.
 * @param level         Current admin level; a dataset may offer fewer years at some levels.
 */
export function useDatasetState(
  initialValues?: {
    selectedDatasetId?: string | null;
    selectedYear?:      number;
    activeParty?:       string | null;
  },
  allDatasets?: DatasetDescriptor[],
  level?: AdminLevel,
): DatasetState {
  const initYear = initialValues?.selectedYear ?? 2024;

  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(initialValues?.selectedDatasetId ?? null);
  const [selectedYear,      setSelectedYear]       = useState<number>(initYear);
  const [displayYear,       setDisplayYear]        = useState<number>(initYear);
  const [activeParty,       setActiveParty]        = useState<string | null>(initialValues?.activeParty ?? null);

  const yearDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const datasets = useMemo(() => allDatasets ?? DATASETS, [allDatasets]);

  const activeDescriptor = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [datasets, selectedDatasetId],
  );

  // When dataset, level or year changes: clamp year to the years on offer, clear party on non-election.
  useEffect(() => {
    if (!selectedDatasetId) { return; }
    const descriptor = datasets.find(d => d.id === selectedDatasetId);
    if (!descriptor) { return; }

    const years = yearsAt(descriptor, level);
    if (years.length > 0 && !years.includes(selectedYear)) {
      // The nearest year, and the later one when two are equally near.
      const nearest = years.reduce((prev, curr) =>
        Math.abs(curr - selectedYear) <= Math.abs(prev - selectedYear) ? curr : prev,
      );
      setSelectedYear(nearest);
      setDisplayYear(nearest);
    }

    if (descriptor.group !== 'val') {
      setActiveParty(null);
    }
  }, [datasets, selectedDatasetId, selectedYear, level]);

  const handleYearChange = (y: number) => {
    setDisplayYear(y);
    if (yearDebounceRef.current) { clearTimeout(yearDebounceRef.current); }
    yearDebounceRef.current = setTimeout(() => setSelectedYear(y), 350);
  };

  const resetDatasetForLevel = useCallback((level: AdminLevel) => {
    const available = (allDatasets ?? DATASETS).filter(d => d.supportedLevels.includes(level));
    const fallback = getDatasetsForLevel(level)[0]?.id ?? null;
    setSelectedDatasetId(id => available.some(d => d.id === id) ? id : fallback);
  }, [allDatasets]);

  return {
    selectedDatasetId, setSelectedDatasetId,
    selectedYear, setSelectedYear,
    displayYear, setDisplayYear,
    handleYearChange,
    activeParty, setActiveParty,
    activeDescriptor,
    resetDatasetForLevel,
  };
}
