import { useEffect, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { CT } from './chartTokens';
import { ChartTooltip } from './ChartTooltip';
import { HOVER_BAND, barPath, textWidth } from './listChart';
import type { PyramidRow } from '@/datasets/scb/population';
import { useChartBase } from '@/hooks/useChartBase';
import { formatNumber, formatPercent } from '@/utils/format';
import { TEXT, theme } from '@/theme';

export interface PopulationPyramidProps {
  data: PyramidRow[];
  /**
   * The rows of a second area, drawn over the bars as an outline on the same scale:
   * where the line is outside a bar, the band is a larger share of that area.
   */
  comparison?: PyramidRow[];
  /**
   * The areas' names. With `comparisonName` the chart says which area is the bars
   * and which the line, under itself and in the tooltip.
   */
  name?:           string;
  comparisonName?: string;
}

// ── Types ─────────────────────────────────────────────────────────────────────

interface TooltipState {
  clientX: number;
  clientY: number;
  row:     PyramidRow;
  /** The same band in the area compared with, where it has it. */
  other:   PyramidRow | null;
}

// ── Layout ────────────────────────────────────────────────────────────────────

const MARGIN  = { top: 24, right: 10, bottom: 22, left: 10 };
const LABEL_W = 48;   // the column of age bands between the two sides
const BAR_R   = 3;
const GAP     = 2;    // between two rows, which the card shows through
const OUTLINE = 2;    // the compared area's line

/** From this width the card has room for the five-year bands as they come. */
const FIVE_YEAR_MIN = 480;
const ROW_H = { five: 13, ten: 18 } as const;

// ── Bin merging (5-year → 10-year) ───────────────────────────────────────────

function mergeTo10Year(rows: PyramidRow[]): PyramidRow[] {
  const out: PyramidRow[] = [];
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const a = rows[i], b = rows[i + 1];
    const [startA] = a.ageLabel.split('–');
    const partsB   = b.ageLabel.split('–');
    const endB     = partsB.length > 1 ? partsB[1] : b.ageLabel;
    out.push({
      ageCode:  `${a.ageCode}+${b.ageCode}`,
      ageLabel: `${startA}–${endB}`,
      men:      a.men + b.men,
      women:    a.women + b.women,
    });
  }
  if (rows.length % 2 !== 0) { out.push(rows[rows.length - 1]); }
  return out;
}

const totalOf = (rows: PyramidRow[]) => rows.reduce((s, r) => s + r.men + r.women, 0) || 1;

/** The largest share of its area's population that one sex has in one band. */
function maxShare(rows: PyramidRow[]): number {
  const total = totalOf(rows);
  return rows.reduce((m, r) => Math.max(m, r.men / total, r.women / total), 0);
}

// ── The two areas' marks, the same under the chart and in the tooltip ────────

/** The selected area: the bars, in the sexes' colours. */
function BarsSwatch() {
  return (
    <span className="flex gap-px flex-shrink-0">
      <span className="w-1.5 h-2 rounded-l-sm" style={{ backgroundColor: CT.men }} />
      <span className="w-1.5 h-2 rounded-r-sm" style={{ backgroundColor: CT.women }} />
    </span>
  );
}

/** The compared area: the line. */
function LineSwatch() {
  return <span className="w-2.5 h-0.5 rounded flex-shrink-0" style={{ backgroundColor: CT.comparison }} />;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Men to the left and women to the right of the age bands, each bar the band's share
 * of the area's whole population. The oldest are on top, as a population pyramid is
 * read: a wide top is an ageing population. A second area is a stepped line over the
 * bars, in the compare colour: its pyramid's outline.
 */
export function PopulationPyramid({ data, comparison, name, comparisonName }: PopulationPyramidProps) {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const fiveYear = !!dimensions && dimensions.width >= FIVE_YEAR_MIN;
  const rows     = useMemo(() => (fiveYear ? data : mergeTo10Year(data)), [data, fiveYear]);
  const others   = useMemo(
    () => (comparison && comparison.length > 0 ? (fiveYear ? comparison : mergeTo10Year(comparison)) : null),
    [comparison, fiveYear],
  );

  const rowH   = fiveYear ? ROW_H.five : ROW_H.ten;
  const pitch  = rowH + GAP;
  const innerH = rows.length * pitch - GAP;
  const svgH   = Math.max(innerH, 0) + MARGIN.top + MARGIN.bottom;
  const total      = totalOf(rows);
  const otherTotal = others ? totalOf(others) : 1;

  useEffect(() => {
    if (!svgRef.current || !dimensions || rows.length === 0) { return; }

    const { width } = dimensions;
    const innerW    = width - MARGIN.left - MARGIN.right;
    const barColW   = (innerW - LABEL_W) / 2;
    if (barColW <= 0) { return; }

    const n      = rows.length;
    const maxPct = Math.max(maxShare(rows), others ? maxShare(others) : 0);

    const xScale   = d3.scaleLinear().domain([0, maxPct * 1.05]).range([0, barColW]);
    // About four ticks a side; fewer where their labels would touch in a narrow card.
    const fits     = (t: number[]) => t.length < 2 || xScale(t[1]) - xScale(t[0]) >= 30;
    const ticks    = [4, 2].map(n => xScale.ticks(n)).find(fits)?.filter(t => t > 0) ?? [];
    // Whole per cent where the ticks are whole; a step of half a per cent says so.
    const stepPct  = (ticks.length > 1 ? ticks[1] - ticks[0] : ticks[0] ?? 1) * 100;
    const tickDecs = stepPct >= 1 - 1e-9 ? 0 : 1;
    const menX     = barColW;             // the men's bars grow left from here
    const womenX   = barColW + LABEL_W;   // the women's bars grow right from here

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', svgH)
       .attr('font-family', theme.fontFamily);

    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

    // ── Column headings: the name in the text colour, the side's colour beside it ──

    const heading = (cx: number, text: string, color: string) => {
      const w = 8 + 5 + textWidth(text, TEXT.tick, 600);
      g.append('rect')
        .attr('x', cx - w / 2).attr('y', -19).attr('width', 8).attr('height', 8).attr('rx', 2)
        .attr('fill', color);
      g.append('text')
        .attr('x', cx - w / 2 + 13).attr('y', -11)
        .attr('font-size', TEXT.tick).attr('font-weight', 600)
        .attr('fill', CT.labelText).text(text);
    };
    heading(barColW / 2, 'Män', CT.men);
    heading(womenX + barColW / 2, 'Kvinnor', CT.women);
    g.append('text')
      .attr('x', barColW + LABEL_W / 2).attr('y', -11)
      .attr('text-anchor', 'middle').attr('font-size', TEXT.fine)
      .attr('fill', CT.tickText).text('Ålder');

    // ── The band behind the row under the pointer ─────────────────────────────

    const band = g.append('rect')
      .attr('x', 0).attr('width', innerW).attr('height', pitch)
      .attr('fill', HOVER_BAND).attr('visibility', 'hidden');

    // ── Grid, its ticks, and the two lines the bars stand on ──────────────────

    ticks.forEach(t => {
      for (const x of [menX - xScale(t), womenX + xScale(t)]) {
        g.append('line')
          .attr('x1', x).attr('x2', x).attr('y1', 0).attr('y2', innerH)
          .attr('stroke', CT.gridLine).attr('stroke-width', 1);
        g.append('text')
          .attr('x', x).attr('y', innerH + 14)
          .attr('text-anchor', 'middle').attr('font-size', TEXT.fine).attr('fill', CT.tickText)
          .text(formatPercent(t * 100, tickDecs, tickDecs > 0));
      }
    });
    for (const x of [menX, womenX]) {
      g.append('line')
        .attr('x1', x).attr('x2', x).attr('y1', 0).attr('y2', innerH)
        .attr('stroke', CT.border).attr('stroke-width', 1);
    }

    // ── Rows, oldest on top ───────────────────────────────────────────────────

    const otherOf = new Map((others ?? []).map(r => [r.ageCode, r]));

    rows.forEach((row, i) => {
      const y = (n - 1 - i) * pitch;

      g.append('path')
        .attr('d', barPath(menX, menX - xScale(row.men / total), y, rowH, BAR_R))
        .attr('fill', CT.men);
      g.append('path')
        .attr('d', barPath(womenX, womenX + xScale(row.women / total), y, rowH, BAR_R))
        .attr('fill', CT.women);

      g.append('text')
        .attr('x', barColW + LABEL_W / 2).attr('y', y + rowH / 2).attr('dy', '0.35em')
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('fill', CT.labelText)
        .text(row.ageLabel);

    });

    // ── The compared area's outline, a step per band, over the bars ───────────

    if (others) {
      for (const side of ['men', 'women'] as const) {
        const base = side === 'men' ? menX : womenX;
        const dir  = side === 'men' ? -1 : 1;
        // From the top down; a band the other area lacks breaks the line.
        let d = '';
        let open = false;
        for (let i = n - 1; i >= 0; i--) {
          const other = otherOf.get(rows[i].ageCode);
          if (!other) { open = false; continue; }
          const y  = (n - 1 - i) * pitch;
          const x  = base + dir * xScale(other[side] / otherTotal);
          const y0 = Math.max(y - GAP / 2, 0);
          const y1 = Math.min(y + rowH + GAP / 2, innerH);
          d += open ? `H${x}V${y1}` : `M${x},${y0}V${y1}`;
          open = true;
        }
        // The ground on both sides of the line keeps it apart from the bar it crosses.
        g.append('path').attr('d', d).attr('fill', 'none')
          .attr('stroke', CT.surface).attr('stroke-width', OUTLINE + 3)
          .attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
        g.append('path').attr('d', d).attr('fill', 'none')
          .attr('stroke', CT.comparison).attr('stroke-width', OUTLINE)
          .attr('stroke-linejoin', 'round').attr('stroke-linecap', 'round');
      }
    }

    // ── The whole row answers the pointer: a short bar is as reachable as a long one ──

    rows.forEach((row, i) => {
      const y = (n - 1 - i) * pitch;
      g.append('rect')
        .attr('x', 0).attr('y', y - GAP / 2).attr('width', innerW).attr('height', pitch)
        .attr('fill', 'transparent')
        .on('mousemove', (event: MouseEvent) => {
          band.attr('y', y - GAP / 2).attr('visibility', 'visible');
          setTooltip({ clientX: event.clientX, clientY: event.clientY, row, other: otherOf.get(row.ageCode) ?? null });
        });
    });

    svg.on('mouseleave', () => {
      band.attr('visibility', 'hidden');
      setTooltip(null);
    });
  }, [rows, others, total, otherTotal, dimensions, svgRef, svgH, innerH, pitch, rowH]);

  const diff  = tooltip ? tooltip.row.men - tooltip.row.women : 0;
  const sexes = [['Män', 'men', CT.men], ['Kvinnor', 'women', CT.women]] as const;
  const share = (count: number, of: number) => formatPercent(count / of * 100, 1, true);

  return (
    <div ref={containerRef} className="relative w-full">
      <svg ref={svgRef} className="block" style={{ height: svgH }} />
      {comparisonName !== undefined && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 justify-center text-2xs text-neutral-500">
          <span className="flex items-center gap-1"><BarsSwatch />{name}</span>
          <span className="flex items-center gap-1">
            <LineSwatch />
            {others ? comparisonName : `${comparisonName}: ingen data`}
          </span>
        </div>
      )}
      {tooltip && !tooltip.other && (
        <ChartTooltip x={tooltip.clientX} y={tooltip.clientY}>
          <div className="font-semibold">{tooltip.row.ageLabel} år</div>
          <div className="grid grid-cols-[auto_auto_auto] items-center gap-x-3 tabular-nums">
            {sexes.map(([label, sex, color]) => (
              <div key={sex} className="col-span-3 grid grid-cols-subgrid items-center">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: color }} />
                  {label}
                </span>
                <span className="text-right">{formatNumber(tooltip.row[sex])}</span>
                <span className="text-right text-tooltip-muted">{share(tooltip.row[sex], total)}</span>
              </div>
            ))}
          </div>
          <div className="mt-0.5 text-tooltip-muted">
            {diff === 0
              ? 'Lika många män och kvinnor'
              : `${formatNumber(Math.abs(diff))} fler ${diff > 0 ? 'män' : 'kvinnor'}`}
          </div>
        </ChartTooltip>
      )}
      {/* Two areas: the shares side by side, which is what the bars and the line compare. */}
      {tooltip && tooltip.other && (
        <ChartTooltip x={tooltip.clientX} y={tooltip.clientY}>
          <div className="font-semibold">{tooltip.row.ageLabel} år</div>
          <div className="text-tooltip-muted">Andel av befolkningen</div>
          <div className="mt-1 grid grid-cols-[auto_auto_auto] items-center gap-x-4 tabular-nums">
            <div className="col-span-3 grid grid-cols-subgrid items-center text-tooltip-muted">
              <span className="col-start-2 flex items-center justify-end gap-1.5"><BarsSwatch />{name}</span>
              <span className="flex items-center justify-end gap-1.5"><LineSwatch />{comparisonName}</span>
            </div>
            {sexes.map(([label, sex, color]) => (
              <div key={sex} className="col-span-3 grid grid-cols-subgrid items-center">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: color }} />
                  {label}
                </span>
                <span className="text-right">{share(tooltip.row[sex], total)}</span>
                <span className="text-right">{share(tooltip.other![sex], otherTotal)}</span>
              </div>
            ))}
          </div>
        </ChartTooltip>
      )}
    </div>
  );
}
