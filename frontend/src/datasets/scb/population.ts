import type { JsonStat2Response } from '@/util/scb';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, GeoHierarchyNode } from '../types';
import { stripLanSuffix, stripOuterParens } from '@/utils/labelFormatting';
import { COUNTY_CODES, SMALL_AREA_YEARS, scbAreaCode } from './areas';
import { yearRange } from '../years';
import { ALL_AREAS, type AreaLevel, isSmallArea, labelsOf, queryTable, scalarResult, sumBy } from './table';

// TAB5444: residents per month, 2000M01–2024M12, by single year of age. Counties and
// municipalities. Not continued; later years come from TAB6574.
const LAST_YEAR_5444 = 2024;

// TAB6574: residents on 31 December, 2010 on, by five-year band. RegSO and DeSO in
// every year the map's areas have, and counties and municipalities from 2025.

// ── Shared types ─────────────────────────────────────────────────────────────

export interface PyramidRow {
  ageCode:  string;  // raw SCB code: '-4', '5-9', ..., '80-'
  ageLabel: string;  // display: '0–4', '5–9', ..., '80+'
  men:   number;     // absolute count
  women: number;
}

// ── Multi-year session cache ──────────────────────────────────────────────────

const multiYearCache    = new Map<string, Record<number, Record<string, number>>>();
const multiYearInflight = new Map<string, Promise<Record<number, Record<string, number>>>>();

// ── Pyramid constants & cache ─────────────────────────────────────────────────

const PYRAMID_AGE_CODES = [
  '-4','5-9','10-14','15-19','20-24','25-29','30-34','35-39',
  '40-44','45-49','50-54','55-59','60-64','65-69','70-74','75-79','80-',
];

function pyramidAgeLabel(code: string): string {
  if (code === '-4')      { return '0–4'; }
  if (code.endsWith('-')) { return code.slice(0, -1) + '+'; }
  return code.replace('-', '–');
}

// TAB5444 uses single-year age codes; this maps each 5-year pyramid band to its
// constituent single-year codes so we can query TAB5444 and reaggregate.
const AGE_BAND_CODES: Record<string, string[]> = {
  '-4':   ['0','1','2','3','4'],
  '5-9':  ['5','6','7','8','9'],
  '10-14': ['10','11','12','13','14'],
  '15-19': ['15','16','17','18','19'],
  '20-24': ['20','21','22','23','24'],
  '25-29': ['25','26','27','28','29'],
  '30-34': ['30','31','32','33','34'],
  '35-39': ['35','36','37','38','39'],
  '40-44': ['40','41','42','43','44'],
  '45-49': ['45','46','47','48','49'],
  '50-54': ['50','51','52','53','54'],
  '55-59': ['55','56','57','58','59'],
  '60-64': ['60','61','62','63','64'],
  '65-69': ['65','66','67','68','69'],
  '70-74': ['70','71','72','73','74'],
  '75-79': ['75','76','77','78','79'],
  '80-':   [
    '80','81','82','83','84','85','86','87','88','89',
    '90','91','92','93','94','95','96','97','98','99','100+',
  ],
};

const ALL_PYRAMID_AGE_CODES_5444 = PYRAMID_AGE_CODES.flatMap(b => AGE_BAND_CODES[b]);

/** The band each single year of age belongs to. */
const BAND_OF_AGE: Record<string, string> = Object.fromEntries(
  Object.entries(AGE_BAND_CODES).flatMap(([band, ages]) => ages.map(age => [age, band])),
);

const pyramidCache    = new Map<string, PyramidRow[]>();
const pyramidInflight = new Map<string, Promise<PyramidRow[]>>();

/**
 * Fetch population for Country, Region, or Municipality across multiple years
 * in a single SCB API call.  Results are session-cached (module-level Map) and
 * in-flight requests are de-duplicated.
 */
export async function fetchPopulationMultiYear(
  level: 'Country' | 'Region' | 'Municipality',
  years: number[],
): Promise<Record<number, Record<string, number>>> {
  const cacheKey = `${level}:${years.join(',')}`;

  const cached = multiYearCache.get(cacheKey);
  if (cached) { return cached; }

  const inflight = multiYearInflight.get(cacheKey);
  if (inflight) { return inflight; }

  const promise = (async () => {
    const data = await queryTable('TAB5444', {
      Region:       level === 'Municipality' ? ALL_AREAS.Municipality : COUNTY_CODES,
      Kon:          ['1', '2'],
      ContentsCode: ['000003O5'],
      Tid:          years.map(december),
    });
    const perMonth = sumBy(data, 'Tid', 'Region');
    const result: Record<number, Record<string, number>> = {};
    for (const year of years) { result[year] = perMonth[december(year)] ?? {}; }
    multiYearCache.set(cacheKey, result);
    multiYearInflight.delete(cacheKey);
    return result;
  })();

  multiYearInflight.set(cacheKey, promise);
  return promise;
}

// ── Queries ──────────────────────────────────────────────────────────────────

/** TAB5444's period for the end of a year. */
function december(year: number): string {
  return `${year}M12`;
}

/** Residents on 31 December of `year`, every area of a level. */
function queryResidents(level: AreaLevel, year: number): Promise<JsonStat2Response> {
  if (isSmallArea(level) || year > LAST_YEAR_5444) {
    return queryTable('TAB6574', {
      Region:       ALL_AREAS[level],
      Alder:        ['totalt'],
      Kon:          ['1+2'],
      ContentsCode: ['000007Y7'],
      Tid:          [String(year)],
    });
  }
  return queryTable('TAB5444', {
    Region:       ALL_AREAS[level],
    Kon:          ['1', '2'],
    ContentsCode: ['000003O5'],
    Tid:          [december(year)],
  });
}

async function readResidents(level: AreaLevel, year: number) {
  const data = await queryResidents(level, year);
  return { values: sumBy(data, 'Region'), labels: labelsOf(data) };
}

/**
 * The pyramid's rows from an answer by age and sex. `bandOf` says which five-year
 * band an age code of the answer belongs to; without it the codes are the bands.
 */
function pyramidRows(data: JsonStat2Response, bandOf?: Record<string, string>): PyramidRow[] {
  const men:   Record<string, number> = {};
  const women: Record<string, number> = {};
  for (const [age, perSex] of Object.entries(sumBy(data, 'Alder', 'Kon'))) {
    const band = bandOf ? bandOf[age] : age;
    if (band === undefined) { continue; }
    men[band]   = (men[band]   ?? 0) + (perSex['1'] ?? 0);
    women[band] = (women[band] ?? 0) + (perSex['2'] ?? 0);
  }
  return PYRAMID_AGE_CODES.map(code => ({
    ageCode:  code,
    ageLabel: pyramidAgeLabel(code),
    men:      men[code]   ?? 0,
    women:    women[code] ?? 0,
  }));
}

/**
 * A pyramid from TAB6574, which has the five-year bands. `scbCode` is the area as the
 * table names it: a county or municipality code, or scbAreaCode() of a RegSO or DeSO.
 */
async function fetchPyramidFromTab6574(scbCode: string, year: number): Promise<PyramidRow[]> {
  return pyramidRows(await queryTable('TAB6574', {
    Region:       [scbCode],
    Alder:        PYRAMID_AGE_CODES,
    Kon:          ['1', '2'],
    ContentsCode: ['000007Y7'],
    Tid:          [`${year}`],
  }));
}

/** A pyramid from TAB5444, whose single years of age are added up into the bands. */
async function fetchPyramidFromTab5444(areaCode: string, year: number): Promise<PyramidRow[]> {
  return pyramidRows(await queryTable('TAB5444', {
    Region:       [areaCode],
    Alder:        ALL_PYRAMID_AGE_CODES_5444,
    Kon:          ['1', '2'],
    ContentsCode: ['000003O5'],
    Tid:          [december(year)],
  }), BAND_OF_AGE);
}

/**
 * Fetch a population pyramid (age × gender) for any admin level.
 * Region and Municipality use TAB5444 (single-year ages reaggregated to 5-year bands).
 * RegSO and DeSO use TAB6574 (already 5-year bands).
 * Results are session-cached; no IDB persistence.
 */
export async function fetchAgeGenderBreakdown(
  level: AdminLevel,
  areaCode: string,
  year: number,
): Promise<PyramidRow[]> {
  const cacheKey = `${level}:${areaCode}:${year}`;
  const cached   = pyramidCache.get(cacheKey);
  if (cached) { return cached; }
  const inflight = pyramidInflight.get(cacheKey);
  if (inflight) { return inflight; }

  const promise = (async () => {
    let rows: PyramidRow[];
    if (level === 'Region' || level === 'Municipality') {
      rows = year > LAST_YEAR_5444
        ? await fetchPyramidFromTab6574(areaCode, year)
        : await fetchPyramidFromTab5444(areaCode, year);
    } else if (level === 'RegSO' || level === 'DeSO') {
      rows = await fetchPyramidFromTab6574(scbAreaCode(level, areaCode), year);
    } else {
      return [];
    }
    pyramidCache.set(cacheKey, rows);
    pyramidInflight.delete(cacheKey);
    return rows;
  })();

  pyramidInflight.set(cacheKey, promise);
  return promise;
}

function fetchResidents(level: AreaLevel, year: number): Promise<ScalarDatasetResult> {
  return scalarResult(level, 'Folkmängd', 'personer', readResidents(level, year));
}

// ── Hierarchy builder ────────────────────────────────────────────────────────

export async function fetchPopulationHierarchy(year: number): Promise<GeoHierarchyNode> {
  const [countyResult, municipalityResult] = await Promise.all([
    fetchResidents('Region', year),
    fetchResidents('Municipality', year),
  ]);

  // Build läns nodes with their kommuner as children.
  const lans: GeoHierarchyNode[] = COUNTY_CODES.map((countyCode) => {
    const countyName  = stripLanSuffix(countyResult.labels[countyCode] ?? countyCode);
    const countyValue = countyResult.values[countyCode] ?? 0;

    // Municipalities whose 4-digit code starts with the 2-digit county code.
    const children: GeoHierarchyNode[] = Object.entries(municipalityResult.values)
      .filter(([mCode]) => mCode.startsWith(countyCode))
      .map(([mCode, mValue]) => ({
        code:  mCode,
        name:  stripOuterParens(municipalityResult.labels[mCode] ?? mCode),
        value: mValue,
      }))
      .sort((a, b) => b.value - a.value);

    return {
      code:     countyCode,
      name:     countyName,
      value:    countyValue,
      children,
    };
  }).sort((a, b) => b.value - a.value);

  const totalValue = lans.reduce((sum, lan) => sum + lan.value, 0);

  return {
    code:     'SE',
    name:     'Sverige',
    value:    totalValue,
    children: lans,
  };
}

// ── Descriptor ───────────────────────────────────────────────────────────────

/** The whole country has no map of its own: its charts are drawn from the counties. */
async function fetchPopulation(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  return fetchResidents(level === 'Country' ? 'Region' : level, year);
}

export const population: DatasetDescriptor = {
  id: 'population',
  label: 'Folkmängd',
  category: 'befolkning' as const,
  source: 'SCB',
  availableYears: yearRange(2000, 2025),
  yearsByLevel:   { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  supportedLevels: ['Country', 'Region', 'Municipality', 'RegSO', 'DeSO'],
  supportedViews: ['map', 'chart', 'table'],
  supportedViewsByLevel: {
    Country: ['chart'],
    RegSO:   ['map', 'chart', 'table'],
    DeSO:    ['map', 'chart', 'table'],
  },
  chartTypes: {
    Country:      ['sunburst'],
    Region:       ['bar', 'diverging', 'histogram', 'scatter'],
    Municipality: ['diverging', 'histogram', 'scatter', 'boxplot'],
    RegSO:        ['diverging', 'histogram', 'scatter', 'boxplot'],
    DeSO:         ['diverging', 'histogram', 'scatter', 'boxplot'],
  },
  sunburstDepthToLevel: ['Country', 'Region', 'Municipality'],
  fetch: fetchPopulation,
  fetchHierarchy: fetchPopulationHierarchy,
};
