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
import { axisFormat, formatWithUnit } from '@/utils/format';
import { TEXT, theme } from '@/theme';

/**
 * Whether each bar has its figure printed at its tip. On: the figures are the
 * scale, so the chart has no x axis and no grid, and a row can be read wherever a
 * long list is scrolled to. Off: no figures, and an x axis with grid lines under
 * the last row instead.
 */
const SHOW_VALUES: boolean = true;

const TOP        = 4;    // above the first row
const BOTTOM     = 4;    // below the last
const AXIS_ROOM  = 20;   // the x axis' tick labels, when it is drawn
const REF_ROOM   = 14;   // the reference line's label, above the first row
const EDGE_ROOM  = 4;    // between a figure and the edge of the chart
const DIMMED     = { bar: 0.18, text: 0.3 };

interface Hovered { code: string; name: string; value: number; x: number; y: number; }

interface RankedBarChartProps {
  data: ScalarDatasetResult;
  colorScale?: ((value: number) => string) | null;
  /** Code-based color function — overrides colorScale when provided (e.g. winning-party colors). */
  colorFn?: ((code: string) => string) | null;
  /** Extra per-row label shown in the hover tooltip below the value (e.g. winning party name). */
  rowMeta?: Record<string, string> | null;
  /**
   * With `colorFn`: what each row's colour stands for, by code (the winning party's
   * short name). The groups among the rows are listed as a legend above the chart.
   */
  rowGroup?: Record<string, string> | null;
  /**
   * A value the bars are read against, marked with a line where it lies within the
   * bars' range: the value the dataset's colours turn at (a ratio's 1).
   */
  reference?: number | null;
  selectedFeature?: { code: string; label: string } | null;
  onFeatureSelect?: (f: { code: string; label: string } | null) => void;
  /** Shift-click sets the comparison feature. */
  comparisonFeature?: { code: string; label: string } | null;
  onComparisonSelect?: (f: { code: string; label: string } | null) => void;
  /** When set, non-matching bars are dimmed. */
  matchingAreas?: Set<string> | null;
}

export const RankedBarChart: React.FC<RankedBarChartProps> = ({ data, colorScale, colorFn, rowMeta, rowGroup, reference = null, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect, matchingAreas }) => {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [hovered, setHovered] = useState<Hovered | null>(null);

  const sorted = useMemo(() => {
    const raw = Object.entries(data.values)
      .map(([code, value]) => ({ code, value, name: stripLanSuffix(data.labels[code] ?? code) }))
      .filter(d => Number.isFinite(d.value))
      .sort((a, b) => b.value - a.value);
    const stripped = stripCommonPrefix(raw.map(d => d.name)).map(stripOuterParens).map(stripOrphanParens);
    return raw.map((d, i) => ({ ...d, name: stripped[i] }));
  }, [data.values, data.labels]);

  // The groups the rows' colours stand for, the one with most rows first.
  const legend = useMemo(() => {
    if (!rowGroup || !colorFn) { return []; }
    const groups = new Map<string, { label: string; color: string; rows: number }>();
    for (const d of sorted) {
      const label = rowGroup[d.code];
      if (!label) { continue; }
      const group = groups.get(label) ?? { label, color: colorFn(d.code), rows: 0 };
      group.rows += 1;
      groups.set(label, group);
    }
    return [...groups.values()].sort((a, b) => b.rows - a.rows);
  }, [sorted, rowGroup, colorFn]);

  const min = Math.min(0, d3.min(sorted, d => d.value) ?? 0);
  const max = Math.max(0, d3.max(sorted, d => d.value) ?? 0);
  const axis    = useMemo(() => axisFormat(Math.max(-min, max), data.unit), [min, max, data.unit]);
  const figures = useMemo(() => listFigures(sorted.map(d => d.value), data.unit), [sorted, data.unit]);
  // Only a value inside the bars' range, and not zero, which the bars stand on.
  const referenceShown = reference !== null && reference !== 0 && reference > min && reference < max;

  const top       = TOP + (referenceShown ? REF_ROOM : 0);
  const bottom    = BOTTOM + (SHOW_VALUES ? 0 : AXIS_ROOM);
  const svgHeight = sorted.length * ROW.height + top + bottom;
  const svgWidth  = dimensions?.width ?? 0;

  useEffect(() => {
    if (!svgRef.current || svgWidth === 0 || sorted.length === 0) {
      return;
    }

    const column = labelColumn(sorted.map(d => d.name), svgWidth);
    const innerW = svgWidth - column;
    const innerH = sorted.length * ROW.height;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const g = svg
      .attr('width',  svgWidth)
      .attr('height', svgHeight)
      .attr('font-family', theme.fontFamily)
      .append('g')
      .attr('transform', `translate(${column},${top})`);

    const xScale = d3.scaleLinear().domain(min === max ? [0, 1] : [min, max]);

    // Room beside the bars: for the figures at the tips, or for the axis' end labels.
    const valueText = figures.text;
    let ticks: number[] = [];
    let padLeft  = 0;
    let padRight = EDGE_ROOM;
    if (SHOW_VALUES) {
      const widest = (side: (v: number) => boolean) =>
        d3.max(sorted.filter(d => side(d.value)), d => textWidth(valueText(d.value), TEXT.tick)) ?? 0;
      const [neg, pos] = [widest(v => v < 0), widest(v => v >= 0)];
      padLeft  = neg > 0 ? Math.ceil(neg) + VALUE_GAP + EDGE_ROOM : 0;
      padRight = pos > 0 ? Math.ceil(pos) + VALUE_GAP + EDGE_ROOM : EDGE_ROOM;
    } else {
      xScale.nice(5);
      ticks = xScale.ticks(5);
      // Half of an end label hangs outside the bars' range.
      const half = (v: number) => Math.ceil(textWidth(axis.tick(v), TEXT.tick) / 2) + 2;
      padLeft  = min < 0 ? half(ticks[0]) : 0;
      padRight = half(ticks[ticks.length - 1]);
    }
    xScale.range([padLeft, Math.max(padLeft + 1, innerW - padRight)]);

    const x     = (v: number) => Math.round(xScale(v));
    const zero  = x(0);
    // Where a bar ends: a value that is not zero always gets a pixel, so its side shows.
    const tipOf = (v: number) => v !== 0 && x(v) === zero ? zero + Math.sign(v) : x(v);
    const midY  = (i: number) => i * ROW.height + ROW.height / 2;
    const marks = sorted.map(d => rowMark(d.code, selectedFeature?.code, comparisonFeature?.code));
    const dimmed = (code: string) => !!matchingAreas && !matchingAreas.has(code);

    const rowBox   = { count: sorted.length, rowHeight: ROW.height, x: -column, width: svgWidth };
    const setHover = drawRowBands(g, rowBox, i => marks[i]);

    // Lines sit half a pixel off the grid so that each fills one row of pixels.
    if (!SHOW_VALUES) {
      g.append('g').selectAll('line')
        .data(ticks.filter(t => t !== 0))
        .join('line')
        .attr('x1', t => x(t) - 0.5).attr('x2', t => x(t) - 0.5)
        .attr('y1', 0).attr('y2', innerH)
        .attr('stroke', CT.gridLine).attr('stroke-width', 1);
    }

    // The shelf the names end at, in the pixel column left of the bars.
    drawChartFrame(g.append('g').attr('transform', 'translate(-0.5,0)'), innerW, innerH, { top: false, bottom: false });

    // Bars. One with an edge is drawn half a pixel in, so the edge is a crisp line
    // within the bar's own box; one too short to hold an edge is all edge.
    const bars = g.append('g').attr('pointer-events', 'none');
    sorted.forEach((d, i) => {
      const fill = colorFn ? colorFn(d.code) : colorScale ? colorScale(d.value) : CT.defaultFill;
      const edge = barEdge(fill);
      const tip  = tipOf(d.value);
      if (tip === zero) { return; }
      const sliver = Math.abs(tip - zero) < 3;
      const inset  = edge === 'none' || sliver ? 0 : 0.5;
      const dir    = tip > zero ? 1 : -1;
      bars.append('path')
        .attr('d', barPath(zero + dir * inset, tip - dir * inset, barY(i) + inset, ROW.bar - 2 * inset))
        .attr('fill', sliver && edge !== 'none' ? edge : fill)
        .attr('stroke', sliver ? 'none' : edge).attr('stroke-width', 1)
        .attr('opacity', dimmed(d.code) ? DIMMED.bar : 1);
    });

    // Zero, where the bars go both ways from it.
    if (min < 0) {
      g.append('line')
        .attr('x1', zero - 0.5).attr('x2', zero - 0.5)
        .attr('y1', 0).attr('y2', innerH)
        .attr('stroke', CT.border).attr('stroke-width', 1);
    }

    const rx = referenceShown && reference !== null ? x(reference) + 0.5 : null;
    if (rx !== null && reference !== null) {
      g.append('line')
        .attr('x1', rx).attr('x2', rx)
        .attr('y1', -4).attr('y2', innerH)
        .attr('stroke', CT.axisLabel).attr('stroke-width', 1)
        .attr('pointer-events', 'none');
      g.append('text')
        .attr('x', rx).attr('y', -8)
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('fill', CT.axisLabel)
        .text(formatWithUnit(reference, data.unit));
    }

    sorted.forEach((d, i) => {
      const fade = dimmed(d.code) ? DIMMED.text : 1;
      drawRowLabel(g, { y: midY(i), text: d.name, column, mark: marks[i], opacity: fade });
      if (SHOW_VALUES) {
        drawBarValue(g, { x: tipOf(d.value), y: midY(i), text: valueText(d.value), side: d.value < 0 ? -1 : 1, mark: marks[i], opacity: fade, lines: rx === null ? [] : [rx] });
      }
    });

    if (!SHOW_VALUES) {
      g.append('g').selectAll('text')
        .data(ticks)
        .join('text')
        .attr('x', t => x(t)).attr('y', innerH + 14)
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
        .text(t => axis.tick(t));
    }

    drawRowHits(g, sorted, rowBox, {
      move: (event, d, i) => {
        setHover(i);
        setHovered({ code: d.code, name: d.name, value: d.value, x: event.clientX, y: event.clientY });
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
      if (idx >= 0) { scrollRowIntoView(svgRef.current, top + midY(idx)); }
    }
  }, [sorted, min, max, axis, figures, svgWidth, svgHeight, top, colorScale, colorFn, data.unit, reference, referenceShown, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect, matchingAreas, svgRef]);

  return (
    <div ref={containerRef} className="w-full">
      <ChartHeader title={data.label} unit={axis.unit} sticky>
        {legend.length > 0 && legend.map(item => (
          <span key={item.label} className="inline-flex items-center gap-1 text-neutral-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
            {item.label}
          </span>
        ))}
      </ChartHeader>
      <svg ref={svgRef} className="block" />
      {hovered && (
        <ChartTooltip x={hovered.x} y={hovered.y}>
          <div className="font-semibold">{hovered.name}</div>
          <div className="text-tooltip-muted">{figures.text(hovered.value)} {figures.unit}</div>
          {rowMeta?.[hovered.code] && (
            <div className="text-tooltip-faint mt-0.5">{rowMeta[hovered.code]}</div>
          )}
        </ChartTooltip>
      )}
    </div>
  );
};
