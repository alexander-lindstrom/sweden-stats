import { JsonStat2Response } from '@/util/scb';
import { buildStrides, buildReverseIndex, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult } from '../types';
import { getGeoLabels } from '../geoLabels';
import { ALL_DESO, ALL_MUNICIPALITIES, ALL_REGSO, COUNTY_CODES, getMunicipalityNames, SMALL_AREA_YEARS } from './areas';
import { yearRange } from '../years';

// ── TAB628 constants (Region → Municipality) ──────────────────────────────────
// "Befolkningstäthet, folkmängd och landareal efter region och kön. År 1991–2025"
// ContentsCode BE0101U2 = folkmängd. Sex codes: "1" (men), "2" (women).

const DATA_URL_628 =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB628/data?outputFormat=json-stat2';

// ── TAB6574 constants (RegSO / DeSO) ──────────────────────────────────────────
// "Folkmängden per region efter ålder och kön. År 2010–2024"
// Alder "totalt" is every age together, so one row per area and sex is enough.

const DATA_URL_6574 =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6574/data?outputFormat=json-stat2';

// ── Computation helpers ───────────────────────────────────────────────────────

/** Share of women, in percent, from a response with one count per region and sex. */
function computeFemaleShare(
  data: JsonStat2Response,
): { values: Record<string, number>; labels: Record<string, string> } {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  const konDimIdx    = dimIds.indexOf('Kon');
  if (regionDimIdx === -1 || konDimIdx === -1) {
    throw new Error('Könsfördelning: missing Region or Kon dimension');
  }

  const regionDim = data.dimension['Region'];
  const konDim    = data.dimension['Kon'];
  const indexToRegion = buildReverseIndex(regionDim.category);
  const indexToKon    = buildReverseIndex(konDim.category);

  const menCount:   Record<string, number> = {};
  const womenCount: Record<string, number> = {};

  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }

    const regionIdx  = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const konIdx     = Math.floor(i / strides[konDimIdx])    % sizes[konDimIdx];
    const regionCode = indexToRegion[regionIdx];
    const konCode    = indexToKon[konIdx];
    if (!regionCode || !konCode) { continue; }

    if (konCode === '1') { menCount[regionCode]   = (menCount[regionCode]   ?? 0) + num; }
    if (konCode === '2') { womenCount[regionCode] = (womenCount[regionCode] ?? 0) + num; }
  }

  const values: Record<string, number> = {};
  for (const code of Object.keys(menCount)) {
    const men   = menCount[code]   ?? 0;
    const women = womenCount[code] ?? 0;
    const total = men + women;
    if (total > 0) { values[code] = Math.round(women / total * 1000) / 10; }
  }

  return { values, labels: { ...regionDim.category.label } as Record<string, string> };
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

async function fetchByCounty(year: number): Promise<ScalarDatasetResult> {
  const res = await fetch(DATA_URL_628, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      selection: [
        { variableCode: 'Region',       valueCodes: COUNTY_CODES    },
        { variableCode: 'Kon',          valueCodes: ['1', '2']      },
        { variableCode: 'ContentsCode', valueCodes: ['BE0101U2']    },
        { variableCode: 'Tid',          valueCodes: [String(year)]  },
      ],
    }),
  });
  if (!res.ok) { throw new Error(`TAB628 county fetch failed: ${res.status}`); }
  const data: JsonStat2Response = await res.json();
  const { values, labels } = computeFemaleShare(data);
  return { kind: 'scalar', values, labels, label: 'Andel kvinnor', unit: '%' };
}

async function fetchByMunicipality(year: number): Promise<ScalarDatasetResult> {
  const res = await fetch(DATA_URL_628, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      selection: [
        { variableCode: 'Region',       valueCodes: ALL_MUNICIPALITIES },
        { variableCode: 'Kon',          valueCodes: ['1', '2']      },
        { variableCode: 'ContentsCode', valueCodes: ['BE0101U2']    },
        { variableCode: 'Tid',          valueCodes: [String(year)]  },
      ],
    }),
  });
  if (!res.ok) { throw new Error(`TAB628 municipality fetch failed: ${res.status}`); }
  const data: JsonStat2Response = await res.json();
  const { values, labels } = computeFemaleShare(data);
  return { kind: 'scalar', values, labels, label: 'Andel kvinnor', unit: '%' };
}

async function fetchBySmallArea(areas: string[], level: 'regso' | 'deso', year: number): Promise<ScalarDatasetResult> {
  const [data, parentLabels, geoLabels] = await Promise.all([
    postScbQuery(DATA_URL_6574, [
      { variableCode: 'Region',       valueCodes: areas       },
      { variableCode: 'Alder',        valueCodes: ['totalt']  },
      { variableCode: 'Kon',          valueCodes: ['1', '2']  },
      { variableCode: 'ContentsCode', valueCodes: ['000007Y7'] },
      { variableCode: 'Tid',          valueCodes: [String(year)] },
    ]),
    getMunicipalityNames(),
    getGeoLabels(level),
  ]);
  const { values, labels } = stripSuffixes(computeFemaleShare(data));
  return {
    kind: 'scalar', values,
    labels: { ...labels, ...geoLabels },
    label: 'Andel kvinnor', unit: '%',
    parentLabels,
  };
}

// ── Descriptor ────────────────────────────────────────────────────────────────

async function fetchKonsfordelning(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  switch (level) {
    case 'Region':       return fetchByCounty(year);
    case 'Municipality': return fetchByMunicipality(year);
    case 'RegSO':        return fetchBySmallArea(ALL_REGSO, 'regso', year);
    case 'DeSO':         return fetchBySmallArea(ALL_DESO, 'deso', year);
    default: throw new Error(`Könsfördelning: unsupported level "${level}"`);
  }
}

export const konsfordelning: DatasetDescriptor = {
  id: 'konsfordelning',
  label: 'Könsfördelning',
  category: 'befolkning' as const,
  source: 'SCB',
  colorScaleType:  'diverging',
  divergingCenter: 50,
  availableYears: yearRange(2010, 2025),
  yearsByLevel:   { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
  supportedLevels: ['Region', 'Municipality', 'RegSO', 'DeSO'],
  supportedViews: ['map', 'chart', 'table'],
  supportedViewsByLevel: {
    RegSO: ['map', 'chart', 'table'],
    DeSO:  ['map', 'chart', 'table'],
  },
  chartTypes: {
    Region:       ['bar', 'diverging', 'histogram'],
    Municipality: ['diverging', 'histogram', 'boxplot'],
    RegSO:        ['diverging', 'histogram', 'boxplot'],
    DeSO:         ['diverging', 'histogram', 'boxplot'],
  },
  fetch: fetchKonsfordelning,
};
