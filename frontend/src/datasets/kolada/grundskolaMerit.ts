/**
 * Grundskola meritvärde åk 9 — year-9 school merit points
 * Kolada KPI: N15507 "Elever i åk 9, meritvärde, hemkommun, genomsnitt (17 ämnen)"
 *
 * Scale: 0–340 (17 subjects × max 20 points each).
 * "Hemkommun" = students registered in the municipality regardless of school location.
 * Also available broken down by gender (K/M) for later use.
 *
 * Cross-reference with: gymnasiebetyg, utbildningsniva, hogskolestudenter
 */

import type { DatasetDescriptor } from '../types';
import { fetchKoladaScalar } from './api';
import { yearRange } from '../years';

export const grundskolaMerit: DatasetDescriptor = {
  id:              'grundskola-merit',
  kpiId:           'N15507',
  label:           'Meritvärde åk 9',
  category:        'utbildning',
  source:          'Kolada',
  availableYears:  yearRange(2015, 2026),
  supportedLevels: ['Municipality'],
  supportedViews:  ['map', 'chart', 'table'],
  chartTypes: {
    Municipality: ['bar', 'diverging', 'histogram'],
  },
  fetch: (level, year) => fetchKoladaScalar('N15507', level, year, 'Meritvärde åk 9', 'poäng'),
};
