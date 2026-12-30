import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, ViewType } from '../types';
import { ENERGY_YEARS, FUEL, PRODUCTION, USE, fetchEnergyByArea, unsupportedLevel } from './energy';

// Electricity produced (TAB3451) against electricity used (TAB3654, fuel 'El'), per
// county and municipality: the difference in GWh, and the ratio.

async function fetchBalance(level: AdminLevel, year: number, mode: 'absolute' | 'ratio'): Promise<ScalarDatasetResult> {
  if (level !== 'Region' && level !== 'Municipality') { unsupportedLevel('Elbalans', level); }

  const [produced, used] = await Promise.all([
    fetchEnergyByArea(PRODUCTION, FUEL.producedTotal, level, year),
    fetchEnergyByArea(USE,        FUEL.electricity,   level, year),
  ]);

  const values: Record<string, number> = {};
  const labels: Record<string, string> = {};
  for (const code of new Set([...Object.keys(produced.values), ...Object.keys(used.values)])) {
    const p = produced.values[code];
    const u = used.values[code];
    if (p === undefined || u === undefined) { continue; }

    labels[code] = produced.labels[code] ?? used.labels[code] ?? code;
    values[code] = mode === 'ratio'
      ? (u > 0 ? Math.round((p / u) * 100) / 100 : 0)
      : Math.round((p - u) / 1000);
  }

  return {
    kind: 'scalar',
    values,
    labels,
    label: mode === 'ratio' ? 'Självförsörjningsgrad (el)' : 'Elbalans',
    unit:  mode === 'ratio' ? '×' : 'GWh',
  };
}

const SHARED = {
  category:        'energi' as const,
  source:          'SCB',
  group:           'elbalans',
  availableYears:  ENERGY_YEARS,
  supportedLevels: ['Region', 'Municipality'] as AdminLevel[],
  supportedViews:  ['map', 'chart', 'table'] as ViewType[],
  chartTypes: {
    Region:       ['bar', 'diverging', 'histogram'],
    Municipality: ['diverging', 'histogram', 'boxplot'],
  } as DatasetDescriptor['chartTypes'],
};

export const elbalansAbsolut: DatasetDescriptor = {
  ...SHARED,
  id:              'elbalans-absolut',
  label:           'Elbalans',
  shortLabel:      'GWh',
  groupLabel:      'Elbalans',
  colorScaleType:  'diverging',
  divergingCenter: 0,
  fetch:           (level, year) => fetchBalance(level, year, 'absolute'),
};

export const elbalansKvot: DatasetDescriptor = {
  ...SHARED,
  id:              'elbalans-kvot',
  label:           'Elbalans (kvot)',
  shortLabel:      'Kvot',
  colorScaleType:  'diverging',
  divergingCenter: 1,
  fetch:           (level, year) => fetchBalance(level, year, 'ratio'),
};
