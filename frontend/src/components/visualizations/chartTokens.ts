import { theme } from '@/theme';

/**
 * Colours for the D3 charts, which cannot use Tailwind classes. They are the
 * theme's (src/theme): use these, the theme's scales (`theme.neutral[400]`) or
 * `TEXT` for sizes, and never a hex string, so that a chart follows the theme.
 */
export const CT = theme.chart;

/**
 * Colours for the series of a chart with many lines (KPI's thirteen divisions): the
 * theme's eight series colours, then five more of its hues. The eight are told apart
 * at a glance; the five come no closer to them, or to each other, than the eight's
 * own closest pair (red and orange), so past eight a line is found by its name in
 * the legend or the tooltip, and the colour only helps to follow it.
 */
export const LINE_COLORS: readonly string[] = [
  ...CT.categorical, CT.hue.cyan, CT.hue.purple, CT.hue.greenLight, CT.hue.greenDark, CT.hue.stone,
];
