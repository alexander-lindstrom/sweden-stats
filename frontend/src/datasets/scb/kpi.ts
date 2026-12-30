import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, TimeSeriesNode } from '../types';
import { codesOf, queryTable, sumBy } from './table';

// TAB6597: KPI per COICOP division, 2020 = 100, monthly from 1980 and still updated.
// (TAB5512, the 1980 = 100 series this chart used before, ended with 2025M12.)

// The thirteen divisions. '00', the total, is left out: the chart compares the divisions.
const DIVISIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13'];

/** SCB's month ("2023M01") as an ISO date. */
function monthToDate(month: string): string {
  return `${month.substring(0, 4)}-${month.substring(5, 7)}-01`;
}

async function fetchKpiTimeSeries(): Promise<TimeSeriesNode[]> {
  const data = await queryTable('TAB6597', {
    VaruTjanstegrupp: DIVISIONS,
    ContentsCode:     ['0000080C'],   // index
    Tid:              ['*'],          // every month the table has
  });
  const index  = sumBy(data, 'VaruTjanstegrupp', 'Tid');
  const months = codesOf(data, 'Tid');
  const names  = data.dimension['VaruTjanstegrupp'].category.label;

  // The table names its divisions in capitals.
  const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase('sv') + s.slice(1).toLocaleLowerCase('sv');

  return codesOf(data, 'VaruTjanstegrupp').map(code => ({
    id:     code,
    label:  capitalise(names[code]),
    points: months
      .filter(month => Number.isFinite(index[code]?.[month]))
      .map(month => ({ date: monthToDate(month), value: index[code][month] })),
  }));
}

const EMPTY_RESULT: ScalarDatasetResult = { kind: 'scalar', values: {}, labels: {}, label: 'KPI', unit: '' };

export const kpi: DatasetDescriptor = {
  id:              'kpi',
  label:           'KPI',
  category:        'ekonomi' as const,
  source:          'SCB',
  timeSeriesLabel: 'KPI per varu- och tjänstegrupp',
  timeSeriesUnit:  'index 2020 = 100',
  // Thirteen divisions are more than a chart can colour apart, so it opens with
  // the five a household meets most: food (01), clothing and footwear (03),
  // housing (04), transport (07), restaurants and accommodation (11).
  timeSeriesDefaultIds: ['01', '03', '04', '07', '11'],
  availableYears:  [],         // no year slider — always fetches full time series
  supportedLevels: ['Country'],
  supportedViews:  ['chart'],
  chartTypes:      { Country: ['multiline'] },
  fetch:           async (_level: AdminLevel, _year: number) => EMPTY_RESULT,
  fetchTimeSeries: async () => fetchKpiTimeSeries(),
};
