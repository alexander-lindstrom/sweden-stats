import { AdminLevel, CategoryShare, CategoricalShareResult, DatasetDescriptor, DonutDatasetResult, TimeSeriesNode } from '../types';
import { yearRange } from '../years';
import { CT } from '@/components/visualizations/chartTokens';
import type { JsonStat2Response } from '@/util/scb';
import { queryTable, sumBy } from './table';

// ── TAB5325 ───────────────────────────────────────────────────────────────────
// "Studenter i högskoleutbildning på grundnivå och avancerad nivå efter område"
// National only. Gender × field-of-study × academic year.
// ContentsCode 000003CJ = absolute count (antal). We compute % per field ourselves.


// ── Shared constants ──────────────────────────────────────────────────────────

const FIELD_CODES = ['10', '20', '40', '45', '60', '70', '80', '999'];

const FIELD_LABELS: Record<string, string> = {
  '10':  'Humaniora & teologi',
  '20':  'Juridik & samhällsvet.',
  '40':  'Naturvetenskap',
  '45':  'Teknik',
  '60':  'Medicin & odontologi',
  '70':  'Vård & omsorg',
  '80':  'Konstnärligt',
  '999': 'Övrigt',
};

// Stable field→slot mapping in the theme's series colours; indices chosen for color-semantic fit.
const FIELD_COLOR_INDICES: Record<string, number> = {
  '20': 0, '10': 1, '45': 2, '40': 3, '70': 4, '60': 5, '80': 6,
};
const FIELD_COLORS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(FIELD_COLOR_INDICES).map(([code, i]) => [code, CT.categorical[i]])),
  '999': CT.other,
};

function yearToSchoolYear(year: number): string {
  return `${year - 1}/${String(year).slice(2)}`;
}

/** A school year goes by the year it ends in: 2026 is 2025/26, the latest TAB5325 has. */
const YEARS        = yearRange(2008, 2026);
const SCHOOL_YEARS = YEARS.map(yearToSchoolYear);

function schoolYearToDate(sy: string): string {
  return `${parseInt(sy.split('/')[0], 10) + 1}-01-01`;
}

// ── Shared fetch ──────────────────────────────────────────────────────────────

/** Students per field, sex and school year, for the school years asked for. */
function fetchStudents(schoolYears: string[]): Promise<JsonStat2Response> {
  return queryTable('TAB5325', {
    UtbildnOmr:   FIELD_CODES,
    Kon:          ['1', '2'],
    ContentsCode: ['000003CJ'],
    Tid:          schoolYears,
  });
}

// ── Constants for gender ──────────────────────────────────────────────────────

const MAN_CODE    = '1';
const KVINNA_CODE = '2';

const CATEGORIES: CategoryShare[] = [
  { code: MAN_CODE,    label: 'Män',     color: CT.men },
  { code: KVINNA_CODE, label: 'Kvinnor', color: CT.women },
];

// ── hogskolestudenterAntal: enrollment counts ─────────────────────────────────

async function fetchAntalSnapshot(year: number): Promise<DonutDatasetResult> {
  const totals = sumBy(await fetchStudents([yearToSchoolYear(year)]), 'UtbildnOmr');

  const items = FIELD_CODES
    .filter(fc => totals[fc] !== undefined)
    .map(fc => ({
      code:  fc,
      label: FIELD_LABELS[fc] ?? fc,
      value: totals[fc],
      color: FIELD_COLORS[fc] ?? CT.other,
    }))
    // Largest first; Övrigt ('999') always last regardless of size.
    .sort((a, b) => {
      if (a.code === '999') { return 1; }
      if (b.code === '999') { return -1; }
      return b.value - a.value;
    });

  return { kind: 'donut', items, label: 'Högskolestudenter per område', unit: 'studenter' };
}

async function fetchAntalTimeSeries(): Promise<TimeSeriesNode[]> {
  const totals = sumBy(await fetchStudents(SCHOOL_YEARS), 'UtbildnOmr', 'Tid');

  return FIELD_CODES.filter(fc => totals[fc]).map(fc => ({
    id:     fc,
    label:  FIELD_LABELS[fc] ?? fc,
    points: SCHOOL_YEARS
      .filter(sy => totals[fc][sy] !== undefined)
      .map(sy => ({ date: schoolYearToDate(sy), value: totals[fc][sy] })),
  }));
}

export const hogskolestudenterAntal: DatasetDescriptor = {
  id:             'hogskolestudenter-antal',
  label:          'Högskolestudenter',
  shortLabel:     'Antal',
  category:       'utbildning' as const,
  group:          'hogskolestudenter',
  groupLabel:     'Högskolestudenter',
  source:         'SCB',
  timeSeriesUnit:  'antal',
  timeSeriesLabel: 'Högskolestudenter per område',
  lineColors:      FIELD_COLORS,
  availableYears:  YEARS,
  supportedLevels: ['Country'],
  supportedViews:  ['chart'],
  chartTypes:      { Country: ['donut', 'multiline'] },
  fetch:           (_level: AdminLevel, year: number) => fetchAntalSnapshot(year),
  fetchTimeSeries: () => fetchAntalTimeSeries(),
};

// ── hogskolestudenter: gender breakdown ───────────────────────────────────────

async function fetchSnapshot(year: number): Promise<CategoricalShareResult> {
  const counts = sumBy(await fetchStudents([yearToSchoolYear(year)]), 'UtbildnOmr', 'Kon');

  const rows = FIELD_CODES.filter(fc => counts[fc]).map(fc => {
    const men   = counts[fc][MAN_CODE]    ?? 0;
    const women = counts[fc][KVINNA_CODE] ?? 0;
    const total = men + women;
    const shares: Record<string, number> = total > 0
      ? {
          [MAN_CODE]:    Math.round(men   / total * 1000) / 10,
          [KVINNA_CODE]: Math.round(women / total * 1000) / 10,
        }
      : {};
    return { code: fc, label: FIELD_LABELS[fc] ?? fc, shares };
  });

  return { kind: 'categorical-share', categories: CATEGORIES, rows, label: 'Könsfördelning', unit: '%' };
}

async function fetchGenderTimeSeries(): Promise<TimeSeriesNode[]> {
  // counts[field][school year][sex]
  const counts = sumBy(await fetchStudents(SCHOOL_YEARS), 'UtbildnOmr', 'Tid', 'Kon');

  return FIELD_CODES.filter(fc => counts[fc]).map(fc => {
    const points = SCHOOL_YEARS
      .filter(sy => counts[fc][sy])
      .map(sy => {
        const men   = counts[fc][sy][MAN_CODE]    ?? 0;
        const women = counts[fc][sy][KVINNA_CODE] ?? 0;
        const total = men + women;
        if (total === 0) { return null; }
        return { date: schoolYearToDate(sy), value: Math.round(women / total * 1000) / 10 };
      })
      .filter((p): p is { date: string; value: number } => p !== null);

    return { id: fc, label: FIELD_LABELS[fc] ?? fc, points };
  });
}

export const hogskolestudenter: DatasetDescriptor = {
  id:             'hogskolestudenter',
  label:          'Högskolestudenter – kön',
  shortLabel:     'Kön',
  category:       'utbildning' as const,
  group:          'hogskolestudenter',
  source:         'SCB',
  timeSeriesUnit:  '%',
  timeSeriesLabel: 'Andel kvinnor per område',
  lineColors:      FIELD_COLORS,
  availableYears: YEARS,
  supportedLevels: ['Country'],
  supportedViews:  ['chart'],
  chartTypes:      { Country: ['share-bar', 'multiline'] },
  fetch:           (_level: AdminLevel, year: number) => fetchSnapshot(year),
  fetchTimeSeries: () => fetchGenderTimeSeries(),
};
