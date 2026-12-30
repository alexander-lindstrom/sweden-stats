import { useMemo, useRef, useState } from 'react';
import useResizeObserver from '@/hooks/useResizeObserver';
import type { TimeSeriesNode } from '@/datasets/types';
import { Spinner } from '@/components/ui/Spinner';
import { DonutChart, type DonutItem } from './DonutChart';
import { MultiLineChart } from './MultiLineChart';

interface Props {
  /** The parts in the page's year, as the ring and its list show them. */
  items:        DonutItem[];
  /** What the parts are parts of: "Elproduktion per kraftslag". */
  title:        string;
  unit:         string;
  year:         number;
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

/**
 * Parts of a whole, now and over time, on one page: the ring and its list for the
 * page's year beside the time series of the same parts in the same colours. Pointing
 * at a part in either marks it in both, the year is marked on the time axis, and a
 * click there makes that year the page's.
 */
export function PartsOverTime({ items, title, unit, year, series, seriesUnit, colors, onYearChange }: Props) {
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
  const wide = !!box && box.width >= WIDE_FROM;

  const ring = (
    <DonutChart
      items={items}
      title={`${title} ${year}`}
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
        markYear={year}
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
