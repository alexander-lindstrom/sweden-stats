import { describe, expect, it } from 'vitest';
import type { JsonStat2Response } from '@/util/scb';
import { byBareAreaCode, codesOf, forEachCell, labelsOf, sumBy } from './table';

/** Region × Kon × Tid, the last dimension varying fastest, as SCB lays an answer out. */
function answer(value: JsonStat2Response['value']): JsonStat2Response {
  const dimension = (label: string, names: [code: string, name: string][]) => ({
    label,
    category: {
      index: Object.fromEntries(names.map(([code], i) => [code, i])),
      label: Object.fromEntries(names),
    },
  });
  return {
    class: 'dataset', version: '2.0',
    id:   ['Region', 'Kon', 'Tid'],
    size: [2, 2, 2],
    dimension: {
      Region: dimension('region', [['01', '01 Stockholms län'], ['10', '10 Blekinge län']]),
      Kon:    dimension('kön',    [['1', 'män'], ['2', 'kvinnor']]),
      Tid:    dimension('år',     [['2024', '2024'], ['2025', '2025']]),
    },
    value,
  };
}

//                      Stockholm             Blekinge
//                      män       kvinnor     män        kvinnor
//                      24   25   24    25    24    25   24    25
const DATA = answer([   1,   2,   3,    4,    10,   20,  null, '..' ]);

describe('codesOf', () => {
  it('gives the codes in the answer’s order', () => {
    // An object lists '10' before '01': a whole number as a key comes first.
    expect(Object.keys(DATA.dimension.Region.category.index)).toEqual(['10', '01']);
    expect(codesOf(DATA, 'Region')).toEqual(['01', '10']);
  });
});

describe('forEachCell', () => {
  it('gives each cell its figure and its codes, in the order asked for', () => {
    const cells: string[] = [];
    forEachCell(DATA, ['Tid', 'Region'], (value, [year, region]) => cells.push(`${region} ${year}: ${value}`));
    expect(cells).toEqual([
      '01 2024: 1', '01 2025: 2', '01 2024: 3', '01 2025: 4',
      '10 2024: 10', '10 2025: 20', '10 2024: null', '10 2025: null',
    ]);
  });

  it('refuses a dimension the answer lacks', () => {
    expect(() => forEachCell(DATA, ['Alder'], () => {})).toThrow(/no "Alder" dimension/);
  });
});

describe('sumBy', () => {
  it('adds up per code and sums the other dimensions away', () => {
    expect(sumBy(DATA, 'Region')).toEqual({ '01': 10, '10': 30 });
    expect(sumBy(DATA, 'Tid')).toEqual({ '2024': 14, '2025': 26 });
  });

  it('nests by a second and a third dimension', () => {
    expect(sumBy(DATA, 'Region', 'Kon')).toEqual({ '01': { '1': 3, '2': 7 }, '10': { '1': 30 } });
    expect(sumBy(DATA, 'Tid', 'Region', 'Kon')).toEqual({
      '2024': { '01': { '1': 1, '2': 3 }, '10': { '1': 10 } },
      '2025': { '01': { '1': 2, '2': 4 }, '10': { '1': 20 } },
    });
  });

  it('leaves out what has no figure at all, so that it is not taken for zero', () => {
    expect(sumBy(answer([1, 2, 3, 4, null, null, null, '..']), 'Region')).toEqual({ '01': 10 });
  });
});

describe('labelsOf', () => {
  it('drops the code some tables put before the name', () => {
    expect(labelsOf(DATA)).toEqual({ '01': 'Stockholms län', '10': 'Blekinge län' });
    expect(labelsOf(DATA, 'Kon')).toEqual({ '1': 'män', '2': 'kvinnor' });
  });
});

describe('byBareAreaCode', () => {
  it('strips the vintage from RegSO and DeSO codes and leaves other codes alone', () => {
    expect(byBareAreaCode({ '0114A0010_DeSO2025': 1, '0114R001_RegSO2025': 2, '0114': 3 }))
      .toEqual({ '0114A0010': 1, '0114R001': 2, '0114': 3 });
  });
});
