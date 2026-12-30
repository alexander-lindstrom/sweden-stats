import { yearRange } from '../years';
import { SMALL_AREA_YEARS } from './areas';
import { isSmallArea } from './table';
import { type Figures, percent, scalarDataset } from './scalar';

// The share of women among residents.
//
// Counties and municipalities, TAB628: "Befolkningstäthet, folkmängd och landareal
// efter region och kön"; 'BE0101U2' is residents.
// RegSO and DeSO, TAB6574: "Folkmängden per region efter ålder och kön"; Alder
// 'totalt' is every age together.

export const konsfordelning = scalarDataset({
  id:         'konsfordelning',
  label:      'Könsfördelning',
  valueLabel: 'Andel kvinnor',
  category:   'befolkning',
  unit:       '%',
  colorScaleType:  'diverging',
  divergingCenter: 50,
  scatter:    false,
  years:      yearRange(2010, 2025),
  yearsByLevel: { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  figures: (level): Figures => ({
    ...(isSmallArea(level)
      ? { table: 'TAB6574', select: { Alder: ['totalt'], Kon: ['1', '2'], ContentsCode: ['000007Y7'] } }
      : { table: 'TAB628',  select: { Kon: ['1', '2'], ContentsCode: ['BE0101U2'] } }),
    across: 'Kon',
    value:  ({ '1': men, '2': women = 0 }) =>
      men !== undefined && men + women > 0 ? percent(women, men + women) : undefined,
  }),
});
