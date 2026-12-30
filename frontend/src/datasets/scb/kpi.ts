import { AdminLevel, DatasetDescriptor, ScalarDatasetResult, TimeSeriesNode } from '../types';
import { buildStrides } from '@/util/jsonstat';

// TAB6597: KPI per COICOP division, 2020 = 100, monthly from 1980 and still updated.
// (TAB5512, the 1980 = 100 series this chart used before, ended with 2025M12.)
const DATA_URL = 'https://api.scb.se/OV0104/v2beta/api/v2/tables/TAB6597/data?outputFormat=json-stat2';

// The thirteen divisions. '00', the total, is left out: the chart compares the divisions.
const DIVISIONS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13'];

const QUERY_BODY = {
  selection: [
    { variableCode: 'VaruTjanstegrupp', valueCodes: DIVISIONS },
    { variableCode: 'ContentsCode', valueCodes: ['0000080C'] },  // index
    { variableCode: 'Tid', valueCodes: ['*'] },                  // every month the table has
  ],
};

interface KpiApiResponse {
  id: string[];
  size: number[];
  value: (number | null)[];
  dimension: Record<string, {
    category: {
      index: Record<string, number>;
      label: Record<string, string>;
    };
  }>;
}

/** Parses SCB YYYYMXX date format (e.g. "2023M01") to ISO YYYY-MM-DD. */
function parseScbMonth(dateStr: string): string {
  const year  = dateStr.substring(0, 4);
  const month = dateStr.substring(5, 7);
  return `${year}-${month}-01`;
}

async function fetchKpiTimeSeries(): Promise<TimeSeriesNode[]> {
  const response = await fetch(DATA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(QUERY_BODY),
  });
  if (!response.ok) { throw new Error(`SCB KPI fetch failed: ${response.statusText}`); }
  const raw: KpiApiResponse = await response.json();

  const strides = buildStrides(raw.size);
  const catPos = raw.id.indexOf('VaruTjanstegrupp');
  const tidPos = raw.id.indexOf('Tid');

  const catDim  = raw.dimension['VaruTjanstegrupp'].category;
  const timeDim = raw.dimension['Tid'].category;
  const timeKeys = Object.keys(timeDim.index).sort((a, b) => timeDim.index[a] - timeDim.index[b]);

  // The table names its divisions in capitals.
  const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase('sv') + s.slice(1).toLocaleLowerCase('sv');

  // In the table's order: an object's own order would put '10'–'13' before '01'.
  const codes = Object.keys(catDim.index).sort((a, b) => catDim.index[a] - catDim.index[b]);

  return codes.map(code => {
    const catIdx = catDim.index[code];
    const name   = catDim.label[code];

    const points = timeKeys
      .map(timeKey => {
        const tIdx  = timeDim.index[timeKey];
        const vIdx  = catIdx * strides[catPos] + tIdx * strides[tidPos];
        const value = raw.value[vIdx];
        return value != null && Number.isFinite(value) ? { date: parseScbMonth(timeKey), value } : null;
      })
      .filter((p): p is { date: string; value: number } => p !== null);

    return { id: code, label: capitalise(name), points };
  });
}

const EMPTY_RESULT: ScalarDatasetResult = { kind: 'scalar', values: {}, labels: {}, label: 'KPI', unit: '' };

export const kpi: DatasetDescriptor = {
  id:              'kpi',
  label:           'KPI',
  category:        'ekonomi' as const,
  source:          'SCB',
  timeSeriesLabel: 'KPI, index 2020 = 100',
  availableYears:  [],         // no year slider — always fetches full time series
  supportedLevels: ['Country'],
  supportedViews:  ['chart'],
  chartTypes:      { Country: ['multiline'] },
  fetch:           async (_level: AdminLevel, _year: number) => EMPTY_RESULT,
  fetchTimeSeries: async () => fetchKpiTimeSeries(),
};
