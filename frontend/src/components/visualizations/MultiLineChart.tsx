import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as d3 from 'd3';
import type { TimeSeriesNode } from '@/datasets/types';
import useResizeObserver from '@/hooks/useResizeObserver';
import { Button } from '@/components/ui/button';
import { axisFormat, formatMonthYear, formatNumber } from '@/utils/format';
import { TEXT, UI, isDark, theme } from '@/theme';
import { CT, LINE_COLORS } from './chartTokens';
import { ChartHeader } from './ChartHeader';
import { placeTooltip } from './tooltipPlacement';
import { textWidth } from './listChart';

/**
 * A line per series over time. The series are named in one place only, which is
 * also where they are switched on and off: at the line ends when the names fit
 * there (the direct layout), otherwise in a legend above the plot.
 */

const MARGIN        = { top: 10, bottom: 26, right: 16 };
/** The least room for the y axis' figures, so the plot does not move for a short tick. */
const MIN_LEFT      = 36;
/** ChartHeader's height: a 16 px line and its 8 px of padding. */
const HEADER_HEIGHT = 24;

// ── The direct layout ────────────────────────────────────────────────────────
/** Most series that can be told apart at the line ends, by the theme's colours and by colours of their own. */
const DIRECT_MAX    = { themed: 8, own: 10 };
/** The gutter the names stand in, right of the plot: never more than this. */
const GUTTER        = { max: 180, share: 0.25 };
const MIN_PLOT_W    = 320;
/** Distance between two names that would otherwise overlap. */
const LABEL_PITCH   = 14;
/** From the plot's edge to the start of a name: room for the end dot and a leader. */
const LABEL_X       = 14;
/** A name moved further than this from its line end gets a leader. */
const LEADER_FROM   = 2;

// ── Lines ────────────────────────────────────────────────────────────────────
/**
 * Series with at most this many points are drawn with straight segments and a
 * marker per observation (a point per election, a point per year), so the eye is
 * not led to values between them; longer ones (monthly KPI) are smooth and unmarked.
 */
const SPARSE_MAX_POINTS = 40;
/** The pointer picks out a line when it is this near to it. */
const NEAR          = 24;
/** What the other lines fade to; the dark surface swallows more of a faded line. */
const DIMMED        = isDark ? 0.4 : 0.25;
/** Least distance between two ticks on the time axis: observation years, observation months, and years along a dense line. */
const TICK_GAP      = { year: 48, month: 68, dense: 64 };

const parseDate = d3.timeParse('%Y-%m-%d');

interface Props {
  data:            TimeSeriesNode[];
  /** What the chart shows, and of which area: "Riksdagsval · Stockholms län". */
  title?:          string;
  unit?:           string;
  /** Colours the series bring themselves (the parties'), by series id. */
  colorOverrides?: Map<string, string>;
  /**
   * The chart stands beside a list that names its series in the same colours (the
   * ring's): where the names do not fit at the line ends it has no legend of its own.
   */
  namedBeside?:    boolean;
  /** The series that list points at; its line is picked out here too. */
  highlightId?:    string | null;
  /** The series the pointer is at here (its line, or its name), for that list. */
  onHighlight?:    (id: string | null) => void;
  /** The page's year, marked on the time axis. */
  markYear?:       number;
  /** A click in the plot, with the year it was on: the chart is then a way to choose the year. */
  onPickYear?:     (year: number) => void;
}

interface Point { t: number; value: number }

interface Series {
  id:     string;
  label:  string;
  pts:    Point[];
  byTime: Map<number, number>;
  last:   Point;
}

/** Which series are drawn, and where there are more series than colours which colour slot each has taken. */
interface Shown {
  /** The series set this belongs to; another set starts over. */
  key:   string;
  on:    ReadonlySet<string>;
  slots: ReadonlyMap<string, number>;
}

/**
 * Colour slots for the series that are on: one that had a slot keeps it, the
 * others take the lowest free one, in the data's order, while there are any.
 */
function takeSlots(prev: ReadonlyMap<string, number>, on: ReadonlySet<string>, order: string[]): Map<string, number> {
  const slots = new Map([...prev].filter(([id]) => on.has(id)));
  const taken = new Set(slots.values());
  for (const id of order) {
    if (!on.has(id) || slots.has(id)) { continue; }
    const free = LINE_COLORS.findIndex((_, i) => !taken.has(i));
    if (free < 0) { break; }
    slots.set(id, free);
    taken.add(free);
  }
  return slots;
}

/**
 * The order in which series take a colour: highest last value first, so that where
 * there are more series than colours it is the lines lowest at the right-hand edge
 * that are grey.
 */
function slotOrder(series: Series[]): string[] {
  return [...series].sort((a, b) => b.last.value - a.last.value).map(s => s.id);
}

/** A chart opens with every series on. */
function opening(key: string, series: Series[]): Shown {
  const on = new Set(series.map(s => s.id));
  return { key, on, slots: takeSlots(new Map(), on, slotOrder(series)) };
}

/**
 * From zero when the figures are near it, so that their size can be read from the
 * height; from just under the lowest one when they are all far from zero (grades
 * between 13 and 15), where a line shows the change and zero would flatten it.
 */
function yDomainOf(series: Series[]): [number, number] {
  const values = series.flatMap(s => s.pts.map(p => p.value));
  const min = d3.min(values) ?? 0;
  const max = d3.max(values) ?? 1;
  const lo  = min >= 0 && min <= max * 0.25 ? 0 : min - (max - min) * 0.04;
  const [a, b] = d3.scaleLinear().domain([lo, max]).nice(6).domain();
  return a === b ? [a - 1, b + 1] : [a, b];
}

function widestTick(domain: [number, number], unit: string): number {
  const { tick } = axisFormat(Math.max(Math.abs(domain[0]), Math.abs(domain[1])), unit);
  return Math.max(0, ...d3.scaleLinear().domain(domain).ticks(6).map(v => textWidth(tick(v), TEXT.tick)));
}

/**
 * Moves the names that would overlap apart, `LABEL_PITCH` between them, each group
 * centred on where its names wanted to be and held between `lo` and `hi`.
 * `ys` is sorted; so is the result.
 */
function spread(ys: number[], lo: number, hi: number): number[] {
  const clamp  = (top: number, n: number) => Math.max(lo, Math.min(top, hi - (n - 1) * LABEL_PITCH));
  const groups: Array<{ n: number; sum: number; top: number }> = [];
  for (const y of ys) {
    groups.push({ n: 1, sum: y, top: clamp(y, 1) });
    while (groups.length > 1) {
      const below = groups[groups.length - 1];
      const above = groups[groups.length - 2];
      if (above.top + above.n * LABEL_PITCH <= below.top) { break; }
      groups.pop();
      above.n   += below.n;
      above.sum += below.sum;
      above.top  = clamp(above.sum / above.n - (above.n - 1) * LABEL_PITCH / 2, above.n);
    }
  }
  return groups.flatMap(g => d3.range(g.n).map(i => g.top + i * LABEL_PITCH));
}

/** Distance from a point to the segment a–b. */
function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}

const isRest = (label: string) => /^övrig/i.test(label);

/** The same series in the same colours, whether or not it is the same map. */
function sameColors(a: Map<string, string> | undefined, b: Map<string, string> | undefined): boolean {
  if (a === b) { return true; }
  if (!a || !b || a.size !== b.size) { return false; }
  return [...a].every(([id, color]) => b.get(id) === color);
}

export function MultiLineChart({
  data, title, unit, colorOverrides: givenColors, namedBeside = false, highlightId, onHighlight, markYear, onPickYear,
}: Props) {
  // The page makes a new map of the same colours whenever its data changes (another
  // year's result). The first one is kept while the colours are the same: a new map
  // would draw the chart again, and take down the figures the pointer has up.
  const [colorOverrides, setColorOverrides] = useState(givenColors);
  if (!sameColors(colorOverrides, givenColors)) { setColorOverrides(givenColors); }

  const outerRef     = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef       = useRef<SVGSVGElement>(null);
  const tooltipRef   = useRef<HTMLDivElement>(null);
  // The whole chart decides the layout, the plot's own box what is drawn: the
  // plot's height depends on the layout (a legend takes from it), the chart's does not.
  const outer        = useResizeObserver(outerRef);
  const dims         = useResizeObserver(containerRef);
  /** Set by the drawing: picks out a line, or with null none. */
  const highlightRef = useRef<(id: string | null) => void>(() => {});
  /** Set by the drawing: puts the mark at a year, or with undefined takes it away. */
  const markRef      = useRef<(year: number | undefined) => void>(() => {});
  /** The page's year, for a drawing that some other change has caused. */
  const markYearRef  = useRef(markYear);
  /**
   * The series whose name is under the pointer or has the keyboard's focus. Kept
   * here because a click on the name draws the chart again, and the new drawing
   * has to pick the line out as the old one did.
   */
  const namedRef     = useRef<string | null>(null);
  // What the page beside the chart is told and asked; in refs, so that a new
  // function from the page does not draw the chart again.
  const onHighlightRef = useRef(onHighlight);
  const onPickYearRef  = useRef(onPickYear);
  useEffect(() => { onHighlightRef.current = onHighlight; onPickYearRef.current = onPickYear; markYearRef.current = markYear; });
  const pointAt      = useCallback((id: string | null) => {
    namedRef.current = id;
    highlightRef.current(id);
    onHighlightRef.current?.(id);
  }, []);
  // The list beside the chart points at a series: its line is picked out as if its name here were.
  useEffect(() => {
    if (highlightId === undefined) { return; }
    namedRef.current = highlightId;
    highlightRef.current(highlightId);
  }, [highlightId]);

  const series = useMemo<Series[]>(() => data.flatMap(s => {
    const pts = s.points
      .flatMap(p => {
        const date = parseDate(p.date);
        return date && Number.isFinite(p.value) ? [{ t: date.getTime(), value: p.value }] : [];
      })
      .sort((a, b) => a.t - b.t);
    if (pts.length === 0) { return []; }
    return [{ id: s.id, label: s.label, pts, byTime: new Map(pts.map(p => [p.t, p.value])), last: pts[pts.length - 1] }];
  }), [data]);

  // More series than colours: the colours go to the lines highest at the right-hand
  // edge and the rest are grey, until the reader switches some off in the legend and
  // a colour comes free. No colour is ever on two lines.
  const subset    = !colorOverrides && series.length > LINE_COLORS.length;
  const seriesKey = series.map(s => s.id).join(',');

  // What is on belongs to a series set. A new set (another dataset) starts over;
  // the same set with new figures (another area, another year) keeps the reader's choice.
  const [stored, setStored] = useState<Shown | null>(null);
  const shown = useMemo(
    () => stored?.key === seriesKey ? stored : opening(seriesKey, series),
    [stored, seriesKey, series],
  );
  const allOn = shown.on.size === series.length;

  const update = useCallback((next: (on: ReadonlySet<string>, ids: string[]) => Set<string>) => {
    setStored(prev => {
      const from = prev?.key === seriesKey ? prev : opening(seriesKey, series);
      const on   = next(from.on, series.map(s => s.id));
      return { key: seriesKey, on, slots: takeSlots(from.slots, on, slotOrder(series)) };
    });
  }, [seriesKey, series]);

  // A click on a name: from all, it shows that series alone (the quick way to one
  // line); from a selection, it adds or removes it; on the only one left, it brings
  // all back. `actionOf` says which, in the name's title.
  const toggle = useCallback((id: string) => update((on, ids) => {
    if (on.size === 1 && on.has(id)) { return new Set(ids); }
    if (on.size === ids.length)      { return new Set([id]); }
    const next = new Set(on);
    if (!next.delete(id)) { next.add(id); }
    return next;
  }), [update]);
  const showAll = useCallback(() => update((_, ids) => new Set(ids)), [update]);

  const actionOf = useCallback((s: Series) => {
    if (!shown.on.has(s.id)) { return `Visa ${s.label}`; }
    if (shown.on.size === 1) { return 'Visa alla'; }
    return allOn ? `Visa bara ${s.label}` : `Dölj ${s.label}`;
  }, [shown, allOn]);

  const colorOf = useCallback((id: string, index: number) => {
    if (colorOverrides) { return colorOverrides.get(id) ?? theme.neutral[400]; }
    if (!subset)        { return LINE_COLORS[index % LINE_COLORS.length]; }
    const slot = shown.slots.get(id);
    // On without a slot: every colour is in use, and a used one would name two lines.
    return slot === undefined ? theme.neutral[400] : LINE_COLORS[slot];
  }, [colorOverrides, subset, shown]);

  // ── What the drawing and the layout both need ──────────────────────────────
  const visible = useMemo(() => series.filter(s => shown.on.has(s.id)), [series, shown]);

  // The foot of the scale is the full set's, so the axis does not jump between
  // zero-based and not while series are switched on and off. Its top follows what
  // is shown: switching a line off is how the reader gets an outlier out of the
  // way of the rest (KPI's one division that peaks at 350).
  const fullDomain = useMemo(() => yDomainOf(series), [series]);
  const yDomain    = useMemo<[number, number]>(() => {
    if (visible.length === 0 || visible.length === series.length) { return fullDomain; }
    const top = d3.max(visible, s => d3.max(s.pts, p => p.value) ?? 0) ?? fullDomain[1];
    if (top <= fullDomain[0]) { return fullDomain; }
    return d3.scaleLinear().domain([fullDomain[0], top]).nice(6).domain() as [number, number];
  }, [visible, series, fullDomain]);
  // From the full set, so the plot keeps its place; wider only if a tick would be cut.
  const left = useMemo(
    () => Math.ceil(Math.max(MIN_LEFT, widestTick(fullDomain, unit ?? '') + 10, widestTick(yDomain, unit ?? '') + 10)),
    [fullDomain, yDomain, unit],
  );
  const axis = useMemo(
    () => axisFormat(Math.max(Math.abs(yDomain[0]), Math.abs(yDomain[1])), unit ?? ''),
    [yDomain, unit],
  );

  // The layout is decided from what stays the same while the reader switches
  // series, areas and years (the number of series, their names, the chart's size),
  // so it does not flip under them.
  const layout = useMemo<{ kind: 'direct'; gutter: number } | { kind: 'legend' | 'plain' } | null>(() => {
    if (!outer || series.length === 0) { return null; }
    if (series.length === 1) { return { kind: 'plain' }; }
    const gutter = Math.ceil(Math.max(...series.map(s => textWidth(s.label, TEXT.tick)))) + LABEL_X + 4;
    const plotH  = outer.height - HEADER_HEIGHT - MARGIN.top - MARGIN.bottom;
    const direct = series.length <= (colorOverrides ? DIRECT_MAX.own : DIRECT_MAX.themed)
      && gutter <= Math.min(GUTTER.max, outer.width * GUTTER.share)
      && outer.width - MIN_LEFT - gutter >= MIN_PLOT_W
      && series.length * LABEL_PITCH <= plotH;
    if (direct) { return { kind: 'direct', gutter }; }
    return { kind: namedBeside ? 'plain' : 'legend' };
  }, [outer, series, colorOverrides, namedBeside]);

  // Highest last value first, as the lines end and as the tooltip lists them; the rest last.
  const legendOrder = useMemo(() => [...series].sort((a, b) =>
    Number(isRest(a.label)) - Number(isRest(b.label)) || b.last.value - a.last.value,
  ), [series]);

  // ── Drawing ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const svg = d3.select(svgRef.current);
    const tip = tooltipRef.current;
    // A name that has the keyboard's focus is drawn again with everything else;
    // the focus goes to the new one, so the reader can go on from where they were.
    const focused = svgRef.current?.contains(document.activeElement)
      ? document.activeElement?.getAttribute('data-series') ?? null
      : null;
    svg.selectAll('*').remove();
    if (!dims || !layout || !tip || series.length === 0) { return; }

    const { width, height } = dims;
    const right = layout.kind === 'direct' ? layout.gutter : MARGIN.right;
    const plotW = width  - left - right;
    const plotH = height - MARGIN.top - MARGIN.bottom;
    if (plotW <= 0 || plotH <= 0) { return; }

    svg.attr('width', width).attr('height', height);
    const g = svg.append('g').attr('transform', `translate(${left},${MARGIN.top})`);

    // Every date any series has. A series that lacks one of them has a gap there.
    const allDates = [...new Set(series.flatMap(s => s.pts.map(p => p.t)))].sort((a, b) => a - b);
    const sparse   = series.every(s => s.pts.length <= SPARSE_MAX_POINTS);
    // At most a point a year: the year says which, and a month would be noise.
    const yearly   = series.every(s => new Set(s.pts.map(p => new Date(p.t).getFullYear())).size === s.pts.length);
    const decimals = series.every(s => s.pts.every(p => Number.isInteger(p.value))) ? 0 : 1;
    const dateText = (t: number) => yearly ? String(new Date(t).getFullYear()) : formatMonthYear(new Date(t));

    // The whole period, whichever series are on: the time axis stays put.
    const xScale = d3.scaleTime()
      .domain([new Date(allDates[0]), new Date(allDates[allDates.length - 1])])
      .range([0, plotW]);
    const yScale = d3.scaleLinear().domain(yDomain).range([plotH, 0]);

    // ── Grid and axes ────────────────────────────────────────────────────────
    const yTicks = yScale.ticks(6);
    g.append('g').selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0).attr('x2', plotW)
      .attr('y1', d => yScale(d)).attr('y2', d => yScale(d))
      .attr('stroke', CT.gridLine).attr('stroke-width', 1);
    g.append('g').selectAll('text')
      .data(yTicks)
      .join('text')
      .attr('x', -8).attr('y', d => yScale(d)).attr('dy', '0.35em')
      .attr('text-anchor', 'end')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => axis.tick(d));

    // Where there are few observations the ticks stand on them (an election year,
    // not the round year beside it), thinned from the latest backwards. Otherwise
    // on whole years, never closer than a label needs.
    let xTicks: number[];
    if (sparse) {
      const gap = yearly ? TICK_GAP.year : TICK_GAP.month;
      xTicks = [];
      for (let i = allDates.length - 1, lastX = Infinity; i >= 0; i--) {
        const x = xScale(allDates[i]);
        if (lastX - x >= gap) { xTicks.push(allDates[i]); lastX = x; }
      }
    } else {
      const years = Math.max(1, (allDates[allDates.length - 1] - allDates[0]) / (365.25 * 24 * 3600 * 1000));
      const step  = [1, 2, 5, 10, 20, 25, 50, 100].find(n => n * plotW / years >= TICK_GAP.dense) ?? 100;
      xTicks = xScale.ticks(d3.timeYear.every(step) ?? d3.timeYear).map(d => d.getTime());
    }
    const xAxis = g.append('g').attr('transform', `translate(0,${plotH})`);
    xAxis.append('line').attr('x1', 0).attr('x2', plotW).attr('stroke', CT.border).attr('stroke-width', 1);
    xAxis.selectAll('line.tick')
      .data(xTicks)
      .join('line').attr('class', 'tick')
      .attr('x1', d => xScale(d)).attr('x2', d => xScale(d))
      .attr('y1', 0).attr('y2', 4)
      .attr('stroke', CT.border).attr('stroke-width', 1);
    xAxis.selectAll('text')
      .data(xTicks)
      .join('text')
      .attr('x', d => xScale(d)).attr('y', 8).attr('dy', '0.71em')
      .attr('text-anchor', 'middle')
      .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
      .text(d => sparse ? dateText(d) : String(new Date(d).getFullYear()));

    // ── Names at the line ends (direct layout) ───────────────────────────────
    // Under the lines, so a leader starts beneath its dot. A hidden series keeps
    // its name, greyed, where its line would end: that is how it is switched on again.
    const labelEls = new Map<string, d3.Selection<SVGGElement, unknown, null, undefined>>();
    if (layout.kind === 'direct') {
      const labelsG = g.append('g');
      const ends = series
        .map((s, i) => ({
          s,
          on:    shown.on.has(s.id),
          color: colorOf(s.id, i),
          x:     xScale(s.last.t),
          y:     Math.max(0, Math.min(plotH, yScale(s.last.value))),
        }))
        .sort((a, b) => a.y - b.y);
      const placed = spread(ends.map(e => e.y), 0, plotH);

      ends.forEach((end, i) => {
        const labelY = placed[i];
        const ink    = end.on ? end.color : theme.neutral[400];
        const lg = labelsG.append('g')
          .attr('data-series', end.s.id)
          .attr('role', 'button').attr('tabindex', 0)
          .attr('aria-pressed', end.on)
          .attr('aria-label', actionOf(end.s))
          .style('cursor', 'pointer')
          .style('outline', 'none')
          .on('click', () => toggle(end.s.id))
          .on('keydown', (event: KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(end.s.id); }
          })
          .on('pointerenter', () => pointAt(end.s.id))
          .on('pointerleave', () => pointAt(null))
          // Only the keyboard's focus: a click leaves focus behind too, long after the pointer has gone.
          .on('focus', function () {
            if (!this.matches(':focus-visible')) { return; }
            pointAt(end.s.id);
            d3.select(this).select('rect').attr('stroke', theme.neutral[400]);
          })
          .on('blur', function () {
            pointAt(null);
            d3.select(this).select('rect').attr('stroke', 'none');
          });
        lg.append('title').text(actionOf(end.s));

        // A line that ends before the plot does, or a name moved off its line end.
        if (Math.abs(labelY - end.y) > LEADER_FROM || plotW - end.x > LEADER_FROM) {
          lg.append('line')
            .attr('x1', end.x).attr('y1', end.y)
            .attr('x2', plotW + LABEL_X - 3).attr('y2', labelY)
            .attr('stroke', ink).attr('stroke-width', 1);
        }
        if (!end.on) {
          lg.append('circle')
            .attr('cx', end.x).attr('cy', end.y).attr('r', 3)
            .attr('fill', CT.surface)
            .attr('stroke', ink).attr('stroke-width', 1.5);
        }
        // The whole of the name's row takes the click, not only its letters.
        lg.append('rect')
          .attr('x', plotW + 5).attr('y', labelY - LABEL_PITCH / 2)
          .attr('width', layout.gutter - 5).attr('height', LABEL_PITCH)
          .attr('rx', 2)
          .attr('fill', 'transparent');
        lg.append('text')
          .attr('x', plotW + LABEL_X).attr('y', labelY).attr('dy', '0.35em')
          .attr('font-size', TEXT.tick)
          .attr('fill', end.on ? CT.labelText : theme.neutral[400])
          .text(end.s.label);
        labelEls.set(end.s.id, lg);
      });
    }

    // ── Lines ────────────────────────────────────────────────────────────────
    // The page's year: a line the lines cross, with the year at its head. It is
    // solid and stays; the pointer's crosshair is dashed and moves. Another year
    // moves the mark alone (`markRef`), so the year control can be dragged, and a
    // year clicked here, without the chart being drawn again under the pointer.
    const markG = g.append('g').attr('pointer-events', 'none');
    let markedYear: number | undefined;
    const drawMark = (year: number | undefined) => {
      markedYear = year;
      markG.selectAll('*').remove();
      const marked = year === undefined ? undefined
        : [...allDates].reverse().find(t => new Date(t).getFullYear() === year);
      if (marked === undefined) { return; }
      const mx   = Math.round(xScale(marked)) + 0.5;
      const left = mx > plotW - 40;
      markG.append('line')
        .attr('x1', mx).attr('x2', mx).attr('y1', 0).attr('y2', plotH)
        .attr('stroke', theme.neutral[400]).attr('stroke-width', 1);
      markG.append('text')
        .attr('x', mx + (left ? -5 : 5)).attr('y', 0).attr('dy', '0.8em')
        .attr('text-anchor', left ? 'end' : 'start')
        .attr('font-size', TEXT.tick).attr('font-weight', 600)
        .attr('fill', CT.labelText)
        .attr('stroke', CT.surface).attr('stroke-width', 3).attr('paint-order', 'stroke')
        .text(String(year));
    };
    drawMark(markYearRef.current);

    const linesG  = g.append('g');
    // One <g> per series (line, markers, end dot), so that dimming covers all of it.
    const lineEls = new Map<string, d3.Selection<SVGGElement, unknown, null, undefined>>();
    /** Each line in pixels, for the distance from the pointer; a gap ends a run. */
    const runs    = new Map<string, Array<{ xs: number[]; ys: number[] }>>();

    series.forEach((s, i) => {
      if (!shown.on.has(s.id)) { return; }
      const color = colorOf(s.id, i);
      // Every date of the chart within the series' own period, with a hole where
      // the series has no figure (a year the source withholds). The line stops
      // there and starts again; a thin dashed one joins the two ends, so the eye
      // keeps hold of the series without reading it as measured in between.
      const span = allDates
        .filter(t => t >= s.pts[0].t && t <= s.last.t)
        .map(t => ({ t, value: s.byTime.get(t) }));
      const line = d3.line<{ t: number; value: number | undefined }>()
        .defined(p => p.value !== undefined)
        .x(p => xScale(p.t))
        .y(p => yScale(p.value ?? 0))
        .curve(sparse ? d3.curveLinear : d3.curveMonotoneX);

      const sg = linesG.append('g');
      sg.append('path')
        .attr('fill', 'none')
        .attr('stroke', color)
        .attr('stroke-width', 2)
        .attr('stroke-linejoin', 'round')
        .attr('stroke-linecap', 'round')
        .attr('d', line(span));
      const bridges: Array<[{ t: number; value: number }, { t: number; value: number }]> = [];
      span.forEach((p, k) => {
        const before = span[k - 1];
        if (p.value === undefined || !before || before.value !== undefined) { return; }
        // The last figure before the hole: the series' period starts with one, so there is one.
        const from = span.slice(0, k).reverse().find(q => q.value !== undefined);
        if (from?.value !== undefined) { bridges.push([{ t: from.t, value: from.value }, { t: p.t, value: p.value }]); }
      });
      sg.selectAll('line.bridge')
        .data(bridges)
        .join('line').attr('class', 'bridge')
        .attr('x1', b => xScale(b[0].t)).attr('y1', b => yScale(b[0].value))
        .attr('x2', b => xScale(b[1].t)).attr('y2', b => yScale(b[1].value))
        .attr('stroke', color)
        .attr('stroke-width', 1.25)
        .attr('stroke-dasharray', '1 5')
        .attr('stroke-linecap', 'round');
      if (sparse) {
        sg.selectAll('circle.obs')
          .data(s.pts)
          .join('circle').attr('class', 'obs')
          .attr('cx', p => xScale(p.t))
          .attr('cy', p => yScale(p.value))
          .attr('r', 2.5)
          .attr('fill', color)
          .attr('stroke', CT.surface).attr('stroke-width', 1);
      }
      if (layout.kind === 'direct') {
        // The name beside it is not set in the series' colour; this dot carries it.
        sg.append('circle')
          .attr('cx', xScale(s.last.t)).attr('cy', yScale(s.last.value))
          .attr('r', 3)
          .attr('fill', color)
          .attr('stroke', CT.surface).attr('stroke-width', 1.5);
      }
      lineEls.set(s.id, sg);

      const seriesRuns: Array<{ xs: number[]; ys: number[] }> = [{ xs: [], ys: [] }];
      span.forEach(p => {
        if (p.value === undefined) { seriesRuns.push({ xs: [], ys: [] }); return; }
        const run = seriesRuns[seriesRuns.length - 1];
        run.xs.push(xScale(p.t));
        run.ys.push(yScale(p.value));
      });
      runs.set(s.id, seriesRuns.filter(r => r.xs.length > 0));
    });

    const highlight = (id: string | null) => {
      const active = id !== null && lineEls.has(id) ? id : null;
      lineEls.forEach((el, key) => el.attr('opacity', active === null || key === active ? 1 : DIMMED));
      // The names of the other lines step back with them; a hidden one is grey already.
      labelEls.forEach((el, key) => el.attr('opacity', active === null || key === active || !lineEls.has(key) ? 1 : 0.55));
      if (active) { lineEls.get(active)?.raise(); }
    };
    highlightRef.current = highlight;
    highlight(namedRef.current);
    if (focused !== null) {
      labelEls.get(focused)?.node()?.focus({ preventScroll: true });
    }

    // ── Pointer ──────────────────────────────────────────────────────────────
    const crosshair = g.append('line')
      .attr('y1', 0).attr('y2', plotH)
      .attr('stroke', theme.neutral[400]).attr('stroke-width', 1)
      .attr('stroke-dasharray', '4 3')
      .attr('pointer-events', 'none')
      .style('opacity', 0);
    const dotsG = g.append('g').attr('pointer-events', 'none');

    const hide = () => {
      crosshair.style('opacity', 0);
      dotsG.selectAll('*').remove();
      tip.style.opacity = '0';
      highlight(null);
      onHighlightRef.current?.(null);
      at = null;
    };

    // The dates the lines on screen have, which the pointer snaps to: the figures
    // listed are all of one date, the one in the heading, where the crosshair stands.
    const dates = [...new Set(visible.flatMap(s => s.pts.map(p => p.t)))].sort((a, b) => a - b);
    const colors = new Map(series.map((s, i) => [s.id, colorOf(s.id, i)]));
    /** The date and the line the tooltip is showing, so it is rebuilt only when they change. */
    let at: { t: number; near: string | null } | null = null;

    // What a click does, said under the figures and by the cursor where it does
    // something: on a year that is not the page's already.
    const setPickHint = () => {
      const pickable = !!onPickYearRef.current && at !== null && new Date(at.t).getFullYear() !== markedYear;
      d3.select(tip).select('.pick-hint').style('display', pickable ? 'block' : 'none');
      plot.style('cursor', pickable ? 'pointer' : 'default');
    };
    markRef.current = (year) => { drawMark(year); setPickHint(); };

    const nearestLine = (px: number, py: number): string | null => {
      let best: string | null = null;
      let bestDistance = NEAR;
      runs.forEach((seriesRuns, id) => {
        for (const { xs, ys } of seriesRuns) {
          const end = xs.length - 1;
          if (xs[0] > px + NEAR || xs[end] < px - NEAR) { continue; }
          // Only the segments that pass within reach of the pointer's x.
          for (let i = Math.max(0, d3.bisectLeft(xs, px - NEAR) - 1); i <= end && xs[i] <= px + NEAR; i++) {
            const j = Math.min(i + 1, end);
            const d = distanceToSegment(px, py, xs[i], ys[i], xs[j], ys[j]);
            if (d < bestDistance) { bestDistance = d; best = id; }
          }
        }
      });
      return best;
    };

    const move = (event: PointerEvent) => {
      if (dates.length === 0) { return; }
      const [px, py] = d3.pointer(event, g.node());
      const time = xScale.invert(px).getTime();
      const i    = d3.bisectLeft(dates, time);
      const t    = i === 0 ? dates[0]
        : i === dates.length ? dates[dates.length - 1]
        : time - dates[i - 1] <= dates[i] - time ? dates[i - 1] : dates[i];
      const near = nearestLine(px, py);

      if (at?.t !== t || at.near !== near) {
        if ((at?.near ?? null) !== near) { onHighlightRef.current?.(near); }
        at = { t, near };
        const x = xScale(t);
        crosshair.attr('x1', x).attr('x2', x).style('opacity', 1);
        highlight(near);

        // The series that have a figure at this date, highest first; then those
        // that have figures before and after it but none here, which are said to
        // lack one. A series that has not begun or has ended is left out.
        const rows = visible
          .flatMap(s => { const value = s.byTime.get(t); return value === undefined ? [] : [{ s, value }]; })
          .sort((a, b) => b.value - a.value);
        const lacking = visible.filter(s => !s.byTime.has(t) && t > s.pts[0].t && t < s.last.t);

        dotsG.selectAll('circle')
          .data(rows)
          .join('circle')
          .attr('cx', x).attr('cy', r => yScale(r.value))
          .attr('r', r => r.s.id === near ? 4.5 : 3.5)
          .attr('fill', r => colors.get(r.s.id) ?? theme.neutral[400])
          .attr('stroke', CT.surface).attr('stroke-width', 1.5)
          .attr('opacity', r => near === null || r.s.id === near ? 1 : 0.6);

        // Built as elements, never as markup: the names come from SCB's API.
        const root = d3.select(tip);
        root.selectAll('*').remove();
        const heading = root.append('div').attr('class', 'mb-1 flex gap-1.5 text-2xs text-tooltip-faint');
        // The date only: the unit stands once, beside the chart's title.
        heading.append('span').attr('class', 'font-semibold').text(dateText(t));
        const list = root.append('div').attr('class', 'grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 gap-y-0.5');
        rows.forEach(r => {
          const weight = r.s.id === near ? 'font-semibold' : '';
          list.append('span')
            .attr('class', 'h-2 w-2 self-center rounded-full')
            .style('background', colors.get(r.s.id) ?? theme.neutral[400]);
          list.append('span').attr('class', weight).text(r.s.label);
          list.append('span').attr('class', `text-right tabular-nums ${weight}`).text(formatNumber(r.value, decimals, true));
        });
        lacking.forEach(s => {
          list.append('span')
            .attr('class', 'h-2 w-2 self-center rounded-full border-[1.5px]')
            .style('border-color', colors.get(s.id) ?? theme.neutral[400]);
          list.append('span').attr('class', 'text-tooltip-muted').text(s.label);
          list.append('span').attr('class', 'text-right text-tooltip-faint').text('uppgift saknas');
        });
        if (onPickYearRef.current) {
          root.append('div').attr('class', 'pick-hint mt-1 text-2xs text-tooltip-faint').text('Klicka för att välja året');
          setPickHint();
        }
        tip.style.opacity = '1';
      }
      placeTooltip(tip, event.clientX, event.clientY);
      // In a window too narrow to have it beside the pointer it would lie on the
      // pointer and the date it describes: there it goes above them, or below.
      const box = tip.getBoundingClientRect();
      if (box.left <= event.clientX && event.clientX <= box.right) {
        const above = event.clientY - box.height - 16;
        tip.style.top = `${above >= 8 ? above : Math.min(event.clientY + 24, window.innerHeight - box.height - 8)}px`;
      }
    };

    // Pointer events, so that a finger can run along the lines as a mouse can;
    // `pan-y` leaves the page's vertical scroll to the browser and gives the
    // horizontal movement to the chart.
    const plot = g.append('rect')
      .attr('width', plotW).attr('height', plotH)
      .attr('fill', 'none')
      .style('pointer-events', 'all')
      .style('touch-action', 'pan-y')
      .on('pointerdown pointermove', move)
      // The year the crosshair stands on becomes the page's.
      .on('click', () => { if (at) { onPickYearRef.current?.(new Date(at.t).getFullYear()); } })
      .on('pointercancel', hide)
      // A finger leaves the plot by lifting: the figures stay up to be read, until
      // the next touch somewhere else.
      .on('pointerleave', (event: PointerEvent) => { if (event.pointerType !== 'touch') { hide(); } });
    const touchElsewhere = (event: PointerEvent) => { if (event.target !== plot.node()) { hide(); } };
    document.addEventListener('pointerdown', touchElsewhere);

    return () => {
      document.removeEventListener('pointerdown', touchElsewhere);
      highlightRef.current = () => {};
      markRef.current = () => {};
      tip.style.opacity = '0';
    };
  }, [series, visible, shown, colorOf, actionOf, toggle, pointAt, dims, layout, left, yDomain, axis]);

  // After the drawing, which has already put the mark at the year it was drawn with.
  useEffect(() => { markRef.current(markYear); }, [markYear]);

  const hiddenCount = series.length - shown.on.size;

  return (
    <div ref={outerRef} className="w-full h-full flex flex-col">

      <div className="relative flex-shrink-0">
        <ChartHeader title={title ?? ''} unit={axis.unit || undefined} />
        {/* Beside the title and out of the flow, so the plot keeps its height when it comes and goes. */}
        {layout?.kind === 'direct' && hiddenCount > 0 && (
          <Button variant="ghost" size="xs" className="absolute right-0 -top-1" onClick={showAll}>
            Visa alla
          </Button>
        )}
      </div>

      {/* The legend names the series and switches them; it lists every one, shown or not. */}
      {layout?.kind === 'legend' && (
        <div className="flex flex-wrap items-center gap-x-3 pb-1 flex-shrink-0">
          {legendOrder.map(s => {
            const on    = shown.on.has(s.id);
            const color = colorOf(s.id, series.indexOf(s));
            return (
              <button
                key={s.id}
                type="button"
                title={actionOf(s)}
                aria-pressed={on}
                onClick={() => toggle(s.id)}
                onPointerEnter={() => pointAt(s.id)}
                onPointerLeave={() => pointAt(null)}
                // Only the keyboard's focus: a click leaves focus behind too, long after the pointer has gone.
                onFocus={e => { if (e.currentTarget.matches(':focus-visible')) { pointAt(s.id); } }}
                onBlur={() => pointAt(null)}
                className={`inline-flex min-h-6 max-w-full items-center gap-1.5 rounded text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/30 ${
                  on ? 'text-neutral-700 hover:text-neutral-900' : 'text-neutral-400 hover:text-neutral-600'
                }`}
              >
                <span
                  className="h-2 w-2 flex-shrink-0 rounded-full border-[1.5px]"
                  style={on ? { background: color, borderColor: color } : { borderColor: theme.neutral[400] }}
                />
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
          {/* Always there, unseen while every series is on, so the legend keeps its height. */}
          <span className={`inline-flex items-center gap-1 ${hiddenCount > 0 ? '' : 'invisible'}`}>
            <span className="text-xs tabular-nums text-neutral-400">
              {formatNumber(shown.on.size)} av {formatNumber(series.length)}
            </span>
            <Button variant="ghost" size="xs" onClick={showAll} tabIndex={hiddenCount > 0 ? 0 : -1}>
              Visa alla
            </Button>
          </span>
        </div>
      )}

      <div ref={containerRef} className="flex-1 relative min-h-0">
        <svg ref={svgRef} className="block w-full h-full touch-pan-y" />
      </div>

      {createPortal(
        <div
          ref={tooltipRef}
          className={UI.tooltip}
          style={{ opacity: 0, left: 0, top: 0, maxWidth: 'min(28rem, calc(100vw - 16px))' }}
        />,
        document.body,
      )}

    </div>
  );
}
