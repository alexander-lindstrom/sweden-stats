import { describe, expect, it } from 'vitest';
import { describeYears, extractUnit, makeKoladaDescriptor, stripUnit, withKoladaYears, type KoladaDescriptorConfig } from './factory';
import { yearsAt } from '../years';

const config = (levels: KoladaDescriptorConfig['supportedLevels']): KoladaDescriptorConfig => ({
  id: 'kolada-N1', kpiId: 'N1', label: 'Något', unit: '%', availableYears: [2000, 2001, 2002], supportedLevels: levels,
});

describe('withKoladaYears', () => {
  it('gives each level the years Kolada has for it', () => {
    const cfg = withKoladaYears(config(['Region', 'Municipality']), { Region: [2010, 2011], Municipality: [1998, 2010, 2011] });
    expect(cfg.availableYears).toEqual([1998, 2010, 2011]);
    const descriptor = makeKoladaDescriptor(cfg);
    expect(yearsAt(descriptor, 'Region')).toEqual([2010, 2011]);
    expect(yearsAt(descriptor, 'Municipality')).toEqual([1998, 2010, 2011]);
  });

  it('drops a level Kolada has nothing for', () => {
    const cfg = withKoladaYears(config(['Region', 'Municipality']), { Region: [], Municipality: [2020] });
    expect(cfg.supportedLevels).toEqual(['Municipality']);
    expect(cfg.availableYears).toEqual([2020]);
  });

  it('does not add a level the catalogue does not file the indicator under', () => {
    const cfg = withKoladaYears(config(['Municipality']), { Region: [2018], Municipality: [2019, 2020] });
    expect(cfg.supportedLevels).toEqual(['Municipality']);
    expect(cfg.availableYears).toEqual([2019, 2020]);
  });

  it('uses the level that has data when the catalogue names only the other', () => {
    const cfg = withKoladaYears(config(['Region']), { Region: [], Municipality: [2024, 2025] });
    expect(cfg.supportedLevels).toEqual(['Municipality']);
  });

  it('leaves the config as it was when nothing was found, to be asked again', () => {
    const before = config(['Municipality']);
    expect(withKoladaYears(before, { Region: [], Municipality: [] })).toBe(before);
  });
});

describe('stripUnit', () => {
  it('takes a unit off the end of a title, with the comma before it', () => {
    expect(extractUnit('Skattesats till kommun (%)')).toBe('%');
    expect(stripUnit('Skattesats till kommun (%)')).toBe('Skattesats till kommun');
    expect(stripUnit('Andel som svarat "Alltid" eller "Ofta", (%)')).toBe('Andel som svarat "Alltid" eller "Ofta"');
  });

  it('leaves a parenthesis that is not a unit', () => {
    expect(extractUnit('Meritvärde (åk 9)')).toBe('');
    expect(stripUnit('Meritvärde (åk 9)')).toBe('Meritvärde (åk 9)');
  });
});

describe('describeYears', () => {
  it('names a span, a single year, and a span with years missing', () => {
    expect(describeYears([2015, 2016, 2017])).toBe('2015–2017');
    expect(describeYears([2018])).toBe('2018');
    expect(describeYears([2010, 2012, 2014, 2016])).toBe('2010–2016, 4 år');
    expect(describeYears([])).toBe('');
  });
});
