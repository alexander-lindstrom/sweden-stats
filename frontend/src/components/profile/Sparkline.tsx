import { useRef, useState } from 'react';
import * as d3 from 'd3';
import type { SparkPoint } from '@/hooks/useAreaExtras';
import useResizeObserver from '@/hooks/useResizeObserver';
import { CT } from '@/components/visualizations/chartTokens';
import { ChartTooltip } from '@/components/visualizations/ChartTooltip';
import { textWidth } from '@/components/visualizations/listChart';
import { TEXT, theme } from '@/theme';
import { formatNumber, formatSigned } from '@/utils/format';

/** Change from the first to the last observation, in per cent of the first. */
function changePercent(points: SparkPoint[]): number {
  const first = points[0]?.value ?? 0;
  const last  = points[points.length - 1]?.value ?? 0;
  return first !== 0 ? (last - first) / first * 100 : 0;
}

/** A change with its sign and always one decimal, so two of them align: +30,8 % · −4,0 %. */
const signedPercent = (v: number) => `${formatSigned(v, 1, true)} %`;

const TOP     = 10;   // above the highest point
const BOTTOM  = 26;   // the years
const END_GAP = 9;    // from an end point to the figure beside it
const LABEL_H = 13;   // room one end label needs

/**
 * A trend line that carries its figures. One area: its values, with the first and
 * the last printed at the line's ends. Two areas: each as an index of its own first
 * year (= 100), so that a small area's change is as visible as a large one's, and
 * each line ends in its change in per cent. Pointing at a year gives its values.
 */
export function Sparkline({
  data,
  comparisonData,
  name,
  comparisonName,
  height = 120,
}: {
  data:            SparkPoint[];
  comparisonData?: SparkPoint[];
  /** The areas' names, for the tooltip and for a screen reader. */
  name?:           string;
  comparisonName?: string;
  height?:         number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box    = useResizeObserver(boxRef);
  const [hover, setHover] = useState<{ year: number; x: number; y: number } | null>(null);

  if (data.length < 2) { return null; }

  const comparing = !!comparisonData && comparisonData.length >= 2;
  const series = [
    ...(comparing ? [{ key: 'comparison', name: comparisonName, color: CT.comparison, points: comparisonData! }] : []),
    { key: 'primary', name, color: theme.brand[500], points: data },
  ].map(s => {
    const first = s.points[0].value;
    return {
      ...s,
      change:  changePercent(s.points),
      plotted: s.points.map(p => (comparing ? p.value / (first || 1) * 100 : p.value)),
    };
  });

  const startLabels = comparing ? ['100'] : [formatNumber(data[0].value)];
  const endLabels   = series.map(s => (comparing ? signedPercent(s.change) : formatNumber(s.points[s.points.length - 1].value)));
  const gutter = (labels: string[]) => Math.ceil(Math.max(...labels.map(l => textWidth(l, TEXT.tick, 500)))) + END_GAP + 2;

  const width  = box?.width ?? 0;
  const left   = gutter(startLabels);
  const right  = width - gutter(endLabels);
  const bottom = height - BOTTOM;

  const years  = [...new Set(series.flatMap(s => s.points.map(p => p.year)))].sort((a, b) => a - b);
  const values = series.flatMap(s => s.plotted);
  const lo     = Math.min(...values);
  const hi     = Math.max(...values);
  const x = d3.scaleLinear().domain([years[0], years[years.length - 1]]).range([left, right]);
  const y = d3.scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range([bottom, TOP]);

  // End labels sit at their line's end; two that would collide are moved apart.
  const endY = series.map(s => y(s.plotted[s.plotted.length - 1]));
  if (endY.length === 2 && Math.abs(endY[0] - endY[1]) < LABEL_H) {
    const mid   = Math.max(TOP + LABEL_H / 2, Math.min(bottom - LABEL_H / 2, (endY[0] + endY[1]) / 2));
    const upper = endY[0] <= endY[1] ? 0 : 1;
    endY[upper]     = mid - LABEL_H / 2;
    endY[1 - upper] = mid + LABEL_H / 2;
  }

  // A year under every observation where there is room, else under the two ends.
  const yearTicks = years.length > 1 && (right - left) / (years.length - 1) >= 40
    ? years
    : [years[0], years[years.length - 1]];

  const ariaLabel = series.slice().reverse().map(s => {
    const a = s.points[0], b = s.points[s.points.length - 1];
    return `${s.name ?? 'Området'}: ${formatNumber(a.value)} år ${a.year}, ${formatNumber(b.value)} år ${b.year}, ${signedPercent(s.change)}`;
  }).join('. ');

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const px   = e.clientX - e.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
    const year = years.reduce((best, yr) => (Math.abs(x(yr) - px) < Math.abs(x(best) - px) ? yr : best), years[0]);
    setHover({ year, x: e.clientX, y: e.clientY });
  };

  const label = { fontSize: TEXT.tick, fontWeight: 500, fill: CT.labelText, style: { fontVariantNumeric: 'tabular-nums' } } as const;

  return (
    <div ref={boxRef} className="w-full" style={{ height }}>
      {width > 0 && right - left > 20 && (
        <svg width={width} height={height} className="block" role="img" aria-label={ariaLabel} fontFamily={theme.fontFamily}>
          {/* Two areas: the line both start from. */}
          {comparing && <line x1={left} x2={right} y1={y(100)} y2={y(100)} stroke={CT.border} strokeWidth={1} />}

          {yearTicks.map(yr => (
            <text key={yr} x={x(yr)} y={height - 5} textAnchor="middle" fontSize={TEXT.fine} fill={CT.tickText}>{yr}</text>
          ))}

          {hover && (
            <line x1={x(hover.year)} x2={x(hover.year)} y1={TOP - 4} y2={bottom + 4} stroke={CT.border} strokeWidth={1} />
          )}

          {series.map(s => (
            <g key={s.key}>
              <polyline
                points={s.points.map((p, i) => `${x(p.year)},${y(s.plotted[i])}`).join(' ')}
                fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
              />
              {s.points.map((p, i) => {
                const end = i === s.points.length - 1;
                return (
                  <circle
                    key={p.year} cx={x(p.year)} cy={y(s.plotted[i])}
                    r={end || hover?.year === p.year ? 4 : 3}
                    fill={s.color} stroke={CT.surface} strokeWidth={1.5}
                  />
                );
              })}
            </g>
          ))}

          <text x={left - END_GAP} y={y(series[0].plotted[0])} dy="0.35em" textAnchor="end" {...label}>
            {startLabels[0]}
          </text>
          {series.map((s, i) => (
            <text key={s.key} x={right + END_GAP} y={endY[i]} dy="0.35em" {...label}>{endLabels[i]}</text>
          ))}

          <rect
            x={left - 6} y={0} width={right - left + 12} height={height} fill="transparent"
            onMouseMove={onMove} onMouseLeave={() => setHover(null)}
          />
        </svg>
      )}
      {hover && (
        <ChartTooltip x={hover.x} y={hover.y}>
          <div className="font-semibold">{hover.year}</div>
          <div className="grid grid-cols-[auto_auto_auto] items-center gap-x-3 tabular-nums">
            {series.slice().reverse().map(s => {
              const point = s.points.find(p => p.year === hover.year);
              if (!point) { return null; }
              const since = (point.value - s.points[0].value) / (s.points[0].value || 1) * 100;
              return (
                <div key={s.key} className="col-span-3 grid grid-cols-subgrid items-center">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full flex-shrink-0 ring-1 ring-tooltip-faint" style={{ backgroundColor: s.color }} />
                    {comparing && <span className="truncate">{s.name}</span>}
                  </span>
                  <span className="text-right">{formatNumber(point.value)}</span>
                  <span className="text-right text-tooltip-muted">
                    {point.year === s.points[0].year ? '' : `${signedPercent(since)} sedan ${s.points[0].year}`}
                  </span>
                </div>
              );
            })}
          </div>
        </ChartTooltip>
      )}
    </div>
  );
}
