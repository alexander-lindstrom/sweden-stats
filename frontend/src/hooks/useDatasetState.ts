import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminLevel, DatasetDescriptor } from '@/datasets/types';
import { DATASETS, getDatasetsForLevel } from '@/datasets/registry';
import { nearestYear, yearsAt } from '@/datasets/years';

export interface DatasetState {
  selectedDatasetId: string | null;
  setSelectedDatasetId: (id: string | null) => void;
  /** The year the data is fetched for: always one the dataset has at this level. */
  selectedYear: number;
  /** The year the slider shows; runs ahead of selectedYear while it is being dragged. */
  displayYear: number;
  /** From the slider: the data follows once the slider has rested. */
  handleYearChange: (y: number) => void;
  /** Sets the year at once (a link, Back/Forward). */
  setYear: (y: number) => void;
  activeParty: string | null;
  setActiveParty: (p: string | null) => void;
  activeDescriptor: DatasetDescriptor | null;
  /** Call when the admin level changes to keep or reset the dataset. */
  resetDatasetForLevel: (level: AdminLevel) => void;
}

/**
 * Manages dataset selection, year (with debounce) and active party.
 *
 * The year the user asked for is kept as it is; the year in use is derived from it in
 * the same render, as the nearest one the dataset has at this level. So a year the
 * dataset lacks is never fetched or shown, and the wish survives a visit to a level
 * or dataset with fewer years.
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
  // Without a year in the link: this year, which gives each dataset its latest.
  const initYear = initialValues?.selectedYear ?? new Date().getFullYear();

  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(initialValues?.selectedDatasetId ?? null);
  const [wantedYear,        setWantedYear]         = useState<number>(initYear);
  const [sliderYear,        setSliderYear]         = useState<number>(initYear);
  const [activeParty,       setActiveParty]        = useState<string | null>(initialValues?.activeParty ?? null);

  const yearDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const datasets = useMemo(() => allDatasets ?? DATASETS, [allDatasets]);

  const activeDescriptor = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [datasets, selectedDatasetId],
  );

  const years        = useMemo(() => activeDescriptor ? yearsAt(activeDescriptor, level) : [], [activeDescriptor, level]);
  const selectedYear = nearestYear(years, wantedYear);
  const displayYear  = nearestYear(years, sliderYear);

  // The party filter belongs to the election datasets.
  useEffect(() => {
    if (activeDescriptor && activeDescriptor.group !== 'val') { setActiveParty(null); }
  }, [activeDescriptor]);

  useEffect(() => () => { if (yearDebounceRef.current) { clearTimeout(yearDebounceRef.current); } }, []);

  const handleYearChange = (y: number) => {
    setSliderYear(y);
    if (yearDebounceRef.current) { clearTimeout(yearDebounceRef.current); }
    yearDebounceRef.current = setTimeout(() => setWantedYear(y), 350);
  };

  const setYear = useCallback((y: number) => {
    if (yearDebounceRef.current) { clearTimeout(yearDebounceRef.current); }
    setWantedYear(y);
    setSliderYear(y);
  }, []);

  const resetDatasetForLevel = useCallback((level: AdminLevel) => {
    const available = (allDatasets ?? DATASETS).filter(d => d.supportedLevels.includes(level));
    const fallback = getDatasetsForLevel(level)[0]?.id ?? null;
    setSelectedDatasetId(id => available.some(d => d.id === id) ? id : fallback);
  }, [allDatasets]);

  return {
    selectedDatasetId, setSelectedDatasetId,
    selectedYear,
    displayYear,
    handleYearChange,
    setYear,
    activeParty, setActiveParty,
    activeDescriptor,
    resetDatasetForLevel,
  };
}
