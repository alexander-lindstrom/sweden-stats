/**
 * Session-scoped cache for dataset results and hierarchy data.
 *
 * Two layers:
 *   1. resultCache   — DatasetResult keyed by "datasetId:level:year"
 *   2. hierarchyCache — GeoHierarchyNode keyed by "datasetId:year"
 *
 * In-flight deduplication: if the same key is requested while a fetch is
 * already in progress, the same Promise is returned rather than firing a
 * second network request.
 */

import { AdminLevel, DatasetDescriptor, DatasetResult, GeoHierarchyNode, TimeSeriesNode } from './types';
import { idbGet, idbSet } from './idbCache';
import { recordFetch } from './fetchTiming';
import { yearFor } from './years';

const resultCache      = new Map<string, DatasetResult>();
const hierarchyCache   = new Map<string, GeoHierarchyNode>();
const timeSeriesCache  = new Map<string, TimeSeriesNode[]>();

const resultInFlight      = new Map<string, Promise<DatasetResult>>();
const hierarchyInFlight   = new Map<string, Promise<GeoHierarchyNode>>();
const timeSeriesInFlight  = new Map<string, Promise<TimeSeriesNode[]>>();

function resultKey(datasetId: string, level: AdminLevel, year: number, breakdownId?: string): string {
  const base = `${datasetId}:${level}:${year}`;
  return breakdownId ? `${base}:${breakdownId}` : base;
}

function hierarchyKey(datasetId: string, year: number): string {
  return `${datasetId}:${year}`;
}

function timeSeriesKey(datasetId: string, level: AdminLevel, featureCode?: string, breakdownId?: string): string {
  let key = featureCode ? `${datasetId}:${level}:${featureCode}` : `${datasetId}:${level}`;
  if (breakdownId) { key += `:${breakdownId}`; }
  return key;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Fetch a DatasetResult, using memory cache → IDB → network.
 *
 * A year the dataset does not have at this level gives its nearest year instead: the
 * map's own dataset is always asked for a year it has, but the datasets fetched beside
 * it (a scatter axis, filter criteria, an area's parts one level down) need not have
 * the same years.
 */
export function fetchCached(
  descriptor: DatasetDescriptor,
  level: AdminLevel,
  wantedYear: number,
  breakdownId?: string,
): Promise<DatasetResult> {
  const year = yearFor(descriptor, level, wantedYear);
  const key  = resultKey(descriptor.id, level, year, breakdownId);
  const t0  = performance.now();

  const cached = resultCache.get(key);
  if (cached) {
    recordFetch({ key, source: 'memory', durationMs: performance.now() - t0 });
    return Promise.resolve(cached);
  }

  const inflight = resultInFlight.get(key);
  if (inflight) { return inflight; }

  const promise = idbGet(key)
    .then(async (idbResult) => {
      if (idbResult) {
        resultCache.set(key, idbResult);
        recordFetch({ key, source: 'idb', durationMs: performance.now() - t0 });
        return idbResult;
      }

      const result = await descriptor.fetch(level, year, breakdownId);
      resultCache.set(key, result);
      idbSet(key, result).catch(() => {});
      recordFetch({ key, source: 'network', durationMs: performance.now() - t0 });
      return result;
    })
    .finally(() => {
      resultInFlight.delete(key);
    });

  resultInFlight.set(key, promise);
  return promise;
}

/** Fetch a GeoHierarchyNode, using cache or deduplicating in-flight requests. */
export async function fetchHierarchyCached(
  descriptor: DatasetDescriptor,
  year: number,
): Promise<GeoHierarchyNode | null> {
  if (!descriptor.fetchHierarchy) {return null;}

  const key = hierarchyKey(descriptor.id, year);

  const cached = hierarchyCache.get(key);
  if (cached) {return cached;}

  const inflight = hierarchyInFlight.get(key);
  if (inflight) {return inflight;}

  const promise = descriptor
    .fetchHierarchy(year)
    .then(result => {
      hierarchyCache.set(key, result);
      hierarchyInFlight.delete(key);
      return result;
    })
    .catch(err => {
      hierarchyInFlight.delete(key);
      throw err;
    });

  hierarchyInFlight.set(key, promise);
  return promise;
}

/** Fetch a TimeSeriesNode[], using cache or deduplicating in-flight requests. */
export async function fetchTimeSeriesCached(
  descriptor: DatasetDescriptor,
  level: AdminLevel,
  featureCode?: string,
  breakdownId?: string,
): Promise<TimeSeriesNode[] | null> {
  if (!descriptor.fetchTimeSeries) { return null; }

  const key = timeSeriesKey(descriptor.id, level, featureCode, breakdownId);

  const cached = timeSeriesCache.get(key);
  if (cached) { return cached; }

  const inflight = timeSeriesInFlight.get(key);
  if (inflight) { return inflight; }

  const promise = descriptor
    .fetchTimeSeries(level, featureCode, breakdownId)
    .then(result => {
      timeSeriesCache.set(key, result);
      timeSeriesInFlight.delete(key);
      return result;
    })
    .catch(err => {
      timeSeriesInFlight.delete(key);
      throw err;
    });

  timeSeriesInFlight.set(key, promise);
  return promise;
}

/** One result to have ready: what fetchCached takes. */
export interface WarmTask {
  descriptor:   DatasetDescriptor;
  level:        AdminLevel;
  year:         number;
  breakdownId?: string;
}

function isWanted({ descriptor, level, year, breakdownId }: WarmTask): boolean {
  if (!descriptor.supportedLevels.includes(level)) { return false; }
  const key = resultKey(descriptor.id, level, yearFor(descriptor, level, year), breakdownId);
  return !resultCache.has(key) && !resultInFlight.has(key);
}

/**
 * Start fetching a result the user is about to ask for, such as the dataset under
 * the pointer. Does nothing if it is cached, in flight, or not offered.
 */
export function prefetch(task: WarmTask): void {
  if (!isWanted(task)) { return; }
  fetchCached(task.descriptor, task.level, task.year, task.breakdownId).catch(() => { /* the real fetch reports it */ });
}

let warmQueue: WarmTask[] = [];
let warming = false;

// A pause, then the next idle moment. Without the pause the results arrive back to
// back whenever SCB answers fast, and handling them is one long stall instead of
// several short ones. Safari has no requestIdleCallback.
const WARM_PAUSE_MS = 500;
function whenIdle(run: () => void): void {
  setTimeout(() => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(run, { timeout: 3000 });
    } else {
      run();
    }
  }, WARM_PAUSE_MS);
}

/**
 * Fetch results the user may ask for next, in the order given: one at a time, each
 * started when the browser is idle. Fetching them all at once, as this once did,
 * stalls a slow device for seconds while it parses them, and spends most of SCB's
 * 30 calls per 10 seconds on a first visit. A new call replaces what is left of the
 * list before it.
 */
export function warmInBackground(tasks: WarmTask[]): void {
  warmQueue = tasks.slice();
  if (!warming) {
    warming = true;
    whenIdle(warmNext);
  }
}

function warmNext(): void {
  let task = warmQueue.shift();
  while (task && !isWanted(task)) { task = warmQueue.shift(); }
  if (!task) {
    warming = false;
    return;
  }
  fetchCached(task.descriptor, task.level, task.year, task.breakdownId)
    .catch(() => { /* a background failure is nobody's problem */ })
    .finally(() => whenIdle(warmNext));
}

/** True if the result for this key is already in cache (instant access). */
export function isCached(datasetId: string, level: AdminLevel, year: number, breakdownId?: string): boolean {
  return resultCache.has(resultKey(datasetId, level, year, breakdownId));
}

/** True if the hierarchy of this dataset and year is already in cache. */
export function isHierarchyCached(datasetId: string, year: number): boolean {
  return hierarchyCache.has(hierarchyKey(datasetId, year));
}
