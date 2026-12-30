import { useRef, useState } from 'react';
import type { RadarAxis } from '@/hooks/useAreaStats';
import useResizeObserver from '@/hooks/useResizeObserver';
import { formatNumber, formatWithUnit } from '@/utils/format';
import { CT } from '@/components/visualizations/chartTokens';
import { ChartTooltip } from '@/components/visualizations/ChartTooltip';
import { textWidth } from '@/components/visualizations/listChart';
import { TEXT, theme } from '@/theme';

const RINGS    = [0.25, 0.5, 0.75, 1] as const;
const R_MAX    = 84;
const R_MIN    = 36;
const LABEL_AT = 14;   // from the outer ring to an axis name
const PAD_Y    = 24;   // above and below the outer ring, for the names there

interface Props {
  axes:            RadarAxis[];
  comparisonAxes?: RadarAxis[];
  /** The areas' names and what they are ranked among ("kommuner"), for the tooltip. */
  name?:           string;
  comparisonName?: string;
  peers?:          string;
}

/**
 * Where an area stands among its peers on each measure: the distance from the centre
 * is the percentile (the share of peers with a lower value), the rings are the 25th,
 * 50th and 75th. A second area is drawn behind the first. Pointing at a corner or at
 * an axis name gives both areas' values and ranks on that measure.
 */
export function RadarChart({ axes, comparisonAxes, name, comparisonName, peers }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const box    = useResizeObserver(boxRef);
  const [hover, setHover] = useState<{ axis: number; x: number; y: number } | null>(null);

  const N     = axes.length;
  const comp  = comparisonAxes && comparisonAxes.length === N ? comparisonAxes : null;
  const width = box?.width ?? 0;

  // The radius the widest side label leaves room for: the names keep their size, the web gives way.
  const angle  = (i: number) => (2 * Math.PI * i / N) - Math.PI / 2;
  const labelW = axes.map(a => textWidth(a.label, TEXT.fine, 500));
  const fit    = axes.reduce((r, _, i) => {
    const c = Math.abs(Math.cos(angle(i)));
    return c < 0.1 ? r : Math.min(r, (width / 2 - labelW[i] - LABEL_AT) / c);
  }, R_MAX);
  const R  = Math.max(R_MIN, Math.min(R_MAX, Math.floor(fit)));
  const CX = width / 2;
  const CY = PAD_Y + R;
  const H  = 2 * (PAD_Y + R);

  const pt = (v: number, i: number, extra = 0): [number, number] => [
    CX + (R * v + extra) * Math.cos(angle(i)),
    CY + (R * v + extra) * Math.sin(angle(i)),
  ];
  const polygon = (values: number[]) => values.map((v, i) => pt(v, i).join(',')).join(' ');

  const areas = [
    ...(comp ? [{ key: 'comparison', name: comparisonName, color: CT.comparison, axes: comp }] : []),
    { key: 'primary', name, color: theme.brand[500], axes },
  ];

  const enter = (axis: number) => (e: React.MouseEvent) => setHover({ axis, x: e.clientX, y: e.clientY });
  const leave = () => setHover(null);

  return (
    <div ref={boxRef} className="w-full">
      {width > 0 && (
        <svg width={width} height={H} className="block" fontFamily={theme.fontFamily} role="img"
          aria-label={axes.map(a => `${a.label}: percentil ${formatNumber(a.percentile * 100, 0)}`).join(', ')}
        >
          {/* The web: a ring per quartile, the median a step stronger, and a spoke per measure. */}
          {RINGS.map(v => (
            <polygon key={v} points={polygon(axes.map(() => v))} fill="none"
              stroke={v === 0.5 ? theme.neutral[300] : theme.neutral[200]} strokeWidth={1} />
          ))}
          {axes.map((_, i) => {
            const [x2, y2] = pt(1, i);
            return <line key={i} x1={CX} y1={CY} x2={x2} y2={y2} stroke={theme.neutral[200]} strokeWidth={1} />;
          })}

          {areas.map(area => (
            <polygon key={area.key} points={polygon(area.axes.map(a => a.percentile))}
              fill={area.color} fillOpacity={0.12} stroke={area.color} strokeWidth={1.5} strokeLinejoin="round" />
          ))}

          {/* What the rings are, along the first spoke. */}
          {RINGS.slice(0, 3).map(v => {
            const [x, y] = pt(v, 0);
            return (
              <text key={v} x={x + 4} y={y} dy="0.35em" fontSize={TEXT.fine} fill={CT.tickText}
                stroke={CT.surface} strokeWidth={3} paintOrder="stroke" strokeLinejoin="round">
                {formatNumber(v * 100, 0)}
              </text>
            );
          })}

          {areas.map(area => area.axes.map((a, i) => {
            const [cx, cy] = pt(a.percentile, i);
            return (
              <circle key={`${area.key}-${i}`} cx={cx} cy={cy} r={hover?.axis === i ? 4.5 : 3}
                fill={area.color} stroke={CT.surface} strokeWidth={1.5} />
            );
          }))}

          {/* The names keep their size whatever the card's width. */}
          {axes.map(({ label }, i) => {
            const [x, y] = pt(1, i, LABEL_AT);
            const c = Math.cos(angle(i));
            const s = Math.sin(angle(i));
            return (
              <text key={i} x={x} y={y}
                textAnchor={c < -0.1 ? 'end' : c > 0.1 ? 'start' : 'middle'}
                dy={s < -0.9 ? '0' : s > 0.5 ? '0.7em' : '0.35em'}
                fontSize={TEXT.fine} fontWeight={500} fill={CT.labelText}
                style={{ cursor: 'default' }}
                onMouseEnter={enter(i)} onMouseMove={enter(i)} onMouseLeave={leave}
              >
                {label}
              </text>
            );
          })}

          {/* Every corner of both areas answers the pointer, with room to hit it. */}
          {areas.map(area => area.axes.map((a, i) => {
            const [cx, cy] = pt(a.percentile, i);
            return (
              <circle key={`hit-${area.key}-${i}`} cx={cx} cy={cy} r={11} fill="transparent"
                onMouseEnter={enter(i)} onMouseMove={enter(i)} onMouseLeave={leave} />
            );
          }))}
        </svg>
      )}
      {hover && (
        <ChartTooltip x={hover.x} y={hover.y}>
          <div className="font-semibold">{axes[hover.axis].label}</div>
          {areas.slice().reverse().map(area => {
            const a = area.axes[hover.axis];
            return (
              <div key={area.key} className={comp ? 'mt-1' : ''}>
                <div className="flex items-center gap-1.5 tabular-nums">
                  {comp && <span className="w-2 h-2 rounded-full flex-shrink-0 ring-1 ring-tooltip-faint" style={{ backgroundColor: area.color }} />}
                  {comp && <span>{area.name}</span>}
                  {a.value != null && <span className={comp ? 'ml-auto pl-3' : ''}>{formatWithUnit(a.value, a.unit ?? '')}</span>}
                </div>
                <div className={`text-tooltip-muted tabular-nums ${comp ? 'pl-3.5' : ''}`}>
                  percentil {formatNumber(a.percentile * 100, 0)}{peers ? ` bland ${peers}` : ''}
                  {a.rank != null && a.total != null && ` · ${formatNumber(a.rank)} av ${formatNumber(a.total)}`}
                </div>
              </div>
            );
          })}
        </ChartTooltip>
      )}
    </div>
  );
}
