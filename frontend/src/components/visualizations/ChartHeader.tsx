import type { ReactNode } from 'react';

interface Props {
  /** What the chart shows: the measure, or the area it is of. */
  title:     ReactNode;
  /**
   * The year the figures are of, set right after the title ("Medianinkomst 2020").
   * None for figures that are of no one year (a time series, a dataset without years).
   */
  year?:     number | null;
  /** The unit, or a short note on how to read the figures ("tkr", "andel röster, %"). */
  unit?:     ReactNode;
  /** A legend or a control, set to the right. */
  children?: ReactNode;
  /** Stays at the top while a long list scrolls under it. */
  sticky?:   boolean;
}

/**
 * What stands above a chart: what is measured and of which year, and under it in which
 * unit and how to read the figures, so that no chart needs a rotated axis title or a
 * title below its last row to say it. Two lines, because the note on how to read can be
 * a phrase ("% · antal län per intervall") and the title must not share a line with it.
 */
export function ChartHeader({ title, year, unit, children, sticky = false }: Props) {
  return (
    <div className={`pb-2 text-xs bg-neutral-50 ${sticky ? 'sticky top-0 z-10 pt-1' : ''}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold text-neutral-700">{title}{typeof year === 'number' && ` ${year}`}</span>
        {children && <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">{children}</span>}
      </div>
      {unit && <div className="pt-0.5 text-neutral-500">{unit}</div>}
    </div>
  );
}
