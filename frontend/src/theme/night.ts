import type { Scale, Theme } from './types';

// Natt: a dark page. The scales run the other way (50 is the darkest step), so a
// class such as text-neutral-700 is still strong text and bg-neutral-50 a quiet fill.

const gray: Scale = {
  50: '#141619', 100: '#1c1e21', 200: '#262a30', 300: '#393e43', 400: '#565b62', 500: '#878d94',
  600: '#a6abb2', 700: '#c2c8cf', 800: '#d9dfe6', 900: '#e9eff7', 950: '#f7fafe',
};
const blue: Scale = {
  50: '#002237', 100: '#002f49', 200: '#004264', 300: '#015b88', 400: '#0479b2', 500: '#2495d5',
  600: '#5ab4ef', 700: '#87c9f8', 800: '#b1deff', 900: '#d2ecff', 950: '#e9f5ff',
};
const orange: Scale = {
  50: '#361905', 100: '#492104', 200: '#662e00', 300: '#8d4302', 400: '#bc5b03', 500: '#ea7d2e',
  600: '#fb9857', 700: '#feb487', 800: '#fed0b5', 900: '#fee1d1', 950: '#fef0e8',
};
const red: Scale = {
  50: '#391413', 100: '#4d1b19', 200: '#6c2523', 300: '#993331', 400: '#cb4644', 500: '#ef6661',
  600: '#fe857d', 700: '#ffaba3', 800: '#ffc8c3', 900: '#fee0dc', 950: '#ffefee',
};
const violet: Scale = {
  50: '#241b39', 100: '#31254e', 200: '#44336c', 300: '#61499a', 400: '#8362cd', 500: '#a181ef',
  600: '#b59aff', 700: '#c8b8fe', 800: '#dad0fe', 900: '#e9e4ff', 950: '#f4f1fe',
};
const BACKGROUND = '#0e1013';

export const night: Theme = {
  name: 'Natt',
  scheme: 'dark',
  background: BACKGROUND,
  neutral: gray,
  brand: blue,
  compare: orange,
  danger: red,
  alt: violet,
  positive: '#53c556',
  negative: '#ef6661',
  tooltip: { background: '#2b3037', foreground: '#f7fafe', muted: gray[700], faint: gray[500] },
  level: {
    Country:      { background: gray[200],  foreground: gray[700] },
    Region:       { background: blue[100],   foreground: blue[700] },
    Municipality: { background: '#0f3a2c',   foreground: '#7fd9b4' },
    RegSO:        { background: orange[100], foreground: orange[700] },
    DeSO:         { background: '#4a1830',   foreground: '#f5a3c4' },
  },

  fontFamily: 'system-ui, sans-serif',
  radius: '0.5rem',
  text: { fine: 10, tick: 11, label: 12 },

  chart: {
    surface:       gray[50],
    gridLine:      gray[200],
    border:        gray[300],
    tickText:      gray[500],
    axisLabel:     gray[500],
    labelText:     gray[700],
    onFill:        '#ffffff',
    onFillDark:    '#18181b',
    selected:      gray[950],
    comparison:    orange[500],
    divergingLow:  '#338ced',
    divergingHigh: '#eb6263',
    defaultFill:   '#338ced',
    men:           '#338ced',
    women:         '#e24d8b',
    menOnDark:     '#84b9f3',
    womenOnDark:   '#f5b3cd',
    trendUp:       '#53c556',
    trendDown:     '#eb6263',
    other:         gray[400],
    categorical: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    hue: {
      blue: '#338ced', cyan: '#22d3ee', sky: '#38bdf8', indigo: '#818cf8', violet: '#9887ef', purple: '#c084fc',
      rose: '#e24d8b', orange: '#e76624', amber: '#d28e05',
      green: '#0aac23', greenDark: '#0b7a1c', greenLight: '#86efac', teal: '#00a888', stone: '#a8a29e', zinc: '#a1a1aa',
    },
  },

  map: {
    sea:         '#08090b',
    neighbour:   '#14161a',
    land:        '#2a2e34',
    noData:      '#1d2025',
    noResult:    '#1d2025',
    filteredOut: '#1d2025',
    filterMatch: '#338ced',
    ink:         '#000000',
    halo:        BACKGROUND,
    selected:    gray[950],
    compared:    orange[600],
    // Few is dark, near the page; many is light.
    sequential: ['#003051', '#024b71', '#006893', '#0087b5', '#19a7d4', '#51c6ea', '#84e4fe'],
    sequentialStart: 0,
    diverging: ['#338ced', '#383838', '#eb6263'],
    partyRampStart: gray[200],
    bivariate: [
      ['#2a2e34', '#2f6f73', '#5ac8c8'],
      ['#6b3f66', '#56708a', '#5698b9'],
      ['#be64ac', '#8c62aa', '#7b8fe0'],
    ],
    bivariateNoData: '#1d2025',
  },
};
