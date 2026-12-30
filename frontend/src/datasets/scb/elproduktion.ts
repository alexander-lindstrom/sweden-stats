import { AdminLevel, DatasetDescriptor, DatasetResult } from '../types';
import { CT } from '@/components/visualizations/chartTokens';
import { theme } from '@/theme';
import {
  ENERGY_YEARS, FUEL, PRODUCTION, fetchEnergyByArea, fetchNationalSplit, toGwh, unsupportedLevel, yearlySeries,
} from './energy';

// TAB3451: "Elproduktion och bränsleanvändning (MWh), efter län och kommun,
// produktionssätt samt bränsletyp". Source: Energimyndigheten via SCB.

const PRODUCTION_LABELS: Record<string, string> = {
  '4.1':     'Vattenkraft',
  '4.2':     'Vindkraft',
  '4.7':     'Solkraft',
  '4.5+4.6': 'Kraftvärme',
  '4.3+4.4': 'Kärnkraft m.fl.',
};

const PRODUCTION_COLORS: Record<string, string> = {
  '4.1':     CT.hue.blue,   // hydro
  '4.2':     CT.hue.cyan,   // wind
  '4.7':     CT.hue.amber,  // solar
  '4.5+4.6': CT.hue.orange, // CHP
  '4.3+4.4': CT.hue.violet, // nuclear
};

/** The whole country by kind of production, for the years given. */
function fetchNational(years: number[]) {
  return fetchNationalSplit(
    PRODUCTION,
    { Produktionssatt: PRODUCTION.parts, Bransle: [FUEL.producedTotal] },
    'Produktionssatt',
    years,
  );
}

async function fetchElproduktion(level: AdminLevel, year: number): Promise<DatasetResult> {
  if (level === 'Country') {
    const { total } = await fetchNational([year]);
    const items = PRODUCTION.parts
      .filter(code => total[code] !== undefined && total[code] > 0)
      .map(code => ({
        code,
        label: PRODUCTION_LABELS[code] ?? code,
        value: toGwh(total[code]),
        color: PRODUCTION_COLORS[code] ?? theme.neutral[400],
      }))
      .sort((a, b) => b.value - a.value);
    return { kind: 'donut', items, label: 'Elproduktion per kraftslag', unit: 'GWh' };
  }
  if (level !== 'Region' && level !== 'Municipality') { unsupportedLevel('Elproduktion', level); }

  const { values, labels } = await fetchEnergyByArea(PRODUCTION, FUEL.producedTotal, level, year);
  const gwh: Record<string, number> = {};
  for (const [code, mwh] of Object.entries(values)) { gwh[code] = toGwh(mwh); }
  return { kind: 'scalar', values: gwh, labels, label: 'Elproduktion', unit: 'GWh' };
}

export const elproduktion: DatasetDescriptor = {
  id:              'elproduktion',
  label:           'Elproduktion',
  category:        'energi' as const,
  source:          'SCB',
  timeSeriesUnit:  'GWh',
  timeSeriesLabel: 'Elproduktion per kraftslag',
  lineColors:      PRODUCTION_COLORS,
  availableYears:  ENERGY_YEARS,
  supportedLevels: ['Country', 'Region', 'Municipality'],
  supportedViews:  ['map', 'chart', 'table'],
  supportedViewsByLevel: {
    Country: ['chart'],
  },
  chartTypes: {
    Country:      ['donut', 'multiline'],
    Region:       ['bar', 'diverging', 'histogram', 'scatter'],
    Municipality: ['diverging', 'histogram', 'scatter', 'boxplot'],
  },
  fetch:           fetchElproduktion,
  fetchTimeSeries: async () => yearlySeries((await fetchNational(ENERGY_YEARS)).perYear, PRODUCTION.parts, PRODUCTION_LABELS),
};
