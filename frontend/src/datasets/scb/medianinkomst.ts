import { JsonStat2Response } from '@/util/scb';
import { buildStrides, buildReverseIndex, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult } from '../types';
import { getGeoLabels } from '../geoLabels';
import { ALL_DESO, ALL_MUNICIPALITIES, ALL_REGSO, COUNTY_CODES, getMunicipalityNames } from './areas';
import { stripCodePrefix } from '@/utils/labelFormatting';

// ── TAB6679 constants ─────────────────────────────────────────────────────────
// "Andel av befolkningen per inkomstklass efter region, inkomstslag och kön"
// Covers all admin levels: county (2-digit), municipality (4-digit),
// RegSO (_RegSO2025 suffix), DeSO (_DeSO2025 suffix).

const DATA_URL =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6679/data?outputFormat=json-stat2';

// ── JSON-stat2 helpers ────────────────────────────────────────────────────────

function aggregateByRegion(
  data: JsonStat2Response,
): { values: Record<string, number>; labels: Record<string, string> } {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  if (regionDimIdx === -1) {throw new Error('TAB6679 response missing "Region" dimension');}

  const regionDim = data.dimension['Region'];
  const indexToCode = buildReverseIndex(regionDim.category);

  const values: Record<string, number> = {};
  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) {continue;}
    const regionIdx = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const code = indexToCode[regionIdx];
    if (code) {values[code] = (values[code] ?? 0) + num;}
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

// ── Data query ────────────────────────────────────────────────────────────────

async function postQuery(codes: string[], year: number): Promise<JsonStat2Response> {
  return postScbQuery(DATA_URL, [
    { variableCode: 'Region',       valueCodes: codes   },
    { variableCode: 'Kon',          valueCodes: ['1+2'] },
    { variableCode: 'InkomstTyp',   valueCodes: ['NeInk'] },
    { variableCode: 'ContentsCode', valueCodes: ['0000089U'] },
    { variableCode: 'Tid',          valueCodes: [String(year)] },
  ]);
}

// ── Fetch functions ───────────────────────────────────────────────────────────

async function fetchByRegion(year: number): Promise<ScalarDatasetResult> {
  const data = await postQuery(COUNTY_CODES, year);
  const { values, labels } = aggregateByRegion(data);
  return { kind: 'scalar', values, labels, label: 'Medianinkomst', unit: 'tkr' };
}

async function fetchByMunicipality(year: number): Promise<ScalarDatasetResult> {
  const data = await postQuery(ALL_MUNICIPALITIES, year);
  const { values, labels } = aggregateByRegion(data);
  return { kind: 'scalar', values, labels, label: 'Medianinkomst', unit: 'tkr' };
}

async function fetchByRegso(): Promise<ScalarDatasetResult> {
  // Boundary-locked: RegSO boundaries stable only at 2024.
  const [data, municipalityLabels, geoLabels] = await Promise.all([
    postQuery(ALL_REGSO, 2024),
    getMunicipalityNames(),
    getGeoLabels('regso'),
  ]);
  const { values, labels } = stripSuffixes(aggregateByRegion(data));
  return { kind: 'scalar', values, labels: { ...labels, ...geoLabels }, label: 'Medianinkomst', unit: 'tkr', parentLabels: municipalityLabels };
}

async function fetchByDeso(): Promise<ScalarDatasetResult> {
  // Boundary-locked: DeSO boundaries stable only at 2024.
  const [data, municipalityLabels, geoLabels] = await Promise.all([
    postQuery(ALL_DESO, 2024),
    getMunicipalityNames(),
    getGeoLabels('deso'),
  ]);
  const { values, labels } = stripSuffixes(aggregateByRegion(data));
  return { kind: 'scalar', values, labels: { ...labels, ...geoLabels }, label: 'Medianinkomst', unit: 'tkr', parentLabels: municipalityLabels };
}

// ── Descriptor ────────────────────────────────────────────────────────────────

async function fetchMedianinkomst(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  switch (level) {
    case 'Region':       return fetchByRegion(year);
    case 'Municipality': return fetchByMunicipality(year);
    case 'RegSO':        return fetchByRegso();
    case 'DeSO':         return fetchByDeso();
    default: throw new Error(`Medianinkomst: unsupported level "${level}"`);
  }
}

export const medianinkomst: DatasetDescriptor = {
  id: 'medianinkomst',
  label: 'Medianinkomst',
  category: 'befolkning' as const,
  source: 'SCB',
  availableYears: Array.from({ length: 14 }, (_, i) => 2011 + i),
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
  fetch: fetchMedianinkomst,
};
