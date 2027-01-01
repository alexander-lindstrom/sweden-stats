import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { ScalarDatasetResult } from '@/datasets/types';
import { COUNTY_NAMES } from '@/datasets/adminLevels';
import { useChartBase } from '@/hooks/useChartBase';
import { axisFormat, formatCount, formatWithUnit } from '@/utils/format';
import { TEXT, theme } from '@/theme';
import { CT } from './chartTokens';
import { ChartHeader } from './ChartHeader';
import { TICK_Y, areaNoun } from './chartFrame';
import { ChartTooltip } from './ChartTooltip';
import { textWidth } from './listChart';

interface Area { code: string; label: string }

interface Props {
  xData: ScalarDatasetResult;
  yData: ScalarDatasetResult;
  /**
   * The year each measure's figures are of. The second dataset may lack the first's
   * year and be of its nearest one; the chart then says each measure's year with it.
   */
  xYear?: number | null;
  yYear?: number | null;
  selectedFeature?: Area | null;
  onFeatureSelect?: (f: Area | null) => void;
  comparisonFeature?: Area | null;
  onComparisonSelect?: (f: Area | null) => void;
}

interface Point {
  code:       string;
  label:      string;
  x:          number;
  y:          number;
  countyCode: string;
}

interface Hovered {
  point: Point;
  /** Where the point is in the window: the tooltip stands by the point, not by the pointer. */
  clientX: number;
  clientY: number;
}

const TITLE_Y = 38;
const MARGIN  = { top: 12, right: 24, bottom: 46, left: 62 };

/** The pointer has a point only this close to it; further off it is over empty space. */
const HIT_DISTANCE = 24;
/**
 * More points than this (RegSO, DeSO) lie on each other: they are drawn small, faint
 * and in one colour, so that where they are many shows as depth of colour.
 */
const DENSE_FROM = 1500;
/** As few points as the counties are can be a little larger. */
const FEW_UP_TO = 60;

// Point colour is the part of the country, by county. Twenty-one counties cannot each
// have a colour the eye can tell from every other when the points lie mixed together;
// three groups can, and these three hues pass the colour-vision check pairwise.
// The tooltip names the county.
const LANDS = [
  { name: 'Götaland', color: CT.hue.green, counties: ['05', '06', '07', '08', '09', '10', '12', '13', '14'] },
  { name: 'Svealand', color: CT.hue.blue,  counties: ['01', '03', '04', '17', '18', '19', '20'] },
  { name: 'Norrland', color: CT.hue.rose,  counties: ['21', '22', '23', '24', '25'] },
];
const LAND_OF = new Map(LANDS.flatMap(land => land.counties.map(c => [c, land] as const)));

function countyColor(code: string): string {
  return LAND_OF.get(code)?.color ?? CT.other;
}

/** A dataset's name inside a sentence: "Folkmängd" → "folkmängd", "KPI" as it is. */
const inSentence = (label: string): string =>
  (/^\p{Lu}\p{Ll}/u.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

/** The nearest of 1, 2 and 5 times a power of ten at or below `v` (`side` -1) or at or above it (1). */
function roundStep(v: number, side: -1 | 1): number {
  const base     = 10 ** Math.floor(Math.log10(v) + 1e-9);
  const mantissa = v / base;
  const steps    = [1, 2, 5, 10];
  const step = side === -1
    ? [...steps].reverse().find(s => s <= mantissa + 1e-9) ?? 1
    : steps.find(s => s >= mantissa - 1e-9) ?? 10;
  return step * base;
}

interface AxisScale {
  scale: (v: number) => number;
  ticks: number[];
  log:   boolean;
}

/**
 * The scale of one axis over `range` px. Values that span more than thirty times
 * (population: 3 000 to 1 000 000) get a logarithmic scale, others a linear one
 * that ends on a tick, so no point lies beyond the last grid line.
 */
function axisScale(min: number, max: number, range: [number, number], tickGap: number, logTickGap: number): AxisScale {
  const length = Math.abs(range[1] - range[0]);
  if (min > 0 && max / min > 30) {
    // From the round value just under the lowest to the one just over the highest:
    // whole decades would leave up to a third of the axis empty.
    const lo    = roundStep(min, -1);
    const hi    = roundStep(max, 1);
    const scale = d3.scaleLog().domain([lo, hi]).range(range);
    const mantissa = (v: number) => Math.round(v / 10 ** Math.floor(Math.log10(v) + 1e-9));
    const all   = scale.ticks().filter(v => [1, 2, 5].includes(mantissa(v)));
    // 1, 2, 5 in each decade where they have room, else the decades alone.
    const ticks = all.length * logTickGap <= length ? all : all.filter(v => mantissa(v) === 1);
    return { scale, ticks, log: true };
  }
  const count = Math.max(2, Math.floor(length / tickGap));
  const scale = d3.scaleLinear()
    .domain(min === max ? [min - 1, max + 1] : [min, max])
    .range(range)
    .nice(count);
  return { scale, ticks: scale.ticks(count), log: false };
}

export const ScatterPlot: React.FC<Props> = ({ xData, yData, xYear = null, yYear = null, selectedFeature, onFeatureSelect, comparisonFeature, onComparisonSelect }) => {
  const { containerRef, svgRef, dimensions } = useChartBase();
  const [hovered, setHovered] = useState<Hovered | null>(null);

  // One year for both measures is said once, after the title. Two different years
  // (or a year for one measure only) belong to a measure each, wherever it is named.
  const twoYears = xYear !== yYear;
  const xName    = twoYears && xYear !== null ? `${xData.label} ${xYear}` : xData.label;
  const yName    = twoYears && yYear !== null ? `${yData.label} ${yYear}` : yData.label;

  const onFeatureSelectRef    = useRef(onFeatureSelect);
  onFeatureSelectRef.current  = onFeatureSelect;
  const onComparisonSelectRef = useRef(onComparisonSelect);
  onComparisonSelectRef.current = onComparisonSelect;

  // Only areas that both datasets have a value for.
  const points = useMemo(() => {
    const out: Point[] = [];
    for (const [code, x] of Object.entries(xData.values)) {
      const y = yData.values[code];
      if (y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) { continue; }
      out.push({ code, label: xData.labels[code] ?? code, x, y, countyCode: code.slice(0, 2) });
    }
    return out;
  }, [xData.values, xData.labels, yData.values]);

  const dense = points.length > DENSE_FROM;
  const [one, many] = useMemo(() => areaNoun(points.map(p => p.code)), [points]);
  const areCounties = many === 'län';

  // The parts of the country present in the plot, for the colour legend.
  const lands = useMemo(() => {
    const present = new Set(points.map(p => p.countyCode));
    return LANDS.filter(land => land.counties.some(c => present.has(c)));
  }, [points]);

  const xFormat = useMemo(() => axisFormat(d3.max(points, p => Math.abs(p.x)) ?? 0, xData.unit), [points, xData.unit]);
  const yFormat = useMemo(() => axisFormat(d3.max(points, p => Math.abs(p.y)) ?? 0, yData.unit), [points, yData.unit]);

  const selectedCode = selectedFeature?.code ?? null;
  const comparedCode = comparisonFeature?.code ?? null;

  useEffect(() => {
    if (!svgRef.current || !dimensions) { return; }

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    setHovered(null);

    const { width, height } = dimensions;
    const innerW = width  - MARGIN.left - MARGIN.right;
    const innerH = height - MARGIN.top  - MARGIN.bottom;
    if (innerW <= 0 || innerH <= 0 || points.length === 0) { return; }

    const [xMin, xMax] = d3.extent(points, p => p.x) as [number, number];
    const [yMin, yMax] = d3.extent(points, p => p.y) as [number, number];
    const xAxis = axisScale(xMin, xMax, [0, innerW], 120, 56);
    const yAxis = axisScale(yMin, yMax, [innerH, 0], 70, 28);
    const px = (p: Point) => xAxis.scale(p.x);
    const py = (p: Point) => yAxis.scale(p.y);

    svg.attr('width', width).attr('height', height).attr('font-family', theme.fontFamily);
    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

    // Grid lines and tick labels.
    g.append('g').selectAll('line')
      .data(yAxis.ticks)
      .join('line')
      .attr('x1', 0).attr('x2', innerW)
      .attr('y1', d => Math.round(yAxis.scale(d)) + 0.5).attr('y2', d => Math.round(yAxis.scale(d)) + 0.5)
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);
    g.append('g').selectAll('line')
      .data(xAxis.ticks)
      .join('line')
      .attr('x1', d => Math.round(xAxis.scale(d)) + 0.5).attr('x2', d => Math.round(xAxis.scale(d)) + 0.5)
      .attr('y1', 0).attr('y2', innerH)
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);

    g.append('g').selectAll('text')
      .data(xAxis.ticks)
      .join('text')
      .attr('x', d => xAxis.scale(d)).attr('y', innerH + TICK_Y).attr('dy', '0.32em')
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => xFormat.tick(d));
    g.append('g').selectAll('text')
      .data(yAxis.ticks)
      .join('text')
      .attr('x', -8).attr('y', d => yAxis.scale(d)).attr('dy', '0.32em')
      .attr('text-anchor', 'end')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => yFormat.tick(d));

    // Axis titles: two measures, so each axis says which it is, and whether its steps are equal.
    const title = (label: string, unit: string, log: boolean) =>
      `${label}${unit ? ` (${unit})` : ''}${log ? ', logaritmisk skala' : ''}`;
    g.append('text')
      .attr('x', innerW / 2).attr('y', innerH + TITLE_Y)
      .attr('text-anchor', 'middle').attr('font-size', TEXT.tick).attr('fill', CT.axisLabel)
      .text(title(xName, xFormat.unit, xAxis.log));
    g.append('text')
      .attr('transform', 'rotate(-90)')
      .attr('x', -innerH / 2).attr('y', -MARGIN.left + 12)
      .attr('text-anchor', 'middle').attr('font-size', TEXT.tick).attr('fill', CT.axisLabel)
      .text(title(yName, yFormat.unit, yAxis.log));

    // The points. A ring in the stage's colour keeps neighbours apart; thousands get none.
    const r = dense ? 2 : points.length <= FEW_UP_TO ? 5 : 4;
    const circles = g.append('g').attr('pointer-events', 'none').selectAll('circle')
      .data(points.filter(p => p.code !== selectedCode && p.code !== comparedCode))
      .join('circle')
      .attr('cx', px).attr('cy', py).attr('r', r);
    if (dense) {
      circles.attr('fill', CT.defaultFill).attr('fill-opacity', 0.3);
    } else {
      circles
        .attr('fill', p => countyColor(p.countyCode)).attr('fill-opacity', 0.85)
        .attr('stroke', CT.surface).attr('stroke-width', 1);
    }

    // The selected and the compared area: on top, each with its name beside it.
    const MARK_R = 5;
    const marks  = g.append('g').attr('pointer-events', 'none');
    const named: { x: number; y: number; from: number; to: number }[] = [];
    for (const [code, color] of [[comparedCode, CT.comparison], [selectedCode, CT.selected]] as const) {
      const point = code === null ? undefined : points.find(p => p.code === code);
      if (!point) { continue; }
      const [x, y] = [px(point), py(point)];
      marks.append('circle')
        .attr('cx', x).attr('cy', y).attr('r', MARK_R)
        .attr('fill', color).attr('stroke', CT.surface).attr('stroke-width', 1.5);

      // To the right where there is room, and on the other side of a name already there.
      const w      = textWidth(point.label, TEXT.tick, 600);
      const offset = MARK_R + 5;
      const span   = (right: boolean) => (right ? [x + offset, x + offset + w] : [x - offset - w, x - offset]);
      const clash  = (right: boolean) => {
        const [from, to] = span(right);
        return named.some(n => Math.abs(n.y - y) < 14 && from < n.to + 4 && to > n.from - 4);
      };
      let right = x + offset + w <= innerW;
      if (clash(right) && !clash(!right)) { right = !right; }
      const [from, to] = span(right);
      named.push({ x, y, from, to });
      marks.append('text')
        .attr('x', right ? from : to).attr('y', y).attr('dy', '0.35em')
        .attr('text-anchor', right ? 'start' : 'end')
        .attr('font-size', TEXT.tick).attr('font-weight', 600)
        .attr('fill', CT.labelText)
        .attr('stroke', CT.surface).attr('stroke-width', 3)
        .attr('stroke-linejoin', 'round').attr('paint-order', 'stroke')
        .text(point.label);
    }

    const hoverRing = g.append('circle')
      .attr('r', r + 4)
      .attr('fill', 'none').attr('stroke', CT.labelText).attr('stroke-width', 1.5)
      .attr('pointer-events', 'none').attr('visibility', 'hidden');

    const delaunay = d3.Delaunay.from(points, px, py);
    /** The point the pointer is at, if it is within reach of one. */
    const pointAt = (event: MouseEvent): Point | null => {
      const [mx, my] = d3.pointer(event);
      const point = points[delaunay.find(mx, my)];
      return point && Math.hypot(px(point) - mx, py(point) - my) <= HIT_DISTANCE ? point : null;
    };

    const overlay = g.append('rect')
      .attr('width', innerW).attr('height', innerH)
      .attr('fill', 'transparent')
      .on('mousemove', (event: MouseEvent) => {
        const point = pointAt(event);
        overlay.style('cursor', point ? 'pointer' : 'default');
        if (!point) {
          hoverRing.attr('visibility', 'hidden');
          setHovered(null);
          return;
        }
        hoverRing.attr('cx', px(point)).attr('cy', py(point)).attr('visibility', 'visible');
        const box = svgRef.current!.getBoundingClientRect();
        setHovered(prev => (prev?.point === point ? prev : {
          point,
          clientX: box.left + MARGIN.left + px(point),
          clientY: box.top  + MARGIN.top  + py(point),
        }));
      })
      .on('mouseleave', () => {
        hoverRing.attr('visibility', 'hidden');
        setHovered(null);
      })
      // A shift-click would also select the page's text from the last click to here.
      .on('mousedown', (event: MouseEvent) => { if (event.shiftKey) { event.preventDefault(); } })
      .on('click', (event: MouseEvent) => {
        const point = pointAt(event);
        if (!point) { return; }
        const area = { code: point.code, label: point.label };
        if (event.shiftKey) { onComparisonSelectRef.current?.(area); } else { onFeatureSelectRef.current?.(area); }
      });

  }, [points, dense, xName, yName, xFormat, yFormat, dimensions, selectedCode, comparedCode, svgRef]);

  // Where the hovered area lies: its county, and for a small area its municipality
  // first (once, where the two share a name).
  const within = hovered && !areCounties
    ? [...new Set([xData.parentLabels?.[hovered.point.code.slice(0, 4)], COUNTY_NAMES[hovered.point.countyCode]])].filter(Boolean).join(' · ')
    : '';

  return (
    <div className="w-full h-full flex flex-col">
      <ChartHeader
        title={`${xName} och ${inSentence(yName)}`}
        year={twoYears ? null : xYear}
        unit={formatCount(points.length, one, many)}
      >
        {/* Point colour = part of the country. */}
        {!dense && lands.length > 1 && lands.map(land => (
          <span key={land.name} className="flex items-center gap-1.5 text-2xs text-neutral-600 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: land.color }} />
            {land.name}
          </span>
        ))}
      </ChartHeader>
      <div ref={containerRef} className="relative flex-1 min-h-0">
        <svg ref={svgRef} className="w-full h-full" />
        {hovered && (
          <ChartTooltip x={hovered.clientX} y={hovered.clientY}>
            <>
              <div className="font-semibold">{hovered.point.label}</div>
              {within && <div className="text-tooltip-faint">{within}</div>}
              <div className="flex justify-between gap-3 mt-0.5">
                <span className="text-tooltip-muted">{xName}</span>
                <span className="tabular-nums whitespace-nowrap">{formatWithUnit(hovered.point.x, xData.unit)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-tooltip-muted">{yName}</span>
                <span className="tabular-nums whitespace-nowrap">{formatWithUnit(hovered.point.y, yData.unit)}</span>
              </div>
            </>
          </ChartTooltip>
        )}
      </div>
    </div>
  );
};
