import type { AdminLevel, ChartType, DatasetDescriptor } from '../types';
import type { KoladaKpiMeta, KoladaYears } from './api';
import { fetchKoladaScalar } from './api';
import { yearRange } from '../years';

// ── Unit string helpers ───────────────────────────────────────────────────────
// Kolada KPI titles often encode the unit in a trailing parenthetical, e.g.
// "Skattesats till kommun (%)". However many titles also have descriptive
// parentheticals like "(åk 9)" or "(hemkommun)" that are NOT units.
// We only extract the parenthetical when it matches a known measurement pattern;
// otherwise we leave the title untouched and return an empty unit string.

const UNIT_RE = /^(%|kr|tkr|mnkr|antal|poäng|index|tim|dagar|kr\/inv(?:\s+\d+\+)?|per\s+[\d\s]+inv(?:\s*\d+\+)?)$/i;

/** Extract the measurement unit from a trailing parenthetical, or '' if not recognised. */
export function extractUnit(title: string): string {
  const match = title.match(/\(([^)]+)\)$/);
  if (!match) { return ''; }
  const candidate = match[1].trim();
  return UNIT_RE.test(candidate) ? candidate : '';
}

/**
 * Strip the trailing unit parenthetical from the title (only when extractUnit returns
 * non-empty), and the comma some titles put before it: `… eller "Ofta", (%)`.
 */
export function stripUnit(title: string): string {
  return extractUnit(title) ? title.replace(/[\s,]*\([^)]+\)$/, '').trim() : title.trim();
}

// ── Level mapping ─────────────────────────────────────────────────────────────

/** Map Kolada municipality_type to the admin levels that have data for this KPI. */
export function municipalityTypeToLevels(municipalityType: string): AdminLevel[] {
  if (municipalityType === 'L') { return ['Region']; }
  if (municipalityType === 'A') { return ['Region', 'Municipality']; }
  return ['Municipality']; // 'K' and anything else
}

// ── Descriptor config ─────────────────────────────────────────────────────────

export interface KoladaDescriptorConfig {
  id:              string;
  kpiId:           string;
  label:           string;
  unit:            string;
  availableYears:  number[];
  supportedLevels: AdminLevel[];
  /** The years Kolada has per level, once asked (withKoladaYears). Absent until then. */
  yearsByLevel?:   Partial<Record<AdminLevel, number[]>>;
}

// The years offered until Kolada has been asked which ones the indicator has (the
// catalogue does not say). Most indicators have far fewer; the rest show as empty.
export const DEFAULT_KOLADA_YEARS = yearRange(2000, 2026);

/**
 * A config with the years Kolada has for it, and without a level it has nothing
 * for. If the sample found nothing at all the config is returned as it was, and is
 * asked about again another time.
 */
export function withKoladaYears(cfg: KoladaDescriptorConfig, years: KoladaYears): KoladaDescriptorConfig {
  const withData = (['Region', 'Municipality'] as const).filter(level => years[level].length > 0);
  if (withData.length === 0) { return cfg; }
  // The catalogue's levels where they have data. (A few indicators are filed under
  // one level and reported at the other: then the levels that have data.)
  const declared = cfg.supportedLevels.filter(level => (withData as AdminLevel[]).includes(level)) as typeof withData;
  const levels   = declared.length > 0 ? declared : withData;
  return {
    ...cfg,
    supportedLevels: levels,
    availableYears:  [...new Set(levels.flatMap(level => years[level]))].sort((a, b) => a - b),
    yearsByLevel:    Object.fromEntries(levels.map(level => [level, years[level]])),
  };
}

/** "2015–2026", or "2010–2026, 9 år" where years are missing in between. */
export function describeYears(years: number[]): string {
  if (years.length === 0) { return ''; }
  const first = years[0];
  const last  = years[years.length - 1];
  if (first === last) { return String(first); }
  const whole = last - first + 1 === years.length;
  return `${first}–${last}${whole ? '' : `, ${years.length} år`}`;
}

// ── Config builder from catalog metadata ──────────────────────────────────────

/** Build a KoladaDescriptorConfig from raw KPI catalog metadata. */
export function makeKoladaDescriptorFromMeta(kpi: KoladaKpiMeta): KoladaDescriptorConfig {
  return {
    id:              `kolada-${kpi.id}`,
    kpiId:           kpi.id,
    label:           stripUnit(kpi.title),
    unit:            extractUnit(kpi.title),
    availableYears:  DEFAULT_KOLADA_YEARS,
    supportedLevels: municipalityTypeToLevels(kpi.municipality_type),
  };
}

// ── Descriptor factory ────────────────────────────────────────────────────────

export function makeKoladaDescriptor(cfg: KoladaDescriptorConfig): DatasetDescriptor {
  const levels = cfg.supportedLevels.length > 0 ? cfg.supportedLevels : (['Municipality'] as AdminLevel[]);
  const chartTypes: Partial<Record<AdminLevel, ChartType[]>> = {};
  for (const l of levels) {
    chartTypes[l] = ['bar', 'diverging', 'histogram'];
  }
  return {
    id:              cfg.id,
    kpiId:           cfg.kpiId,
    label:           cfg.label,
    category:        'egna',
    source:          'Kolada',
    availableYears:  cfg.availableYears,
    yearsByLevel:    cfg.yearsByLevel,
    supportedLevels: levels,
    supportedViews:  ['map', 'chart', 'table'],
    chartTypes,
    fetch: (level, year) => fetchKoladaScalar(cfg.kpiId, level, year, cfg.label, cfg.unit),
  };
}
