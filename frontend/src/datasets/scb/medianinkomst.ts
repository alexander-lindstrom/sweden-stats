import { yearRange } from '../years';
import { scalarDataset } from './scalar';

// TAB6679: "Andel av befolkningen per inkomstklass efter region, inkomstslag och kön".
// Every level in one table. '0000089U' is the median of net income (NeInk), in tkr.

export const medianinkomst = scalarDataset({
  id:       'medianinkomst',
  label:    'Medianinkomst',
  category: 'befolkning',
  unit:     'tkr',
  years:    yearRange(2011, 2024),
  // The 2025 areas so far have one year of income. A year is added here as SCB publishes it.
  yearsByLevel: { RegSO: [2024], DeSO: [2024] },
  figures: () => ({
    table:  'TAB6679',
    select: { Kon: ['1+2'], InkomstTyp: ['NeInk'], ContentsCode: ['0000089U'] },
  }),
});
