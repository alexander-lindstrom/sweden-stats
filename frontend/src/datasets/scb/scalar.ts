/**
 * A dataset with one number per area, at the four levels the map draws, from SCB.
 *
 * Such a dataset differs from the next only in which table holds its figures at a
 * level, what is selected in it, and how an area's value is made of what comes back.
 * `scalarDataset` takes that and returns the descriptor: the query, the reading of the
 * answer, the names, and the RegSO / DeSO bookkeeping are the same for all of them.
 */

import type { AdminLevel, ChartType, DatasetDescriptor, ScalarDatasetResult } from '../types';
import {
  ALL_AREAS, type AreaLevel, type Selection, labelsOf, queryTable, scalarResult, sumBy,
} from './table';

/** Where a level's figures for a year are, and how an area's value is made of them. */
export interface Figures {
  /** The table, as SCB names it: `TAB6679`. */
  table: string;
  /** What to select beside the areas and the year, which the level and the year give. */
  select: Selection;
  /**
   * The areas, where they are not all the level's areas of today: SCB's tables up to
   * 2023 list RegSO and DeSO as they were drawn then.
   */
  areas?: string[];
  /**
   * For a value that is computed and not read (a share, a weighted mean): the
   * variable it is computed across, and the value from an area's sums per code of
   * that variable. No value (undefined) leaves the area without one. Without
   * `across`, an area's value is its figure in the answer.
   */
  across?: string;
  value?: (sums: Record<string, number>) => number | undefined;
}

/** A share in percent, to one decimal. */
export function percent(part: number, whole: number): number {
  return Math.round(part / whole * 1000) / 10;
}

const AREA_LEVELS: AreaLevel[] = ['Region', 'Municipality', 'RegSO', 'DeSO'];

/** The charts a scalar dataset offers; `scatter: false` for one that is not a scatter axis. */
function chartTypes(scatter: boolean): Partial<Record<AdminLevel, ChartType[]>> {
  const few  = (['bar', 'diverging', 'histogram', 'scatter'] as ChartType[]).filter(t => scatter || t !== 'scatter');
  const many = (['diverging', 'histogram', 'scatter', 'boxplot'] as ChartType[]).filter(t => scatter || t !== 'scatter');
  return { Region: few, Municipality: many, RegSO: many, DeSO: many };
}

export interface ScalarDatasetConfig
  extends Pick<DatasetDescriptor, 'id' | 'label' | 'category' | 'yearsByLevel' | 'colorScaleType' | 'divergingCenter'> {
  /** The years the dataset has at county and municipality level (`yearsByLevel` for a level with fewer). */
  years: number[];
  /** What the number is, where the dataset's label does not say it ("Andel kvinnor"). */
  valueLabel?: string;
  unit: string;
  /** Whether it can be an axis of the scatter plot. Default: yes. */
  scatter?: boolean;
  figures: (level: AreaLevel, year: number) => Figures;
}

export function scalarDataset(config: ScalarDatasetConfig): DatasetDescriptor {
  const { years, valueLabel, unit, scatter = true, figures, ...descriptor } = config;

  async function read(level: AreaLevel, year: number) {
    const { table, select, areas, across, value } = figures(level, year);
    const data = await queryTable(table, {
      Region: areas ?? ALL_AREAS[level],
      ...select,
      Tid: [String(year)],
    });
    return { values: across && value ? valuesAcross(sumBy(data, 'Region', across), value) : sumBy(data, 'Region'), labels: labelsOf(data) };
  }

  async function fetch(level: AdminLevel, year: number): Promise<ScalarDatasetResult> {
    if (level === 'Country') { throw new Error(`${descriptor.label}: unsupported level "${level}"`); }
    return scalarResult(level, valueLabel ?? descriptor.label, unit, read(level, year));
  }

  return {
    ...descriptor,
    source:          'SCB',
    availableYears:  years,
    supportedLevels: AREA_LEVELS,
    supportedViews:  ['map', 'chart', 'table'],
    chartTypes:      chartTypes(scatter),
    fetch,
  };
}

function valuesAcross(
  sums: Record<string, Record<string, number>>,
  value: (sums: Record<string, number>) => number | undefined,
): Record<string, number> {
  const values: Record<string, number> = {};
  for (const [area, ofArea] of Object.entries(sums)) {
    const v = value(ofArea);
    if (v !== undefined) { values[area] = v; }
  }
  return values;
}
