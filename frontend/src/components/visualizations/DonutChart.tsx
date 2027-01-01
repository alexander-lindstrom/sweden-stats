import { useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import useResizeObserver from '@/hooks/useResizeObserver';
import { formatCompact, formatCount, formatNumber, formatPercent, formatWithUnit } from '@/utils/format';
import { SectionLabel } from '@/components/ui/SectionLabel';
import { ChartHeader } from './ChartHeader';
import { ChartTooltip } from './ChartTooltip';

export interface DonutItem {
  code:  string;
  label: string;
  value: number;
  color: string;
}

/** A part the source has no figure for in the year shown, though it has for other years. */
export interface DonutGap {
  code:  string;
  label: string;
  color: string;
  /** The years in a row without a figure, the year shown among them. */
  from:  number;
  to:    number;
}

interface Props {
  /** The parts, drawn clockwise from twelve o'clock and listed in the order given. */
  items:         DonutItem[];
  /** What the parts are parts of, above the chart. */
  title?:        string;
  /** The year the parts are of, after the title. */
  year?:         number | null;
  /**
   * The parts that should have been here and are not. They are listed under the
   * others with the years they lack, and the sum in the hole says how many it is
   * without: a ring is always a full circle, so nothing else tells a reader that
   * half of it is not there.
   */
  missing?:      DonutGap[];
  /** Unit of the values: in the hole under the total, over the value column, in the tooltip. */
  unit?:         string;
  /**
   * Outer radius in px. Without it the chart fills the box it is given, is centred
   * in it and takes its radius from the space.
   */
  size?:         number;
  /** Radius of the hole as a share of the outer radius. */
  holeRatio?:    number;
  /** List only the first N parts; the ring still shows all of them. */
  topN?:         number;
  /** The values are shares already (an election result): no value column, no total. */
  valueIsShare?: boolean;
  /**
   * The list as a table: a bar per part, its value and its share in columns, and the
   * total in the hole. Without it the list is a name and a share, for a small card.
   */
  detailed?:     boolean;
  /** The part another chart on the page points at (its line in the time series); marked here too. */
  highlightId?:  string | null;
  /** The part the pointer is at here, for that other chart. */
  onHighlight?:  (code: string | null) => void;
}

const GROW      = 4;     // how far the part under the pointer stands out of the ring
const BAR_MAX   = 120;   // the largest part's bar in the list
const SIDE_MIN  = 840;   // narrower than this, the list goes under the ring: beside it the names would be cut to a letter
const LIST_ROW  = 24;    // a row of the detailed list, for the room the ring is left under it
const GAP_NOTE  = 64;    // the heading over the missing parts and the sentence under them

const NONE_MISSING: DonutGap[] = [];

/**
 * A ring of parts of a whole with its list. The ring gives the picture, the list the
 * figures: every part's value and share stand in aligned columns, and a bar per row
 * makes parts comparable that the ring cannot tell apart. Pointing at a part or at
 * its row marks both.
 */
export function DonutChart({
  items,
  title,
  year,
  missing      = NONE_MISSING,
  unit         = '',
  size,
  holeRatio    = 0.62,
  topN,
  valueIsShare = false,
  detailed     = false,
  highlightId,
  onHighlight,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box    = useResizeObserver(boxRef);
  const [own, setOwn] = useState<string | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  // The part under the pointer here, else the one the chart beside this one points at.
  const hovered    = own ?? highlightId ?? null;
  const setHovered = (code: string | null) => { setOwn(code); onHighlight?.(code); };

  const visible = useMemo(() => items.filter(i => i.value > 0), [items]);

  const fills  = size === undefined;
  const gapRoom = missing.length > 0 ? missing.length * LIST_ROW + GAP_NOTE : 0;
  const beside = fills && !!box && box.width >= SIDE_MIN;
  // Beside its list the ring has the box's height; over it, what the list leaves.
  const room   = !box ? 0 : beside
    ? Math.min(box.width * 0.22, (box.height - 80) / 2)
    : Math.min(box.width * 0.38, (box.height - visible.length * LIST_ROW - 64 - gapRoom) / 2);
  const radius = size ?? (box ? Math.round(Math.max(110, Math.min(room, 200))) : 0);
  const side = radius * 2 + GROW * 2 + 2;
  const total   = visible.reduce((s, i) => s + i.value, 0);

  const arcs = useMemo(() => {
    if (radius <= 0) { return []; }
    // A 2 px gap that the ground shows through separates the parts (1 px on a small ring).
    const gap = radius >= 80 ? 2 : 1;
    const pie = d3.pie<DonutItem>().sort(null).value(d => d.value).padAngle(gap / radius);
    const arc = d3.arc<d3.PieArcDatum<DonutItem>>()
      .innerRadius(radius * holeRatio)
      .padRadius(radius)
      .cornerRadius(radius >= 80 ? 2 : 1);
    return pie(visible).map(d => {
      // A part thinner than the gap itself would be eaten by it: it is drawn to its
      // full angle, square, so that it still shows as a line of its colour.
      const thin = (d.endAngle - d.startAngle - d.padAngle) * radius < gap * 1.5;
      const path = (outer: number) => (thin
        ? arc.cornerRadius(0).outerRadius(outer)({ ...d, padAngle: 0 })
        : arc.cornerRadius(radius >= 80 ? 2 : 1).outerRadius(outer)(d)) ?? '';
      return { item: d.data, rest: path(radius), out: path(radius + GROW) };
    });
  }, [visible, radius, holeRatio]);

  const listed   = topN !== undefined ? visible.slice(0, topN) : visible;
  const maxValue = Math.max(...visible.map(i => i.value), 0);
  // One number of decimals for the whole value column.
  const decimals = maxValue >= 1000 || visible.every(i => Number.isInteger(i.value)) ? 0 : 1;
  const shareOf  = (item: DonutItem) => (total > 0 ? item.value / total * 100 : 0);

  const columns = detailed
    // Under the ring the name takes what is left; the bars are full length where the box has room for them.
    ? (beside ? `auto auto ${BAR_MAX}px auto auto` : `auto minmax(0,1fr) ${box && box.width >= 420 ? BAR_MAX : 56}px auto auto`)
    : 'auto minmax(0,1fr) auto';
  const span = detailed ? 'col-span-5' : 'col-span-3';

  const ring = radius > 0 && (
    <div className="relative flex-shrink-0" style={{ width: side, height: side }}>
      <svg
        width={side} height={side} className="block"
        role="img" aria-label={title ? `${title}${typeof year === 'number' ? ` ${year}` : ''}` : 'Fördelning'}
        onMouseLeave={() => { setHovered(null); setPointer(null); }}
      >
        <g transform={`translate(${side / 2},${side / 2})`}>
          {arcs.map(({ item, rest, out }) => (
            <path
              key={item.code}
              d={hovered === item.code ? out : rest}
              fill={item.color}
              opacity={hovered !== null && hovered !== item.code ? 0.5 : 1}
              onMouseMove={e => { setHovered(item.code); setPointer({ x: e.clientX, y: e.clientY }); }}
              onMouseLeave={() => { setHovered(null); setPointer(null); }}
            />
          ))}
        </g>
      </svg>
      {detailed && !valueIsShare && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span
            className="font-bold tabular-nums tracking-tight text-neutral-900 leading-none"
            style={{ fontSize: Math.round(Math.max(18, radius * 0.17)) }}
          >
            {formatCompact(total)}
          </span>
          {unit && <span className="text-xs text-neutral-500 mt-1.5">{unit}</span>}
          {missing.length > 0 && (
            <span className="text-2xs font-semibold text-neutral-700 mt-1">
              {formatCount(missing.length, 'del', 'delar')} saknas
            </span>
          )}
        </div>
      )}
    </div>
  );

  const list = (
    <div
      className={`grid items-center gap-x-3 text-xs ${beside ? 'w-max' : 'w-full'}`}
      style={{ gridTemplateColumns: columns }}
    >
      {detailed && (
        <div className={`${span} grid grid-cols-subgrid px-2 pb-1 text-2xs text-neutral-500`}>
          <span className="col-start-4 text-right">{valueIsShare ? '' : unit}</span>
          <span className="text-right">Andel</span>
        </div>
      )}
      {listed.map(item => {
        const share = shareOf(item);
        return (
          <div
            key={item.code}
            className={`${span} grid grid-cols-subgrid items-center rounded px-2 ${detailed ? 'py-1' : 'py-0.5'} ${hovered === item.code ? 'bg-neutral-100' : ''}`}
            onMouseEnter={() => setHovered(item.code)}
            onMouseLeave={() => setHovered(null)}
          >
            <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: item.color }} />
            <span className="text-neutral-700 truncate min-w-0" title={item.label}>{item.label}</span>
            {detailed && (
              <span
                className="h-1.5 rounded-r-sm"
                style={{ width: `${Math.max(maxValue > 0 ? item.value / maxValue * 100 : 0, 1.5)}%`, backgroundColor: item.color }}
              />
            )}
            {detailed && (
              <span className="tabular-nums text-neutral-500 text-right whitespace-nowrap">
                {valueIsShare ? '' : formatNumber(item.value, decimals, true)}
              </span>
            )}
            <span className="tabular-nums text-neutral-800 text-right whitespace-nowrap">
              {formatPercent(share, 1, true)}
            </span>
          </div>
        );
      })}
      {missing.length > 0 && (
        <div data-missing-note className={`${span} grid grid-cols-subgrid items-center mt-2 border-t border-neutral-200 pt-2`}>
          <SectionLabel className={`${span} px-2 pb-0.5`}>Uppgift saknas i källan</SectionLabel>
          {missing.map(part => (
            <div
              key={part.code}
              className={`${span} grid grid-cols-subgrid items-center rounded px-2 ${detailed ? 'py-1' : 'py-0.5'} ${hovered === part.code ? 'bg-neutral-100' : ''}`}
              onMouseEnter={() => setHovered(part.code)}
              onMouseLeave={() => setHovered(null)}
            >
              {/* Hollow: the part has a colour and no figure. */}
              <span className="w-2 h-2 rounded-sm border" style={{ borderColor: part.color }} />
              <span className="text-neutral-500 truncate min-w-0" title={part.label}>{part.label}</span>
              <span className={`${detailed ? 'col-span-3' : ''} tabular-nums text-neutral-500 text-right whitespace-nowrap`}>
                {part.from === part.to ? part.from : `${part.from}–${part.to}`}
              </span>
            </div>
          ))}
          {/* As wide as the list and no wider: without a width of its own the sentence would set the list's. */}
          <p className={`${span} w-0 min-w-full px-2 pt-1 text-2xs leading-snug text-neutral-500`}>
            {valueIsShare ? 'Andelarna' : 'Summan och andelarna'}
            {typeof year === 'number' && ` för ${year}`} gäller bara de delar som har en uppgift.
          </p>
        </div>
      )}
    </div>
  );

  const hoveredItem = pointer && visible.find(i => i.code === hovered);

  return (
    <div className={fills ? 'w-full h-full flex flex-col' : 'w-full'}>
      {title && <ChartHeader title={title} year={year} />}
      <div
        ref={boxRef}
        className={fills
          ? `flex-1 min-h-0 overflow-y-auto flex ${beside ? 'flex-row items-center justify-center gap-10' : 'flex-col items-center gap-4'}`
          : 'flex flex-col items-center gap-3'}
      >
        {ring}
        {radius > 0 && list}
      </div>
      {hoveredItem && pointer && (
        <ChartTooltip x={pointer.x} y={pointer.y}>
          <div className="font-semibold">{hoveredItem.label}</div>
          <div className="text-tooltip-muted tabular-nums">
            {valueIsShare
              ? formatPercent(shareOf(hoveredItem), 1, true)
              : `${formatWithUnit(hoveredItem.value, unit)} · ${formatPercent(shareOf(hoveredItem), 1, true)}`}
          </div>
        </ChartTooltip>
      )}
    </div>
  );
}
