import { useEffect, useMemo, useRef, useState } from 'react';
import type { AdminLevel, DatasetDescriptor } from '@/datasets/types';
import { matchAreas, sortedFinite, type Criterion, type Matching } from '@/datasets/criteria';
import { fetchCached } from '@/datasets/cache';
import { describeFetchError } from '@/datasets/fetchErrors';
import { showToast } from '@/components/ui/toast';

/** One criterion dataset's values at the level and year on screen. */
export interface CriterionValues {
  values: Record<string, number>;
  /** The finite values, lowest first: what the range is set on. */
  sorted: number[];
  unit:   string;
}

export interface CriteriaResult {
  /** The areas inside every range, or null when nothing narrows. */
  matching: Matching | null;
  /** By dataset id, for the datasets whose values are in. */
  values:   Record<string, CriterionValues>;
  loading:  boolean;
}

const NONE: Record<string, CriterionValues> = {};

/**
 * Fetches the criteria's datasets at the level and year on screen and works out which
 * areas are inside every range. Results are kept per dataset, level and year, so a
 * criterion that is added or changed never costs the others a round trip.
 */
export function useCriteria(
  criteria: Criterion[],
  level:    AdminLevel,
  year:     number,
  enabled:  boolean,
  datasets: DatasetDescriptor[],
): CriteriaResult {
  const [fetched, setFetched] = useState<Record<string, CriterionValues>>({});
  const inFlight = useRef(new Set<string>());
  // A fetch that failed is not tried again until the reader changes what is asked for.
  const failed   = useRef(new Set<string>());

  const ids = useMemo(() => [...new Set(criteria.map(c => c.datasetId))].sort().join(','), [criteria]);
  const key = (id: string) => `${id}|${level}|${year}`;

  useEffect(() => { failed.current.clear(); }, [ids, level, year]);

  useEffect(() => {
    if (!enabled || ids === '') { return; }
    for (const id of ids.split(',')) {
      const k = `${id}|${level}|${year}`;
      const descriptor = datasets.find(d => d.id === id);
      if (!descriptor || k in fetched || inFlight.current.has(k) || failed.current.has(k)) { continue; }
      inFlight.current.add(k);
      fetchCached(descriptor, level, year).then(
        result => {
          inFlight.current.delete(k);
          // A dataset that is not one figure per area here has nothing to set a range on.
          const values = result.kind === 'scalar' ? result.values : {};
          setFetched(prev => ({ ...prev, [k]: { values, sorted: sortedFinite(values), unit: result.kind === 'scalar' ? result.unit : '' } }));
        },
        err => {
          inFlight.current.delete(k);
          failed.current.add(k);
          showToast(describeFetchError(descriptor.label, descriptor.source, err));
          setFetched(prev => ({ ...prev }));   // loading is over
        },
      );
    }
  }, [enabled, ids, level, year, datasets, fetched]);

  const values = useMemo(() => {
    if (!enabled || ids === '') { return NONE; }
    const here: Record<string, CriterionValues> = {};
    for (const id of ids.split(',')) {
      const entry = fetched[`${id}|${level}|${year}`];
      if (entry) { here[id] = entry; }
    }
    return here;
  }, [enabled, ids, level, year, fetched]);

  const wanted  = enabled && criteria.length > 0;
  const loading = wanted && criteria.some(c => !values[c.datasetId] && !failed.current.has(key(c.datasetId)));

  const computed = useMemo(() => {
    if (!wanted || loading) { return null; }
    return matchAreas(criteria, Object.fromEntries(Object.entries(values).map(([id, v]) => [id, v.values])));
  }, [wanted, loading, criteria, values]);

  // While a year's values are on their way the areas of the year before stay, as the
  // map's own colours do. Another level's areas are other areas, and are not kept.
  const last = useRef<{ level: AdminLevel; matching: Matching | null } | null>(null);
  if (!wanted)       { last.current = null; }
  else if (!loading) { last.current = { level, matching: computed }; }
  const matching = !wanted ? null : loading ? (last.current?.level === level ? last.current.matching : null) : computed;

  return { matching, values, loading };
}
