import * as d3 from 'd3';
import { TEXT } from '@/theme';
import { autoDecimals, axisFormat, formatNumber } from '@/utils/format';
import { findScrollParent } from '@/utils/scrollUtils';
import { CT } from './chartTokens';
import { HOVER_BAND, MARK, textWidth, type RowMark } from './listChart';

/**
 * What the list charts draw round their bars: the frame's lines, the bands behind
 * the hovered and the marked rows, the area of a row that takes the pointer, and
 * the figure at a bar's tip.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Group = d3.Selection<SVGGElement, any, any, any>;

interface FrameOptions {
  /** y-coordinate of the top edge (default: 0) */
  yTop?: number;
  /** y-coordinate of the bottom edge (default: innerH) */
  yBottom?: number;
  /** Number of separators to draw (= rowCount - 1). Requires separatorY. */
  separatorCount?: number;
  /** Returns the y position of separator i (between row i and row i+1). */
  separatorY?: (i: number) => number;
  /** How far left of x=0 the horizontal borders extend (= margin.left). */
  leftExtend?: number;
  /** The line across the top (default: drawn). */
  top?: boolean;
  /** The line across the bottom (default: drawn). */
  bottom?: boolean;
}

/**
 * Draws the frame of a ranked-list style chart: the vertical shelf line the bars
 * stand on, and unless switched off a top border, a bottom border and row
 * separators. A list that tracks its rows with a hover band draws the shelf alone.
 *
 * Call this after row backgrounds and grid lines have been drawn so the
 * borders sit on top of everything structural.
 */
export function drawChartFrame(
  g: Group,
  innerW: number,
  innerH: number,
  options: FrameOptions = {},
): void {
  const {
    yTop         = 0,
    yBottom      = innerH,
    separatorCount,
    separatorY,
    leftExtend   = 0,
    top          = true,
    bottom       = true,
  } = options;

  if (top) {
    g.append('line')
      .attr('x1', -leftExtend).attr('x2', innerW)
      .attr('y1', yTop).attr('y2', yTop)
      .attr('stroke', CT.border).attr('stroke-width', 1);
  }

  // Horizontal row separators.
  if (separatorCount && separatorCount > 0 && separatorY) {
    g.selectAll('line.sep')
      .data(d3.range(separatorCount))
      .join('line').attr('class', 'sep')
      .attr('x1', -leftExtend).attr('x2', innerW)
      .attr('y1', i => separatorY(i))
      .attr('y2', i => separatorY(i))
      .attr('stroke', CT.gridLine).attr('stroke-width', 0.5);
  }

  if (bottom) {
    g.append('line')
      .attr('x1', -leftExtend).attr('x2', innerW)
      .attr('y1', yBottom).attr('y2', yBottom)
      .attr('stroke', CT.border).attr('stroke-width', 1);
  }

  // Vertical shelf line at label/chart boundary.
  g.append('line')
    .attr('x1', 0).attr('x2', 0)
    .attr('y1', yTop).attr('y2', yBottom)
    .attr('stroke', CT.border).attr('stroke-width', 1);
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** Where the rows of a list lie: `count` rows of `rowHeight` from y = 0, from `x` over `width`. */
interface RowBox { count: number; rowHeight: number; x: number; width: number; }

/**
 * The bands behind the rows, to be drawn before anything else: one in its mark's
 * colour behind each selected or compared row, and one that follows the pointer.
 * Returns the function that moves the latter to row `i`, or hides it (`null`).
 * A marked row keeps its own band under the pointer.
 */
export function drawRowBands(
  g: Group,
  { count, rowHeight, x, width }: RowBox,
  markOf: (i: number) => RowMark | null,
): (i: number | null) => void {
  const bands = g.append('g').attr('pointer-events', 'none');
  for (let i = 0; i < count; i++) {
    const mark = markOf(i);
    if (!mark) { continue; }
    bands.append('rect')
      .attr('x', x).attr('y', i * rowHeight)
      .attr('width', width).attr('height', rowHeight)
      .attr('fill', MARK[mark].band);
  }
  const hover = bands.append('rect')
    .attr('x', x).attr('width', width).attr('height', rowHeight)
    .attr('fill', HOVER_BAND).attr('visibility', 'hidden');
  return i => {
    if (i === null || markOf(i)) { hover.attr('visibility', 'hidden'); return; }
    hover.attr('y', i * rowHeight).attr('visibility', 'visible');
  };
}

interface RowHandlers<T> {
  move:   (event: MouseEvent, row: T, i: number) => void;
  leave:  () => void;
  click?: (event: MouseEvent, row: T, i: number) => void;
}

/**
 * The area of each row that takes the pointer, to be drawn last: the whole row,
 * name included, so a bar one pixel long is as easy to point at as the longest.
 */
export function drawRowHits<T>(
  g: Group,
  rows: readonly T[],
  { rowHeight, x, width }: Omit<RowBox, 'count'>,
  { move, leave, click }: RowHandlers<T>,
): void {
  g.append('g')
    .selectAll('rect')
    .data(rows.map((row, i) => ({ row, i })))
    .join('rect')
    .attr('x', x).attr('y', d => d.i * rowHeight)
    .attr('width', width).attr('height', rowHeight)
    .attr('fill', 'transparent')
    .style('cursor', click ? 'pointer' : 'default')
    // Shift-click compares; the browser would also select the text between two clicks.
    .on('mousedown', (event: MouseEvent) => { if (event.shiftKey) { event.preventDefault(); } })
    .on('mousemove', (event: MouseEvent, d) => move(event, d.row, d.i))
    .on('mouseleave', leave)
    .on('click', (event: MouseEvent, d) => click?.(event, d.row, d.i));
  // A redraw takes the row from under the pointer without a word, so leaving the
  // chart itself also counts as leaving the row.
  d3.select(g.node()?.ownerSVGElement ?? null).on('mouseleave.rows', leave);
}

/**
 * Scrolls the nearest scrolling ancestor so that `y` of the svg (the middle of a
 * row) is in the middle of what is seen.
 */
export function scrollRowIntoView(svg: SVGSVGElement, y: number): void {
  const scrollEl = findScrollParent(svg.parentElement);
  if (!scrollEl) { return; }
  const svgTop = svg.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
  scrollEl.scrollTop = svgTop + y - scrollEl.clientHeight / 2;
}

// ── Shared by the charts with an axis under them ─────────────────────────────

/** Tick labels stand this far under their axis. */
export const TICK_Y = 18;

/** What the areas are called, from the shape of their codes: counties have two digits, municipalities four. */
export function areaNoun(codes: readonly string[]): [one: string, many: string] {
  if (codes.every(c => c.length === 2)) { return ['län', 'län']; }
  if (codes.every(c => c.length === 4)) { return ['kommun', 'kommuner']; }
  return ['område', 'områden'];
}

// ── Figures at the bar tips ──────────────────────────────────────────────────

/** From a bar's tip to its figure. */
export const VALUE_GAP = 6;

/**
 * How the figures of one list are written, at the bar tips and in the tooltip:
 * with the same decimals in every row (what a typical value of the list needs, none
 * where every value is whole), and in the unit an axis of these values would have
 * (mnkr that reach a billion are given in mdkr).
 */
export function listFigures(values: readonly number[], unit: string): { unit: string; text: (v: number) => string; decimals: number } {
  const axis     = axisFormat(d3.max(values, Math.abs) ?? 0, unit);
  const shown    = values.map(v => v / axis.divisor);
  const decimals = shown.every(Number.isInteger) ? 0 : autoDecimals(d3.median(shown, Math.abs) ?? 0);
  return { unit: axis.unit, decimals, text: v => formatNumber(v / axis.divisor, decimals, true) };
}

interface BarValue {
  /** The bar's tip. */
  x:        number;
  /** Vertical middle of the row. */
  y:        number;
  text:     string;
  /** Which side of the tip the figure is on: 1 right, -1 left. */
  side:     1 | -1;
  mark?:    RowMark | null;
  opacity?: number;
  /** x of the vertical lines drawn across the rows (grid, reference). */
  lines?:   readonly number[];
}

/**
 * A bar's figure beside its tip, on the side away from the baseline. Where one of
 * `lines` would run through it, a patch of the ground behind it breaks the line.
 */
export function drawBarValue(g: Group, { x, y, text, side, mark = null, opacity = 1, lines = [] }: BarValue): void {
  const near  = x + side * VALUE_GAP;
  const far   = near + side * textWidth(text, TEXT.tick);
  const [left, right] = [Math.min(near, far) - 3, Math.max(near, far) + 3];
  if (lines.some(l => l > left && l < right)) {
    g.append('rect')
      .attr('x', left).attr('y', y - TEXT.tick * 0.7)
      .attr('width', right - left).attr('height', TEXT.tick * 1.4)
      .attr('fill', mark ? MARK[mark].band : CT.surface)
      .attr('pointer-events', 'none');
  }
  g.append('text')
    .attr('x', near).attr('y', y).attr('dy', '0.35em')
    .attr('text-anchor', side === 1 ? 'start' : 'end')
    .attr('font-size', TEXT.tick)
    .attr('fill', CT.labelText).attr('fill-opacity', opacity)
    .attr('pointer-events', 'none')
    .style('font-variant-numeric', 'tabular-nums')
    .text(text);
}
