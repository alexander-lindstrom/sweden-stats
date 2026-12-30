import { JsonStat2Response } from '@/util/scb';
import { buildStrides, buildReverseIndex, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, GeoHierarchyNode } from '../types';
import { stripLanSuffix, stripOuterParens, stripCodePrefix } from '@/utils/labelFormatting';
import { getGeoLabels } from '../geoLabels';
import { ALL_DESO, ALL_MUNICIPALITIES, ALL_REGSO, SMALL_AREA_YEARS, getMunicipalityNames, scbAreaCode } from './areas';
import { yearRange } from '../years';

// ── TAB5444 constants (Country → Region, Region → Municipality) ──────────────
//    Monthly, 2000M01–2024M12, and not continued. Later years come from TAB6574.

const REGION_CODES = [
  '01', '03', '04', '05', '06', '07', '08', '09', '10',
  '12', '13', '14', '17', '18', '19', '20', '21', '22', '23', '24', '25',
];

const DATA_URL_5444 =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB5444/data?outputFormat=json-stat2';
const LAST_YEAR_5444 = 2024;

// ── TAB6574 constants ────────────────────────────────────────────────────────
//    Yearly, 31 December, 2010 on. RegSO and DeSO in every year the map's areas
//    have, and counties and municipalities from 2025.

const DATA_URL_6574 =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6574/data?outputFormat=json-stat2';

// ── Shared types ─────────────────────────────────────────────────────────────

export interface PyramidRow {
  ageCode:  string;  // raw SCB code: '-4', '5-9', ..., '80-'
  ageLabel: string;  // display: '0–4', '5–9', ..., '80+'
  men:   number;     // absolute count
  women: number;
}

// ── JSON-stat2 aggregation ───────────────────────────────────────────────────

interface AggregatedData {
  values: Record<string, number>;
  labels: Record<string, string>;
}

/**
 * Aggregate JSON-stat2 values by the "Region" dimension, summing all other
 * dimensions (age, sex, …).  Labels are the response's own.
 */
function aggregateByRegion(data: JsonStat2Response): AggregatedData {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  if (regionDimIdx === -1) {
    throw new Error('SCB response missing "Region" dimension');
  }

  const regionDim = data.dimension['Region'];
  const indexToCode = buildReverseIndex(regionDim.category);

  const values: Record<string, number> = {};
  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }
    const regionIdx = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const code = indexToCode[regionIdx];
    if (code) {
      values[code] = (values[code] ?? 0) + num;
    }
  }

  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(regionDim.category.label as Record<string, string>)) {
    labels[code] = stripCodePrefix(label);
  }

  return { values, labels };
}

/**
 * Like aggregateByRegion but preserves the Tid dimension instead of summing over it.
 * Returns `{ year: { regionCode: totalPopulation } }`, summing all other dimensions
 * (Kon, ContentsCode, …) at each year/region combination.
 */
function parseMultiYearByRegion(
  data: JsonStat2Response,
  years: number[],
): Record<number, Record<string, number>> {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  const tidDimIdx    = dimIds.indexOf('Tid');
  if (regionDimIdx === -1) { throw new Error('SCB response missing "Region" dimension'); }
  if (tidDimIdx    === -1) { throw new Error('SCB response missing "Tid" dimension'); }

  const regionDim = data.dimension['Region'];
  const indexToCode = buildReverseIndex(regionDim.category);

  const result: Record<number, Record<string, number>> = {};
  for (const year of years) { result[year] = {}; }

  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }

    const regionIdx = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const tidIdx    = Math.floor(i / strides[tidDimIdx])    % sizes[tidDimIdx];
    const code      = indexToCode[regionIdx];
    if (code) {
      const year = years[tidIdx];
      result[year][code] = (result[year][code] ?? 0) + num;
    }
  }

  return result;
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
    const tidCodes = years.map(y => `${y}M12`);
    let data: JsonStat2Response;

    if (level === 'Municipality') {
      data = await postDataQuery5444([
        { variableCode: 'Region',       valueCodes: ALL_MUNICIPALITIES },
        { variableCode: 'Kon',          valueCodes: ['1', '2'] },
        { variableCode: 'ContentsCode', valueCodes: ['000003O5'] },
        { variableCode: 'Tid',          valueCodes: tidCodes },
      ]);
    } else {
      data = await postDataQuery5444([
        { variableCode: 'Region',       valueCodes: REGION_CODES },
        { variableCode: 'Kon',          valueCodes: ['1', '2'] },
        { variableCode: 'ContentsCode', valueCodes: ['000003O5'] },
        { variableCode: 'Tid',          valueCodes: tidCodes },
      ]);
    }

    const result = parseMultiYearByRegion(data, years);
    multiYearCache.set(cacheKey, result);
    multiYearInflight.delete(cacheKey);
    return result;
  })();

  multiYearInflight.set(cacheKey, promise);
  return promise;
}

/**
 * Strip the SCB vintage suffix (_RegSO2025, _DeSO2025, …) from region codes
 * so they match the bare codes the map tiles carry.
 */
function stripSuffixes(raw: AggregatedData): AggregatedData {
  const values: Record<string, number> = {};
  const labels: Record<string, string> = {};
  for (const [code, value] of Object.entries(raw.values)) {
    values[code.replace(/_(RegSO|DeSO)\d+$/, '')] = value;
  }
  for (const [code, label] of Object.entries(raw.labels)) {
    labels[code.replace(/_(RegSO|DeSO)\d+$/, '')] = label;
  }
  return { values, labels };
}

// ── Fetch functions ──────────────────────────────────────────────────────────

async function postDataQuery5444(
  selection: Array<{ variableCode: string; valueCodes: string[] }>,
): Promise<JsonStat2Response> {
  return postScbQuery(DATA_URL_5444, selection);
}

async function postDataQuery6574(codes: string[], year: number): Promise<JsonStat2Response> {
  return postScbQuery(DATA_URL_6574, [
    { variableCode: 'Region',       valueCodes: codes },
    { variableCode: 'Alder',        valueCodes: ['totalt'] },
    { variableCode: 'Kon',          valueCodes: ['1+2'] },
    { variableCode: 'ContentsCode', valueCodes: ['000007Y7'] },
    { variableCode: 'Tid',          valueCodes: [String(year)] },
  ]);
}

/** Residents of counties or municipalities on 31 December of `year`. */
function postCountiesOrMunicipalities(codes: string[], year: number): Promise<JsonStat2Response> {
  if (year > LAST_YEAR_5444) { return postDataQuery6574(codes, year); }
  return postDataQuery5444([
    { variableCode: 'Region',       valueCodes: codes },
    { variableCode: 'Kon',          valueCodes: ['1', '2'] },
    { variableCode: 'ContentsCode', valueCodes: ['000003O5'] },
    { variableCode: 'Tid',          valueCodes: [`${year}M12`] },
  ]);
}

/**
 * Parse a JSON-stat2 response into PyramidRows, aggregating by 5-year bands.
 * `bandForResponseIdx` maps each response age-dimension index to a band index
 * in PYRAMID_AGE_CODES (or -1 if the code is not part of any band).
 */
function parsePyramidResponse(
  data: JsonStat2Response,
  bandForResponseIdx: number[],
): PyramidRow[] {
  const dimIds  = data.id;
  const sizes   = data.size;
  const strides = buildStrides(sizes);

  const alderDimIdx = dimIds.indexOf('Alder');
  const konDimIdx   = dimIds.indexOf('Kon');
  const konDim      = data.dimension['Kon'];
  const menKonIdx   = konDim.category.index['1'] ?? 0;
  const womenKonIdx = konDim.category.index['2'] ?? 1;

  const mensValues:  number[] = new Array(PYRAMID_AGE_CODES.length).fill(0);
  const womenValues: number[] = new Array(PYRAMID_AGE_CODES.length).fill(0);

  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }
    const ageIdx  = Math.floor(i / strides[alderDimIdx]) % sizes[alderDimIdx];
    const konIdx  = Math.floor(i / strides[konDimIdx])   % sizes[konDimIdx];
    const bandIdx = bandForResponseIdx[ageIdx];
    if (bandIdx === -1) { continue; }
    if (konIdx === menKonIdx)        { mensValues[bandIdx]  += num; }
    else if (konIdx === womenKonIdx) { womenValues[bandIdx] += num; }
  }

  return PYRAMID_AGE_CODES.map((code, i) => ({
    ageCode:  code,
    ageLabel: pyramidAgeLabel(code),
    men:      mensValues[i]  ?? 0,
    women:    womenValues[i] ?? 0,
  }));
}

/**
 * Fetch a population pyramid from TAB6574. `scbCode` is the area as the table
 * names it: a county or municipality code, or scbAreaCode() of a RegSO or DeSO.
 */
async function fetchPyramidFromTab6574(
  scbCode: string,
  year: number,
): Promise<PyramidRow[]> {
  const res = await fetch(DATA_URL_6574, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      selection: [
        { variableCode: 'Region',       valueCodes: [scbCode] },
        { variableCode: 'Alder',        valueCodes: PYRAMID_AGE_CODES },
        { variableCode: 'Kon',          valueCodes: ['1', '2'] },
        { variableCode: 'ContentsCode', valueCodes: ['000007Y7'] },
        { variableCode: 'Tid',          valueCodes: [`${year}`] },
      ],
    }),
  });
  if (!res.ok) { throw new Error(`SCB API error: ${res.status} ${res.statusText}`); }
  const data: JsonStat2Response = await res.json();

  // TAB6574 already uses 5-year codes → each response age index maps 1:1 to a band.
  const bandForResponseIdx = PYRAMID_AGE_CODES.map((_, i) => i);
  return parsePyramidResponse(data, bandForResponseIdx);
}

/**
 * Fetch a population pyramid from TAB5444 (Region / Municipality).
 * TAB5444 uses single-year ages (0–100+); we reaggregate into 5-year bands.
 */
async function fetchPyramidFromTab5444(
  areaCode: string,
  year: number,
): Promise<PyramidRow[]> {
  const data: JsonStat2Response = await postDataQuery5444([
    { variableCode: 'Region',       valueCodes: [areaCode] },
    { variableCode: 'Alder',        valueCodes: ALL_PYRAMID_AGE_CODES_5444 },
    { variableCode: 'Kon',          valueCodes: ['1', '2'] },
    { variableCode: 'ContentsCode', valueCodes: ['000003O5'] },
    { variableCode: 'Tid',          valueCodes: [`${year}M12`] },
  ]);

  // Build a mapping: response age-dim index → 5-year band index.
  const alderDim = data.dimension['Alder'];
  const nAgeResponse = data.size[data.id.indexOf('Alder')];
  const bandForResponseIdx: number[] = new Array(nAgeResponse).fill(-1);
  for (let bandIdx = 0; bandIdx < PYRAMID_AGE_CODES.length; bandIdx++) {
    for (const singleCode of AGE_BAND_CODES[PYRAMID_AGE_CODES[bandIdx]]) {
      const responseIdx = alderDim.category.index[singleCode];
      if (responseIdx !== undefined) {
        bandForResponseIdx[responseIdx] = bandIdx;
      }
    }
  }

  return parsePyramidResponse(data, bandForResponseIdx);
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

async function fetchByCounty(year: number): Promise<ScalarDatasetResult> {
  const data = await postCountiesOrMunicipalities(REGION_CODES, year);
  const { values, labels } = aggregateByRegion(data);
  return { kind: 'scalar', values, labels, label: 'Folkmängd', unit: 'personer' };
}

async function fetchByMunicipality(year: number): Promise<ScalarDatasetResult> {
  const data = await postCountiesOrMunicipalities(ALL_MUNICIPALITIES, year);
  const { values, labels } = aggregateByRegion(data);
  return { kind: 'scalar', values, labels, label: 'Folkmängd', unit: 'personer' };
}

async function fetchByRegso(year: number): Promise<ScalarDatasetResult> {
  const [data, parentLabels, geoLabels] = await Promise.all([
    postDataQuery6574(ALL_REGSO, year),
    getMunicipalityNames(),
    getGeoLabels('regso'),
  ]);
  const { values, labels } = stripSuffixes(aggregateByRegion(data));
  return { kind: 'scalar', values, labels: { ...labels, ...geoLabels }, label: 'Folkmängd', unit: 'personer', parentLabels };
}

async function fetchByDeso(year: number): Promise<ScalarDatasetResult> {
  const [data, parentLabels, geoLabels] = await Promise.all([
    postDataQuery6574(ALL_DESO, year),
    getMunicipalityNames(),
    getGeoLabels('deso'),
  ]);
  const { values, labels } = stripSuffixes(aggregateByRegion(data));
  return { kind: 'scalar', values, labels: { ...labels, ...geoLabels }, label: 'Folkmängd', unit: 'personer', parentLabels };
}

// ── Hierarchy builder ────────────────────────────────────────────────────────

export async function fetchPopulationHierarchy(year: number): Promise<GeoHierarchyNode> {
  const [countyResult, municipalityResult] = await Promise.all([
    fetchByCounty(year),
    fetchByMunicipality(year),
  ]);

  // Build läns nodes with their kommuner as children.
  const lans: GeoHierarchyNode[] = REGION_CODES.map((countyCode) => {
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

async function fetchPopulation(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  switch (level) {
    case 'Country':      return fetchByCounty(year);
    case 'Region':       return fetchByCounty(year);
    case 'Municipality': return fetchByMunicipality(year);
    case 'RegSO':        return fetchByRegso(year);
    case 'DeSO':         return fetchByDeso(year);
    default:
      throw new Error(`Population dataset: unsupported level "${level}"`);
  }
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
