import { JsonStat2Response } from '@/util/scb';
import { buildStrides, buildReverseIndex, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { AdminLevel, DatasetDescriptor, ScalarDatasetResult } from '../types';
import { getGeoLabels } from '../geoLabels';
import { stripCodePrefix } from '@/utils/labelFormatting';
import { ALL_DESO, ALL_MUNICIPALITIES, ALL_REGSO, COUNTY_CODES, getMunicipalityNames, SMALL_AREA_YEARS } from './areas';
import { yearRange } from '../years';

// ── TAB2921 — Region / Municipality ──────────────────────────────────────────
// "Arbetsmarknadsstatus efter region, kön, ålder och födelseregion.
//  Slutlig statistik. År 2020–2024"
// Has county (2-digit) + municipality (4-digit) codes.
// ContentsCode '000001PL' = sysselsättningsgrad % — returned directly, no ratio needed.

const TAB2921_DATA_URL =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB2921/data?outputFormat=json-stat2';


// ── TAB6680 — RegSO / DeSO ────────────────────────────────────────────────────
// "Arbetsmarknadsstatus efter bostadens belägenhet, region (DeSO/RegSO),
//  kön och ålder. Årligt register. År 2020–2024"
// ContentsCode '0000089X' = sysselsatta, '0000089Y' = totalt → compute ratio.

const TAB6680_DATA_URL =
  'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6680/data?outputFormat=json-stat2';


// ── JSON-stat2 helpers ────────────────────────────────────────────────────────

/** Extract one value per region from a response where Region is the only varying dimension. */
function extractByRegion(
  data: JsonStat2Response,
): { values: Record<string, number>; labels: Record<string, string> } {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx = dimIds.indexOf('Region');
  if (regionDimIdx === -1) { throw new Error('SCB response missing Region dimension'); }

  const regionDim = data.dimension['Region'];
  const indexToCode = buildReverseIndex(regionDim.category);

  const values: Record<string, number> = {};
  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }
    const regionIdx = Math.floor(i / strides[regionDimIdx]) % sizes[regionDimIdx];
    const code = indexToCode[regionIdx];
    if (code) { values[code] = num; }
  }

  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(regionDim.category.label as Record<string, string>)) {
    labels[code] = stripCodePrefix(label);
  }
  return { values, labels };
}

/** Compute employment rate % from a Region × ContentsCode response (TAB6680). */
function computeEmploymentRate(
  data: JsonStat2Response,
): { values: Record<string, number>; labels: Record<string, string> } {
  const dimIds = data.id;
  const sizes  = data.size;
  const strides = buildStrides(sizes);

  const regionDimIdx   = dimIds.indexOf('Region');
  const contentsDimIdx = dimIds.indexOf('ContentsCode');
  if (regionDimIdx === -1 || contentsDimIdx === -1) {
    throw new Error('TAB6680: missing Region or ContentsCode dimension');
  }

  const regionDim   = data.dimension['Region'];
  const contentsDim = data.dimension['ContentsCode'];
  const indexToRegion = buildReverseIndex(regionDim.category);

  const employedIdx = contentsDim.category.index['0000089X'] ?? -1;
  const totalIdx    = contentsDim.category.index['0000089Y'] ?? -1;

  const employed: Record<string, number> = {};
  const total:    Record<string, number> = {};

  for (let i = 0; i < data.value.length; i++) {
    const num = parseScbValue(data.value[i]);
    if (num === null) { continue; }

    const regionIdx = Math.floor(i / strides[regionDimIdx])   % sizes[regionDimIdx];
    const cIdx      = Math.floor(i / strides[contentsDimIdx]) % sizes[contentsDimIdx];
    const code      = indexToRegion[regionIdx];
    if (!code) { continue; }

    if (cIdx === employedIdx) { employed[code] = (employed[code] ?? 0) + num; }
    if (cIdx === totalIdx)    { total[code]    = (total[code]    ?? 0) + num; }
  }

  const values: Record<string, number> = {};
  for (const [code, emp] of Object.entries(employed)) {
    const tot = total[code];
    if (tot > 0) { values[code] = Math.round((emp / tot) * 1000) / 10; }
  }

  const labels = { ...regionDim.category.label } as Record<string, string>;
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

/** Counties or municipalities, from TAB2921: the rate is in the table. */
async function fetchByRegionOrMunicipality(areas: string[], year: number): Promise<ScalarDatasetResult> {
  const data = await postScbQuery(TAB2921_DATA_URL, [
    { variableCode: 'Region',        valueCodes: areas          },
    { variableCode: 'Kon',           valueCodes: ['1+2']        },
    { variableCode: 'Alder',         valueCodes: ['20-64']      },
    { variableCode: 'Fodelseregion', valueCodes: ['tot']        },
    { variableCode: 'ContentsCode',  valueCodes: ['000001PL']   },
    { variableCode: 'Tid',           valueCodes: [String(year)] },
  ]);
  const { values, labels } = extractByRegion(data);
  return { kind: 'scalar', values, labels, label: 'Sysselsättning 20–64', unit: '%' };
}

/** RegSO or DeSO, from TAB6680: the rate is employed over all. */
async function fetchBySmallArea(areas: string[], level: 'regso' | 'deso', year: number): Promise<ScalarDatasetResult> {
  const [data, municipalityLabels, geoLabels] = await Promise.all([
    postScbQuery(TAB6680_DATA_URL, [
      { variableCode: 'Region',       valueCodes: areas                    },
      { variableCode: 'Kon',          valueCodes: ['1+2']                  },
      { variableCode: 'Alder',        valueCodes: ['20-64']                },
      { variableCode: 'ContentsCode', valueCodes: ['0000089X', '0000089Y'] },
      { variableCode: 'Tid',          valueCodes: [String(year)]           },
    ]),
    getMunicipalityNames(),
    getGeoLabels(level),
  ]);
  const { values, labels } = stripSuffixes(computeEmploymentRate(data));
  return {
    kind: 'scalar', values,
    labels: { ...labels, ...geoLabels },
    label: 'Sysselsättning 20–64', unit: '%',
    parentLabels: municipalityLabels,
  };
}

// ── Descriptor ────────────────────────────────────────────────────────────────

async function fetchSysselsattning(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
  switch (level) {
    case 'Region':       return fetchByRegionOrMunicipality(COUNTY_CODES, year);
    case 'Municipality': return fetchByRegionOrMunicipality(ALL_MUNICIPALITIES, year);
    case 'RegSO':        return fetchBySmallArea(ALL_REGSO, 'regso', year);
    case 'DeSO':         return fetchBySmallArea(ALL_DESO, 'deso', year);
    default: throw new Error(`Sysselsättning: unsupported level "${level}"`);
  }
}

export const sysselsattning: DatasetDescriptor = {
  id: 'sysselsattning',
  label: 'Sysselsättning',
  category: 'befolkning' as const,
  source: 'SCB',
  availableYears: yearRange(2020, 2025),
  yearsByLevel:   { RegSO: SMALL_AREA_YEARS, DeSO: SMALL_AREA_YEARS },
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
  fetch: fetchSysselsattning,
};
