import { standard } from './standard';
import type { Theme } from './types';

/**
 * The theme in use. tailwind.config.ts writes the same one into the stylesheet,
 * so markup (classes) and the charts and map (these values) cannot drift apart.
 */
export const theme: Theme = standard;

/** Text sizes for SVG, in px. */
export const TEXT = theme.text;

export type { Hue, Scale, Step, Theme } from './types';
export { UI } from './classes';
