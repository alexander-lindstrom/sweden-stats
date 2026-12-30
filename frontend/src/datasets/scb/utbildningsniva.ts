import { yearRange } from '../years';
import { ALL_DESO_2018, ALL_REGSO_2020 } from './areas';
import { percent, scalarDataset } from './scalar';

// The share with post-secondary education: SUN 2000 levels 5 and 6 over everyone whose
// level is known ('US', not stated, is left out).
//
// TAB6534 has 2024 on, RegSO and DeSO as the 2025 areas. TAB5956 has 2015–2023, RegSO
// and DeSO as they were drawn then, with bare codes.
const FIRST_YEAR_6534 = 2024;
const EARLIER_AREAS = { RegSO: ALL_REGSO_2020, DeSO: ALL_DESO_2018 };

export const utbildningsniva = scalarDataset({
  id:         'utbildningsniva',
  label:      'Utbildningsnivå',
  valueLabel: 'Eftergymnasial utbildning',
  category:   'utbildning',
  unit:       '%',
  years:      yearRange(2015, 2025),
  figures: (level, year) => {
    const current = year >= FIRST_YEAR_6534;
    return {
      table:  current ? 'TAB6534' : 'TAB5956',
      select: { UtbildningsNiva: ['21', '3+4', '5', '6', 'US'], ContentsCode: [current ? '000007Z6' : '000005MO'] },
      areas:  current || level === 'Region' || level === 'Municipality' ? undefined : EARLIER_AREAS[level],
      across: 'UtbildningsNiva',
      value:  ({ US: _notStated, ...known }) => {
        const everyone = Object.values(known).reduce((sum, count) => sum + count, 0);
        return everyone > 0 ? percent((known['5'] ?? 0) + (known['6'] ?? 0), everyone) : undefined;
      },
    };
  },
});
