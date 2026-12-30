import * as d3 from 'd3';
import { TEXT, isDark, theme } from '@/theme';
import { contrast } from '@/theme/contrast';
import { CT } from './chartTokens';

/**
 * What the list charts share (ranked, diverging, share bar, the sunburst's list): a
 * row per item with its name on the left and a bar on the right. One geometry, one
 * way to fit a name, one way to mark the hovered, the selected and the compared row,
 * so that the four read as the same kind of chart.
 */

/** Whole pixels, so every bar sits on the pixel grid and in the middle of its row. */
export const ROW         = { height: 24, bar: 16, radius: 2 } as const;
/** A stacked bar is the whole row's content and gets more of it. */
export const STACKED_ROW = { height: 28, bar: 20 } as const;

/** Top of the bar in row `i`. */
export function barY(i: number, row: { height: number; bar: number } = ROW): number {
  return i * row.height + (row.height - row.bar) / 2;
}

/**
 * A bar from its baseline at `from` to its value at `to`, rounded at the value end
 * only: it stands on the baseline, whichever side of it the value is.
 */
export function barPath(from: number, to: number, y: number, h: number, r: number = ROW.radius): string {
  const rr  = Math.min(r, Math.abs(to - from), h / 2);
  const dir = to >= from ? 1 : -1;
  const sweep = dir === 1 ? 1 : 0;
  return `M${from},${y}H${to - dir * rr}A${rr},${rr} 0 0 ${sweep} ${to},${y + rr}`
       + `V${y + h - rr}A${rr},${rr} 0 0 ${sweep} ${to - dir * rr},${y + h}H${from}Z`;
}

/**
 * The outline a fill needs to be seen on the stage: none for most, and for a fill
 * close to the stage's own colour (the pale end of the map's ramp, the middle of a
 * diverging one) a line a little darker than the fill itself.
 */
export function barEdge(fill: string): string {
  if (contrast(fill, CT.surface) >= 1.5) { return 'none'; }
  return d3.interpolateLab(fill, theme.neutral[900])(0.14);
}

// ── Row states ───────────────────────────────────────────────────────────────

/** The band behind the row under the pointer. */
export const HOVER_BAND = theme.neutral[100];

export type RowMark = 'selected' | 'compared';

/** How a selected and a compared row are shown: a band, and a dot before the name. */
export const MARK: Record<RowMark, { dot: string; band: string }> = {
  selected: { dot: CT.selected,   band: theme.neutral[200] },
  // The compare scale is strong on a dark page: one step quieter there.
  compared: { dot: CT.comparison, band: theme.compare[isDark ? 50 : 100] },
};

export function rowMark(code: string, selectedCode?: string | null, comparedCode?: string | null): RowMark | null {
  return code === comparedCode ? 'compared' : code === selectedCode ? 'selected' : null;
}

// ── Names ────────────────────────────────────────────────────────────────────

let canvas: CanvasRenderingContext2D | null = null;

/** Width in px of `text` as the charts set it. */
export function textWidth(text: string, fontSize: number = TEXT.label, weight: number = 400): number {
  canvas ??= document.createElement('canvas').getContext('2d');
  if (!canvas) { return text.length * fontSize * 0.55; }
  canvas.font = `${weight} ${fontSize}px ${theme.fontFamily}`;
  return canvas.measureText(text).width;
}

const LABEL_GAP = 8;    // between the name and the bars
const DOT_ROOM  = 12;   // for the dot of a marked row

/**
 * Width of the name column: as wide as the longest name needs, at most `share` of
 * the chart, so names are cut only when they would take the chart from the bars.
 */
export function labelColumn(labels: readonly string[], chartWidth: number, share = 0.4): number {
  const widest = labels.reduce((w, l) => Math.max(w, textWidth(l, TEXT.label, 600)), 0);
  return Math.ceil(Math.min(widest + LABEL_GAP + DOT_ROOM + 4, chartWidth * share));
}

/**
 * Cuts `text` to `max` px with an ellipsis. A name that ends in a number keeps it
 * ("Odenslunda norra-Fresta 2" → "Odenslunda n… 2"): in a list of small areas the
 * number is what tells two rows apart.
 */
export function fitText(text: string, max: number, fontSize: number = TEXT.label, weight: number = 400): string {
  if (textWidth(text, fontSize, weight) <= max) { return text; }
  const tail = /\s(\S*\d)$/.exec(text)?.[1];
  const end  = tail ? `… ${tail}` : '…';
  let head   = tail ? text.slice(0, -tail.length - 1) : text;
  while (head.length > 1 && textWidth(head + end, fontSize, weight) > max) {
    head = head.slice(0, -1);
  }
  return head.trimEnd() + end;
}

interface RowLabel {
  /** Vertical middle of the row. */
  y:        number;
  text:     string;
  /** Width of the name column (the label ends `LABEL_GAP` left of x = 0). */
  column:   number;
  mark?:    RowMark | null;
  opacity?: number;
}

/**
 * A row's name, right-aligned against the bars, cut to its column. A selected or
 * compared row is set in weight 600 with a dot in its colour before the name.
 */
export function drawRowLabel(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  g: d3.Selection<SVGGElement, any, any, any>,
  { y, text, column, mark = null, opacity = 1 }: RowLabel,
): void {
  const weight = mark ? 600 : 400;
  const max    = column - LABEL_GAP - DOT_ROOM - 4;
  const shown  = fitText(text, max, TEXT.label, weight);
  const label  = g.append('text')
    .attr('x', -LABEL_GAP).attr('y', y).attr('dy', '0.35em')
    .attr('text-anchor', 'end')
    .attr('font-size', TEXT.label).attr('font-weight', weight)
    .attr('fill', CT.labelText).attr('fill-opacity', opacity)
    .attr('pointer-events', 'none')
    .text(shown);
  if (shown !== text) { label.append('title').text(text); }
  if (mark) {
    g.append('circle')
      .attr('cx', -LABEL_GAP - textWidth(shown, TEXT.label, weight) - 8).attr('cy', y)
      .attr('r', 3).attr('fill', MARK[mark].dot)
      .attr('pointer-events', 'none');
  }
}
