import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { ScalarDatasetResult } from '@/datasets/types';
import { COUNTY_NAMES } from '@/datasets/adminLevels';
import { useChartBase } from '@/hooks/useChartBase';
import { axisFormat, formatCount, formatNumber, formatWithUnit } from '@/utils/format';
import { TEXT, theme } from '@/theme';
import { CT } from './chartTokens';
import { ChartHeader } from './ChartHeader';
import { ChartTooltip } from './ChartTooltip';
import { TICK_Y, drawChartFrame, drawRowBands, drawRowHits } from './chartFrame';
import { barEdge, drawRowLabel, labelColumn, textWidth, type RowMark } from './listChart';

interface Area { code: string; label: string }

interface Props {
  data: ScalarDatasetResult;
  /** The year the figures are of, stated beside the title. */
  year?: number | null;
  colorScale?: ((v: number) => string) | null;
  selectedFeature?: Area | null;
  comparisonFeature?: Area | null;
  /** A click on an area's dot. */
  onSelect?:  (area: Area) => void;
  /** A shift-click on an area's dot. */
  onCompare?: (area: Area) => void;
}

interface Member { code: string; label: string; value: number }

interface Box {
  countyCode:   string;
  countyName:   string;
  /** The county's areas, lowest value first. */
  members:      Member[];
  q1:           number;
  median:       number;
  q3:           number;
  lowerWhisker: number;
  upperWhisker: number;
  outliers:     Member[];
}

type Hovered =
  | { kind: 'box';  box: Box; x: number; y: number }
  | { kind: 'area'; box: Box; member: Member; x: number; y: number };

const MARGIN = { top: 4, right: 20, bottom: 28 };
const ROW_H  = 28;
const BOX_H  = 14;
/** Fewer areas than this make no box: a quartile of four values describes nothing. */
const MIN_FOR_BOX = 5;
const HIT_R = 8;   // of the area round a dot that takes the pointer

function quantile(sorted: number[], p: number): number {
  const h  = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo);
}

/** One box per county, from the areas whose code begins with the county's; highest median first. */
function buildBoxes(data: ScalarDatasetResult): Box[] {
  const groups: Record<string, Member[]> = {};
  for (const [code, value] of Object.entries(data.values)) {
    if (!Number.isFinite(value)) { continue; }
    const county = code.slice(0, 2);
    if (!COUNTY_NAMES[county]) { continue; }
    (groups[county] ??= []).push({ code, label: data.labels[code] ?? code, value });
  }

  return Object.entries(groups)
    .map(([countyCode, group]) => {
      const members = [...group].sort((a, b) => a.value - b.value);
      const values  = members.map(m => m.value);
      const q1      = quantile(values, 0.25);
      const median  = quantile(values, 0.5);
      const q3      = quantile(values, 0.75);
      // The lines reach the last area within one and a half box lengths of the box.
      const reach   = 1.5 * (q3 - q1);
      const lowerWhisker = values.find(v => v >= q1 - reach) ?? values[0];
      const upperWhisker = [...values].reverse().find(v => v <= q3 + reach) ?? values[values.length - 1];
      return {
        countyCode,
        countyName: COUNTY_NAMES[countyCode],
        members, q1, median, q3, lowerWhisker, upperWhisker,
        outliers: members.filter(m => m.value < lowerWhisker || m.value > upperWhisker),
      };
    })
    .sort((a, b) => b.median - a.median);
}

/** The count shown after the name of a county too small for a box. */
const countNote = (box: Box): string => (box.members.length < MIN_FOR_BOX ? `(${formatNumber(box.members.length)})` : '');

export const BoxPlot: React.FC<Props> = ({ data, year, colorScale, selectedFeature, comparisonFeature, onSelect, onCompare }) => {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [hovered, setHovered] = useState<Hovered | null>(null);

  const onSelectRef  = useRef(onSelect);
  onSelectRef.current  = onSelect;
  const onCompareRef = useRef(onCompare);
  onCompareRef.current = onCompare;

  const boxes = useMemo(() => buildBoxes(data), [data]);

  // Municipalities have four-digit codes; RegSO and DeSO are "areas".
  const [one, many] = useMemo<[string, string]>(
    () => (boxes.every(b => b.members.every(m => m.code.length === 4)) ? ['kommun', 'kommuner'] : ['område', 'områden']),
    [boxes],
  );

  const [lowest, highest] = useMemo(
    () => [d3.min(boxes, b => b.members[0].value) ?? 0, d3.max(boxes, b => b.members[b.members.length - 1].value) ?? 0],
    [boxes],
  );
  const format = useMemo(() => axisFormat(Math.max(Math.abs(lowest), Math.abs(highest)), data.unit), [lowest, highest, data.unit]);

  const selectedCode = selectedFeature?.code ?? null;
  const comparedCode = comparisonFeature?.code ?? null;

  useEffect(() => {
    if (!svgRef.current || !dimensions || boxes.length === 0) { return; }
    setHovered(null);

    const { width } = dimensions;
    const left   = labelColumn(boxes.map(b => `${b.countyName} ${countNote(b)}`), width);
    const innerW = width - left - MARGIN.right;
    const innerH = boxes.length * ROW_H;
    if (innerW <= 0) { return; }

    // The axis ends on a round value near the data, not on its nearest label: with
    // a label every 120 px that could be a third of the width with nothing in it.
    const tickCount = Math.max(2, Math.floor(innerW / 120));
    const xScale = d3.scaleLinear()
      .domain(lowest === highest ? [lowest - 1, highest + 1] : [lowest, highest])
      .range([0, innerW])
      .nice(Math.max(10, tickCount));

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', innerH + MARGIN.top + MARGIN.bottom).attr('font-family', theme.fontFamily);

    const g = svg.append('g').attr('transform', `translate(${left},${MARGIN.top})`);

    // The selected and the compared area, each in the row of its county.
    const marked = boxes.map(box => {
      const selected = box.members.find(m => m.code === selectedCode);
      const compared = box.members.find(m => m.code === comparedCode);
      return { selected, compared, mark: (selected ? 'selected' : compared ? 'compared' : null) as RowMark | null };
    });

    const showRowBand = drawRowBands(
      g, { count: boxes.length, rowHeight: ROW_H, x: -left, width: left + innerW }, i => marked[i].mark,
    );

    const ticks = xScale.ticks(tickCount);
    g.append('g').selectAll('line')
      .data(ticks)
      .join('line')
      .attr('x1', d => Math.round(xScale(d)) + 0.5).attr('x2', d => Math.round(xScale(d)) + 0.5)
      .attr('y1', 0).attr('y2', innerH)
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);

    drawChartFrame(g, innerW, innerH, { top: false, bottom: false });

    g.append('g').selectAll('text')
      .data(ticks)
      .join('text')
      .attr('x', d => xScale(d)).attr('y', innerH + TICK_Y).attr('dy', '0.32em')
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => format.tick(d));

    const rows = g.append('g').attr('pointer-events', 'none');
    // Every dot that stands for one area, with the row it is in: these take the pointer.
    const dots: { member: Member; box: Box; i: number }[] = [];

    boxes.forEach((box, i) => {
      const cy    = i * ROW_H + ROW_H / 2;
      const fill  = colorScale ? colorScale(box.median) : CT.defaultFill;
      const small = box.members.length < MIN_FOR_BOX;

      // The name, and for a county too small for a box how many areas it has.
      const note      = countNote(box);
      const noteWidth = note ? textWidth(note, TEXT.tick) + 4 : 0;
      if (note) {
        rows.append('text')
          .attr('x', -8).attr('y', cy).attr('dy', '0.35em')
          .attr('text-anchor', 'end')
          .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
          .text(note);
      }
      drawRowLabel(rows.append('g').attr('transform', `translate(${-noteWidth},0)`), {
        y: cy, text: box.countyName, column: left - noteWidth, mark: marked[i].mark,
      });

      if (small) {
        // Too few areas for quartiles to mean anything: the areas themselves.
        rows.append('g').selectAll('circle')
          .data(box.members)
          .join('circle')
          .attr('cx', m => xScale(m.value)).attr('cy', cy).attr('r', 3)
          .attr('fill', fill).attr('stroke', barEdge(fill));
        box.members.forEach(member => dots.push({ member, box, i }));
      } else {
        // The lines, with a cap where each ends.
        rows.append('path')
          .attr('d', `M${xScale(box.lowerWhisker)},${cy}H${xScale(box.upperWhisker)}`
                   + `M${xScale(box.lowerWhisker)},${cy - 3}v6M${xScale(box.upperWhisker)},${cy - 3}v6`)
          .attr('stroke', CT.tickText).attr('stroke-width', 1).attr('fill', 'none');

        rows.append('rect')
          .attr('x', xScale(box.q1)).attr('y', cy - BOX_H / 2)
          .attr('width', Math.max(1, xScale(box.q3) - xScale(box.q1))).attr('height', BOX_H)
          .attr('rx', 2)
          .attr('fill', fill).attr('stroke', barEdge(fill));

        // The median: dark, past the box at both ends and with the stage showing on
        // either side of it, so it reads on the palest box and on the darkest.
        const mx = xScale(box.median);
        rows.append('line')
          .attr('x1', mx).attr('x2', mx).attr('y1', cy - BOX_H / 2 - 1).attr('y2', cy + BOX_H / 2 + 1)
          .attr('stroke', CT.surface).attr('stroke-width', 4);
        rows.append('line')
          .attr('x1', mx).attr('x2', mx).attr('y1', cy - BOX_H / 2 - 2).attr('y2', cy + BOX_H / 2 + 2)
          .attr('stroke', CT.labelText).attr('stroke-width', 2);

        // Translucent, so that where many lie on each other the row gets darker.
        rows.append('g').selectAll('circle')
          .data(box.outliers)
          .join('circle')
          .attr('cx', m => xScale(m.value)).attr('cy', cy).attr('r', 3)
          .attr('fill', CT.labelText).attr('fill-opacity', 0.35);
        box.outliers.forEach(member => dots.push({ member, box, i }));
      }
    });

    // The selected and the compared area, over everything else in their rows.
    const marks = g.append('g').attr('pointer-events', 'none');
    marked.forEach(({ selected, compared }, i) => {
      const cy = i * ROW_H + ROW_H / 2;
      for (const [member, color] of [[compared, CT.comparison], [selected, CT.selected]] as const) {
        if (!member) { continue; }
        marks.append('circle')
          .attr('cx', xScale(member.value)).attr('cy', cy).attr('r', 4)
          .attr('fill', color).attr('stroke', CT.surface).attr('stroke-width', 1.5);
        if (!dots.some(d => d.member === member)) { dots.push({ member, box: boxes[i], i }); }
      }
    });

    const hoverRing = g.append('circle')
      .attr('r', 6)
      .attr('fill', 'none').attr('stroke', CT.labelText).attr('stroke-width', 1.5)
      .attr('pointer-events', 'none').attr('visibility', 'hidden');

    const leave = () => {
      showRowBand(null);
      hoverRing.attr('visibility', 'hidden');
      setHovered(null);
    };

    drawRowHits(g, boxes, { rowHeight: ROW_H, x: -left, width: left + innerW + MARGIN.right }, {
      move: (event, box, i) => {
        showRowBand(i);
        hoverRing.attr('visibility', 'hidden');
        setHovered({ kind: 'box', box, x: event.clientX, y: event.clientY });
      },
      leave,
    });

    // Over the rows: a dot is one area, which can be named, selected and compared.
    g.append('g').selectAll('circle')
      .data(dots)
      .join('circle')
      .attr('cx', d => xScale(d.member.value)).attr('cy', d => d.i * ROW_H + ROW_H / 2)
      .attr('r', HIT_R)
      .attr('fill', 'transparent')
      .style('cursor', 'pointer')
      .on('mousemove', (event: MouseEvent, d) => {
        showRowBand(d.i);
        hoverRing
          .attr('cx', xScale(d.member.value)).attr('cy', d.i * ROW_H + ROW_H / 2)
          .attr('visibility', 'visible');
        setHovered({ kind: 'area', box: d.box, member: d.member, x: event.clientX, y: event.clientY });
      })
      .on('mouseleave', leave)
      // A shift-click would also select the page's text from the last click to here.
      .on('mousedown', (event: MouseEvent) => { if (event.shiftKey) { event.preventDefault(); } })
      .on('click', (event: MouseEvent, d) => {
        const area = { code: d.member.code, label: d.member.label };
        if (event.shiftKey) { onCompareRef.current?.(area); } else { onSelectRef.current?.(area); }
      });

  }, [boxes, lowest, highest, format, colorScale, selectedCode, comparedCode, dimensions, svgRef]);

  const value = (v: number) => formatWithUnit(v, data.unit);
  const range = (a: number, b: number) => `${format.tick(a)}–${format.tick(b)}${format.unit ? ` ${format.unit}` : ''}`;

  /** Where an area lies: its county, and for a small area its municipality first (once, where the two share a name). */
  const within = (member: Member, box: Box) =>
    [...new Set([data.parentLabels?.[member.code.slice(0, 4)], box.countyName])].filter(Boolean).join(' · ');

  /** The selected or the compared area's value, if it is in the hovered county. */
  const markedRow = (members: Member[], area: Area | null | undefined, color: string) => {
    const member = area ? members.find(m => m.code === area.code) : undefined;
    if (!member) { return null; }
    return (
      <div className="flex items-center gap-1.5 mt-0.5">
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: color, boxShadow: `0 0 0 1.5px ${CT.surface}` }}
        />
        <span className="font-semibold">{area!.label}</span>
        <span className="ml-auto pl-3 tabular-nums">{value(member.value)}</span>
      </div>
    );
  };

  const figureRow = (label: string, figure: string, key?: string) => (
    <div key={key} className="flex justify-between gap-3">
      <span className="text-tooltip-muted">{label}</span>
      <span className="tabular-nums whitespace-nowrap">{figure}</span>
    </div>
  );

  /** What a row shows, in figures: the box's, or the areas themselves where there is no box. */
  const boxSummary = ({ members, median, q1, q3, outliers }: Box) => {
    const count = formatCount(members.length, one, many);
    if (members.length < MIN_FOR_BOX) {
      return (
        <>
          {[...members].reverse().map(m => figureRow(m.label, value(m.value), m.code))}
          <div className="text-tooltip-faint mt-0.5">{count}</div>
        </>
      );
    }
    return (
      <>
        {figureRow('Median', value(median))}
        {figureRow('Mittersta hälften', range(q1, q3))}
        {figureRow('Lägst–högst', range(members[0].value, members[members.length - 1].value))}
        <div className="text-tooltip-faint mt-0.5">
          {count}{outliers.length > 0 && `, varav ${formatNumber(outliers.length)} avvikande`}
        </div>
        {markedRow(members, selectedFeature, CT.selected)}
        {markedRow(members, comparisonFeature, CT.comparison)}
      </>
    );
  };

  return (
    <div className="w-full">
      <ChartHeader title={data.label} year={year} unit={`${format.unit ? `${format.unit} · ` : ''}${many} per län`} />
      <p className="text-2xs text-neutral-500 pb-3">
        Låda: mittersta hälften · streck: median · linjer: övriga inom 1,5 lådlängder · punkter: avvikande {many}
      </p>
      <div ref={containerRef} className="relative w-full">
        <svg ref={svgRef} style={{ display: 'block' }} />
      </div>
      {hovered?.kind === 'area' && (
        <ChartTooltip x={hovered.x} y={hovered.y}>
          <>
            <div className="font-semibold">{hovered.member.label}</div>
            <div className="text-tooltip-faint">{within(hovered.member, hovered.box)}</div>
            <div className="mt-0.5 tabular-nums">{value(hovered.member.value)}</div>
          </>
        </ChartTooltip>
      )}
      {hovered?.kind === 'box' && (
        <ChartTooltip x={hovered.x} y={hovered.y}>
          <>
            <div className="font-semibold mb-0.5">{hovered.box.countyName}</div>
            {boxSummary(hovered.box)}
          </>
        </ChartTooltip>
      )}
    </div>
  );
};
