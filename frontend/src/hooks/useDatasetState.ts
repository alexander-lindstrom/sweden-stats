import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminLevel, DatasetDescriptor } from '@/datasets/types';
import { DATASETS, getDatasetsForLevel } from '@/datasets/registry';
import { yearInUse, yearsAt } from '@/datasets/years';

/** How long a picked year rests before it is settled, and fetched if it has to be. */
const YEAR_REST_MS = 250;

export interface DatasetState {
  selectedDatasetId: string | null;
  setSelectedDatasetId: (id: string | null) => void;
  /** The years the dataset has at this level; none for a dataset that has no year at all. */
  years: number[];
  /** The year the data is fetched for: always one the dataset has at this level. */
  selectedYear: number;
  /** The year the year control shows; ahead of selectedYear while a picked year is on its way. */
  displayYear: number;
  /** The year asked for, when the level or the dataset lacks it and displayYear is another; else null. */
  snappedFrom: number | null;
  /** The year asked for, settled; null when none was and each dataset shows its latest. */
  wishedYear: number | null;
  /** The year a link to this page carries: the wish, else the year in use; null for a dataset with no year. */
  linkYear: number | null;
  /** A year picked on the year control or in a chart: shown at once, the data follows (see below). */
  handleYearChange: (y: number) => void;
  /** Sets the wish at once (a link, Back/Forward); null is "the latest". */
  setYear: (y: number | null) => void;
  activeParty: string | null;
  setActiveParty: (p: string | null) => void;
  activeDescriptor: DatasetDescriptor | null;
  /** Call when the admin level changes to keep or reset the dataset. */
  resetDatasetForLevel: (level: AdminLevel) => void;
}

/**
 * Manages dataset selection, year and active party.
 *
 * The year the reader asked for (the wish) is kept as it is; the year in use is derived
 * from it in the same render, as the nearest one the dataset has at this level. So a
 * year the dataset lacks is never fetched or shown, and the wish survives a visit to a
 * level or dataset with fewer years. Without a wish every dataset shows its latest year.
 *
 * A picked year is shown at once. The data follows at once too if that year's result is
 * already here (`isYearCached`), and otherwise once the pick has rested, so that dragging
 * across years that have to be fetched does not ask SCB for each of them. The wish
 * itself, which the URL carries, settles after the rest either way.
 *
 * @param initialValues Optional initial state (e.g. parsed from URL search params).
 * @param allDatasets   Complete merged dataset list (static registry + any extras).
 *                      Defaults to the static DATASETS registry when omitted.
 * @param level         Current admin level; a dataset may offer fewer years at some levels.
 * @param isYearCached  Whether a year of the dataset on screen can be shown without a fetch.
 */
export function useDatasetState(
  initialValues?: {
    selectedDatasetId?: string | null;
    selectedYear?:      number;
    activeParty?:       string | null;
  },
  allDatasets?: DatasetDescriptor[],
  level?: AdminLevel,
  isYearCached?: (year: number) => boolean,
): DatasetState {
  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(initialValues?.selectedDatasetId ?? null);
  // Without a year in the link there is no wish.
  const [wishedYear,        setWishedYear]         = useState<number | null>(initialValues?.selectedYear ?? null);
  // A pick that has not settled yet, and the year the data has gone to meanwhile: the
  // latest year picked whose result was already here, if any was.
  const [pick,              setPick]               = useState<{ year: number; dataYear: number | null } | null>(null);
  const [activeParty,       setActiveParty]        = useState<string | null>(initialValues?.activeParty ?? null);

  const restRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const datasets = useMemo(() => allDatasets ?? DATASETS, [allDatasets]);

  const activeDescriptor = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? null,
    [datasets, selectedDatasetId],
  );

  const years        = useMemo(() => activeDescriptor ? yearsAt(activeDescriptor, level) : [], [activeDescriptor, level]);
  const shownWish    = pick ? pick.year : wishedYear;
  const selectedYear = yearInUse(years, pick?.dataYear ?? wishedYear);
  const displayYear  = yearInUse(years, shownWish);
  const snappedFrom  = shownWish !== null && years.length > 0 && shownWish !== displayYear ? shownWish : null;
  // From the settled wish, not the pick: the address is not rewritten at every step of a drag.
  const linkYear     = years.length > 0 ? wishedYear ?? yearInUse(years, null) : null;

  // The party filter belongs to the election datasets.
  useEffect(() => {
    if (activeDescriptor && activeDescriptor.group !== 'val') { setActiveParty(null); }
  }, [activeDescriptor]);

  useEffect(() => () => { if (restRef.current) { clearTimeout(restRef.current); } }, []);

  const isYearCachedRef = useRef(isYearCached);
  isYearCachedRef.current = isYearCached;

  const handleYearChange = useCallback((y: number) => {
    // Dragged on from a year that was here to one that is not, the data stays where it got to.
    const cached = isYearCachedRef.current?.(y) ?? false;
    setPick(before => ({ year: y, dataYear: cached ? y : before?.dataYear ?? null }));
    if (restRef.current) { clearTimeout(restRef.current); }
    restRef.current = setTimeout(() => {
      setWishedYear(y);
      setPick(null);
    }, YEAR_REST_MS);
  }, []);

  const setYear = useCallback((y: number | null) => {
    if (restRef.current) { clearTimeout(restRef.current); }
    setWishedYear(y);
    setPick(null);
  }, []);

  const resetDatasetForLevel = useCallback((level: AdminLevel) => {
    const available = (allDatasets ?? DATASETS).filter(d => d.supportedLevels.includes(level));
    const fallback = getDatasetsForLevel(level)[0]?.id ?? null;
    setSelectedDatasetId(id => available.some(d => d.id === id) ? id : fallback);
  }, [allDatasets]);

  return {
    selectedDatasetId, setSelectedDatasetId,
    years,
    selectedYear,
    displayYear,
    snappedFrom,
    wishedYear,
    linkYear,
    handleYearChange,
    setYear,
    activeParty, setActiveParty,
    activeDescriptor,
    resetDatasetForLevel,
  };
}
