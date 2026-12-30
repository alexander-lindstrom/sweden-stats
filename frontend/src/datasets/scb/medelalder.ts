import { yearRange } from '../years';
import { SMALL_AREA_YEARS } from './areas';
import { isSmallArea } from './table';
import { type Figures, scalarDataset } from './scalar';

// Counties and municipalities, TAB637: 'BE0101G9' is the mean age, as it is.
//
// RegSO and DeSO, TAB6574: residents per five-year band and no mean age, so it is
// the mean of the bands' midpoints weighted by their residents. The open band, 80+,
// counts as 85.
const AGE_BANDS: Record<string, number> = {
  '-4':     2.5, '5-9':    7.5, '10-14': 12.5, '15-19': 17.5, '20-24': 22.5, '25-29': 27.5,
  '30-34': 32.5, '35-39': 37.5, '40-44': 42.5, '45-49': 47.5, '50-54': 52.5, '55-59': 57.5,
  '60-64': 62.5, '65-69': 67.5, '70-74': 72.5, '75-79': 77.5, '80-':   85,
};

function weightedMeanAge(residents: Record<string, number>): number | undefined {
  let years = 0, people = 0;
  for (const [band, count] of Object.entries(residents)) {
    const midpoint = AGE_BANDS[band];
    if (midpoint === undefined) { continue; }
    years  += midpoint * count;
    people += count;
  }
  return people > 0 ? Math.round(years / people * 10) / 10 : undefined;
}

export const medelalder = scalarDataset({
  id:       'medelalder',
  label:    'Medelålder',
  category: 'befolkning',
  unit:     'år',
  years:    yearRange(1998, 2025),
  yearsByLevel: { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  figures: (level): Figures => isSmallArea(level)
    ? {
        table:  'TAB6574',
        select: { Alder: Object.keys(AGE_BANDS), Kon: ['1+2'], ContentsCode: ['000007Y7'] },
        across: 'Alder',
        value:  weightedMeanAge,
      }
    : {
        table:  'TAB637',
        select: { Kon: ['1+2'], ContentsCode: ['BE0101G9'] },
      },
});
