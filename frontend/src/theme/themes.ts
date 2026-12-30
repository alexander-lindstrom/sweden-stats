import { ink } from './ink';
import { night } from './night';
import type { Theme } from './types';

/**
 * The themes the app can wear: Bläck (light, the default) and Natt (dark).
 * tailwind.config.ts writes each one into the stylesheet under
 * `:root[data-theme="<id>"]`; src/theme/index.ts picks one. This file runs in the
 * Tailwind build too, so it must not touch the browser.
 */
export const THEMES = {
  ink,
  night,
} satisfies Record<string, Theme>;

export type ThemeId = keyof typeof THEMES;

export const DEFAULT_THEME: ThemeId = 'ink';
export const DARK_THEME: ThemeId = 'night';
