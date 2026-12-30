import { JsonStat2Response } from '@/util/scb';
import { buildStrides, buildReverseIndex, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult } from '../types';
import { getGeoLabels } from '../geoLabels';
import {
  ALL_DESO, ALL_DESO_2018, ALL_MUNICIPALITIES, ALL_REGSO, ALL_REGSO_2020, COUNTY_CODES, getMunicipalityNames,
} from './areas';
import { stripCodePrefix } from '@/utils/labelFormatting';
import { yearRange } from '../years';

// "% with post-secondary education" = SUN2000 levels 5 + 6.
// "US" (missing classification) is excluded from the denominator.
const POST_SECONDARY = new Set(['5', '6']);

// ── Data sources ──────────────────────────────────────────────────────────────
// TAB5956: 2015–2023, RegSO/DeSO codes without year suffix.
// TAB6534: 2024 on, RegSO/DeSO codes carry _RegSO2025 / _DeSO2025 suffix.

const TAB5956_DATA = 'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB5956/data?outputFormat=json-stat2';

const TAB6534_DATA = 'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6534/data?outputFormat=json-stat2';
const FIRST_YEAR_6534 = 2024;

// ── Data fetch ────────────────────────────────────────────────────────────────

function tableForYear(year: number): { url: string; contents: string } {
  return year >= FIRST_YEAR_6534
    ? { url: TAB6534_DATA, contents: '000007Z6' }
    : { url: TAB5956_DATA, contents: '000005MO' };
}

async function postQuery(url: string, codes: string[], contents: string, year: number): Promise<JsonStat2Response> {
  return postScbQuery(url, [
    { variableCode: 'Region',          valueCodes: codes                          },
    { variableCode: 'UtbildningsNiva', valueCodes: ['21', '3+4', '5', '6', 'US'] },
    { variableCode: 'ContentsCode',    valueCodes: [contents]                     },
    { variableCode: 'Tid',             valueCodes: [String(year)]                 },
  ]);
}

// ── Computation ───────────────────────────────────────────────────────────────

function computePct(
  data: JsonStat2Response,
): { values: Record<string, number>; labels: Record<string, string> } {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  const eduDimIdx    = dimIds.indexOf('UtbildningsNiva');
  if (regionDimIdx === -1 || eduDimIdx === -1) {
    throw new Error('Utbildningsnivå: missing expected dimensions in response');
  }

  const regionDim = data.dimension['Region'];
  const eduDim    = data.dimension['UtbildningsNiva'];
  const indexToRegion = buildReverseIndex(regionDim.category);
  const indexToEdu    = buildReverseIndex(eduDim.category);

  const postSec: Record<string, number> = {};
  const known:   Record<string, number> = {};

  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }

    const regionIdx  = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const eduIdx     = Math.floor(i / strides[eduDimIdx])    % sizes[eduDimIdx];
    const regionCode = indexToRegion[regionIdx];
    const eduCode    = indexToEdu[eduIdx];
    if (!regionCode || !eduCode || eduCode === 'US') { continue; }

    known[regionCode]   = (known[regionCode]   ?? 0) + num;
    if (POST_SECONDARY.has(eduCode)) {
      postSec[regionCode] = (postSec[regionCode] ?? 0) + num;
    }
  }

  const values: Record<string, number> = {};
  for (const [code, knownCount] of Object.entries(known)) {
    if (knownCount > 0) {
      values[code] = Math.round((postSec[code] ?? 0) / knownCount * 1000) / 10;
    }
  }

  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(regionDim.category.label as Record<string, string>)) {
    labels[code] = stripCodePrefix(label);
  }
  return { values, labels };
}

function stripSuffixes(raw: { values: Record<string, number>; labels: Record<string, string> }) {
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

// ── Fetch functions ───────────────────────────────────────────────────────────

async function fetchByRegionOrMunicipality(areas: string[], year: number): Promise<ScalarDatasetResult> {
  const { url, contents } = tableForYear(year);
  const data = await postQuery(url, areas, contents, year);
  const { values, labels } = computePct(data);
  return { kind: 'scalar', values, labels, label: 'Eftergymnasial utbildning', unit: '%' };
}

async function fetchBySmallArea(level: 'regso' | 'deso', year: number): Promise<ScalarDatasetResult> {
  // 2024 on is in the 2025 areas, with suffixed codes; earlier years are in the areas
  // of their time, with bare codes.
  const { url, contents } = tableForYear(year);
  const areas = year >= FIRST_YEAR_6534
    ? (level === 'regso' ? ALL_REGSO : ALL_DESO)
    : (level === 'regso' ? ALL_REGSO_2020 : ALL_DESO_2018);
  const [data, municipalityLabels, geoLabels] = await Promise.all([
    postQuery(url, areas, contents, year),
    getMunicipalityNames(),
    getGeoLabels(level),
  ]);
  const result = stripSuffixes(computePct(data));
  return {
    kind: 'scalar',
    values: result.values,
    labels: { ...result.labels, ...geoLabels },
    label: 'Eftergymnasial utbildning', unit: '%',
    parentLabels: municipalityLabels,
  };
}

// ── Descriptor ────────────────────────────────────────────────────────────────

async function fetchUtbildningsniva(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  switch (level) {
    case 'Region':       return fetchByRegionOrMunicipality(COUNTY_CODES, year);
    case 'Municipality': return fetchByRegionOrMunicipality(ALL_MUNICIPALITIES, year);
    case 'RegSO':        return fetchBySmallArea('regso', year);
    case 'DeSO':         return fetchBySmallArea('deso', year);
    default: throw new Error(`Utbildningsnivå: unsupported level "${level}"`);
  }
}

export const utbildningsniva: DatasetDescriptor = {
  id: 'utbildningsniva',
  label: 'Utbildningsnivå',
  category: 'utbildning' as const,
  source: 'SCB',
  availableYears: yearRange(2015, 2025),
  supportedLevels: ['Region', 'Municipality', 'RegSO', 'DeSO'],
  supportedViews: ['map', 'chart', 'table'],
  supportedViewsByLevel: {
    RegSO: ['map', 'chart', 'table'],
    DeSO:  ['map', 'chart', 'table'],
  },
  chartTypes: {
    Region:       ['bar', 'diverging', 'histogram', 'scatter'],
    Municipality: ['diverging', 'histogram', 'scatter', 'boxplot'],
    RegSO:        ['diverging', 'histogram', 'scatter', 'boxplot'],
    DeSO:         ['diverging', 'histogram', 'scatter', 'boxplot'],
  },
  fetch: fetchUtbildningsniva,
};
