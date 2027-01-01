import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { AdminLevel, GeoHierarchyNode } from '@/datasets/types';
import { Button } from '@/components/ui/button';
import useResizeObserver from '@/hooks/useResizeObserver';
import { CT } from './chartTokens';
import { ChartHeader } from './ChartHeader';
import { ChartTooltip } from './ChartTooltip';
import { drawRowBands, drawRowHits, listFigures } from './chartFrame';
import { MARK, ROW, barEdge, barPath, barY, drawRowLabel, labelColumn, rowMark, textWidth } from './listChart';
import { axisFormat, formatCount, formatNumber, formatPercent, formatWithUnit } from '@/utils/format';
import { TEXT, theme } from '@/theme';
import { contrast } from '@/theme/contrast';

/**
 * Whether each row of the list has its figure and its share of the whole printed
 * in two columns at the right. On: the figures are the scale, so the list has no
 * x axis and no grid. Off: no figures, and an x axis with grid lines under the
 * last row instead.
 */
const SHOW_VALUES: boolean = true;

const MAX_BARS   = 40;
const NARROW     = 480;   // px of width under which the ring stands above the list
const NARROW_SUN = 340;   // the ring's height there, at most
const WEDGE_GAP  = 1.5;   // px of stage between two wedges of a ring
const RING_GAP   = 2;     // px of stage between the rings
const MIN_ARC    = 3;     // px at the ring's mid radius; thinner slices are merged
const LABEL_ARC  = 34;    // px at mid radius a wedge needs to have its share printed
const HOLE_ROOMY = 150;   // px across; a smaller hole holds the total but not the name,
const HOLE_TIGHT = 110;   // a smaller one still holds it in small type,
const HOLE_MIN   = 64;    // and a smaller one nothing
const DIMMED     = 0.5;   // the groups the pointer is not on
const FADE       = 'opacity 120ms';
const COLUMN_GAP = 12;    // between the bars, the figures and the shares
const EDGE       = 2;     // right of the last column
const AXIS_ROOM  = 20;    // the x axis' tick labels, when it is drawn

interface Props {
  root: GeoHierarchyNode;
  /** The year the figures are of, stated after the name of what is in focus. */
  year?: number | null;
  unit: string;
  onFeatureSelect?: (f: { code: string; label: string } | null) => void;
  onComparisonSelect?: (f: { code: string; label: string } | null) => void;
  /** Maps drill depth (0 = root, 1 = first ring, 2 = second ring, …) to AdminLevel.
   *  When provided, onSelectionLevelChange fires with the level for each click. */
  depthToLevel?: AdminLevel[];
  onSelectionLevelChange?: (level: AdminLevel) => void;
  /** The node the chart is opened at when it is first shown (a leaf: at its parent). */
  initialCode?: string;
  /** The selected and the compared area, marked where they are on screen. */
  selectedCode?: string | null;
  comparedCode?: string | null;
}

// ── The tree ─────────────────────────────────────────────────────────────────
// A place in the tree is the codes from below the root down to it, never one code:
// a code is unique among siblings only (in the budget it is the name, and
// "Avgifter till internationella organisationer" is an item of three areas). The
// root is left out because its own code can carry the year.

/** The path to the first node with `code`, or null if the tree has none. */
function pathTo(node: GeoHierarchyNode, code: string, path: string[] = []): string[] | null {
  for (const child of node.children ?? []) {
    const here = [...path, child.code];
    if (child.code === code) { return here; }
    const deeper = pathTo(child, code, here);
    if (deeper) { return deeper; }
  }
  return null;
}

/** The nodes from `root` along `path`, or null when the tree does not have them all. */
function follow(root: GeoHierarchyNode, path: readonly string[]): GeoHierarchyNode[] | null {
  const chain = [root];
  for (const code of path) {
    const next = chain[chain.length - 1].children?.find(c => c.code === code);
    if (!next) { return null; }
    chain.push(next);
  }
  return chain;
}

/** Where the chart opens for `code`: at that node, or at its parent if it is a leaf, which has nothing inside. */
function openingPath(root: GeoHierarchyNode, code?: string): string[] {
  const path  = code ? pathTo(root, code) : null;
  const chain = path && follow(root, path);
  if (!path || !chain) { return []; }
  return chain[chain.length - 1].children?.length ? path : path.slice(0, -1);
}

// ── Colour ───────────────────────────────────────────────────────────────────
// Only the root's own children have a colour of their own. Everything inside one
// of them is a tint of its colour, so a ring reads as parts of the wedge it stands
// on, and a drilled view as the inside of the wedge that was opened.

/**
 * Gives each of the root's children a place in the palette the first time it is
 * seen, in `seen`, and leaves those it has met alone: an area keeps its colour
 * when another year ranks it differently. The palette is handed out in turn and
 * starts over when it runs out.
 */
function claimHues(seen: Map<string, number>, root: GeoHierarchyNode): void {
  const entries = root.children ?? [];
  // A root with none of the known entries is another dataset's (the stage keeps
  // this component mounted from one dataset to the next): the palette starts over.
  if (seen.size > 0 && !entries.some(c => seen.has(c.code))) { seen.clear(); }
  for (const c of entries) {
    if (!seen.has(c.code)) { seen.set(c.code, seen.size); }
  }
}

/** `colour` mixed towards the stage: 0 is the colour, 1 the stage. The same in a dark theme. */
const tint = (colour: string, t: number) => d3.interpolateLab(colour, CT.surface)(t);

// How far child `k` of `n` is tinted: paler down the ranking as far as the
// twelfth, and every second one a step paler still, so that neighbours part.
const rankStep    = (k: number, n: number) => (n <= 1 ? 0 : Math.min(1, k / Math.min(n - 1, 12)));
const outerTint   = (k: number, n: number) => 0.28 + 0.34 * rankStep(k, n) + (k % 2 ? 0.06 : 0);
const drilledTint = (k: number, n: number) => 0.50 * rankStep(k, n) + (k % 2 ? 0.07 : 0);
/** The slice that stands for a wedge's slivers: paler than any of its named ones. */
const REST_TINT   = 0.72;

// ── Layout ───────────────────────────────────────────────────────────────────

/** One of the focus's children: a wedge of the first ring and a row of the list. */
interface Entry {
  node:  GeoHierarchyNode;
  fill:  string;
  group: number;
}

interface Slice {
  ring:   0 | 1;
  /** What dims and lights together: a first-ring wedge, what stands on it and its row. */
  group:  number;
  /** The node, or null for the slice that stands for several slivers. */
  node:   GeoHierarchyNode | null;
  /** For a slice of the outer ring, the first-ring node it is part of. */
  parent: GeoHierarchyNode | null;
  /** How many slivers it stands for. */
  merged: number;
  value:  number;
  x0:     number;
  x1:     number;
  fill:   string;
}

interface Layout {
  /** Ring boundaries from the hole outwards: three for two rings, two for one. */
  radii:   number[];
  entries: Entry[];
  slices:  Slice[];
  /** The slices that were merged away, kept to mark a selected one where it lies. */
  slivers: Slice[];
  /** What a share is a share of: the focus's value. */
  total:   number;
}

/**
 * Divides the angle from `x0` to `x1` among `nodes` by value, largest first. With
 * `midRadius`, the ones whose arc there is under MIN_ARC are returned apart, as
 * `slivers`: drawn each for itself they are a smear of lines thinner than the gaps
 * between them. A lone sliver stays what it is.
 */
function divide(nodes: readonly GeoHierarchyNode[], x0: number, x1: number, midRadius?: number) {
  const sorted = [...nodes].sort((a, b) => b.value - a.value);
  const weight = (n: GeoHierarchyNode) => Math.max(0, n.value);
  const sum    = d3.sum(sorted, weight);
  let at = x0;
  const placed = sorted.map(node => {
    const from = at;
    at += sum > 0 ? (x1 - x0) * weight(node) / sum : 0;
    return { node, x0: from, x1: at };
  });
  let cut = placed.length;
  if (midRadius !== undefined) {
    const first = placed.findIndex(p => (p.x1 - p.x0) * midRadius < MIN_ARC);
    if (first >= 0 && placed.length - first >= 2) { cut = first; }
  }
  return { kept: placed.slice(0, cut), slivers: placed.slice(cut) };
}

/**
 * The ring(s) and the list for `focus` in a circle of radius `R`: two rings while
 * any child has children of its own, one wide ring when all are leaves.
 * `fillOf` colours the focus's children, `restFill` the merged slice of a single ring.
 */
function layOut(
  focus: GeoHierarchyNode,
  R: number,
  fillOf: (node: GeoHierarchyNode, i: number, n: number) => string,
  restFill: string,
): Layout {
  const children = focus.children ?? [];
  const twoRings = children.some(c => c.children?.length);
  const radii    = twoRings ? [0.40 * R, 0.76 * R, R] : [0.50 * R, R];
  const mid      = (ring: number) => (radii[ring] + radii[ring + 1]) / 2;
  const turn     = 2 * Math.PI;

  // The first ring of two keeps every wedge: each is an entry of the list.
  const first = divide(children, 0, turn, twoRings ? undefined : mid(0));
  const count = children.length;
  /** The merged slice of a single ring is a group of its own, after the entries'. */
  const restGroup = count;

  const entries: Entry[] = [];
  const slices:  Slice[] = [];
  const slivers: Slice[] = [];
  const slice = (s: Pick<Slice, 'ring' | 'group' | 'x0' | 'x1' | 'fill'> & Partial<Slice>): Slice =>
    ({ node: null, parent: null, merged: 0, value: s.node?.value ?? 0, ...s });

  first.kept.forEach(({ node, x0, x1 }, i) => {
    const fill = fillOf(node, i, count);
    entries.push({ node, fill, group: i });
    slices.push(slice({ ring: 0, group: i, node, x0, x1, fill }));
    if (!twoRings) { return; }
    if (!node.children?.length) {
      // A leaf beside wedges that have parts: it reaches the rim as one part.
      slices.push(slice({ ring: 1, group: i, node, x0, x1, fill: tint(fill, outerTint(0, 1)) }));
      return;
    }
    const outer = divide(node.children, x0, x1, mid(1));
    const n     = node.children.length;
    outer.kept.forEach((c, k) => {
      slices.push(slice({ ring: 1, group: i, node: c.node, parent: node, x0: c.x0, x1: c.x1, fill: tint(fill, outerTint(k, n)) }));
    });
    outer.slivers.forEach(c => {
      slivers.push(slice({ ring: 1, group: i, node: c.node, parent: node, x0: c.x0, x1: c.x1, fill }));
    });
    if (outer.slivers.length) {
      slices.push(slice({
        ring: 1, group: i, parent: node, x0: outer.slivers[0].x0, x1, fill: tint(fill, REST_TINT),
        merged: outer.slivers.length, value: d3.sum(outer.slivers, c => c.node.value),
      }));
    }
  });

  first.slivers.forEach(({ node, x0, x1 }, j) => {
    const fill = fillOf(node, first.kept.length + j, count);
    entries.push({ node, fill, group: restGroup });
    slivers.push(slice({ ring: 0, group: restGroup, node, x0, x1, fill }));
  });
  if (first.slivers.length) {
    slices.push(slice({
      ring: 0, group: restGroup, x0: first.slivers[0].x0, x1: turn, fill: restFill,
      merged: first.slivers.length, value: d3.sum(first.slivers, c => c.node.value),
    }));
  }

  return { radii, entries, slices, slivers, total: focus.value };
}

// ── Component ────────────────────────────────────────────────────────────────

interface Tip {
  x: number;
  y: number;
  name:    string;
  value:   number;
  /** Of an outer slice: the wedge it is part of. */
  parent?: string;
  /** A click opens it. */
  opens:   boolean;
}

export const SunburstWithBar: React.FC<Props> = ({
  root, year, unit, onFeatureSelect, onComparisonSelect, depthToLevel, onSelectionLevelChange,
  initialCode, selectedCode, comparedCode,
}) => {
  const containerRef               = useRef<HTMLDivElement>(null);
  const listRef                    = useRef<HTMLDivElement>(null);
  const sunRef                     = useRef<SVGSVGElement>(null);
  const barRef                     = useRef<SVGSVGElement>(null);
  const dims                       = useResizeObserver(containerRef);
  // The list's own width: what is left of its half beside a scrollbar.
  const listWidth                  = useResizeObserver(listRef)?.width ?? 0;
  const onFeatureSelectRef         = useRef(onFeatureSelect);
  const onComparisonSelectRef      = useRef(onComparisonSelect);
  const onSelectionLevelChangeRef  = useRef(onSelectionLevelChange);
  const depthToLevelRef            = useRef(depthToLevel);
  const selectedCodeRef            = useRef(selectedCode);
  onFeatureSelectRef.current        = onFeatureSelect;
  onComparisonSelectRef.current     = onComparisonSelect;
  onSelectionLevelChangeRef.current = onSelectionLevelChange;
  depthToLevelRef.current           = depthToLevel;
  selectedCodeRef.current           = selectedCode;

  const emitLevel = (depth: number) => {
    const level = depthToLevelRef.current?.[depth];
    if (level) {onSelectionLevelChangeRef.current?.(level);}
  };

  // Where the chart is opened, as a path. Another year's tree is followed along the
  // same path, so a change of year shows the same area's inside for that year; the
  // root is shown only while the tree has no such path.
  const [path, setPath] = useState<string[]>(() => openingPath(root, initialCode));
  const [tip,  setTip]  = useState<Tip | null>(null);

  /** From the root to the focus. */
  const chain  = useMemo(() => follow(root, path) ?? [root], [root, path]);
  const focus  = chain[chain.length - 1];
  const parent = chain.length > 1 ? chain[chain.length - 2] : null;

  // Keep a ref so d3 event handlers always see current state.
  const chainRef = useRef(chain); chainRef.current = chain;

  // The palette places of the root's children, for as long as the dataset is shown.
  const huesRef = useRef(new Map<string, number>());
  const hueOf   = useMemo(() => {
    const seen = huesRef.current;
    claimHues(seen, root);
    return (code: string) => CT.categorical[(seen.get(code) ?? 0) % CT.categorical.length];
  }, [root]);
  /** Inside an opened wedge: the colour everything on screen is a tint of. */
  const openedHue = chain.length > 1 ? hueOf(chain[1].code) : null;

  /** A click on a node, or on the merged slice of `inside` (`node` null). */
  const pick = useCallback((node: GeoHierarchyNode | null, inside: GeoHierarchyNode | null, shiftKey: boolean) => {
    const target = node ?? inside;   // the merged slice opens the wedge it stands on
    if (!target) { return; }
    const [, ...opened] = chainRef.current;
    const focus = chainRef.current[chainRef.current.length - 1];
    const codes = [...opened.map(n => n.code), ...(node && inside ? [inside.code] : []), target.code];
    const area  = { code: target.code, label: target.name };

    if (target.children?.length) {
      setPath(codes);
      emitLevel(codes.length);
      onFeatureSelectRef.current?.(area);
      return;
    }
    emitLevel(codes.length);
    if (!shiftKey) { onFeatureSelectRef.current?.(area); return; }

    // A comparison is between two areas of one level. If the selected one is not
    // among the clicked leaf's kind (after opening a county it is the county), the
    // leaf that best stands for it is selected first: the one that has the county's
    // name (Stockholm in Stockholms län), else the largest.
    const group    = inside ?? focus;
    const siblings = group.children ?? [];
    const sameKind = inside ? (focus.children ?? []).flatMap(c => c.children ?? []) : siblings;
    if (!sameKind.some(c => c.code === selectedCodeRef.current)) {
      const others  = siblings.filter(c => c.code !== target.code);
      const primary = others.find(c => c.name === group.name) ?? others[0];
      if (primary) { onFeatureSelectRef.current?.({ code: primary.code, label: primary.name }); }
    }
    onComparisonSelectRef.current?.(area);
  }, []);

  const up = useCallback(() => {
    const [, ...opened] = chainRef.current;
    if (!opened.length) { return; }
    const above = opened.slice(0, -1);
    setPath(above.map(n => n.code));
    // Back at the root nothing is selected; otherwise the node gone up to is.
    if (!above.length) {
      onFeatureSelectRef.current?.(null);
    } else {
      const node = above[above.length - 1];
      emitLevel(above.length);
      onFeatureSelectRef.current?.({ code: node.code, label: node.name });
    }
  }, []);

  // ── Geometry ───────────────────────────────────────────────────────────────

  const frame = useMemo(() => {
    if (!dims) { return null; }
    const narrow = dims.width < NARROW;
    const w = narrow ? dims.width : Math.floor(dims.width / 2);
    const h = narrow ? Math.min(dims.width, NARROW_SUN) : dims.height;
    const R = Math.min(w, h) / 2 * 0.94;
    if (R <= 0) { return null; }
    // Beside the list the ring hangs from the top, as the list does, and stays
    // where it is whether the list beside it is long or short.
    return { narrow, w, h, R, cx: w / 2, cy: narrow ? h / 2 : Math.min(h / 2, R + 4) };
  }, [dims]);

  const R = frame?.R ?? 0;
  const layout = useMemo(() => {
    if (R <= 0) { return null; }
    return openedHue
      ? layOut(focus, R, (_, i, n) => tint(openedHue, drilledTint(i, n)), tint(openedHue, REST_TINT))
      : layOut(focus, R, node => hueOf(node.code), tint(CT.other, 0.3));
  }, [focus, R, openedHue, hueOf]);

  const selectable = !!onFeatureSelect;

  // ── Hover ──────────────────────────────────────────────────────────────────
  // The group under the pointer stays as it is and the others step back, in the
  // ring and in the list at once. Opacities are set outright (the fade is the
  // style's), so however fast the pointer crosses the ring, no mark is left dimmed.

  const hoveredRef = useRef<number | null>(null);
  const bandRef    = useRef<(row: number | null) => void>(() => {});

  /** `group` lights, the rest dim; the band goes behind `row` of the list. */
  const hover = useCallback((group: number | null, row: number | null = null) => {
    bandRef.current(row);
    if (hoveredRef.current === group) { return; }
    hoveredRef.current = group;
    for (const svg of [sunRef.current, barRef.current]) {
      svg?.querySelectorAll<SVGElement>('[data-group]').forEach(el => {
        el.style.opacity = group === null || el.dataset.group === String(group) ? '' : String(DIMMED);
      });
    }
  }, []);

  const clearHover = useCallback(() => { hover(null); setTip(null); }, [hover]);

  // ── Ring ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = sunRef.current;
    if (!el || !frame || !layout) { return; }
    // What is drawn here is undimmed, and the pointer may no longer be on what it was.
    clearHover();

    const { radii, slices, slivers, total } = layout;
    const twoRings = radii.length === 3;

    const svg = d3.select(el);
    svg.selectAll('*').remove();
    // A shift-click compares: it is not to select the labels as text.
    svg.attr('width', frame.w).attr('height', frame.h).attr('font-family', theme.fontFamily).style('user-select', 'none');
    const g = svg.append('g').attr('transform', `translate(${frame.cx},${frame.cy})`);

    // Neighbours are parted by a gap the stage shows through, of the same width
    // along the whole edge, and never by a line: most outer slices are thinner
    // than any line that could be drawn on them.
    const rings = radii.slice(0, -1).map((inner, ring) => {
      const outer  = radii[ring + 1] - (twoRings && ring === 0 ? RING_GAP : 0);
      const midR   = (inner + outer) / 2;
      const whole  = d3.arc<Slice>().startAngle(d => d.x0).endAngle(d => d.x1).innerRadius(inner).outerRadius(outer);
      const padded = d3.arc<Slice>().startAngle(d => d.x0).endAngle(d => d.x1).innerRadius(inner).outerRadius(outer)
        .padAngle(WEDGE_GAP / midR).padRadius(midR);
      return {
        midR,
        // A wedge thinner than its gap would be all gap: it is drawn whole.
        path: (d: Slice) => ((d.x1 - d.x0) * midR > WEDGE_GAP + 0.75 ? padded(d) : whole(d)) ?? '',
      };
    });

    const acts = (d: Slice) => (d.node ? !!d.node.children?.length || selectable : !!d.parent);

    g.append('g')
      .selectAll('path')
      .data(slices)
      .join('path')
      .attr('class', 'slice')
      .attr('data-group', d => d.group)
      .attr('d', d => rings[d.ring].path(d))
      .attr('fill', d => d.fill)
      .style('transition', FADE)
      .style('cursor', d => (acts(d) ? 'pointer' : 'default'))
      .on('click', (e: MouseEvent, d) => {
        setTip(null);
        pick(d.node, d.parent, e.shiftKey);
      });

    // Shares, on the wedges wide enough to hold one.
    const labelR = rings[0].midR;
    g.append('g').attr('pointer-events', 'none')
      .selectAll('text')
      .data(total > 0 ? slices.filter(d => d.ring === 0 && (d.x1 - d.x0) * labelR >= LABEL_ARC) : [])
      .join('text')
      .attr('data-group', d => d.group)
      .attr('transform', d => {
        const a = (d.x0 + d.x1) / 2 - Math.PI / 2;
        return `translate(${Math.cos(a) * labelR},${Math.sin(a) * labelR})`;
      })
      .attr('text-anchor', 'middle').attr('dy', '0.35em')
      .attr('font-size', TEXT.tick).attr('font-weight', 600)
      .attr('fill', d => (contrast(CT.onFill, d.fill) >= 3 ? CT.onFill : CT.onFillDark))
      .style('transition', FADE)
      .text(d => formatPercent(d.value / total * 100, 0));

    // Inside an opened wedge the hole wears its colour, and a click in it goes back up.
    if (openedHue) {
      g.append('circle')
        .attr('r', Math.max(0, radii[0] - 6))
        .attr('fill', 'none').attr('stroke', openedHue).attr('stroke-width', 3)
        .attr('pointer-events', 'none');
      g.append('circle')
        .attr('r', Math.max(0, radii[0] - RING_GAP))
        .attr('fill', 'transparent')
        .style('cursor', 'pointer')
        .on('click', up);
    }

    // The selected and the compared area, outlined on top; a merged one where it lies.
    g.append('g').attr('pointer-events', 'none')
      .selectAll('path')
      .data([...slices, ...slivers]
        .map(s => ({ s, mark: s.node ? rowMark(s.node.code, selectedCode, comparedCode) : null }))
        .filter(d => d.mark)
        .sort((a, b) => Number(a.mark === 'compared') - Number(b.mark === 'compared')))
      .join('path')
      .attr('d', d => rings[d.s.ring].path(d.s))
      .attr('fill', 'none')
      .attr('stroke', d => MARK[d.mark!].dot).attr('stroke-width', 2)
      .attr('stroke-linejoin', 'round');

    const centre = g.node()!;
    svg
      .on('mousemove', (e: MouseEvent) => {
        const target = e.target as Element;
        if (target.classList.contains('slice')) {
          const d = d3.select<Element, Slice>(target).datum();
          // A wedge and what stands on it share its row of the list; the merged
          // slice of a single ring has no row.
          const hasRow = d.group < MAX_BARS && layout.entries[d.group]?.group === d.group;
          hover(d.group, hasRow ? d.group : null);
          setTip({
            x: e.clientX, y: e.clientY,
            name:   d.node ? d.node.name : formatCount(d.merged, 'mindre post', 'mindre poster'),
            value:  d.value,
            parent: d.parent?.name,
            opens:  d.node ? !!d.node.children?.length : !!d.parent,
          });
          return;
        }
        // A gap between two wedges is still the ring, and nothing changes there.
        // In the hole and outside the ring nothing is pointed at.
        const [x, y] = d3.pointer(e, centre);
        const r = Math.hypot(x, y);
        if (r < radii[0] || r > radii[radii.length - 1]) { clearHover(); }
      })
      .on('mouseleave', clearHover);
  }, [layout, frame, openedHue, selectable, selectedCode, comparedCode, pick, up, hover, clearHover]);

  // ── List ───────────────────────────────────────────────────────────────────

  const rows    = useMemo(() => layout?.entries.slice(0, MAX_BARS) ?? [], [layout]);
  const figures = useMemo(() => listFigures(rows.map(r => r.node.value), unit), [rows, unit]);

  /**
   * A value with its unit as the list writes it, so that a row and its tooltip
   * agree; one too small for the list's unit (mnkr in a list of mdkr) in its own.
   */
  const valueWithUnit = (v: number) => (axisFormat(v, unit).unit === figures.unit
    ? [figures.text(v), figures.unit].filter(Boolean).join(' ')
    : formatWithUnit(v, unit));

  useEffect(() => {
    const el = barRef.current;
    if (!el || !layout) { return; }
    clearHover();
    bandRef.current = () => {};

    const svg = d3.select(el);
    svg.selectAll('*').remove();
    if (!rows.length || listWidth <= 0) {
      svg.attr('width', 0).attr('height', 0);
      return;
    }

    const more   = layout.entries.length - rows.length;
    const total  = layout.total;
    const column = labelColumn(rows.map(r => r.node.name), listWidth, 0.46);
    const innerW = listWidth - column;
    const innerH = rows.length * ROW.height;
    const midY   = (i: number) => i * ROW.height + ROW.height / 2;
    const max    = d3.max(rows, r => r.node.value) ?? 0;
    const share  = (v: number) => formatPercent(total > 0 ? v / total * 100 : 0, 1, true);

    const xScale = d3.scaleLinear().domain([0, max > 0 ? max : 1]);
    const axis   = axisFormat(max, unit);
    let ticks: number[] = [];
    let valueRight = 0;
    let shareRight = 0;
    if (SHOW_VALUES) {
      const widest = (text: (v: number) => string) =>
        Math.ceil(d3.max(rows, r => textWidth(text(r.node.value), TEXT.tick)) ?? 0);
      shareRight = innerW - EDGE;
      valueRight = shareRight - widest(share) - COLUMN_GAP;
      xScale.range([0, Math.max(1, valueRight - widest(figures.text) - COLUMN_GAP)]);
    } else {
      xScale.nice(4);
      ticks = xScale.ticks(4);
      // Half of the last tick label hangs outside the bars' range.
      const half = Math.ceil(textWidth(axis.tick(ticks[ticks.length - 1]), TEXT.tick) / 2) + EDGE;
      xScale.range([0, Math.max(1, innerW - half)]);
    }

    svg
      .attr('width', listWidth)
      .attr('height', innerH + (more > 0 ? ROW.height : 0) + (SHOW_VALUES ? 0 : AXIS_ROOM))
      .attr('font-family', theme.fontFamily).style('user-select', 'none');
    const g = svg.append('g').attr('transform', `translate(${column},0)`);

    const marks  = rows.map(r => rowMark(r.node.code, selectedCode, comparedCode));
    const rowBox = { count: rows.length, rowHeight: ROW.height, x: -column, width: listWidth };
    bandRef.current = drawRowBands(g, rowBox, i => marks[i]);

    if (!SHOW_VALUES) {
      g.append('g').selectAll('line')
        .data(ticks)
        .join('line')
        .attr('x1', t => Math.round(xScale(t)) + 0.5).attr('x2', t => Math.round(xScale(t)) + 0.5)
        .attr('y1', 0).attr('y2', innerH)
        .attr('stroke', CT.gridLine).attr('stroke-width', 1);
    }

    // A hairline under each row: the eye needs it to get from a name, past a short
    // bar, to the row's figures at the far side. Half a pixel, in the row's last line.
    g.append('g').selectAll('line')
      .data(d3.range(1, rows.length + (more > 0 ? 1 : 0)))
      .join('line')
      .attr('x1', -column).attr('x2', innerW)
      .attr('y1', i => i * ROW.height - 0.25).attr('y2', i => i * ROW.height - 0.25)
      .attr('stroke', CT.gridLine).attr('stroke-width', 0.5);

    // Bars, in the colour of their wedge. One with an edge is drawn half a pixel
    // in, so the edge is a crisp line within the bar's own box.
    const bars = g.append('g').attr('pointer-events', 'none');
    rows.forEach((r, i) => {
      if (r.node.value <= 0) { return; }
      const tip   = Math.max(1, Math.round(xScale(r.node.value)));
      const edge  = barEdge(r.fill);
      const inset = edge === 'none' || tip < 2 ? 0 : 0.5;
      bars.append('path')
        .attr('data-group', r.group)
        .attr('d', barPath(inset, tip - inset, barY(i) + inset, ROW.bar - 2 * inset))
        .attr('fill', r.fill)
        .attr('stroke', inset ? edge : 'none').attr('stroke-width', 1)
        .style('transition', FADE);
    });

    rows.forEach((r, i) => {
      drawRowLabel(g, { y: midY(i), text: r.node.name, column, mark: marks[i] });
    });

    if (SHOW_VALUES) {
      const columnOf = (right: number, fill: string, text: (v: number) => string) =>
        g.append('g').attr('pointer-events', 'none')
          .selectAll('text')
          .data(rows)
          .join('text')
          .attr('x', right).attr('y', (_, i) => midY(i)).attr('dy', '0.35em')
          .attr('text-anchor', 'end')
          .attr('font-size', TEXT.tick).attr('fill', fill)
          .style('font-variant-numeric', 'tabular-nums')
          .text(r => text(r.node.value));
      columnOf(valueRight, CT.labelText, figures.text);
      columnOf(shareRight, CT.tickText, share);
    } else {
      g.append('g').selectAll('text')
        .data(ticks)
        .join('text')
        .attr('x', t => Math.round(xScale(t))).attr('y', innerH + 14)
        .attr('text-anchor', 'middle')
        .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
        .text(t => axis.tick(t));
    }

    // The list ends at MAX_BARS rows; the line after them says how many it leaves out.
    if (more > 0) {
      g.append('text')
        .attr('x', -8).attr('y', midY(rows.length)).attr('dy', '0.35em')
        .attr('text-anchor', 'end')
        .attr('font-size', TEXT.tick).attr('fill', CT.tickText)
        .text(`… och ${formatNumber(more)} till`);
    }

    const clickable = rows.some(r => r.node.children?.length) || selectable;
    drawRowHits(g, rows, rowBox, {
      move: (e, r, i) => {
        hover(r.group, i);
        setTip({ x: e.clientX, y: e.clientY, name: r.node.name, value: r.node.value, opens: !!r.node.children?.length });
      },
      leave: clearHover,
      click: clickable ? (e, r) => { setTip(null); pick(r.node, null, e.shiftKey); } : undefined,
    });
  }, [layout, rows, figures, listWidth, unit, selectable, selectedCode, comparedCode, pick, hover, clearHover]);

  // ── Centre ─────────────────────────────────────────────────────────────────
  // What the ring is of and what it adds up to, set in the hole as markup: it
  // wraps, and the way back up is a button.

  const hole   = layout ? 2 * layout.radii[0] : 0;
  const roomy  = hole >= HOLE_ROOMY;
  const sum    = axisFormat(focus.value, unit);
  const narrow = !!frame?.narrow;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full flex ${narrow ? 'flex-col overflow-y-auto' : ''}`}
      // Stacked, the ring's size follows the width: a scrollbar that came and went with it would never settle.
      style={narrow ? { scrollbarGutter: 'stable' } : undefined}
    >
      <div className="relative flex-shrink-0" style={frame ? { width: frame.w, height: frame.h } : undefined}>
        <svg ref={sunRef} className="block" />
        {frame && layout && hole >= HOLE_MIN && (
          <div
            className="absolute flex flex-col items-center justify-center text-center pointer-events-none"
            style={{ left: frame.cx - hole / 2 + 14, top: frame.cy - hole / 2 + 14, width: hole - 28, height: hole - 28 }}
          >
            {roomy && <div className="text-xs leading-tight text-neutral-500 line-clamp-2">{focus.name}{typeof year === 'number' && ` ${year}`}</div>}
            <div className="flex flex-wrap items-baseline justify-center gap-x-1 leading-tight">
              <span className={`${hole >= HOLE_TIGHT ? 'text-xl' : 'text-sm'} font-semibold text-neutral-900 tabular-nums whitespace-nowrap`}>
                {sum.tick(focus.value)}
              </span>
              {sum.unit && <span className="text-xs text-neutral-500">{sum.unit}</span>}
            </div>
            {parent && (
              <Button variant="ghost" size="xs" className="pointer-events-auto max-w-full mt-0.5" onClick={up}>
                <span className="truncate">← {parent.name}</span>
              </Button>
            )}
          </div>
        )}
      </div>
      <div className={narrow ? 'pt-4' : 'flex-1 min-w-0 pl-6 overflow-y-auto'}>
        <div ref={listRef}>
          <ChartHeader title={focus.name} year={year} unit={SHOW_VALUES ? undefined : figures.unit} sticky>
            {SHOW_VALUES && <span className="text-neutral-500">{figures.unit ? `${figures.unit} · andel` : 'andel'}</span>}
          </ChartHeader>
          <svg ref={barRef} className="block" />
        </div>
      </div>
      {tip && layout && (
        <ChartTooltip x={tip.x} y={tip.y}>
          <div className="font-semibold">{tip.name}</div>
          <div className="text-tooltip-muted">
            {valueWithUnit(tip.value)}
            {layout.total > 0 && ` · ${formatPercent(tip.value / layout.total * 100, 1, true)}`}
          </div>
          {tip.parent && <div className="text-tooltip-faint mt-0.5">{tip.parent}</div>}
          {tip.opens && <div className="text-tooltip-faint mt-0.5">Klicka för att öppna</div>}
        </ChartTooltip>
      )}
    </div>
  );
};
