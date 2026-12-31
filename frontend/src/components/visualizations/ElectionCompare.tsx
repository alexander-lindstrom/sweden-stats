import { useRef, useState } from 'react';
import * as d3 from 'd3';
import useResizeObserver from '@/hooks/useResizeObserver';
import { PARTY_CODES, PARTY_COLORS, PARTY_FALLBACK, PARTY_LABELS } from '@/datasets/parties';
import { differenceUnit, formatNumber, formatPercent, formatSigned } from '@/utils/format';
import { ChartTooltip } from './ChartTooltip';

interface Area {
  name:  string;
  /** Votes or shares per party; null where the area has no result. */
  votes: Record<string, number> | null;
}

interface Props {
  /** The selected area: its bar is the upper one, and its result orders the parties. */
  primary:    Area;
  comparison: Area;
}

/** The areas' colours, as everywhere on the profile: selected, then compared. */
const AREA_FILL = ['bg-brand-500', 'bg-compare-500'] as const;

/** About this many steps on the axis, and fewer where it is shorter than `SHORT_AXIS` px. */
const TICKS       = 4;
const TICKS_SHORT = 2;
const SHORT_AXIS  = 120;

/** Each party's share of the area's votes, in percent. */
function sharesOf(votes: Record<string, number> | null): Record<string, number> | null {
  if (!votes) { return null; }
  const total = PARTY_CODES.reduce((sum, p) => sum + (votes[p] ?? 0), 0);
  if (total <= 0) { return null; }
  return Object.fromEntries(PARTY_CODES.map(p => [p, (votes[p] ?? 0) / total * 100]));
}

/**
 * Two areas' election results on one scale: a row per party with a bar for each
 * area, so that a party is compared along its own row, over an axis in percent.
 * The parties are in the order of the selected area's result, largest first. The
 * bars are in the areas' colours; the party's own colour is the mark before its
 * name. The figures themselves are in the tooltip.
 */
export function ElectionCompare({ primary, comparison }: Props) {
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);
  const axisRef = useRef<HTMLSpanElement>(null);
  const axis    = useResizeObserver(axisRef);

  const areas  = [primary, comparison];
  const shares = areas.map(a => sharesOf(a.votes));
  const [first, second] = shares;

  const rows = PARTY_CODES
    .map(code => ({
      code,
      label:  PARTY_LABELS[code] ?? code,
      color:  PARTY_COLORS[code] ?? PARTY_FALLBACK,
      values: shares.map(s => (s ? s[code] : null)),
    }))
    .filter(r => r.values.some(v => v !== null && v > 0))
    .sort((a, b) => {
      const by = (s: Record<string, number> | null) => (s ? s[b.code] - s[a.code] : 0);
      return by(first) || by(second);
    });

  if (rows.length === 0) {
    return <p className="text-sm text-neutral-400">Ingen data tillgänglig.</p>;
  }

  const steps = axis && axis.width < SHORT_AXIS ? TICKS_SHORT : TICKS;
  const scale = d3.scaleLinear()
    .domain([0, Math.max(...rows.flatMap(r => r.values.map(v => v ?? 0)))])
    .nice(steps);
  const end   = scale.domain()[1];
  const at    = (v: number) => v / end * 100;
  const ticks = scale.ticks(steps);
  const figure  = (v: number | null) => (v === null ? '—' : formatPercent(v, 1, true));
  const hovered = hover && rows.find(r => r.code === hover.code);

  return (
    <div
      className="grid items-center gap-x-2 text-xs"
      style={{ gridTemplateColumns: 'auto minmax(0,max-content) minmax(4rem,1fr)' }}
    >
      {/* Which bar is which area. */}
      <div className="col-span-3 flex flex-wrap items-center gap-x-3 gap-y-0.5 min-w-0 px-2 pb-1.5 text-2xs font-semibold text-neutral-700">
        {areas.map((area, i) => (
          <span key={i} className="flex items-center gap-1.5 min-w-0">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${AREA_FILL[i]}`} />
            <span className="truncate">{area.name}</span>
            {!shares[i] && <span className="font-normal text-neutral-400">ingen data</span>}
          </span>
        ))}
      </div>

      {rows.map(row => (
        <div
          key={row.code}
          className={`col-span-3 grid grid-cols-subgrid items-center h-6 rounded px-2 ${hover?.code === row.code ? 'bg-neutral-100' : ''}`}
          onMouseMove={e => setHover({ code: row.code, x: e.clientX, y: e.clientY })}
          onMouseLeave={() => setHover(null)}
        >
          <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: row.color }} />
          <span className="text-neutral-700 truncate min-w-0" title={row.label}>{row.label}</span>
          <span
            className="relative self-stretch flex flex-col justify-center gap-0.5"
            role="img"
            aria-label={`${row.label}: ${areas.map((a, i) => `${a.name} ${figure(row.values[i])}`).join(', ')}`}
          >
            {/* The grid, a piece per row: the rows touch, so the pieces make whole lines. */}
            {ticks.map(t => (
              <span
                key={t}
                className={`absolute inset-y-0 w-px ${t === 0 ? 'bg-neutral-300' : 'bg-neutral-200'}`}
                style={t === end ? { right: 0 } : { left: `${at(t)}%` }}
              />
            ))}
            {row.values.map((v, i) => (
              <span
                key={i}
                className={`relative h-[7px] rounded-r-sm ${AREA_FILL[i]}`}
                style={{
                  width:      v !== null && v > 0 ? `${Math.max(at(v), 1.5)}%` : 0,
                  visibility: v !== null && v > 0 ? 'visible' : 'hidden',
                }}
              />
            ))}
          </span>
        </div>
      ))}

      {/* The axis; its unit is in the card's subtitle. */}
      <div className="col-span-3 grid grid-cols-subgrid px-2" aria-hidden>
        <span ref={axisRef} className="relative col-start-3 h-5">
          {ticks.map(t => (
            <span
              key={t}
              className="absolute top-1 -translate-x-1/2 text-2xs leading-none tabular-nums text-neutral-500"
              style={{ left: `${at(t)}%` }}
            >
              {formatNumber(t, 0)}
            </span>
          ))}
        </span>
      </div>

      {hovered && hover && (
        <ChartTooltip x={hover.x} y={hover.y}>
          <div className="font-semibold">{hovered.label}</div>
          {areas.map((area, i) => (
            <div key={i} className="flex items-center gap-1.5 tabular-nums mt-0.5">
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ring-1 ring-tooltip-faint ${AREA_FILL[i]}`} />
              <span>{area.name}</span>
              <span className="ml-auto pl-3">{figure(hovered.values[i])}</span>
            </div>
          ))}
          {hovered.values[0] !== null && hovered.values[1] !== null && (
            <div className="text-tooltip-muted tabular-nums mt-1">
              Skillnad {formatSigned(hovered.values[0] - hovered.values[1], 1, true)} {differenceUnit('%')}
            </div>
          )}
        </ChartTooltip>
      )}
    </div>
  );
}
