import React, { useEffect, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { ScalarDatasetResult } from '@/datasets/types';
import { useChartBase } from '@/hooks/useChartBase';
import { stripCommonPrefix, stripLanSuffix, stripOrphanParens, stripOuterParens } from '@/utils/labelFormatting';
import { CT } from './chartTokens';
import { drawBarValue, drawChartFrame, drawRowBands, drawRowHits, listFigures, scrollRowIntoView, VALUE_GAP } from './chartFrame';
import { ROW, barEdge, barPath, barY, drawRowLabel, labelColumn, rowMark, textWidth } from './listChart';
import { ChartHeader } from './ChartHeader';
import { ChartTooltip } from './ChartTooltip';
import { axisFormat, differenceUnit, formatCount, formatSigned, formatWithUnit, tickDecimals } from '@/utils/format';
import { TEXT, theme } from '@/theme';

/**
 * Whether each bar has its figure printed beside its tip, on the side away from
 * the centre. Off: the bars and the axis under the last row are all there is to
 * read a value from.
 */
const SHOW_VALUES: boolean = true;

const TOP       = 22;   // the centre line's label, above the first row
const BOTTOM    = 24;   // the x axis' tick labels
const EDGE_ROOM = 4;    // between a figure and the edge of the chart

interface Hovered { name: string; value: number; x: number; y: number; }

interface Props {
  data: ScalarDatasetResult;
  /** The year the figures are of, stated beside the title. */
  year?: number | null;
  /**
   * The value the bars go out from, where the dataset has one of its own (a
   * balance's 0, a ratio's 1, a share's 50): the one its map colours turn at.
   * Without it the bars go out from the mean of the areas listed.
   */
  center?: number | null;
  selectedFeature?: { code: string; label: string } | null;
  onFeatureSelect?: (f: { code: string; label: string } | null) => void;
  comparisonFeature?: { code: string; label: string } | null;
  onComparisonSelect?: (f: { code: string; label: string } | null) => void;
}

export const DivergingBarChart: React.FC<Props> = ({ data, year, center: declared = null, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect }) => {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [hovered, setHovered] = useState<Hovered | null>(null);

  // Sort descending by value (highest at top).
  const sorted = useMemo(() => {
    const raw = Object.entries(data.values)
      .map(([code, value]) => ({ code, value, name: stripLanSuffix(data.labels[code] ?? code) }))
      .filter(d => Number.isFinite(d.value))
      .sort((a, b) => b.value - a.value);
    const stripped = stripCommonPrefix(raw.map(d => d.name)).map(stripOuterParens).map(stripOrphanParens);
    return raw.map((d, i) => ({ ...d, name: stripped[i] }));
  }, [data.values, data.labels]);

  const n      = sorted.length;
  const isMean = declared === null;
  const center = declared ?? d3.mean(sorted, d => d.value) ?? 0;

  // Round the mean the two sides get the same room, so the line is in the middle.
  // Round a declared value the range is only what the values span: the same room
  // on both sides of a ratio's 1 would give half the chart to values below zero.
  const [lo, hi] = useMemo(() => {
    const [min, max] = d3.extent(sorted, d => d.value) as [number | undefined, number | undefined];
    if (min === undefined || max === undefined) { return [center - 1, center + 1]; }
    if (isMean) {
      const reach = Math.max(center - min, max - center) || 1;
      return [center - reach, center + reach];
    }
    return [Math.min(min, center), Math.max(max, center)];
  }, [sorted, center, isMean]);

  // One way of writing every figure of the list, the mean and the deviations
  // included, so that a value less the mean as printed is the deviation as printed.
  const figures = useMemo(() => listFigures(sorted.map(d => d.value), data.unit), [sorted, data.unit]);
  const axis = useMemo(() => axisFormat(Math.max(Math.abs(lo), Math.abs(hi)), data.unit), [lo, hi, data.unit]);
  // What the line stands for, as its label says it and the tooltip repeats it.
  const centerText = isMean
    ? `Medel ${figures.text(center)} ${figures.unit}`.trimEnd()
    : formatWithUnit(center, data.unit);
  const against    = isMean ? 'mot medel' : `mot ${centerText}`;

  const svgHeight = n * ROW.height + TOP + BOTTOM;

  useEffect(() => {
    if (!svgRef.current || !dimensions || n === 0) { return; }

    const { width } = dimensions;
    const column = labelColumn(sorted.map(d => d.name), width);
    const innerW = width - column;
    const innerH = n * ROW.height;
    if (innerW <= 0) { return; }

    const valueText = figures.text;

    // Room beside the bars for the figures at their tips.
    const widest = (side: (v: number) => boolean) =>
      d3.max(sorted.filter(d => side(d.value)), d => textWidth(valueText(d.value), TEXT.tick)) ?? 0;
    const room = (w: number) => SHOW_VALUES && w > 0 ? Math.ceil(w) + VALUE_GAP + EDGE_ROOM : EDGE_ROOM;
    let padLeft  = lo < center ? room(widest(v => v < center)) : 0;
    let padRight = room(widest(v => v >= center));
    if (isMean) { padLeft = padRight = Math.max(padLeft, padRight); }

    const xScale = d3.scaleLinear()
      .domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi])
      .range([padLeft, Math.max(padLeft + 1, innerW - padRight)]);
    const x     = (v: number) => Math.round(xScale(v));
    const cx    = x(center);
    // Where a bar ends: a value off the centre always gets a pixel, so its side shows.
    const tipOf = (v: number) => v !== center && x(v) === cx ? cx + Math.sign(v - center) : x(v);
    const midY  = (i: number) => i * ROW.height + ROW.height / 2;
    const marks = sorted.map(d => rowMark(d.code, selectedFeature?.code, comparisonFeature?.code));
    // About five ticks, fewer where their labels would not have room.
    let ticks = xScale.ticks(5);
    const decimals = tickDecimals(ticks);
    const tickRoom = (d3.max(ticks, t => textWidth(axis.tick(t, decimals), TEXT.tick)) ?? 0) + 12;
    while (ticks.length > 2 && x(ticks[1]) - x(ticks[0]) < tickRoom) {
      ticks = ticks.filter((_, k) => k % 2 === 0);
    }
    const grid  = ticks.map(t => x(t) - 0.5).filter(gx => Math.abs(gx - cx) > 4 && gx > 0);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', svgHeight)
       .attr('font-family', theme.fontFamily);

    const g = svg.append('g').attr('transform', `translate(${column},${TOP})`);

    const rowBox   = { count: n, rowHeight: ROW.height, x: -column, width };
    const setHover = drawRowBands(g, rowBox, i => marks[i]);

    // Lines sit half a pixel off the grid so that each fills one row of pixels.
    g.append('g').selectAll('line')
      .data(grid)
      .join('line')
      .attr('x1', gx => gx).attr('x2', gx => gx)
      .attr('y1', 0).attr('y2', innerH)
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);

    // The shelf the names end at, in the pixel column left of the bars.
    drawChartFrame(g.append('g').attr('transform', 'translate(-0.5,0)'), innerW, innerH, { top: false, bottom: false });

    // Bars, out from the centre. One with an edge is drawn half a pixel in, so the
    // edge is a crisp line within the bar's own box.
    const bars = g.append('g').attr('pointer-events', 'none');
    sorted.forEach((d, i) => {
      const tip = tipOf(d.value);
      if (tip === cx) { return; }
      const fill  = d.value >= center ? CT.divergingHigh : CT.divergingLow;
      const edge  = barEdge(fill);
      const inset = edge === 'none' || Math.abs(tip - cx) < 3 ? 0 : 0.5;
      const dir   = tip > cx ? 1 : -1;
      bars.append('path')
        .attr('d', barPath(cx + dir * inset, tip - dir * inset, barY(i) + inset, ROW.bar - 2 * inset))
        .attr('fill', fill)
        .attr('stroke', inset ? edge : 'none').attr('stroke-width', 1);
    });

    // The centre line, over the bars' feet, up to its label above the first row.
    g.append('line')
      .attr('x1', cx - 0.5).attr('x2', cx - 0.5)
      .attr('y1', -6).attr('y2', innerH)
      .attr('stroke', CT.axisLabel).attr('stroke-width', 1);
    const half = textWidth(centerText, TEXT.tick) / 2;
    g.append('text')
      .attr('x', Math.max(-column + half, Math.min(cx, innerW - half - 1)))
      .attr('y', -10)
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.axisLabel)
      .text(centerText);

    sorted.forEach((d, i) => {
      drawRowLabel(g, { y: midY(i), text: d.name, column, mark: marks[i] });
      if (SHOW_VALUES) {
        drawBarValue(g, { x: tipOf(d.value), y: midY(i), text: valueText(d.value), side: d.value >= center ? 1 : -1, mark: marks[i], lines: grid });
      }
    });

    // A sparse axis under the last row: where a bar ends against the centre is the point.
    g.append('g').selectAll('text')
      .data(ticks)
      .join('text')
      .attr('x', t => x(t)).attr('y', innerH + 15)
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(t => axis.tick(t, decimals));

    drawRowHits(g, sorted, rowBox, {
      move: (event, d, i) => {
        setHover(i);
        setHovered({ name: d.name, value: d.value, x: event.clientX, y: event.clientY });
      },
      leave: () => { setHover(null); setHovered(null); },
      click: (event, d) => {
        if (event.shiftKey) {
          onComparisonSelect?.(d.code === comparisonFeature?.code ? null : { code: d.code, label: d.name });
        } else {
          onFeatureSelect?.(d.code === selectedFeature?.code ? null : { code: d.code, label: d.name });
        }
      },
    });

    // Bring the selected row into view.
    if (selectedFeature) {
      const idx = sorted.findIndex(d => d.code === selectedFeature.code);
      if (idx >= 0) { scrollRowIntoView(svgRef.current, TOP + midY(idx)); }
    }
  }, [sorted, n, center, isMean, lo, hi, axis, figures, centerText, svgHeight, dimensions, data.unit, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect, svgRef]);

  // What the bars are measured from, for a reader who has scrolled past the line's label.
  const note = isMean ? `mot medel av ${formatCount(n, 'område', 'områden')}` : against;

  return (
    <div ref={containerRef} className="w-full">
      <ChartHeader title={data.label} year={year} unit={[figures.unit, note].filter(Boolean).join(' · ')} sticky />
      <svg ref={svgRef} className="block" />
      {hovered && (
        <ChartTooltip x={hovered.x} y={hovered.y}>
          <div className="font-semibold">{hovered.name}</div>
          <div className="text-tooltip-muted">{figures.text(hovered.value)} {figures.unit}</div>
          {/* Against a declared zero the deviation is the value itself. */}
          {(isMean || center !== 0) && (
            <div className="text-tooltip-faint mt-0.5">
              {formatSigned(hovered.value - center, figures.decimals)} {differenceUnit(data.unit)} {against}
            </div>
          )}
        </ChartTooltip>
      )}
    </div>
  );
};
