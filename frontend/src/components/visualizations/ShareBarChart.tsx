import React, { useEffect, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { CategoricalShareResult } from '@/datasets/types';
import { useChartBase } from '@/hooks/useChartBase';
import { CT } from './chartTokens';
import { drawChartFrame, drawRowBands, drawRowHits } from './chartFrame';
import { STACKED_ROW, barY, drawRowLabel, labelColumn, rowMark, textWidth } from './listChart';
import { ChartHeader } from './ChartHeader';
import { ChartTooltip } from './ChartTooltip';
import { formatPercent } from '@/utils/format';
import { TEXT, theme } from '@/theme';
import { contrast } from '@/theme/contrast';

type Row = CategoricalShareResult['rows'][number];

interface Props {
  data:          CategoricalShareResult;
  /** The year the figures are of, stated beside the title. */
  year?:         number | null;
  selectedCode?: string | null;
  comparedCode?: string | null;
  onSelect?:     (row: { code: string; label: string } | null) => void;
  /** Shift-click, where the rows can be compared. */
  onCompare?:    (row: { code: string; label: string } | null) => void;
  /**
   * 'last-desc' (default): sort rows by last category share descending.
   * 'none': use row order as supplied — caller is responsible for sorting.
   */
  sort?: 'last-desc' | 'none';
  /** A few words after the unit on how to read the list, such as the order of its rows. */
  note?: string;
}

const TOP       = 4;    // above the first row
const HALF_ROOM = 14;   // the 50 % line's label, above the first row
const BOTTOM    = 4;
const GAP       = 1;    // between two segments: the ground shows through
const TEXT_PAD  = 4;    // on each side of a share written in its segment

/** The colour of text on `fill`: the light one where it can be read, else the dark. */
const inkOn = (fill: string): string => contrast(CT.onFill, fill) >= 3 ? CT.onFill : CT.onFillDark;

interface TooltipState {
  x: number;
  y: number;
  rowCode:  string;
  /** The category whose segment is under the pointer, if one is. */
  category: string | null;
}

/**
 * Stacked 100% horizontal bar chart with generic categories.
 * One row per item (e.g. field of study), the categories' legend in the header.
 * Hovering shows a breakdown tooltip; clicking selects a row when onSelect is provided.
 */
export const ShareBarChart: React.FC<Props> = ({
  data,
  year,
  selectedCode = null,
  comparedCode = null,
  onSelect,
  onCompare,
  sort = 'last-desc',
  note,
}) => {
  const { containerRef, svgRef, dimensions: dims } = useChartBase();
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const { categories } = data;
  const sorted = useMemo(() => {
    if (sort !== 'last-desc') { return data.rows; }
    const last = data.categories[data.categories.length - 1];
    return [...data.rows].sort((a, b) => (b.shares[last.code] ?? 0) - (a.shares[last.code] ?? 0));
  }, [data.rows, data.categories, sort]);

  // Two categories split each row in two: where the halves would meet is marked.
  const showHalf  = categories.length === 2;
  const top       = TOP + (showHalf ? HALF_ROOM : 0);
  const svgHeight = sorted.length * STACKED_ROW.height + top + BOTTOM;

  useEffect(() => {
    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    if (!dims || sorted.length === 0) { return; }

    const column = labelColumn(sorted.map(r => r.label), dims.width);
    const innerW = Math.floor(dims.width - column);
    const innerH = sorted.length * STACKED_ROW.height;
    if (innerW <= 0) { return; }

    svg.attr('width', dims.width).attr('height', svgHeight).attr('font-family', theme.fontFamily);
    const g = svg.append('g').attr('transform', `translate(${column},${top})`);

    const marks    = sorted.map(r => rowMark(r.code, selectedCode, comparedCode));
    const rowBox   = { count: sorted.length, rowHeight: STACKED_ROW.height, x: -column, width: dims.width };
    const setHover = drawRowBands(g, rowBox, i => marks[i]);

    // The shelf the names end at, in the pixel column left of the bars.
    drawChartFrame(g.append('g').attr('transform', 'translate(-0.5,0)'), innerW, innerH, { top: false, bottom: false });

    // Where each row's segments lie, for finding the one under the pointer.
    const segments: Array<Array<{ code: string; x0: number; x1: number }>> = [];
    const bars = g.append('g').attr('pointer-events', 'none');

    sorted.forEach((row, i) => {
      const y       = barY(i, STACKED_ROW);
      const visible = categories.filter(cat => (row.shares[cat.code] ?? 0) > 0);
      const placed: typeof segments[number] = [];
      let offset = 0;

      visible.forEach((cat, k) => {
        const share = row.shares[cat.code] ?? 0;
        const x0    = Math.round(offset);
        offset     += (share / 100) * innerW;
        // The last segment ends at the edge whatever the shares add up to; every
        // other one ends a pixel short of the next, and that pixel is the gap.
        const x1 = k === visible.length - 1 ? innerW : Math.round(offset) - GAP;
        placed.push({ code: cat.code, x0, x1: Math.max(x0, x1) });
        const w = x1 - x0;
        if (w <= 0) { return; }

        bars.append('rect')
          .attr('x', x0).attr('y', y)
          .attr('width', w).attr('height', STACKED_ROW.bar)
          .attr('fill', cat.color);

        // The share, where the segment has room for it.
        const text = formatPercent(share, 0);
        if (textWidth(text, TEXT.tick) + 2 * TEXT_PAD <= w) {
          bars.append('text')
            .attr('x', x0 + w / 2).attr('y', y + STACKED_ROW.bar / 2)
            .attr('dy', '0.35em').attr('text-anchor', 'middle')
            .attr('font-size', TEXT.tick).attr('fill', inkOn(cat.color))
            .style('font-variant-numeric', 'tabular-nums')
            .text(text);
        }
      });
      segments.push(placed);

      drawRowLabel(g, { y: i * STACKED_ROW.height + STACKED_ROW.height / 2, text: row.label, column, mark: marks[i] });
    });

    if (showHalf) {
      const half = Math.round(innerW / 2) + 0.5;
      g.append('line')
        .attr('x1', half).attr('x2', half)
        .attr('y1', 0).attr('y2', innerH)
        .attr('stroke', CT.surface).attr('stroke-width', 1)
        .attr('pointer-events', 'none');
      g.append('text')
        .attr('x', half).attr('y', -6)
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
        .text(formatPercent(50, 0));
    }

    const pick = (click: ((row: { code: string; label: string } | null) => void) | undefined, row: Row, current: string | null) =>
      click?.(row.code === current ? null : { code: row.code, label: row.label });

    drawRowHits<Row>(g, sorted, rowBox, {
      move: (event, row, i) => {
        setHover(i);
        const [px] = d3.pointer(event, g.node());
        const under = segments[i].find(s => px >= s.x0 && px <= s.x1 + GAP);
        setTooltip({ x: event.clientX, y: event.clientY, rowCode: row.code, category: under?.code ?? null });
      },
      leave: () => { setHover(null); setTooltip(null); },
      click: onSelect && ((event, row) => {
        if (event.shiftKey && onCompare) { pick(onCompare, row, comparedCode); }
        else { pick(onSelect, row, selectedCode); }
      }),
    });
  }, [sorted, categories, selectedCode, comparedCode, onSelect, onCompare, dims, top, svgHeight, showHalf, svgRef]);

  const tooltipRow = tooltip ? sorted.find(r => r.code === tooltip.rowCode) : null;

  return (
    <div ref={containerRef} className="w-full">
      <ChartHeader title={data.label} year={year} unit={[data.unit, note].filter(Boolean).join(' · ')} sticky>
        {categories.map(cat => (
          <span key={cat.code} className="inline-flex items-center gap-1 text-neutral-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: cat.color }} />
            {cat.label}
          </span>
        ))}
      </ChartHeader>
      <svg ref={svgRef} className="block" />

      {tooltip && tooltipRow && (
        <ChartTooltip x={tooltip.x} y={tooltip.y}>
          <div className="font-semibold mb-1">{tooltipRow.label}</div>
          {categories.map(cat => {
            const under = cat.code === tooltip.category;
            return (
              <div key={cat.code} className={`flex items-center gap-2 whitespace-nowrap ${under ? 'font-semibold' : ''}`}>
                <span className="w-2 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: cat.color }} />
                <span className={under ? '' : 'text-tooltip-muted'}>{cat.tooltipLabel ?? cat.label}</span>
                <span className="ml-auto pl-3 tabular-nums">
                  {formatPercent(tooltipRow.shares[cat.code] ?? 0, 1, true)}
                </span>
              </div>
            );
          })}
        </ChartTooltip>
      )}
    </div>
  );
};
