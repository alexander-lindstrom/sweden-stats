import type { AdminLevel } from '../datasets/types';

/** The steps of a colour scale, light to dark, as Tailwind numbers them. */
export const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type Step = typeof STEPS[number];
export type Scale = Record<Step, string>;

/** Named hues a dataset can give a category (hydro is blue, solar is amber). */
export type Hue =
  | 'blue' | 'cyan' | 'sky' | 'indigo' | 'violet' | 'purple' | 'rose' | 'orange' | 'amber'
  | 'green' | 'greenDark' | 'greenLight' | 'teal' | 'stone' | 'zinc';

/**
 * Everything about the app's look that a theme decides. Colours are hex strings.
 *
 * The scales reach the markup as Tailwind classes (`text-neutral-500`,
 * `bg-brand-50`, `border-compare-100`): tailwind.config.ts turns them into CSS
 * variables. `chart` and `map` are read by the D3 charts and the MapLibre map,
 * which cannot use classes.
 */
export interface Theme {
  /** What the theme is called where a person picks it. */
  name: string;
  /** Whether the page is light or dark, for form controls and scrollbars. */
  scheme: 'light' | 'dark';
  /** Page and panel background: `bg-background`. */
  background: string;
  /** Text, borders and quiet fills: `neutral-*`. */
  neutral: Scale;
  /** The accent, and the selected area: `brand-*`. */
  brand: Scale;
  /** The compared area: `compare-*`. */
  compare: Scale;
  /** Removing and failing: `danger-*`. */
  danger: Scale;
  /** The second variable of a two-variable map or scatter plot: `alt-*`. */
  alt: Scale;
  /** Above and below the average: `text-positive`, `text-negative`. */
  positive: string;
  negative: string;
  /**
   * Tooltips and toasts, which are dark on a light theme: `bg-tooltip
   * text-tooltip-foreground`, with `text-tooltip-muted` and `text-tooltip-faint`
   * for the lesser lines.
   */
  tooltip: { background: string; foreground: string; muted: string; faint: string };
  /** The level badge beside an area's name: `bg-level-region text-level-region-foreground`. */
  level: Record<AdminLevel, { background: string; foreground: string }>;

  /** `font-sans`, and what the SVG charts inherit. */
  fontFamily: string;
  /** Corner radius of cards and controls (`rounded-lg`; `md` and `sm` step down from it). */
  radius: string;
  /** Text sizes in px that the SVG charts use. `tick` is also `text-2xs` in markup. */
  text: { fine: number; tick: number; label: number };

  chart: {
    /**
     * The ground the charts are drawn on (the stage and the cards, `bg-neutral-50`).
     * A ring round a dot or a halo behind a label is this colour, not the page's.
     */
    surface: string;
    gridLine: string;       // grid lines and row separators
    border: string;         // frame borders and the shelf line
    tickText: string;       // axis tick labels
    axisLabel: string;      // axis titles
    labelText: string;      // row and item labels
    onFill: string;         // text set on a coloured mark
    onFillDark: string;     // the same on a mark too light for it (a yellow, a pale tint)
    selected: string;       // the selected area
    comparison: string;     // the compared area
    divergingLow: string;   // below the average
    divergingHigh: string;  // above the average
    defaultFill: string;    // a mark when nothing else colours it
    men: string;
    women: string;
    menOnDark: string;      // the same two, as text in a tooltip
    womenOnDark: string;
    trendUp: string;
    trendDown: string;
    /** "Övrigt": the rest, which is not a series of its own. */
    other: string;
    /** Series colours, in the order they are handed out. */
    categorical: readonly string[];
    /** The same colours by name, for a series that is always the same thing. */
    hue: Record<Hue, string>;
  };

  map: {
    sea: string;
    /** Land outside Sweden: context, never data. */
    neighbour: string;
    land: string;           // areas when no dataset is shown
    noData: string;         // an area the dataset has no value for
    noResult: string;       // an area with no election result
    filteredOut: string;    // an area the filter excludes
    filterMatch: string;    // an area the filter keeps, when no dataset colours it
    ink: string;            // boundary lines
    halo: string;           // the ring under a selected or compared outline
    selected: string;
    compared: string;
    /** Stops of the ramp for classed values, from few to many. */
    sequential: readonly string[];
    /** How far into the ramp the lowest class starts (0 uses all of it). */
    sequentialStart: number;
    /** Low, middle and high of the ramp around a centre value. */
    diverging: readonly [string, string, string];
    /** Where a single party's ramp starts; it ends in the party's colour. */
    partyRampStart: string;
    /** Two-variable palette: rows are the second variable low to high, columns the first. */
    bivariate: readonly [readonly [string, string, string], readonly [string, string, string], readonly [string, string, string]];
    bivariateNoData: string;
  };
}
