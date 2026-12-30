import type { Scale, Theme } from './types';

// Bläck: the interface is black, white and gray, and colour belongs to the data.

const zinc: Scale = {
  50: '#fafafa', 100: '#f4f4f5', 200: '#e4e4e7', 300: '#d4d4d8', 400: '#a1a1aa', 500: '#71717a',
  600: '#52525b', 700: '#3f3f46', 800: '#27272a', 900: '#18181b', 950: '#09090b',
};
// The accent is ink: the same gray, a few steps darker at each stop.
const inkAccent: Scale = {
  50: '#f4f4f5', 100: '#e4e4e7', 200: '#d4d4d8', 300: '#a1a1aa', 400: '#71717a', 500: '#3f3f46',
  600: '#27272a', 700: '#18181b', 800: '#09090b', 900: '#000000', 950: '#000000',
};
const orange: Scale = {
  50: '#fff7ed', 100: '#ffedd5', 200: '#fed7aa', 300: '#fdba74', 400: '#fb923c', 500: '#f97316',
  600: '#ea580c', 700: '#c2410c', 800: '#9a3412', 900: '#7c2d12', 950: '#431407',
};
const red: Scale = {
  50: '#fef2f2', 100: '#fee2e2', 200: '#fecaca', 300: '#fca5a5', 400: '#f87171', 500: '#ef4444',
  600: '#dc2626', 700: '#b91c1c', 800: '#991b1b', 900: '#7f1d1d', 950: '#450a0a',
};
const violet: Scale = {
  50: '#f5f3ff', 100: '#ede9fe', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6',
  600: '#7c3aed', 700: '#6d28d9', 800: '#5b21b6', 900: '#4c1d95', 950: '#2e1065',
};
const BLUE = '#257de0';

export const ink: Theme = {
  name: 'Bläck',
  scheme: 'light',
  background: '#ffffff',
  neutral: zinc,
  brand: inkAccent,
  compare: orange,
  danger: red,
  alt: violet,
  positive: '#006c10',
  negative: '#c81e1e',
  tooltip: { background: zinc[900], foreground: '#ffffff', muted: zinc[300], faint: zinc[400] },
  // A quiet tint per level, the same hues as in Natt.
  level: {
    Country:      { background: zinc[100],  foreground: zinc[700] },
    Region:       { background: '#dbeafd',  foreground: '#1757ac' },
    Municipality: { background: '#daf1df',  foreground: '#0b5a14' },
    RegSO:        { background: '#fdebd3',  foreground: '#8f4308' },
    DeSO:         { background: '#fce3ee',  foreground: '#a3255f' },
  },

  fontFamily: 'system-ui, sans-serif',
  radius: '0.375rem',
  text: { fine: 10, tick: 11, label: 12 },

  chart: {
    surface:       zinc[50],
    gridLine:      zinc[200],
    border:        zinc[300],
    tickText:      zinc[500],
    axisLabel:     zinc[500],
    labelText:     zinc[700],
    onFill:        '#ffffff',
    onFillDark:    zinc[900],
    selected:      zinc[900],
    comparison:    orange[500],
    divergingLow:  BLUE,
    divergingHigh: '#ec4647',
    defaultFill:   BLUE,
    men:           BLUE,
    women:         '#ee7fac',
    menOnDark:     '#84b9f3',
    womenOnDark:   '#f5b3cd',
    trendUp:       '#008a17',
    trendDown:     '#ec4647',
    other:         zinc[400],
    categorical: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    hue: {
      blue: '#257de0', cyan: '#06b6d4', sky: '#0ea5e9', indigo: '#6366f1', violet: '#6a4ce2', purple: '#a855f7',
      rose: '#ee7fac', orange: '#f47230', amber: '#f2a600',
      green: '#008a17', greenDark: '#0b5a14', greenLight: '#7fd18b', teal: '#00b894', stone: '#78716c', zinc: '#a1a1aa',
    },
  },

  map: {
    sea:         '#f1f2f4',
    neighbour:   '#e6e7ea',
    land:        zinc[200],
    noData:      '#dcdcdf',
    noResult:    '#dcdcdf',
    filteredOut: '#e4e4e7',
    filterMatch: BLUE,
    ink:         zinc[900],
    halo:        '#ffffff',
    selected:    zinc[900],
    compared:    orange[600],
    sequential: ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'],
    sequentialStart: 0,
    diverging: [BLUE, '#efefef', '#ec4647'],
    partyRampStart: zinc[100],
    bivariate: [
      ['#e8e8e8', '#ace4e4', '#5ac8c8'],
      ['#dfb0d6', '#a5b4c2', '#5698b9'],
      ['#be64ac', '#8c62aa', '#3b4994'],
    ],
    bivariateNoData: '#d4d4d4',
  },
};
