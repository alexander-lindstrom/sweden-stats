import { useMemo, useRef, useState } from 'react';
import useResizeObserver from '@/hooks/useResizeObserver';
import type { TimeSeriesNode } from '@/datasets/types';
import { Spinner } from '@/components/ui/Spinner';
import { DonutChart, type DonutGap, type DonutItem } from './DonutChart';
import { MultiLineChart } from './MultiLineChart';
import { CT } from './chartTokens';

interface Props {
  /** The parts in the year on screen, as the ring and its list show them. */
  items:        DonutItem[];
  /** What the parts are parts of: "Elproduktion per kraftslag". */
  title:        string;
  unit:         string;
  /** The year the parts are of: the ring's title, and the year its missing parts are worked out for. */
  year:         number | null;
  /** The year the page's control shows, marked in the time series. It is ahead of `year` while a new year is fetched. */
  markYear?:    number;
  /** The same parts over the years, a series per part with the part's code as its id. */
  series:       TimeSeriesNode[] | null;
  /** The unit as the time series writes it, where it differs from the ring's. */
  seriesUnit?:  string;
  /** The parts' colours by code, for the lines of parts the page's year lacks. */
  colors?:      Map<string, string>;
  /** A click on a year in the time series. */
  onYearChange: (year: number) => void;
}

const WIDE_FROM     = 900;   // narrower than this the two parts stack and the page scrolls
const STACKED_RING  = 150;   // the ring's radius when stacked
const STACKED_LINES = 340;   // the time series' height when stacked

const yearOf = (date: string) => new Date(date).getFullYear();

/**
 * The parts the ring lacks in a year: those with a figure in some other year and
 * none in this one, each with the run of years around this one that it has none for.
 *
 * Whether a part with no figure was withheld, not yet measured or did not exist the
 * source does not say (SCB marks all three ".."), and a part's first year is no
 * sign of it: the energy tables have no industry for 2009 and no solar power before
 * 2021. So every such part is named, with its years. This takes for granted that a
 * part without a figure is not counted in another part.
 */
function missingParts(items: DonutItem[], series: TimeSeriesNode[], year: number, colors: Map<string, string>): DonutGap[] {
  const yearsOf = new Map(series.map(s => [s.id, new Set(s.points.map(p => yearOf(p.date)))]));
  // The series are of these parts and reach this year, or they say nothing about it:
  // for a moment after the breakdown is changed the ring is of one and the series of the other.
  if (items.length === 0 || !items.every(item => yearsOf.get(item.code)?.has(year))) { return []; }

  const allYears = [...new Set([...yearsOf.values()].flatMap(years => [...years]))].sort((a, b) => a - b);
  const at       = allYears.indexOf(year);
  return series
    .flatMap(s => {
      const years = yearsOf.get(s.id);
      if (!years || years.size === 0 || years.has(year)) { return []; }
      let from = at;
      let to   = at;
      while (from > 0 && !years.has(allYears[from - 1])) { from--; }
      while (to < allYears.length - 1 && !years.has(allYears[to + 1])) { to++; }
      // What the part was in the nearest year it has a figure for, which only orders the list.
      const nearest = s.points.reduce((a, b) => (Math.abs(yearOf(b.date) - year) < Math.abs(yearOf(a.date) - year) ? b : a));
      return [{ code: s.id, label: s.label, color: colors.get(s.id) ?? CT.other, from: allYears[from], to: allYears[to], size: nearest.value }];
    })
    // Largest first, as the parts above them are.
    .sort((a, b) => b.size - a.size)
    .map(({ size: _size, ...gap }) => gap);
}

/**
 * Parts of a whole, now and over time, on one page: the ring and its list for the
 * page's year beside the time series of the same parts in the same colours. Pointing
 * at a part in either marks it in both, the year is marked on the time axis, and a
 * click there makes that year the page's. A part the year has no figure for is
 * listed as missing under the ring, which would otherwise look whole.
 */
export function PartsOverTime({ items, title, unit, year, markYear, series, seriesUnit, colors, onYearChange }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box    = useResizeObserver(boxRef);
  const [pointed, setPointed] = useState<string | null>(null);

  // The lines take the colours of the ring's parts; a part the year lacks keeps the
  // dataset's. Kept between renders: a new map would draw the time series again,
  // and pointing at a part renders this page.
  const lineColors = useMemo(
    () => new Map([...(colors ?? []), ...items.map(i => [i.code, i.color] as const)]),
    [colors, items],
  );
  const missing = useMemo(
    () => (series && year !== null ? missingParts(items, series, year, lineColors) : []),
    [items, series, year, lineColors],
  );
  const wide = !!box && box.width >= WIDE_FROM;

  const ring = (
    <DonutChart
      items={items}
      title={title}
      year={year}
      missing={missing}
      unit={unit}
      detailed
      size={wide ? undefined : STACKED_RING}
      highlightId={pointed}
      onHighlight={setPointed}
    />
  );
  const lines = series
    ? (
      <MultiLineChart
        data={series}
        title="Över tid"
        unit={seriesUnit ?? unit}
        colorOverrides={lineColors}
        namedBeside
        highlightId={pointed}
        onHighlight={setPointed}
        markYear={markYear}
        onPickYear={onYearChange}
      />
    )
    : <div className="h-full flex items-center justify-center"><Spinner /></div>;

  return (
    <div ref={boxRef} className={`w-full h-full ${wide ? 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-10' : 'overflow-y-auto'}`}>
      {box && (wide
        ? <>
            <div className="min-h-0 min-w-0">{ring}</div>
            <div className="min-h-0 min-w-0">{lines}</div>
          </>
        : <>
            {ring}
            <div className="mt-8" style={{ height: STACKED_LINES }}>{lines}</div>
          </>
      )}
    </div>
  );
}
