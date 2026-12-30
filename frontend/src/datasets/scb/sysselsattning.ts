import { yearRange } from '../years';
import { SMALL_AREA_YEARS } from './areas';
import { isSmallArea } from './table';
import { type Figures, percent, scalarDataset } from './scalar';

// Counties and municipalities, TAB2921: "Arbetsmarknadsstatus efter region, kön, ålder
// och födelseregion". '000001PL' is the employment rate in percent, as it is.
//
// RegSO and DeSO, TAB6680: "Arbetsmarknadsstatus efter bostadens belägenhet, region
// (DeSO/RegSO), kön och ålder". No rate there: employed ('0000089X') over all
// ('0000089Y').

export const sysselsattning = scalarDataset({
  id:         'sysselsattning',
  label:      'Sysselsättning',
  valueLabel: 'Sysselsättning 20–64',
  category:   'befolkning',
  unit:       '%',
  years:      yearRange(2020, 2025),
  yearsByLevel: { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  figures: (level): Figures => isSmallArea(level)
    ? {
        table:  'TAB6680',
        select: { Kon: ['1+2'], Alder: ['20-64'], ContentsCode: ['0000089X', '0000089Y'] },
        across: 'ContentsCode',
        value:  ({ '0000089X': employed, '0000089Y': all }) =>
          employed !== undefined && all > 0 ? percent(employed, all) : undefined,
      }
    : {
        table:  'TAB2921',
        select: { Kon: ['1+2'], Alder: ['20-64'], Fodelseregion: ['tot'], ContentsCode: ['000001PL'] },
      },
});
