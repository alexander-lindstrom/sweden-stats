import type { ReactNode } from 'react';

interface Props {
  /** What the chart shows: the measure, or the area it is of. */
  title:     ReactNode;
  /** The unit, or a short note on how to read the figures ("tkr", "andel röster, %"). */
  unit?:     ReactNode;
  /** A legend or a control, set to the right. */
  children?: ReactNode;
  /** Stays at the top while a long list scrolls under it. */
  sticky?:   boolean;
}

/**
 * The line above a chart that says what is measured and in which unit, so that no
 * chart needs a rotated axis title or a title below its last row to say it.
 */
export function ChartHeader({ title, unit, children, sticky = false }: Props) {
  return (
    <div className={`flex flex-wrap items-baseline gap-x-2 gap-y-1 pb-2 text-xs bg-neutral-50 ${sticky ? 'sticky top-0 z-10 pt-1' : ''}`}>
      <span className="font-semibold text-neutral-700">{title}</span>
      {unit && <span className="text-neutral-500">{unit}</span>}
      {children && <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">{children}</span>}
    </div>
  );
}
