/**
 * Energimyndigheten's two regional tables at SCB, which three datasets read:
 * electricity produced (TAB3451) and energy used (TAB3654), in MWh, per county and
 * municipality, 2009 on.
 */

import type { JsonStat2Response } from '@/util/scb';
import type { AdminLevel, TimeSeriesNode } from '../types';
import { yearRange } from '../years';
import { getMunicipalityNames } from './areas';
import { ALL_AREAS, labelsOf, queryTable, sumBy } from './table';

export const ENERGY_YEARS = yearRange(2009, 2024);

export interface EnergyTable {
  table:    string;
  /** The variable that splits the figure into parts, the codes of the parts, and the code of their total. */
  variable: string;
  parts:    string[];
  total:    string;
  contents: string;
}

/** Electricity produced, by how: hydro, wind, solar, combined heat and power, nuclear and other. */
export const PRODUCTION: EnergyTable = {
  table: 'TAB3451', variable: 'Produktionssatt', contents: 'EN0203AD',
  parts: ['4.1', '4.2', '4.7', '4.5+4.6', '4.3+4.4'], total: 'Totalt',
};

/** Energy used, by whom: farming, industry, public sector, transport, services, and three kinds of housing. */
export const USE: EnergyTable = {
  table: 'TAB3654', variable: 'Forbrukningskategri', contents: 'EN0203AE',
  parts: ['911', '921', '931', '941', '951', '98', '97', '964'], total: '999',
};

/** Fuel codes (Bransle): every fuel in TAB3451, every fuel in TAB3654, and electricity in TAB3654. */
export const FUEL = { producedTotal: '17', usedTotal: '955', electricity: '16' };

/**
 * MWh per county or municipality for one year and fuel. SCB withholds a total when
 * publishing it would give away a part it withholds, so where there is no total the
 * value is the sum of the parts there are.
 */
export async function fetchEnergyByArea(
  source: EnergyTable,
  fuel:   string,
  level:  'Region' | 'Municipality',
  year:   number,
): Promise<{ values: Record<string, number>; labels: Record<string, string> }> {
  // The tables put the code before a municipality's name, and "kommun" after some.
  const names = level === 'Municipality' ? await getMunicipalityNames() : undefined;
  const data = await queryTable(source.table, {
    Region:            ALL_AREAS[level],
    [source.variable]: [...source.parts, source.total],
    Bransle:           [fuel],
    ContentsCode:      [source.contents],
    Tid:               [String(year)],
  });
  return totalOrParts(data, source, names);
}

function totalOrParts(data: JsonStat2Response, source: EnergyTable, names?: Record<string, string>) {
  const sums = sumBy(data, 'Region', source.variable);
  const values: Record<string, number> = {};
  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(labelsOf(data))) {
    labels[code] = names?.[code] ?? label;
    const { [source.total]: total, ...parts } = sums[code] ?? {};
    if (total !== undefined) {
      values[code] = total;
    } else if (Object.keys(parts).length > 0) {
      values[code] = Object.values(parts).reduce((sum, part) => sum + part, 0);
    }
  }
  return { values, labels };
}

/** The whole country, split by a variable: MWh per code, for one year or for each year. */
export async function fetchNationalSplit(source: EnergyTable, selection: Record<string, string[]>, by: string, years: number[]) {
  const data = await queryTable(source.table, {
    Region: ['00'],
    ...selection,
    ContentsCode: [source.contents],
    Tid: years.map(String),
  });
  return { total: sumBy(data, by), perYear: sumBy(data, by, 'Tid') };
}

export function toGwh(mwh: number): number {
  return Math.round(mwh / 1000);
}

/** A line per code, a point per year, in GWh. */
export function yearlySeries(
  perYear: Record<string, Record<string, number>>,
  codes:   string[],
  labels:  Record<string, string>,
): TimeSeriesNode[] {
  const years = ENERGY_YEARS.map(String);
  return codes.filter(code => perYear[code]).map(code => ({
    id:     code,
    label:  labels[code] ?? code,
    points: years
      .filter(year => perYear[code][year] !== undefined)
      .map(year => ({ date: `${year}-01-01`, value: toGwh(perYear[code][year]) })),
  }));
}

export function unsupportedLevel(dataset: string, level: AdminLevel): never {
  throw new Error(`${dataset}: unsupported level "${level}"`);
}
