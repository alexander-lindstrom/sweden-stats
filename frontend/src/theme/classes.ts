/**
 * Class recipes that several components share. The colours in them are theme
 * classes; the charts' counterpart is CT in chartTokens.ts.
 */
export const UI = {
  // ── Cards & containers ───────────────────────────────────────────────────
  /** Standard card — used in Profile tab (spacious). */
  card:        'rounded-xl bg-neutral-50 border border-neutral-200 p-4 shadow-sm',
  /** Compact card — used in SelectionPanel sidebar. */
  cardCompact: 'rounded-xl bg-neutral-50 border border-neutral-200 p-3 shadow-sm',

  // ── Section headings ─────────────────────────────────────────────────────
  /** Profile-tab section title (collapsible header label). */
  sectionTitle: 'text-2xs font-semibold uppercase tracking-[0.14em] text-neutral-400 whitespace-nowrap',

  // ── Stat display (StatMini, future stat cards) ───────────────────────────
  statValue: 'text-xl font-bold tabular-nums text-neutral-900',
  statUnit:  'text-xs text-neutral-500',

  // ── Delta indicators ─────────────────────────────────────────────────────
  /** Above average. */
  deltaPositive: 'text-positive',
  /** Below average. */
  deltaNegative: 'text-negative',
  deltaNeutral:  'text-neutral-400',

  // ── Tooltips ─────────────────────────────────────────────────────────────
  /** Matches the RankedBarChart/ScatterPlot hover tooltip style. */
  tooltip: 'fixed z-50 pointer-events-none bg-tooltip text-tooltip-foreground text-xs rounded px-2 py-1.5 shadow-lg',
} as const;
