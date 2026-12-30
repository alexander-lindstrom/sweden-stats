import type { Scale, Theme } from './types';

// The look the app has had so far: Tailwind's slate, blue and orange.

const slate: Scale = {
  50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8', 500: '#64748b',
  600: '#475569', 700: '#334155', 800: '#1e293b', 900: '#0f172a', 950: '#020617',
};
const blue: Scale = {
  50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 300: '#93c5fd', 400: '#60a5fa', 500: '#3b82f6',
  600: '#2563eb', 700: '#1d4ed8', 800: '#1e40af', 900: '#1e3a8a', 950: '#172554',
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

export const standard: Theme = {
  background: '#ffffff',
  neutral: slate,
  brand: blue,
  compare: orange,
  danger: red,
  alt: violet,
  positive: '#059669',
  negative: '#e11d48',
  tooltip: { background: slate[900], foreground: '#ffffff', muted: slate[300], faint: slate[400] },
  level: {
    Country:      { background: slate[100],   foreground: slate[600] },
    Region:       { background: blue[100],   foreground: blue[700] },
    Municipality: { background: '#ccfbf1',   foreground: '#0f766e' },
    RegSO:        { background: orange[100], foreground: orange[700] },
    DeSO:         { background: '#ffe4e6',   foreground: '#be123c' },
  },

  fontFamily: 'system-ui, sans-serif',
  radius: '0.5rem',
  text: { fine: 10, tick: 11, label: 12 },

  chart: {
    gridLine:      slate[200],
    border:        slate[300],
    barStroke:     '#000000',
    tickText:      slate[400],
    axisLabel:     slate[500],
    labelText:     slate[700],
    onFill:        '#ffffff',
    selected:      blue[800],
    comparison:    orange[500],
    divergingLow:  blue[400],
    divergingHigh: orange[400],
    defaultFill:   blue[500],
    men:           blue[500],
    women:         '#f43f5e',
    menOnDark:     blue[300],
    womenOnDark:   '#fda4af',
    trendUp:       '#22c55e',
    trendDown:     red[500],
    // Tableau 10.
    categorical: ['#4e79a7', '#f28e2c', '#e15759', '#76b7b2', '#59a14f', '#edc949', '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab'],
    categoricalExtra: ['#e377c2', '#bcbd22', '#17becf', '#aec7e8', '#ffbb78', '#98df8a'],
    hue: {
      blue: blue[500], cyan: '#06b6d4', sky: '#0ea5e9', indigo: '#6366f1', violet: violet[500], purple: '#a855f7',
      rose: '#f43f5e', orange: orange[500], amber: '#f59e0b',
      green: '#22c55e', greenDark: '#15803d', greenLight: '#86efac', teal: '#14b8a6', stone: '#78716c', zinc: '#a1a1aa',
    },
  },

  map: {
    sea:         '#cfd8df',
    land:        '#e3ddd2',
    noData:      '#c9c2b7',
    noResult:    '#c8bfb2',
    filteredOut: '#c6c1b8',
    filterMatch: blue[500],
    ink:         slate[900],
    halo:        '#ffffff',
    selected:    blue[600],
    compared:    orange[600],
    // ColorBrewer YlOrBr.
    sequential: ['#ffffe5', '#fff7bc', '#fee391', '#fec44f', '#fe9929', '#ec7014', '#cc4c02', '#993404', '#662506'],
    diverging: [blue[500], '#f5f5f0', '#e05c5c'],
    partyRampStart: slate[100],
    // Joshua Stevens's 3×3: teal along the first variable, purple along the second.
    bivariate: [
      ['#e8e8e8', '#ace4e4', '#5ac8c8'],
      ['#dfb0d6', '#a5b4c2', '#5698b9'],
      ['#be64ac', '#8c62aa', '#3b4994'],
    ],
    bivariateNoData: '#d4d4d4',
  },
};
