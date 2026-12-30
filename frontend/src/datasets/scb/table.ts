/**
 * Asking an SCB table for figures and reading the answer.
 *
 * Every SCB dataset does the same three things: sends a selection (codes per
 * variable) to a table, walks the JSON-stat2 answer cell by cell, and adds the
 * figures up per area, or per area and one more variable. They are here once.
 */

import type { JsonStat2Response } from '@/util/scb';
import { buildStrides, parseScbValue, postScbQuery } from '@/util/jsonstat';
import { stripCodePrefix } from '@/utils/labelFormatting';
import type { AdminLevel, ScalarDatasetResult } from '../types';
import { getGeoLabels } from '../geoLabels';
import { ALL_DESO, ALL_MUNICIPALITIES, ALL_REGSO, COUNTY_CODES, getMunicipalityNames } from './areas';

/** What to ask a table for: the codes per variable, in the order they are sent. */
export type Selection = Record<string, string[]>;

export function tableUrl(table: string): string {
  return `https://api.scb.se/OV0104/v2beta/api/v2/tables/${table}/data?outputFormat=json-stat2`;
}

/** Asks a table (`TAB637`) for the cells a selection picks out. */
export function queryTable(table: string, selection: Selection): Promise<JsonStat2Response> {
  return postScbQuery(
    tableUrl(table),
    Object.entries(selection).map(([variableCode, valueCodes]) => ({ variableCode, valueCodes })),
  );
}

/** The codes of a dimension in the table's order (an object's own order would put '10' before '01'). */
export function codesOf(data: JsonStat2Response, dimension: string): string[] {
  const codes: string[] = [];
  for (const [code, index] of Object.entries(data.dimension[dimension].category.index)) { codes[index] = code; }
  return codes;
}

/**
 * Walks the cells of an answer. `visit` gets each cell's figure (null where SCB has
 * none) and its code in each of the dimensions asked for, in that order. The array of
 * codes is the same one for every cell: take from it what is to be kept.
 */
export function forEachCell(
  data: JsonStat2Response,
  dimensions: string[],
  visit: (value: number | null, codes: string[]) => void,
): void {
  const strides = buildStrides(data.size);
  const readers = dimensions.map(name => {
    const position = data.id.indexOf(name);
    if (position === -1) {
      throw new Error(`SCB answer has no "${name}" dimension (it has ${data.id.join(', ')})`);
    }
    return { codes: codesOf(data, name), stride: strides[position], size: data.size[position] };
  });

  const codes = new Array<string>(dimensions.length);
  cells: for (let i = 0; i < data.value.length; i++) {
    for (let d = 0; d < readers.length; d++) {
      const { codes: ofDimension, stride, size } = readers[d];
      const code = ofDimension[Math.floor(i / stride) % size];
      if (!code) { continue cells; }
      codes[d] = code;
    }
    visit(parseScbValue(data.value[i]), codes);
  }
}

/**
 * The figures of an answer added up per code of one dimension, or per code of a
 * first and then of a second and a third. Whatever else the answer varies over is
 * summed away, and cells without a figure are left out.
 */
export function sumBy(data: JsonStat2Response, by: string): Record<string, number>;
export function sumBy(data: JsonStat2Response, by: string, then: string): Record<string, Record<string, number>>;
export function sumBy(data: JsonStat2Response, by: string, then: string, last: string): Record<string, Record<string, Record<string, number>>>;
export function sumBy(data: JsonStat2Response, ...dimensions: string[]): unknown {
  type Level = { [code: string]: Level | number };
  const sums: Level = {};
  const leaf = dimensions.length - 1;
  forEachCell(data, dimensions, (value, codes) => {
    if (value === null) { return; }
    let level = sums;
    for (let d = 0; d < leaf; d++) { level = (level[codes[d]] ??= {}) as Level; }
    level[codes[leaf]] = ((level[codes[leaf]] as number | undefined) ?? 0) + value;
  });
  return sums;
}

/** The names an answer gives the codes of a dimension, without the code some tables put first. */
export function labelsOf(data: JsonStat2Response, dimension = 'Region'): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const [code, label] of Object.entries(data.dimension[dimension].category.label)) {
    labels[code] = stripCodePrefix(label);
  }
  return labels;
}

/** SCB's code for a 2025 RegSO or DeSO area (`0114A0010_DeSO2025`) as the bare code the map uses. */
export function bareAreaCode(code: string): string {
  return code.replace(/_(RegSO|DeSO)\d+$/, '');
}

/** A record keyed by SCB's area codes, keyed by the map's bare codes instead. */
export function byBareAreaCode<T>(record: Record<string, T>): Record<string, T> {
  const bare: Record<string, T> = {};
  for (const [code, value] of Object.entries(record)) { bare[bareAreaCode(code)] = value; }
  return bare;
}

/** A level the map draws areas at. */
export type AreaLevel = Exclude<AdminLevel, 'Country'>;

/** Every area of a level, as a selection of the Region variable (the 2025 areas for RegSO and DeSO). */
export const ALL_AREAS: Record<AreaLevel, string[]> = {
  Region:       COUNTY_CODES,
  Municipality: ALL_MUNICIPALITIES,
  RegSO:        ALL_REGSO,
  DeSO:         ALL_DESO,
};

export function isSmallArea(level: AdminLevel): level is 'RegSO' | 'DeSO' {
  return level === 'RegSO' || level === 'DeSO';
}

/**
 * A scalar result from values and names keyed by SCB's area codes. RegSO and DeSO get
 * the map's bare codes, the names the map uses for them (SCB has none for DeSO) and
 * the municipalities' names, which the charts group them by.
 */
export async function scalarResult(
  level: AdminLevel,
  label: string,
  unit: string,
  figures: { values: Record<string, number>; labels: Record<string, string> } | Promise<{ values: Record<string, number>; labels: Record<string, string> }>,
): Promise<ScalarDatasetResult> {
  if (!isSmallArea(level)) {
    const { values, labels } = await figures;
    return { kind: 'scalar', values, labels, label, unit };
  }
  const [{ values, labels }, parentLabels, geoLabels] = await Promise.all([
    figures,
    getMunicipalityNames(),
    getGeoLabels(level === 'RegSO' ? 'regso' : 'deso'),
  ]);
  return {
    kind: 'scalar',
    values: byBareAreaCode(values),
    labels: { ...byBareAreaCode(labels), ...geoLabels },
    label, unit,
    parentLabels,
  };
}
