import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, TimeSeriesNode } from '../types';
import { codesOf, queryTable, sumBy } from './table';

// TAB5311: "Betygspoäng för elever på gymnasieskolan med slutbetyg efter svensk och
// utländsk bakgrund samt föräldrarnas utbildningsnivå. Läsår 2013/14 on". The whole
// country only. Background and parents' education are taken as their totals, so the
// two lines are the boys' and the girls'.

/** "2013/14" → "2014-01-01" (start of the graduation calendar year). */
function schoolYearToDate(sy: string): string {
  const endYear = parseInt(sy.split('/')[0], 10) + 1;
  return `${endYear}-01-01`;
}

async function fetchGymnasiebetygTimeSeries(): Promise<TimeSeriesNode[]> {
  const data = await queryTable('TAB5311', {
    ForUtb:        ['40'],        // totalt
    SvUtlBakgrund: ['SA'],        // totalt
    Kon:           ['1', '2'],    // pojkar, flickor
    ContentsCode:  ['000003B9'],
    Tid:           ['*'],         // every school year the table has
  });
  const points      = sumBy(data, 'Kon', 'Tid');
  const schoolYears = codesOf(data, 'Tid');

  return Object.keys(data.dimension['Kon'].category.label).map(code => ({
    id:     code,
    label:  code === '1' ? 'Pojkar' : 'Flickor',
    points: schoolYears
      .filter(sy => Number.isFinite(points[code]?.[sy]))
      .map(sy => ({ date: schoolYearToDate(sy), value: points[code][sy] })),
  }));
}

const EMPTY_RESULT: ScalarDatasetResult = {
  kind: 'scalar', values: {}, labels: {}, label: 'Gymnasiebetyg', unit: '',
};

export const gymnasiebetyg: DatasetDescriptor = {
  id:              'gymnasiebetyg',
  label:           'Gymnasiebetyg',
  category:        'utbildning' as const,
  source:          'SCB',
  timeSeriesUnit:  'poäng',
  availableYears:  [],
  supportedLevels: ['Country'],
  supportedViews:  ['chart'],
  chartTypes:      { Country: ['multiline'] },
  fetch:           async (_level: AdminLevel, _year: number) => EMPTY_RESULT,
  fetchTimeSeries: async () => fetchGymnasiebetygTimeSeries(),
};
