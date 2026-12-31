import { describe, expect, it } from 'vitest';
import {
  asShares, boundsAt, carryToLevel, cutsOf, decodeCriteria, describeRange, encodeCriteria,
  matchAreas, placed, sortedFinite, type Criterion,
} from './criteria';
import type { DatasetDescriptor } from './types';

const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

describe('cuts and bounds', () => {
  it('reads a range as the positions it cuts the sorted values at', () => {
    expect(cutsOf({ min: 4, max: null }, ten)).toEqual([3, 10]);
    expect(cutsOf({ min: null, max: 4 }, ten)).toEqual([0, 4]);
    expect(cutsOf({ min: 4, max: 7 }, ten)).toEqual([3, 7]);
    expect(cutsOf({ min: null, max: null }, ten)).toEqual([0, 10]);
  });

  it('keeps every area that shares the bound\'s value', () => {
    expect(cutsOf({ min: 2, max: 2 }, [1, 2, 2, 2, 3])).toEqual([1, 4]);
  });

  it('gives the bounds back for the cuts, open at either end', () => {
    expect(boundsAt(ten, 3, 7)).toEqual({ min: 4, max: 7 });
    expect(boundsAt(ten, 0, 10)).toEqual({ min: null, max: null });
    expect(boundsAt(ten, 0, 4)).toEqual({ min: null, max: 4 });
  });

  it('never shows a range that ends before it starts', () => {
    expect(cutsOf({ min: 8, max: 3 }, ten)).toEqual([7, 7]);
  });
});

describe('carrying a range to other values', () => {
  it('keeps the same share of the areas', () => {
    const upperHalf = asShares({ datasetId: 'a', min: 6, max: null }, ten);
    expect(upperHalf.place).toEqual({ from: 0.5, to: null });
    const hundred = Array.from({ length: 100 }, (_, i) => (i + 1) * 1000);
    expect(placed(upperHalf, hundred)).toEqual({ datasetId: 'a', min: 51000, max: null });
  });

  it('keeps at least one area', () => {
    const narrow: Criterion = { datasetId: 'a', min: null, max: null, place: { from: 0.5, to: 0.5 } };
    const result = placed(narrow, ten);
    expect(cutsOf(result, ten)[1] - cutsOf(result, ten)[0]).toBe(1);
  });

  it('leaves the range open when the dataset has no values', () => {
    expect(placed({ datasetId: 'a', min: null, max: null, place: { from: 0.5, to: null } }, []))
      .toEqual({ datasetId: 'a', min: null, max: null });
  });

  it('drops a dataset the level does not have and says which', () => {
    const available = [{ id: 'a' }] as DatasetDescriptor[];
    const { kept, dropped } = carryToLevel(
      [{ datasetId: 'a', min: 6, max: null }, { datasetId: 'b', min: 1, max: 2 }],
      { a: ten, b: ten },
      available,
    );
    expect(kept).toEqual([{ datasetId: 'a', min: null, max: null, place: { from: 0.5, to: null } }]);
    expect(dropped).toEqual(['b']);
  });
});

describe('matchAreas', () => {
  const values = {
    income: { A: 100, B: 200, C: 300, D: NaN },
    age:    { A: 40,  B: 45,  C: 50,  D: 41 },
  };

  it('is null when nothing narrows', () => {
    expect(matchAreas([{ datasetId: 'income', min: null, max: null }], values)).toBeNull();
  });

  it('keeps the areas inside every range, and counts the areas with a value', () => {
    const result = matchAreas([
      { datasetId: 'income', min: 200, max: null },
      { datasetId: 'age',    min: null, max: 45 },
    ], values)!;
    expect([...result.areas]).toEqual(['B']);
    expect(result.total).toBe(4);
  });

  it('leaves out an area without a value in one of the datasets', () => {
    const result = matchAreas([{ datasetId: 'income', min: null, max: 300 }, { datasetId: 'age', min: 40, max: null }], values)!;
    expect(result.areas.has('D')).toBe(false);
  });

  it('ignores a criterion whose values are not there', () => {
    const result = matchAreas([{ datasetId: 'gone', min: 1, max: null }, { datasetId: 'age', min: 45, max: null }], values)!;
    expect([...result.areas].sort()).toEqual(['B', 'C']);
  });
});

describe('text and URL', () => {
  it('describes a range in sv-SE figures', () => {
    expect(describeRange({ datasetId: 'a', min: 16306, max: null })).toBe('≥ 16\u00a0306');
    expect(describeRange({ datasetId: 'a', min: null, max: 18.5 }, '%')).toBe('≤ 18,5 %');
    expect(describeRange({ datasetId: 'a', min: 20, max: 40 }, '%')).toBe('20 – 40 %');
    expect(describeRange({ datasetId: 'a', min: null, max: null })).toBe('alla');
  });

  it('survives the URL', () => {
    const criteria: Criterion[] = [
      { datasetId: 'population', min: 16306, max: null },
      { datasetId: 'kolada-N00945', min: -2.5, max: 18.5 },
      { datasetId: 'age', min: null, max: null },
    ];
    const raw = encodeCriteria(criteria);
    expect(raw).toBe('population:16306~,kolada-N00945:-2.5~18.5,age:~');
    expect(decodeCriteria(raw, () => true)).toEqual(criteria);
  });

  it('leaves out what it cannot read, an unknown dataset and a dataset given twice', () => {
    expect(decodeCriteria('a:1~,b:x~,nope:1~,a:5~,junk', id => id !== 'nope')).toEqual([{ datasetId: 'a', min: 1, max: null }]);
  });

  it('does not write a range that is still to be placed', () => {
    expect(encodeCriteria([{ datasetId: 'a', min: null, max: null, place: { from: 0.5, to: null } }])).toBe('');
  });
});

describe('sortedFinite', () => {
  it('drops what is not a number', () => {
    expect(sortedFinite({ a: 3, b: NaN, c: 1 })).toEqual([1, 3]);
  });
});
