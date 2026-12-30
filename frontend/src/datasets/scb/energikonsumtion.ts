import { AdminLevel, DatasetDescriptor, DatasetResult } from '../types';
import { CT } from '@/components/visualizations/chartTokens';
import { theme } from '@/theme';
import {
  ENERGY_YEARS, FUEL, USE, fetchEnergyByArea, fetchNationalSplit, toGwh, unsupportedLevel, yearlySeries,
} from './energy';

// TAB3654: "Slutanvändning (MWh), efter län och kommun, förbrukarkategori samt
// bränsletyp". Source: Energimyndigheten via SCB.

// ── By who uses it (Förbrukarkategori) ───────────────────────────────────────

const CONSUMER_LABELS: Record<string, string> = {
  '911': 'Jordbruk, skogsbruk, fiske',
  '921': 'Industri, byggverksamhet',
  '931': 'Offentlig verksamhet',
  '941': 'Transporter',
  '951': 'Övriga tjänster',
  '98':  'Småhus',
  '97':  'Flerbostadshus',
  '964': 'Fritidshus',
};

const CONSUMER_COLORS: Record<string, string> = {
  '911': CT.hue.green,
  '921': CT.hue.indigo,
  '931': CT.hue.sky,
  '941': CT.hue.rose,
  '951': CT.hue.purple,
  '98':  CT.hue.amber,
  '97':  CT.hue.teal,
  '964': CT.hue.stone,
};

// ── By fuel or energy carrier (Bränsletyp) ───────────────────────────────────

const FUEL_CODES = ['905', '910', '915', '920', '925', '930', '14', '16'];

const FUEL_LABELS: Record<string, string> = {
  '905': 'Flytande (ej förnybart)',
  '910': 'Fast (ej förnybart)',
  '915': 'Gas (ej förnybart)',
  '920': 'Flytande (förnybart)',
  '925': 'Fast (förnybart)',
  '930': 'Gas (förnybart)',
  '14':  'Fjärrvärme',
  '16':  'El',
};

const FUEL_COLORS: Record<string, string> = {
  '905': theme.neutral[500],
  '910': CT.hue.stone,
  '915': CT.hue.zinc,
  '920': CT.hue.green,
  '925': CT.hue.greenDark,
  '930': CT.hue.greenLight,
  '14':  CT.hue.orange,
  '16':  CT.hue.blue,
};

/** The two ways the country's use is split: by who uses it, and by fuel. */
function breakdown(id?: string) {
  return id === 'fuel'
    ? { by: 'Bransle',             codes: FUEL_CODES, labels: FUEL_LABELS,     colors: FUEL_COLORS,     label: 'Energikonsumtion per bränsle' }
    : { by: 'Forbrukningskategri', codes: USE.parts,  labels: CONSUMER_LABELS, colors: CONSUMER_COLORS, label: 'Energikonsumtion per förbrukarkategori' };
}

/** The whole country for the years given, split one of the two ways. */
function fetchNational(years: number[], breakdownId?: string) {
  const byFuel = breakdownId === 'fuel';
  return fetchNationalSplit(
    USE,
    {
      Forbrukningskategri: byFuel ? [USE.total] : USE.parts,
      Bransle:             byFuel ? FUEL_CODES : [FUEL.usedTotal],
    },
    breakdown(breakdownId).by,
    years,
  );
}

async function fetchEnergikonsumtion(level: AdminLevel, year: number, breakdownId?: string): Promise<DatasetResult> {
  if (level === 'Country') {
    const { codes, labels, colors, label } = breakdown(breakdownId);
    const { total } = await fetchNational([year], breakdownId);
    const items = codes
      .filter(code => total[code] !== undefined && total[code] > 0)
      .map(code => ({
        code,
        label: labels[code] ?? code,
        value: toGwh(total[code]),
        color: colors[code] ?? theme.neutral[400],
      }))
      .sort((a, b) => b.value - a.value);
    return { kind: 'donut', items, label, unit: 'GWh' };
  }
  if (level !== 'Region' && level !== 'Municipality') { unsupportedLevel('Energikonsumtion', level); }

  const { values, labels } = await fetchEnergyByArea(USE, FUEL.usedTotal, level, year);
  const gwh: Record<string, number> = {};
  for (const [code, mwh] of Object.entries(values)) { gwh[code] = toGwh(mwh); }
  return { kind: 'scalar', values: gwh, labels, label: 'Energikonsumtion', unit: 'GWh' };
}

export const energikonsumtion: DatasetDescriptor = {
  id:              'energikonsumtion',
  label:           'Energikonsumtion',
  category:        'energi' as const,
  source:          'SCB',
  timeSeriesUnit:  'GWh',
  timeSeriesLabel: 'Energikonsumtion per förbrukarkategori',
  lineColors:      { ...CONSUMER_COLORS, ...FUEL_COLORS },
  breakdownOptions: [
    { id: 'consumer', label: 'Förbrukarkategori', timeSeriesLabel: 'Energikonsumtion per förbrukarkategori' },
    { id: 'fuel',     label: 'Bränsle/energislag', timeSeriesLabel: 'Energikonsumtion per bränsle' },
  ],
  defaultBreakdownId: 'consumer',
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
  fetch:           fetchEnergikonsumtion,
  fetchTimeSeries: async (_level, _featureCode, breakdownId) => {
    const { codes, labels } = breakdown(breakdownId);
    return yearlySeries((await fetchNational(ENERGY_YEARS, breakdownId)).perYear, codes, labels);
  },
};
