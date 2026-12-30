import { yearRange } from '../years';
import { SMALL_AREA_YEARS } from './areas';
import { percent, scalarDataset } from './scalar';

// TAB6571: "Folkmängden per region efter utländsk/svensk bakgrund och kön". Every level
// in one table. The share is foreign background (1) over foreign and Swedish (2)
// together; the table's own total, 'SA', fails at some levels.

export const utlandskBakgrund = scalarDataset({
  id:       'utlandsk_bakgrund',
  label:    'Utländsk bakgrund',
  category: 'befolkning',
  unit:     '%',
  years:    yearRange(2010, 2025),
  yearsByLevel: { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  figures: () => ({
    table:  'TAB6571',
    select: { UtlBakgrund: ['1', '2'], Kon: ['1+2'], ContentsCode: ['000007Y4'] },
    across: 'UtlBakgrund',
    value:  ({ '1': foreign, '2': swedish = 0 }) =>
      foreign !== undefined && foreign + swedish > 0 ? percent(foreign, foreign + swedish) : undefined,
  }),
});
