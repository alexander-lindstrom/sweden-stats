/**
 * Kostnad äldreomsorg per invånare 80+ — elder care cost per resident aged 80+ (kr)
 * Kolada KPI: N20048 "Kostnad äldreomsorg, kr/inv 80+"
 *
 * Cross-reference with: medelalder
 * Rural municipalities with older-skewing populations face a structural fiscal squeeze:
 * high elder care costs per capita against a shrinking tax base.
 */

import type { DatasetDescriptor } from '../types';
import { fetchKoladaScalar } from './api';
import { yearRange } from '../years';

export const aldreomsorg: DatasetDescriptor = {
  id:              'aldreomsorg-kostnad',
  kpiId:           'N20048',
  label:           'Äldreomsorg (kostnad/inv 80+)',
  category:        'valfard',
  source:          'Kolada',
  availableYears:  yearRange(2000, 2025),
  supportedLevels: ['Municipality'],
  supportedViews:  ['map', 'chart', 'table'],
  chartTypes: {
    Municipality: ['bar', 'diverging', 'histogram'],
  },
  fetch: (level, year) => fetchKoladaScalar('N20048', level, year, 'Äldreomsorg kostnad', 'kr/inv 80+'),
};
