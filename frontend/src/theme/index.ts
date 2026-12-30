import { DARK_THEME, DEFAULT_THEME, THEMES, type ThemeId } from './themes';
import type { Theme } from './types';

/** Also read by the script in index.html, which sets the theme before the first paint. */
const STORAGE_KEY = 'rikskartan-theme';

/** The reader's choice if they have made one (or `?theme=<id>`, which makes it), else the default. */
function pickTheme(): ThemeId {
  const known = (id: string | null): id is ThemeId => id !== null && id in THEMES;
  try {
    const asked = new URLSearchParams(window.location.search).get('theme');
    if (known(asked)) {
      localStorage.setItem(STORAGE_KEY, asked);
      return asked;
    }
    const kept = localStorage.getItem(STORAGE_KEY);
    if (known(kept)) { return kept; }
  } catch {
    // No storage (private mode): the default.
  }
  return DEFAULT_THEME;
}

export const themeId: ThemeId = pickTheme();

/**
 * The theme in use, fixed for the life of the page: the charts and the map read
 * their colours from it once. The stylesheet holds the same values as CSS variables
 * under `data-theme`, so markup (classes) cannot drift from them.
 */
export const theme: Theme = THEMES[themeId];

document.documentElement.dataset.theme = themeId;

export const isDark = theme.scheme === 'dark';

/**
 * Switches between the light and the dark theme. Because the theme is fixed for the
 * life of the page, this loads the page again; the address holds the state, so the
 * reader lands where they were.
 */
export function toggleDarkMode(): void {
  try {
    localStorage.setItem(STORAGE_KEY, isDark ? DEFAULT_THEME : DARK_THEME);
  } catch {
    return;   // Nowhere to keep the choice, so nothing to switch to.
  }
  const url = new URL(window.location.href);
  url.searchParams.delete('theme');
  window.location.replace(url);
}

/** Text sizes for SVG, in px. */
export const TEXT = theme.text;

export { THEMES, type ThemeId } from './themes';
export type { Hue, Scale, Step, Theme } from './types';
export { UI } from './classes';
