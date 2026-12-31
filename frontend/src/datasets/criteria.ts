import type { AdminLevel, DatasetDescriptor, ScalarDatasetResult } from './types';
import { chartTypesForLevel } from './types';
import { formatNumber } from '@/utils/format';

/**
 * Urval: the areas whose values lie inside a range, in every dataset the reader has
 * set one for. A criterion is one dataset and its range.
 *
 * The bounds are values (what the reader sees and what the URL carries). Where they
 * have to be found on a level's values first (a new criterion, one carried to another
 * level or dataset) the criterion says so in `place`, as shares of the areas, and the
 * page replaces it by bounds once the values are in (`placed`).
 */
export interface Criterion {
  datasetId: string;
  /** The range, both ends included. Null is open: no lower or no upper bound. */
  min: number | null;
  max: number | null;
  /** Bounds still to be found: the share of the areas (0–1) below the range, and up to its end. */
  place?: { from: number | null; to: number | null };
}

/** A new criterion keeps the upper half, so that adding one shows at once what it does. */
export const UPPER_HALF = { from: 0.5, to: null };

/** Whether the criterion narrows anything. */
export function isActive(c: Criterion): boolean {
  return c.min !== null || c.max !== null;
}

/** The datasets a criterion can be set on at a level: one figure per area. */
export function criterionDatasets(datasets: DatasetDescriptor[], level: AdminLevel): DatasetDescriptor[] {
  if (level === 'Country') { return []; }
  return datasets.filter(d =>
    d.group !== 'val' &&
    d.supportedLevels.includes(level) &&
    chartTypesForLevel(d, level).some(ct => ct === 'bar' || ct === 'diverging' || ct === 'histogram' || ct === 'scatter'),
  );
}

// ── Values and their order ──────────────────────────────────────────────────

/** The finite values, lowest first. */
export function sortedFinite(values: Record<string, number>): number[] {
  return Object.values(values).filter(Number.isFinite).sort((a, b) => a - b);
}

/** How many of `sorted` are below `v` (or, with `orEqual`, at most `v`). */
function countBelow(sorted: number[], v: number, orEqual = false): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v || (orEqual && sorted[mid] === v)) { lo = mid + 1; } else { hi = mid; }
  }
  return lo;
}

/**
 * The range as two cuts in the sorted values: the areas kept are `sorted[from]` up to,
 * not including, `sorted[to]`. This is what the range slider moves.
 */
export function cutsOf(c: Pick<Criterion, 'min' | 'max'>, sorted: number[]): [number, number] {
  const from = c.min === null ? 0 : countBelow(sorted, c.min);
  const to   = c.max === null ? sorted.length : countBelow(sorted, c.max, true);
  return [from, Math.max(from, to)];
}

/** The bounds for two cuts. A cut at either end leaves that side open. */
export function boundsAt(sorted: number[], from: number, to: number): Pick<Criterion, 'min' | 'max'> {
  const n = sorted.length;
  return {
    min: from <= 0 || n === 0 ? null : sorted[Math.min(from, n - 1)],
    max: to >= n   || n === 0 ? null : sorted[Math.max(to - 1, 0)],
  };
}

/** The criterion with its bounds given up for the shares of the areas they cut off. */
export function asShares(c: Criterion, sorted: number[]): Criterion {
  if (c.place || !isActive(c) || sorted.length === 0) { return c; }
  const [from, to] = cutsOf(c, sorted);
  return {
    datasetId: c.datasetId, min: null, max: null,
    place: {
      from: c.min === null ? null : from / sorted.length,
      to:   c.max === null ? null : to / sorted.length,
    },
  };
}

/** The criterion with the bounds its shares come to on these values. At least one area is kept. */
export function placed(c: Criterion, sorted: number[]): Criterion {
  if (!c.place) { return c; }
  const n = sorted.length;
  if (n === 0) { return { datasetId: c.datasetId, min: null, max: null }; }
  let from = c.place.from === null ? 0 : Math.min(n - 1, Math.round(c.place.from * n));
  let to   = c.place.to   === null ? n : Math.max(1, Math.round(c.place.to * n));
  if (to <= from) { if (from < n - 1) { to = from + 1; } else { from = to - 1; } }
  // A share was asked for, so a bound stays a bound even where it falls on the end.
  return {
    datasetId: c.datasetId,
    min: c.place.from === null ? null : sorted[from],
    max: c.place.to   === null ? null : sorted[to - 1],
  };
}

/**
 * The criteria for another level. A value means something else there (16 000
 * inhabitants is a small municipality and a large DeSO), so each range is carried as
 * the share of the areas it keeps. A dataset the level does not have is dropped.
 */
export function carryToLevel(
  criteria: Criterion[],
  sortedById: Record<string, number[] | undefined>,
  available: DatasetDescriptor[],
): { kept: Criterion[]; dropped: string[] } {
  const kept: Criterion[] = [];
  const dropped: string[] = [];
  for (const c of criteria) {
    if (!available.some(d => d.id === c.datasetId)) { dropped.push(c.datasetId); continue; }
    const sorted = sortedById[c.datasetId];
    if (c.place || !isActive(c))          { kept.push(c); }
    else if (sorted && sorted.length > 0) { kept.push(asShares(c, sorted)); }
    // Without the values there is no share to carry: start over from the default.
    else                                  { kept.push({ datasetId: c.datasetId, min: null, max: null, place: UPPER_HALF }); }
  }
  return { kept, dropped };
}

// ── Matching ────────────────────────────────────────────────────────────────

export interface Matching {
  /** The areas inside every range. */
  areas: Set<string>;
  /** The areas that have a value in any of the criteria's datasets. */
  total: number;
}

/**
 * The areas inside every active criterion's range, or null when no criterion narrows
 * anything. An area without a value in one of the datasets is outside.
 */
export function matchAreas(criteria: Criterion[], valuesById: Record<string, Record<string, number> | undefined>): Matching | null {
  const active = criteria.filter(c => isActive(c) && valuesById[c.datasetId]);
  if (active.length === 0) { return null; }
  const all = new Set<string>();
  for (const c of active) {
    for (const [code, v] of Object.entries(valuesById[c.datasetId]!)) { if (Number.isFinite(v)) { all.add(code); } }
  }
  const areas = new Set<string>();
  for (const code of all) {
    const inside = active.every(c => {
      const v = valuesById[c.datasetId]![code];
      return Number.isFinite(v) && (c.min === null || v >= c.min) && (c.max === null || v <= c.max);
    });
    if (inside) { areas.add(code); }
  }
  return { areas, total: all.size };
}

/** The result with the urval's areas only. */
export function narrowed(result: ScalarDatasetResult, areas: Set<string>): ScalarDatasetResult {
  const keep = ([code]: [string, unknown]) => areas.has(code);
  return {
    ...result,
    values: Object.fromEntries(Object.entries(result.values).filter(keep)),
    labels: Object.fromEntries(Object.entries(result.labels).filter(keep)),
  };
}

// ── Text ────────────────────────────────────────────────────────────────────

/** The range in a few characters: ≥ 16 306 · ≤ 40 % · 20 – 40 % · alla. */
export function describeRange(c: Criterion, unit = ''): string {
  const pct = unit === '%' ? ' %' : '';
  if (c.min !== null && c.max !== null) { return `${formatNumber(c.min)} – ${formatNumber(c.max)}${pct}`; }
  if (c.min !== null) { return `≥ ${formatNumber(c.min)}${pct}`; }
  if (c.max !== null) { return `≤ ${formatNumber(c.max)}${pct}`; }
  return c.place ? '…' : 'alla';
}

// ── URL ─────────────────────────────────────────────────────────────────────

/** `population:16306~,medianinkomst:250~400` — a dataset, its lower and its upper bound. */
export function encodeCriteria(criteria: Criterion[]): string {
  return criteria
    .filter(c => !c.place)
    .map(c => `${c.datasetId}:${c.min ?? ''}~${c.max ?? ''}`)
    .join(',');
}

export function decodeCriteria(raw: string | null, isDataset: (id: string) => boolean): Criterion[] {
  if (!raw) { return []; }
  const criteria: Criterion[] = [];
  for (const part of raw.split(',')) {
    const match = /^([^:]+):(-?[\d.eE+-]*)~(-?[\d.eE+-]*)$/.exec(part);
    if (!match) { continue; }
    const [, datasetId, lo, hi] = match;
    const min = lo === '' ? null : Number(lo);
    const max = hi === '' ? null : Number(hi);
    if (!isDataset(datasetId) || Number.isNaN(min) || Number.isNaN(max)) { continue; }
    if (criteria.some(c => c.datasetId === datasetId)) { continue; }
    criteria.push({ datasetId, min, max });
  }
  return criteria;
}
