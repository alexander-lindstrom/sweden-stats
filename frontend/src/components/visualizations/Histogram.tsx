import React, { useEffect, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { ScalarDatasetResult } from '@/datasets/types';
import { useChartBase } from '@/hooks/useChartBase';
import { stripCommonPrefix, stripLanSuffix, stripOrphanParens, stripOuterParens } from '@/utils/labelFormatting';
import { axisFormat, formatCount, formatNumber, formatPercent, formatWithUnit } from '@/utils/format';
import { TEXT, theme } from '@/theme';
import { CT } from './chartTokens';
import { ChartHeader } from './ChartHeader';
import { TICK_Y, areaNoun } from './chartFrame';
import { ChartTooltip } from './ChartTooltip';
import { HOVER_BAND, textWidth } from './listChart';

/**
 * What colours the bars. `false`: one fill for every bar, and where the map is
 * classed its classes lie as a strip along the baseline, each over the stretch of
 * values it covers. `true`: no strip, and each bar takes the map's colour of the
 * value at its middle, so most bars share the top class and the bars in the palest
 * class nearly leave the stage.
 */
const TINT_BINS = false;

interface Area { code: string; label: string }

interface HistogramProps {
  data: ScalarDatasetResult;
  /** The year the figures are of, stated beside the title. */
  year?: number | null;
  colorScale?: ((v: number) => string) | null;
  /** The values where the map goes from one class to the next; none for a continuous scale. */
  classBreaks?: readonly number[] | null;
  selectedFeature?: Area | null;
  comparisonFeature?: Area | null;
}

interface Entry { code: string; value: number; name: string }

interface Hovered {
  x0: number; x1: number;
  entries: Entry[];
  x: number; y: number;
}

const MARGIN = { top: 30, right: 20, bottom: 28, left: 44 };

const BAR_GAP    = 2;   // between two bars
const BAR_RADIUS = 2;   // of a bar's top corners
const MIN_BAR    = 2;   // the least height of a bin that is not empty
const STRIP_H    = 4;   // the map's classes along the baseline
const STRIP_GAP  = 1;   // between the bars and that strip
const MIN_TICK_GAP = 60;
const NAMES_UP_TO  = 8; // a bin with more areas than this says how many, not which

/** A bar standing on the baseline, rounded at the top only. */
function barPath(x: number, w: number, top: number, bottom: number): string {
  const r = Math.min(BAR_RADIUS, w / 2, bottom - top);
  return `M${x},${bottom}V${top + r}A${r},${r} 0 0 1 ${x + r},${top}H${x + w - r}`
       + `A${r},${r} 0 0 1 ${x + w},${top + r}V${bottom}Z`;
}

/** Whether `v` is 1, 2, 2.5, 4 or 5 times a power of ten: a step that reads as round. */
function isRoundStep(v: number): boolean {
  const mantissa = v / 10 ** Math.floor(Math.log10(v) + 1e-9);
  return [1, 2, 2.5, 4, 5].some(m => Math.abs(mantissa - m) < 1e-6);
}

/**
 * Moves labels on one line apart until none overlaps the next. Each has the x it
 * wants its middle at and its width; returns the middles, kept within 0…`width`.
 */
function spread(labels: readonly { x: number; w: number }[], width: number, gap = 8): number[] {
  const order = labels.map((_, i) => i).sort((a, b) => labels[a].x - labels[b].x);
  const half  = (i: number) => labels[i].w / 2;
  const hold  = (i: number, x: number) => Math.max(half(i), Math.min(width - half(i), x));
  const at    = labels.map((l, i) => hold(i, l.x));
  // Neighbour by neighbour, a few times over: moving one pair apart can push it into the next.
  for (let round = 0; round < 12; round++) {
    for (let k = 0; k < order.length - 1; k++) {
      const [a, b]  = [order[k], order[k + 1]];
      const overlap = at[a] + half(a) + gap - (at[b] - half(b));
      if (overlap <= 0) { continue; }
      // Each gives way by half; what an edge of the plot keeps one from giving, the other gives.
      const left = hold(a, at[a] - overlap / 2);
      at[b] = hold(b, left + half(a) + gap + half(b));
      at[a] = hold(a, at[b] - half(b) - gap - half(a));
    }
  }
  return at;
}

export const Histogram: React.FC<HistogramProps> = ({ data, year, colorScale, classBreaks, selectedFeature, comparisonFeature }) => {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [hovered, setHovered] = useState<Hovered | null>(null);

  const entries = useMemo<Entry[]>(() => {
    const raw = Object.entries(data.values)
      .map(([code, value]) => ({ code, value, name: stripLanSuffix(data.labels[code] ?? code) }))
      .filter(d => Number.isFinite(d.value));
    const stripped = stripCommonPrefix(raw.map(d => d.name)).map(stripOuterParens).map(stripOrphanParens);
    return raw.map((d, i) => ({ ...d, name: stripped[i] }));
  }, [data.values, data.labels]);

  const [one, many] = useMemo(() => areaNoun(entries.map(e => e.code)), [entries]);

  const [lowest, highest] = useMemo(() => d3.extent(entries, d => d.value) as [number, number], [entries]);
  // One notation for the axis and the tooltip's intervals, and the unit that goes with it.
  const format = useMemo(
    () => axisFormat(Math.max(Math.abs(lowest ?? 0), Math.abs(highest ?? 0)), data.unit),
    [lowest, highest, data.unit],
  );

  const selectedCode = selectedFeature?.code ?? null;
  const selectedName = selectedFeature?.label ?? null;
  const comparedCode = comparisonFeature?.code ?? null;
  const comparedName = comparisonFeature?.label ?? null;

  useEffect(() => {
    if (!svgRef.current || !dimensions || entries.length === 0) {return;}
    setHovered(null);

    const { width, height } = dimensions;
    const innerW = width  - MARGIN.left - MARGIN.right;
    const innerH = height - MARGIN.top  - MARGIN.bottom;

    if (innerW <= 0 || innerH <= 0) {return;}

    // As many bins as the number of areas can fill (Sturges' rule): 21 counties in
    // 6, 290 municipalities in 10, six thousand small areas in 14. The scale's own
    // ticks are the edges, so every bin starts and ends on a round value.
    const binHint = Math.max(6, Math.min(20, Math.ceil(Math.log2(entries.length)) + 1));
    const flat    = lowest === highest;
    const xScale  = d3.scaleLinear()
      .domain(flat ? [lowest - 1, highest + 1] : [lowest, highest])
      .range([0, innerW])
      .nice(binHint);

    const bins = d3.bin<Entry, number>()
      .value(d => d.value)
      .domain(xScale.domain() as [number, number])
      .thresholds(xScale.ticks(binHint))(entries);

    const yTicks = Math.max(2, Math.min(6, Math.floor(innerH / 80)));
    const yScale = d3.scaleLinear()
      .domain([0, Math.max(1, d3.max(bins, d => d.length) ?? 1)])
      .range([innerH, 0])
      .nice(yTicks);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', height).attr('font-family', theme.fontFamily);

    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

    // The column behind the bin under the pointer.
    const hoverBand = g.append('rect')
      .attr('y', 0).attr('height', innerH)
      .attr('fill', HOVER_BAND)
      .attr('visibility', 'hidden');

    // Y axis: a count, so whole numbers only.
    const countTicks = yScale.ticks(yTicks).filter(Number.isInteger);
    g.append('g').selectAll('line')
      .data(countTicks.filter(t => t > 0))
      .join('line')
      .attr('x1', 0).attr('x2', innerW)
      .attr('y1', d => yScale(d) + 0.5).attr('y2', d => yScale(d) + 0.5)
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);
    g.append('g').selectAll('text')
      .data(countTicks)
      .join('text')
      .attr('x', -8).attr('y', d => yScale(d)).attr('dy', '0.32em')
      .attr('text-anchor', 'end')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => formatNumber(d));

    // Bars.
    g.append('g').selectAll('path')
      .data(bins.filter(d => d.length > 0))
      .join('path')
      .attr('d', d => {
        const x = xScale(d.x0!) + BAR_GAP / 2;
        const w = Math.max(1, xScale(d.x1!) - xScale(d.x0!) - BAR_GAP);
        return barPath(x, w, Math.min(yScale(d.length), innerH - MIN_BAR), innerH);
      })
      .attr('fill', d => (TINT_BINS && colorScale ? colorScale((d.x0! + d.x1!) / 2) : CT.defaultFill));

    // Baseline: the map's classes where it has them, else a line.
    const [domainLo, domainHi] = xScale.domain();
    const breaks = TINT_BINS || !colorScale ? [] : (classBreaks ?? []).filter(b => b > domainLo && b < domainHi);
    if (colorScale && breaks.length > 0) {
      const edges = [domainLo, ...breaks, domainHi];
      g.append('g').selectAll('rect')
        .data(d3.pairs(edges))
        .join('rect')
        // A pixel of the stage between two classes.
        .attr('x', ([a]) => xScale(a) + (a === domainLo ? 0 : 0.5))
        .attr('width', ([a, b]) => Math.max(0.5, xScale(b) - xScale(a) - (a === domainLo ? 0.5 : 1) + (b === domainHi ? 0.5 : 0)))
        .attr('y', innerH + STRIP_GAP).attr('height', STRIP_H)
        .attr('fill', ([a, b]) => colorScale((a + b) / 2));
    } else {
      g.append('line')
        .attr('x1', 0).attr('x2', innerW)
        .attr('y1', innerH + 0.5).attr('y2', innerH + 0.5)
        .attr('stroke', CT.border).attr('stroke-width', 1);
    }

    // X axis: labels stand on bin edges, on those a round step apart that leaves them room.
    const step     = bins.length > 0 ? bins[0].x1! - bins[0].x0! : 1;
    const binWidth = innerW / Math.max(1, bins.length);
    let every = Math.max(1, Math.ceil(MIN_TICK_GAP / binWidth));
    while (every < 100 && !isRoundStep(step * every)) { every++; }
    const labelStep = step * every;
    const edgeTicks = [domainLo, ...bins.map(b => b.x1!)]
      .filter(v => Math.abs(v / labelStep - Math.round(v / labelStep)) < 1e-6);
    const axis = g.append('g').attr('transform', `translate(0,${innerH})`);
    axis.selectAll('line')
      .data(edgeTicks)
      .join('line')
      .attr('x1', d => xScale(d)).attr('x2', d => xScale(d))
      .attr('y1', STRIP_GAP + STRIP_H).attr('y2', STRIP_GAP + STRIP_H + 4)
      .attr('stroke', CT.border).attr('stroke-width', 1);
    axis.selectAll('text')
      .data(edgeTicks)
      .join('text')
      .attr('x', d => xScale(d)).attr('y', TICK_Y).attr('dy', '0.32em')
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => format.tick(d));

    // ── Reference lines: the median of all areas, the selected and the compared area ──
    const LABEL_Y = -15;
    const DOT_Y   = -5;
    const marks: { x: number; text: string; weight: number; color: string | null }[] = [];

    const median = d3.median(entries, d => d.value);
    if (median !== undefined) {
      marks.push({ x: xScale(median), text: `Median ${formatWithUnit(median, data.unit)}`, weight: 400, color: null });
    }
    const areaMarks: [string | null, string | null, string][] = [
      [comparedCode, comparedName, CT.comparison],
      [selectedCode, selectedName, CT.selected],
    ];
    for (const [code, name, color] of areaMarks) {
      const value = code === null ? undefined : data.values[code];
      if (value === undefined || !Number.isFinite(value)) { continue; }
      marks.push({ x: xScale(value), text: stripLanSuffix(name ?? data.labels[code!] ?? ''), weight: 600, color });
    }

    const lines = g.append('g').attr('pointer-events', 'none');
    for (const m of marks) {
      const x = Math.round(m.x) + 0.5;
      if (m.color === null) {
        // Gray over the stage and the stage's colour over the bar it crosses: gray on the bar's fill is lost.
        const bin    = bins.find(b => median! >= b.x0! && median! <= b.x1!);
        const barTop = bin && bin.length > 0 ? Math.min(yScale(bin.length), innerH - MIN_BAR) : innerH;
        const dashed = (from: number, to: number, stroke: string) => lines.append('line')
          .attr('x1', x).attr('x2', x).attr('y1', from).attr('y2', to)
          .attr('stroke', stroke).attr('stroke-width', 1).attr('stroke-dasharray', '4 3');
        dashed(LABEL_Y + 5, barTop, CT.axisLabel);
        dashed(barTop, innerH, CT.surface);
        continue;
      }
      // The stage shows on both sides of the line, so it reads across a bar of any colour.
      lines.append('line')
        .attr('x1', x).attr('x2', x).attr('y1', DOT_Y).attr('y2', innerH)
        .attr('stroke', CT.surface).attr('stroke-width', 3.5);
      lines.append('line')
        .attr('x1', x).attr('x2', x).attr('y1', DOT_Y).attr('y2', innerH)
        .attr('stroke', m.color).attr('stroke-width', 1.5);
      lines.append('circle')
        .attr('cx', x).attr('cy', DOT_Y).attr('r', 4)
        .attr('fill', m.color).attr('stroke', CT.surface).attr('stroke-width', 1.5);
    }

    const widths  = marks.map(m => textWidth(m.text, TEXT.tick, m.weight));
    const middles = spread(marks.map((m, i) => ({ x: m.x, w: widths[i] })), innerW);
    marks.forEach((m, i) => {
      lines.append('text')
        .attr('x', middles[i]).attr('y', LABEL_Y)
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('font-weight', m.weight)
        .attr('fill', m.color === null ? CT.axisLabel : CT.labelText)
        .attr('stroke', CT.surface).attr('stroke-width', 3)
        .attr('stroke-linejoin', 'round').attr('paint-order', 'stroke')
        .text(m.text);
    });

    // The whole column of a bin takes the pointer, so a bin with one area is as easy to point at as the tallest.
    g.append('g').selectAll('rect')
      .data(bins)
      .join('rect')
      .attr('x', d => xScale(d.x0!)).attr('y', 0)
      .attr('width', d => Math.max(0, xScale(d.x1!) - xScale(d.x0!)))
      .attr('height', innerH + STRIP_GAP + STRIP_H)
      .attr('fill', 'transparent')
      .on('mousemove', (event: MouseEvent, d) => {
        hoverBand
          .attr('x', xScale(d.x0!)).attr('width', Math.max(0, xScale(d.x1!) - xScale(d.x0!)))
          .attr('visibility', 'visible');
        setHovered({ x0: d.x0!, x1: d.x1!, entries: d, x: event.clientX, y: event.clientY });
      })
      .on('mouseleave', () => {
        hoverBand.attr('visibility', 'hidden');
        setHovered(null);
      });

  }, [entries, lowest, highest, dimensions, colorScale, classBreaks, data.values, data.labels, data.unit, format,
      selectedCode, selectedName, comparedCode, comparedName, svgRef]);

  const share = hovered && entries.length > 0 ? (hovered.entries.length / entries.length) * 100 : 0;

  return (
    <div className="flex flex-col w-full h-full">
      <ChartHeader
        title={data.label}
        year={year}
        unit={`${format.unit ? `${format.unit} · ` : ''}antal ${many} per intervall`}
      />
      <div ref={containerRef} className="relative flex-1 min-h-0">
        <svg ref={svgRef} className="w-full h-full" />
        {hovered && (
          <ChartTooltip x={hovered.x} y={hovered.y}>
            <>
              <div className="font-semibold">
                {format.tick(hovered.x0)}–{format.tick(hovered.x1)} {format.unit}
              </div>
              <div className="text-tooltip-muted">
                {formatCount(hovered.entries.length, one, many)}
                {hovered.entries.length > 0 && ` · ${share < 0.1 ? `under ${formatPercent(0.1)}` : formatPercent(share, share < 10 ? 1 : 0)}`}
              </div>
              {hovered.entries.length > 0 && hovered.entries.length <= NAMES_UP_TO && (
                <div className="mt-1">
                  {[...hovered.entries].sort((a, b) => b.value - a.value).map(e => (
                    <div key={e.code} className="flex justify-between gap-3">
                      <span className="text-tooltip-muted">{e.name}</span>
                      <span className="tabular-nums whitespace-nowrap">{formatWithUnit(e.value, data.unit)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          </ChartTooltip>
        )}
      </div>
    </div>
  );
};
