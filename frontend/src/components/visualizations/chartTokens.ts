import { theme } from '@/theme';

/**
 * Colours for the D3 charts, which cannot use Tailwind classes. They are the
 * theme's (src/theme): use these, the theme's scales (`theme.neutral[400]`) or
 * `TEXT` for sizes, and never a hex string, so that a chart follows the theme.
 */
export const CT = theme.chart;
