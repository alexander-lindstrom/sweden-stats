/**
 * Kommunalskatt — municipal tax rate (%)
 * Kolada KPI: N00901 "Skattesats till kommun (%)"
 *
 * Cross-reference with: medianinkomst
 * "This municipality has median income 380 tkr and charges 19.4% in local tax."
 */

import type { DatasetDescriptor } from '../types';
import { fetchKoladaScalar } from './api';
import { yearRange } from '../years';

export const kommunalskatt: DatasetDescriptor = {
  id:              'kommunalskatt',
  kpiId:           'N00901',
  label:           'Kommunalskatt',
  category:        'ekonomi',
  source:          'Kolada',
  availableYears:  yearRange(2000, 2027),  // rates are set ahead of the year
  supportedLevels: ['Municipality'],
  supportedViews:  ['map', 'chart', 'table'],
  chartTypes: {
    Municipality: ['diverging', 'histogram'],
  },
  fetch: (level, year) => fetchKoladaScalar('N00901', level, year, 'Kommunalskatt', '%'),
};
