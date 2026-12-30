/**
 * Every SCB dataset, run on recorded answers (recorded/replay.ts) and held to the
 * result it gave when the case was added (recorded/results/). One case per path
 * through a dataset: each table it reads, each way it works a value out.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { AdminLevel } from '../types';
import { DATASETS } from '../registry';
import { fetchAgeGenderBreakdown, fetchPopulationMultiYear } from './population';
import { replayScb } from './recorded/replay';

beforeAll(replayScb);

function dataset(id: string) {
  const found = DATASETS.find(d => d.id === id);
  if (!found) { throw new Error(`No dataset "${id}"`); }
  return found;
}

/** A case's name, and its result's file name: the parts it has, with dots between. */
function named(...parts: (string | number | undefined)[]): string {
  return parts.filter(part => part !== undefined).join('.');
}

async function expectRecorded(name: string, result: unknown): Promise<void> {
  await expect(JSON.stringify(result, null, 1) + '\n').toMatchFileSnapshot(`./recorded/results/${name}.json`);
}

describe('values per area', () => {
  const cases: [id: string, level: AdminLevel, year: number, breakdown?: string][] = [
    // One table for every level.
    ['medianinkomst',     'Region', 2024],
    ['medianinkomst',     'RegSO',  2024],
    ['utlandsk_bakgrund', 'Region', 2025],
    ['utlandsk_bakgrund', 'DeSO',   2025],
    // A ready figure for counties and municipalities, worked out for RegSO and DeSO.
    ['sysselsattning',    'Region',       2025],
    ['sysselsattning',    'Municipality', 2025],
    ['sysselsattning',    'RegSO',        2025],
    ['medelalder',        'Region', 2025],
    ['medelalder',        'DeSO',   2025],
    ['konsfordelning',    'Region', 2025],
    ['konsfordelning',    'RegSO',  2025],
    // One table to 2023 (RegSO and DeSO as drawn then), another from 2024.
    ['utbildningsniva',   'Region', 2023],
    ['utbildningsniva',   'DeSO',   2023],
    ['utbildningsniva',   'Region', 2024],
    ['utbildningsniva',   'RegSO',  2024],
    // Monthly table to 2024, yearly from 2025 and for RegSO and DeSO.
    ['population',        'Country', 2024],
    ['population',        'Region',  2025],
    ['population',        'DeSO',    2025],
    // Municipalities' votes, and the counties added up from them.
    ['riksdagsval',       'Municipality', 2022],
    ['regionval',         'Region',       2026],
    // The total where SCB gives one, else the sum of the parts.
    ['elproduktion',      'Country', 2024],
    ['elproduktion',      'Region',  2024],
    ['energikonsumtion',  'Country', 2024, 'consumer'],
    ['energikonsumtion',  'Country', 2024, 'fuel'],
    ['energikonsumtion',  'Municipality', 2024],
    ['elbalans-absolut',  'Region',  2024],
    ['elbalans-kvot',     'Region',  2024],
    ['hogskolestudenter-antal', 'Country', 2024],
    ['hogskolestudenter',       'Country', 2024],
  ];

  it.each(cases.map(c => [named(...c), ...c] as const))('%s', async (name, id, level, year, breakdown) => {
    await expectRecorded(name, await dataset(id).fetch(level, year, breakdown));
  });
});

describe('time series', () => {
  const cases: [id: string, level: AdminLevel, area?: string, breakdown?: string][] = [
    ['kpi',                     'Country'],
    ['gymnasiebetyg',           'Country'],
    ['hogskolestudenter-antal', 'Country'],
    ['hogskolestudenter',       'Country'],
    ['elproduktion',            'Country'],
    ['energikonsumtion',        'Country', undefined, 'fuel'],
    // The whole country, a county (its municipalities added up) and one municipality.
    ['riksdagsval',             'Region'],
    ['riksdagsval',             'Region',       '01'],
    ['kommunval',               'Municipality', '0115'],
  ];

  it.each(cases.map(([id, ...rest]) => [named(id, 'series', ...rest), id, ...rest] as const))('%s', async (name, id, level, area, breakdown) => {
    await expectRecorded(name, await dataset(id).fetchTimeSeries!(level, area, breakdown));
  });
});

describe('population', () => {
  it('counties and their municipalities, as a tree', async () => {
    await expectRecorded('population.hierarchy.2024', await dataset('population').fetchHierarchy!(2024));
  });

  it('several years in one request', async () => {
    await expectRecorded('population.years.Region', await fetchPopulationMultiYear('Region', [2000, 2012, 2024]));
  });

  // Single years of age added up into bands to 2024; the bands as they are from 2025 and for small areas.
  it.each([
    ['Region',       '14',        2024],
    ['Municipality', '1480',      2025],
    ['DeSO',         '1480A0010', 2025],
  ] as [AdminLevel, string, number][])('age and sex, %s %s, %i', async (level, code, year) => {
    await expectRecorded(`population.pyramid.${level}.${year}`, await fetchAgeGenderBreakdown(level, code, year));
  });
});
