import { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { AdminLevel, DatasetDescriptor, DatasetResult } from '@/datasets/types';
import { DATASETS } from '@/datasets/registry';
import { fetchCached, isCached } from '@/datasets/cache';
import { yearFor, yearsAt } from '@/datasets/years';
import { PARTY_COLORS, PARTY_FALLBACK } from '@/datasets/parties';
import { describeFetchError } from '@/datasets/fetchErrors';
import { showToast } from '@/components/ui/toast';
import { theme } from '@/theme';

/** Describes the active colour scale so the legend can draw it. */
export type ColorLegendSpec =
  | { kind: 'classes';  breaks: number[]; colors: string[] }
  | { kind: 'gradient'; domain: [number, number]; center?: number; scale: (value: number) => string };

interface DatasetFetchResult {
  datasetResult: DatasetResult | null;
  /** The year datasetResult is of; null while there is none. */
  resultYear:    number | null;
  colorScale:   ((value: number) => string) | null;
  colorLegend:   ColorLegendSpec | null;
  /** Non-null for election datasets in winner mode: maps geo code → winning party color. */
  mapColorFn:    ((code: string) => string) | null;
  loading:       boolean;
}

/** The theme's ramp for classed values, 0 (light) to 1 (dark). */
const sequential = d3.interpolateRgbBasis([...theme.map.sequential]);
const start = theme.map.sequentialStart;

/**
 * Equal-count classes: each colour covers the same number of areas, so skewed
 * count data (three large counties, eighteen small ones) still shows variation
 * instead of collapsing into one pale class.
 */
function buildQuantileScale(vals: number[]): { scale: (v: number) => string; breaks: number[]; colors: string[] } {
  const distinct = new Set(vals).size;
  const k        = Math.max(2, Math.min(vals.length <= 40 ? 5 : 7, distinct));
  const colors   = d3.range(k).map(i => sequential(start + (i / (k - 1)) * (1 - start)));
  const scale    = d3.scaleQuantile<string>().domain(vals).range(colors);
  return { scale: (v: number) => scale(v), breaks: scale.quantiles(), colors };
}

function divergingInterpolator(t: number): string {
  const [low, mid, high] = theme.map.diverging;
  return t <= 0.5
    ? d3.interpolateRgb(low, mid)(t * 2)
    : d3.interpolateRgb(mid, high)((t - 0.5) * 2);
}

export function useDatasetFetch(
  selectedDatasetId: string | null,
  selectedLevel:     AdminLevel,
  selectedYear:      number,
  /** When set, switches election map from winner-color to a per-party gradient choropleth. */
  activeParty?:      string | null,
  /** Complete merged dataset list (static registry + any extras). Defaults to DATASETS. */
  allDatasets?:      DatasetDescriptor[],
  /** Active breakdown dimension (e.g. consumer category vs fuel type). */
  activeBreakdownId?: string | null,
): DatasetFetchResult {
  const [datasetResult, setDatasetResult] = useState<DatasetResult | null>(null);
  // The year datasetResult is of: behind selectedYear while a new year is on its way.
  const [resultYear,    setResultYear]    = useState<number | null>(null);
  const [colorScale,    setColorScale]    = useState<((value: number) => string) | null>(null);
  const [colorLegend,   setColorLegend]   = useState<ColorLegendSpec | null>(null);
  const [mapColorFn,    setMapColorFn]    = useState<((code: string) => string) | null>(null);
  const [loading,       setLoading]       = useState(false);
  // Bumped by the "Försök igen" toast action; failures are never cached, so
  // re-running the effect is a real retry.
  const [retryToken,    setRetryToken]    = useState(0);
  const fetchGenRef    = useRef(0);
  // Ref so the clearing effect can read the current year without adding it to
  // its deps (year changes intentionally keep old data visible until new data arrives).
  const selectedYearRef = useRef(selectedYear);
  selectedYearRef.current = selectedYear;

  // Immediately clear stale data when the level or dataset changes.
  // Year changes intentionally keep old data visible until new data arrives.
  // Skip clearing when the incoming data is already in the session cache —
  // the async .then() will deliver it in the same event-loop tick anyway,
  // so clearing first just causes a needless blank-choropleth flash.
  useEffect(() => {
    if (!isCached(selectedDatasetId ?? '', selectedLevel, selectedYearRef.current, activeBreakdownId ?? undefined)) {
      setDatasetResult(null);
      setResultYear(null);
      setColorScale(null);
      setColorLegend(null);
      setMapColorFn(null);
    }
  }, [selectedDatasetId, selectedLevel, activeBreakdownId]);

  useEffect(() => {
    if (!selectedDatasetId) { return; }

    const datasets = allDatasets ?? DATASETS;
    const descriptor = datasets.find((d) => d.id === selectedDatasetId);
    if (!descriptor) { return; }

    const gen = ++fetchGenRef.current;

    setLoading(true);

    fetchCached(descriptor, selectedLevel, selectedYear, activeBreakdownId ?? undefined)
      .then((result) => {
        if (gen !== fetchGenRef.current) { return; }

        setDatasetResult(result);
        // A dataset without years (KPI) is of no year: nothing downstream should state one.
        setResultYear(yearsAt(descriptor, selectedLevel).length > 0 ? yearFor(descriptor, selectedLevel, selectedYear) : null);

        if (result.kind === 'election') {
          if (activeParty) {
            // Party choropleth mode: build a gradient from white → party color.
            const partyColor = PARTY_COLORS[activeParty] ?? PARTY_FALLBACK;
            const shares = Object.values(result.partyVotes)
              .map(v => v[activeParty] ?? 0)
              .filter(Number.isFinite);
            const maxShare = shares.length > 0 ? Math.max(...shares) : 50;
            const scale = d3
              .scaleSequential((t: number) => d3.interpolate(theme.map.partyRampStart, partyColor)(t))
              .domain([0, maxShare])
              .clamp(true);
            setColorScale(() => scale);
            setColorLegend({ kind: 'gradient', domain: [0, maxShare], scale });
            setMapColorFn(null);
          } else {
            // Winner mode: color each area by the winning party.
            const winnerByGeo = result.winnerByGeo;
            setColorScale(null);
            setColorLegend(null);
            // The theme's "no result" colour is distinct from the Övriga gray and from
            // every party colour, so areas with no election data are clearly "no data".
            setMapColorFn(() => (code: string) => PARTY_COLORS[winnerByGeo[code]] ?? theme.map.noResult);
          }
        } else if (result.kind === 'scalar') {
          // Scalar: quantile classes, or a diverging gradient around a centre value.
          const vals = Object.values(result.values).filter(Number.isFinite);
          setMapColorFn(null);
          if (vals.length > 0) {
            if (descriptor.colorScaleType === 'diverging' && descriptor.divergingCenter !== undefined) {
              // Each half spans its own side of the data, so a ratio that can't go
              // below 0 doesn't get a legend running to −7, and the below-centre
              // areas use the full blue range instead of one sliver.
              const center = descriptor.divergingCenter;
              const lo     = Math.min(center, ...vals);
              const hi     = Math.max(center, ...vals);
              const scale  = d3.scaleDiverging(divergingInterpolator)
                .domain([lo, center, hi])
                .clamp(true);
              setColorScale(() => scale);
              setColorLegend({ kind: 'gradient', domain: [lo, hi], center, scale });
            } else {
              const { scale, breaks, colors } = buildQuantileScale(vals);
              setColorScale(() => scale);
              setColorLegend({ kind: 'classes', breaks, colors });
            }
          } else {
            setColorScale(null);
            setColorLegend(null);
          }
        } else {
          // Non-scalar, non-election (donut, categorical-share): no map color scale needed.
          setColorScale(null);
          setColorLegend(null);
          setMapColorFn(null);
        }

        setLoading(false);
      })
      .catch((err) => {
        if (gen === fetchGenRef.current) {
          console.error('Dataset fetch failed:', err);
          setLoading(false);
          showToast(describeFetchError(descriptor.label, descriptor.source, err), {
            action: { label: 'Försök igen', onClick: () => setRetryToken(t => t + 1) },
          });
        }
      });
  }, [selectedDatasetId, selectedLevel, selectedYear, activeParty, allDatasets, activeBreakdownId, retryToken]);

  return { datasetResult, resultYear, colorScale, colorLegend, mapColorFn, loading };
}
